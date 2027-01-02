import { Router, raw } from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  deliveryStates,
  digest,
  type Accounts,
  type WhatsAppEvent,
} from "@mb/database";
import type { Settings } from "@mb/config";
import { vault } from "./crypto.js";

const id = z.string().min(1).max(200);
const stamp = z.string().regex(/^\d{1,11}$/);
const optionalId = z.string().max(200).nullish();
const message = z.looseObject({
  id,
  timestamp: stamp,
  type: id,
  from: optionalId,
  from_user_id: optionalId,
});
const status = z.looseObject({ id, timestamp: stamp, status: id });
const value = z.looseObject({
  contacts: z
    .array(
      z.looseObject({
        wa_id: optionalId,
        user_id: optionalId,
        profile: z.looseObject({ name: z.string().optional() }).optional(),
      }),
    )
    .optional(),
  metadata: z.object({ phone_number_id: id }).optional(),
  messages: z.array(message).optional(),
  statuses: z.array(status).optional(),
  event: z.string().optional(),
  waba_info: z
    .looseObject({ waba_id: id.optional(), partner_app_id: id.optional() })
    .optional(),
});
export const envelope = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z
    .array(
      z.object({
        id,
        time: z.number().optional(),
        changes: z.array(z.object({ field: id, value })).min(1),
      }),
    )
    .min(1),
});
type Payload = z.infer<typeof envelope>;
function normalize(payload: Payload, appId?: string) {
  const items: {
    waba: string;
    phone?: string;
    kind: WhatsAppEvent["kind"];
    key: string;
    payload: unknown;
    at: Date;
    messageKey?: string;
    delivery?: WhatsAppEvent["delivery"];
  }[] = [];
  for (const entry of payload.entry)
    for (const { field, value } of entry.changes) {
      const scope = { waba: entry.id, phone: value.metadata?.phone_number_id };
      if (value.waba_info?.waba_id && value.waba_info.waba_id !== entry.id)
        throw new Error("Mismatched account");
      if (
        field === "messages" &&
        (value.messages?.length || value.statuses?.length)
      ) {
        if (!scope.phone) throw new Error("Missing phone ID");
        for (const m of value.messages ?? [])
          items.push({
            ...scope,
            kind: "message",
            key: m.id,
            payload: {
              ...m,
              contact:
                !m.from &&
                !m.from_user_id &&
                value.messages?.length === 1 &&
                value.contacts?.length === 1
                  ? value.contacts[0]
                  : value.contacts?.find(
                      (c) =>
                        (m.from_user_id && c.user_id === m.from_user_id) ||
                        (m.from &&
                          c.wa_id === m.from &&
                          (!m.from_user_id || !c.user_id)),
                    ),
            },
            at: new Date(Number(m.timestamp) * 1000),
          });
        for (const s of value.statuses ?? []) {
          const delivery = deliveryStates.find((x) => x === s.status);
          items.push({
            ...scope,
            kind: delivery ? "status" : "unsupported",
            key: s.id + "|" + s.status,
            payload: s,
            at: new Date(Number(s.timestamp) * 1000),
            messageKey: digest(s.id),
            ...(delivery ? { delivery } : {}),
          });
        }
      } else {
        const revoked =
          field === "account_update" &&
          ((value.event === "PARTNER_APP_UNINSTALLED" &&
            !!appId &&
            value.waba_info?.partner_app_id === appId) ||
            ["PARTNER_REMOVED", "ACCOUNT_DELETED", "ACCOUNT_DISABLED"].includes(
              value.event ?? "",
            ));
        const sync = [
          "smb_app_state_sync",
          "history",
          "smb_message_echoes",
        ].includes(field);
        items.push({
          ...scope,
          kind: revoked ? "revoked" : sync ? "sync" : "unsupported",
          key: digest(JSON.stringify([field, entry.time, value])),
          payload: value,
          at: new Date(),
        });
      }
    }
  if (items.length > 1000) throw new Error("Too many events");
  return items;
}
export function webhooks(env: Settings, store: Accounts) {
  const router = Router();
  const box = vault(env.DATA_ENCRYPTION_KEY);
  router.get("/", (req, res) => {
    const mode = req.query["hub.mode"],
      token = req.query["hub.verify_token"],
      challenge = req.query["hub.challenge"];
    if (
      mode !== "subscribe" ||
      typeof token !== "string" ||
      !timingSafeEqual(
        Buffer.from(digest(token)),
        Buffer.from(digest(env.META_WEBHOOK_VERIFY_TOKEN)),
      ) ||
      typeof challenge !== "string" ||
      !challenge
    )
      return res.sendStatus(403);
    res.type("text/plain").send(challenge);
  });
  router.post(
    "/",
    raw({ type: "application/json", limit: "3mb", inflate: false }),
    async (req, res) => {
      const signature = req.get("x-hub-signature-256") ?? "";
      if (
        !Buffer.isBuffer(req.body) ||
        !/^sha256=[a-fA-F0-9]{64}$/.test(signature) ||
        !timingSafeEqual(
          Buffer.from(signature.slice(7), "hex"),
          createHmac("sha256", env.META_APP_SECRET).update(req.body).digest(),
        )
      )
        return res.sendStatus(401);
      let items;
      try {
        items = normalize(
          envelope.parse(JSON.parse(req.body.toString("utf8"))),
          env.META_APP_ID,
        );
      } catch {
        return res.sendStatus(400);
      }
      const events = new Map<string, WhatsAppEvent>();
      const accounts = await store.whatsapp
        .find(
          {
            mode: env.WHATSAPP_PROVIDER_MODE,
            wabaId: { $in: [...new Set(items.map((i) => i.waba))] },
          },
          {
            projection: {
              shopId: 1,
              _id: 1,
              revision: 1,
              wabaId: 1,
              phoneNumberId: 1,
            },
          },
        )
        .toArray();
      const routing = new Map(accounts.map((a) => [a.wabaId, a]));
      for (const item of items) {
        const route = JSON.stringify([item.waba, item.phone]);
        const candidate = routing.get(item.waba);
        const account =
          item.phone && item.phone !== candidate?.phoneNumberId
            ? undefined
            : candidate;
        const key = digest(
          JSON.stringify([
            env.WHATSAPP_PROVIDER_MODE,
            route,
            item.kind,
            item.key,
          ]),
        );
        if (events.has(key)) continue;
        const shopId = account?.shopId ?? null;
        const state = !account
          ? "unknown"
          : item.kind === "unsupported"
            ? "unsupported"
            : "pending";
        events.set(key, {
          _id: key,
          shopId,
          connectionId: account?._id ?? null,
          revision: account?.revision ?? null,
          receivedAt: new Date(),
          occurredAt: item.at,
          kind: item.kind,
          state,
          ...(item.delivery
            ? { delivery: item.delivery, messageKey: item.messageKey }
            : {}),
          ...(state === "pending"
            ? {
                encryptedPayload: box.seal(
                  JSON.stringify(item.payload),
                  "webhook:" + shopId + ":" + key,
                ),
              }
            : {}),
        });
      }
      // Acknowledge only after a majority write. A repeat after a lost response is harmless.
      try {
        await store.events.bulkWrite(
          [...events.values()].map((event) => ({
            updateOne: {
              filter: { _id: event._id },
              update: { $setOnInsert: event },
              upsert: true,
            },
          })),
          { ordered: false, writeConcern: { w: "majority" } },
        );
      } catch {
        return res.sendStatus(503);
      }
      res.sendStatus(200);
    },
  );
  return router;
}
