import { randomUUID } from "node:crypto";
import { serviceOpen } from "@mb/whatsapp";
import { vault } from "@mb/config";
import type {
  Accounts,
  Customer,
  Transaction,
  WhatsAppEvent,
} from "@mb/database";

function identifier(value: unknown) {
  return typeof value === "string" && /^[a-zA-Z0-9._-]{1,200}$/.test(value)
    ? value
    : undefined;
}
export async function acquire(
  db: Accounts,
  session: Transaction,
  event: WhatsAppEvent,
  shopId: string,
  key: string,
  wabaId: string,
) {
  const shop = await db.shops.findOne(
    { _id: shopId, status: "active" },
    { session },
  );
  if (!event.encryptedPayload || !shop) return;
  const m: {
    type: string;
    from?: string;
    from_user_id?: string;
    contact?: { user_id?: string; wa_id?: string; profile?: { name?: string } };
    interactive?: { button_reply?: { id?: string } };
    context?: { id?: string };
    text?: { body?: string };
    system?: {
      type: string;
      user_id?: string;
      new_user_id?: string;
      wa_id?: string;
      new_wa_id?: string;
    };
  } = JSON.parse(
    vault(key).open(
      event.encryptedPayload,
      "webhook:" + shopId + ":" + event._id,
    ),
  );
  const from = identifier(m.from),
    user = identifier(m.from_user_id) ?? identifier(m.contact?.user_id);
  const ids = [
    ...new Set(
      [user, from, identifier(m.contact?.wa_id)].filter(
        (v): v is string => !!v,
      ),
    ),
  ];
  if (!ids.length) return;
  const change =
    m.type === "system" &&
    m.system &&
    ["user_changed_number", "customer_changed_number"].includes(m.system.type);
  if (m.type === "system" && !change) return;
  const matches = await db.customers
    .find({ shopId, identities: { $in: ids } }, { session })
    .limit(2)
    .toArray();
  if (matches.length > 1) throw Error("Ambiguous sender");
  const prior = matches[0],
    at = event.occurredAt,
    now = new Date();
  if (change && (!prior || prior.lastInteractionAt > at)) return;
  const activeIds = change
    ? [
        identifier(m.system!.user_id),
        identifier(m.system!.new_user_id),
        identifier(m.system!.wa_id),
        identifier(m.system!.new_wa_id),
      ].filter((v): v is string => !!v)
    : ids;
  if (!activeIds.length) return;
  const phone =
    (change
      ? [identifier(m.system?.new_wa_id), identifier(m.system?.wa_id)]
      : [from, identifier(m.contact?.wa_id)]
    ).find((v) => v && /^[1-9]\d{6,14}$/.test(v)) ?? null;
  const qr = await db.qr.findOne(
    { shopId, connectionId: event.connectionId! },
    { session },
  );
  const text =
    m.type === "text" && typeof m.text?.body === "string"
      ? m.text.body.trim()
      : "";
  const qrMatch = !!qr && text === qr.message;
  const source = qrMatch ? "qr" : "whatsapp";
  const prompt = prior?.reply;
  const button =
    m.type === "interactive" &&
    prompt?.kind === "prompt" &&
    prompt.state === "sent" &&
    prior?.inboundConnection === event.connectionId &&
    m.context?.id === prompt.providerId &&
    prompt.providerId
      ? m.interactive?.button_reply?.id
      : undefined;
  const accepted = !!button && button === "yes." + prompt?.id;
  const declined = !!button && button === "no." + prompt?.id;
  const optIn =
    qrMatch ||
    accepted ||
    /^(subscribe|start offers|subscribe to (?:whatsapp )?offers)$/i.test(text);
  const stop =
    declined ||
    /^(stop|unsubscribe|stop all|stop offers|opt out|no thanks|no, thanks)[.!]?$/i.test(
      text,
    );
  const customer: Customer = prior ?? {
    _id: randomUUID(),
    shopId,
    phone,
    name: "",
    whatsappUserId: ids[0]!,
    identities: [],
    source,
    tags: [],
    marketingConsent: false,
    consentStatus: "unknown",
    consentAt: null,
    firstInteractionAt: at,
    lastInteractionAt: at,
    createdAt: now,
    updatedAt: now,
    interactions: 0,
  };
  if (change) {
    customer.identities = activeIds;
    customer.whatsappUserId = activeIds[0]!;
    customer.phone = phone;
  } else {
    customer.identities = [...new Set([...customer.identities, ...ids])];
    if (user) customer.whatsappUserId = user;
    if (phone) customer.phone = phone;
    if (
      typeof m.contact?.profile?.name === "string" &&
      (!customer.name || at >= customer.lastInteractionAt)
    )
      customer.name = m.contact.profile.name.trim().slice(0, 150);
  }
  if (at < customer.firstInteractionAt) {
    customer.firstInteractionAt = at;
    customer.source = source;
  }
  if (at > customer.lastInteractionAt) customer.lastInteractionAt = at;
  customer.updatedAt = now;
  customer.interactions++;
  if (!change && (!customer.lastInboundAt || at >= customer.lastInboundAt)) {
    customer.lastInboundAt = at;
    customer.inboundConnection = event.connectionId!;
  }
  if (
    !change &&
    !optIn &&
    !stop &&
    customer.consentStatus === "unknown" &&
    !customer.reply &&
    serviceOpen(at, now) &&
    m.type === "text" &&
    text
  ) {
    customer.reply = {
      id: randomUUID(),
      kind: "prompt",
      state: "pending",
      body:
        "Would you like to receive offers and updates from " +
        shop.name +
        " on WhatsApp? Reply STOP anytime to unsubscribe.",
      createdAt: now,
    };
  }
  if (optIn || stop) {
    const status = stop ? "opted_out" : "subscribed";
    if (
      !customer.consentAt ||
      at > customer.consentAt ||
      (stop && +at === +customer.consentAt)
    ) {
      customer.consentAt = at;
      customer.marketingConsent = !stop;
      const changed =
        customer.consentStatus !== status || customer.consentWaba !== wabaId;
      customer.consentStatus = status;
      customer.consentWaba = wabaId;
      if (stop) delete customer.reply;
      else if (changed && serviceOpen(at, now))
        customer.reply = {
          id: randomUUID(),
          kind: "confirmation",
          state: "pending",
          body:
            "Thank you for subscribing to " +
            shop.name +
            " offers and updates. Reply STOP anytime to unsubscribe.",
          createdAt: now,
        };
    }
    await db.consents.insertOne(
      {
        _id: event._id,
        shopId,
        customerId: customer._id,
        status,
        source: qrMatch ? "qr" : button ? "button" : "keyword",
        wabaId,
        recordedAt: now,
        at,
        wording: accepted ? "Yes, subscribe" : declined ? "No, thanks" : text,
        ...(button ? { prompt: prompt!.body } : {}),
        version: 2,
      },
      { session },
    );
  }
  await db.customers.replaceOne({ shopId, _id: customer._id }, customer, {
    session,
    upsert: true,
  });
}
