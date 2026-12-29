import type { Accounts } from "@mb/database";
import type { Settings } from "@mb/config";
import {
  credentials,
  messagePolicy,
  MockWhatsAppProvider,
  MetaWhatsAppProvider,
  type WhatsAppProvider,
} from "@mb/whatsapp";

export async function deliverReplies(db: Accounts, env: Settings) {
  const pending = await db.customers
    .find(
      { "reply.state": "pending" },
      { projection: { _id: 1, shopId: 1, reply: 1 } },
    )
    .sort({ "reply.createdAt": 1 })
    .limit(20)
    .toArray();
  for (const row of pending) {
    const { shopId, _id } = row,
      reply = row.reply!;
    const match = { shopId, _id, "reply.id": reply.id };
    const claimed = await db.transaction(async (session) => {
      const c = await db.customers.findOne(
        { ...match, "reply.state": "pending" },
        { session },
      );
      if (!c) return;
      const now = new Date();
      const a = await db.whatsapp.findOne(
        { shopId, _id: c.inboundConnection! },
        { session },
      );
      const allowed =
        a &&
        messagePolicy(c, a, env, undefined, now).allowed &&
        (a.mode === "mock" ||
          (env.NODE_ENV === "development" &&
            env.WA_LIVE_CONSENT_REPLIES === "true")) &&
        (await db.shops.findOne(
          { _id: shopId, status: "active" },
          { session },
        ));
      if (
        !allowed ||
        !a ||
        (reply.kind === "prompt"
          ? c.consentStatus !== "unknown"
          : !c.marketingConsent)
      ) {
        await db.customers.updateOne(
          match,
          { $set: { "reply.state": "skipped" } },
          { session },
        );
        return;
      }
      const bucket = { shopId, _id: shopId + ":" + Math.floor(+now / 60000) };
      const count = await db.rates.findOne(bucket, { session });
      if (count && count.count >= env.WA_CONSENT_PER_MINUTE) return;
      await db.rates.updateOne(
        bucket,
        {
          $inc: { count: 1 },
          $setOnInsert: { expiresAt: new Date(+now + 120000) },
        },
        { session, upsert: true },
      );
      await db.customers.updateOne(
        match,
        {
          $set: {
            "reply.state": "sending",
            "reply.currency": env.WA_COST_CURRENCY,
            "reply.unitCost": env.WA_SERVICE_UNIT_COST,
          },
        },
        { session },
      );
      return { a, c };
    });
    if (!claimed) continue;
    const { a, c } = claimed;
    const provider: WhatsAppProvider =
      a.mode === "mock"
        ? new MockWhatsAppProvider()
        : new MetaWhatsAppProvider(env);
    // Never automatically repeat a prompt after an ambiguous provider timeout.
    let providerId: string | undefined;
    try {
      const auth = credentials(a, env.DATA_ENCRYPTION_KEY);
      const to = c.phone ?? c.whatsappUserId;
      if (
        (await db.customers.findOne({ ...match, "reply.state": "sending" })) &&
        messagePolicy(c, a, env).allowed
      )
        providerId =
          reply.kind === "prompt"
            ? await provider.sendInteractive(auth, to, {
                body: reply.body,
                buttons: [
                  { id: "yes." + reply.id, title: "Yes, subscribe" },
                  { id: "no." + reply.id, title: "No, thanks" },
                ],
              })
            : await provider.sendText(auth, to, reply.body);
    } catch {
      providerId = undefined;
    }
    await db.customers.updateOne(match, {
      $set: providerId
        ? { "reply.state": "sent", "reply.providerId": providerId }
        : { "reply.state": "failed" },
    });
  }
}
