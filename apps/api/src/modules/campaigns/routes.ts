import { Router } from "express";
import { z } from "zod";
import type { Accounts } from "@mb/database";
import type { Settings } from "@mb/config";
import type { Auth } from "../auth/service.js";
import { HttpError } from "../../error.js";
import { campaignService } from "./service.js";
export const fields = z.strictObject({
  name: z.string().trim().min(1).max(100),
  templateId: z.uuid(),
  values: z.array(z.string().trim().min(1).max(150)).max(10),
  mediaId: z
    .string()
    .regex(/^\d{1,40}$/)
    .optional(),
  audience: z.strictObject({
    tag: z.string().trim().min(1).max(40).optional(),
    ids: z.array(z.uuid()).min(1).max(10000).optional(),
    consentStatus: z.literal("subscribed"),
  }),
  confirmLive: z.literal(true).optional(),
  draft: z.boolean().optional(),
  scheduleAt: z.iso.datetime().optional(),
});
const bad = () =>
  new HttpError(
    400,
    "INVALID_REQUEST",
    "Check campaign fields and idempotency key",
  );
export function campaignRoutes(env: Settings, auth: Auth, db: Accounts) {
  const r = Router();
  r.all("/{:id}{/:action}", async (req, res) => {
    const { user } = await auth.authenticate(req.headers.authorization);
    const shop = req.query.shopId;
    if (typeof shop !== "string" || !z.uuid().safeParse(shop).success)
      throw bad();
    const s = await campaignService(db, env, shop, user._id);
    const { id, action } = req.params;
    const ok = (data: unknown, status = 200) =>
      res
        .status(status)
        .json({ success: true, message: "Campaign request processed", data });
    if (req.method === "GET" && id === "config" && !action)
      return ok({
        live: env.WHATSAPP_PROVIDER_MODE === "live",
        enabled:
          env.WHATSAPP_PROVIDER_MODE === "mock" ||
          env.ALLOW_LIVE_CAMPAIGNS === "true",
      });
    if (id && id !== "estimate" && !z.uuid().safeParse(id).success) throw bad();
    if (req.method === "GET") {
      const page = z.coerce
        .number()
        .int()
        .min(1)
        .max(10000)
        .safeParse(req.query.page ?? 1);
      if (!page.success) throw bad();
      if (!id) return ok(await s.list(page.data));
      const c = await s.get(id);
      if (!action) return ok(c);
      if (action === "analytics") return ok(await s.analytics(c));
      if (action === "recipients") return ok(await s.recipients(id, page.data));
      throw bad();
    }
    if (
      req.method !== "POST" ||
      !env.CORS_ORIGINS.includes(req.get("Origin") ?? "") ||
      req.get("X-MarketBridge") !== "1" ||
      !req.is("application/json")
    )
      throw new HttpError(403, "FORBIDDEN", "Request denied");
    if (id && action === "cancel") return ok(await s.cancel(id));
    const key = req.get("Idempotency-Key");
    if (!id || id === "estimate") {
      const parsed = fields.safeParse(req.body);
      if (!parsed.success || action) throw bad();
      const { draft, scheduleAt, confirmLive, ...input } = parsed.data;
      if (id) return ok(await s.estimate(input, scheduleAt));
      if (!key || key.length > 128 || (draft && scheduleAt)) throw bad();
      if (!draft && (env.WHATSAPP_PROVIDER_MODE === "live") !== !!confirmLive)
        throw bad();
      const c = await s.save(input, key, scheduleAt, draft);
      return ok({ campaignId: c._id, status: c.status }, draft ? 201 : 202);
    }
    if (
      !key ||
      key.length > 128 ||
      !(action === "schedule" || action === "launch")
    )
      throw bad();
    const parsed = (
      action === "schedule"
        ? z.strictObject({
            confirmLive: z.literal(true).optional(),
            scheduleAt: z.iso.datetime(),
          })
        : z.strictObject({
            confirmLive: z.literal(true).optional(),
            scheduleAt: z.never().optional(),
          })
    ).safeParse(req.body);
    if (
      !parsed.success ||
      (env.WHATSAPP_PROVIDER_MODE === "live") !== !!parsed.data.confirmLive
    )
      throw bad();
    const c = await s.get(id);
    const { name, templateId, audience, values, mediaId } = c;
    const result = await s.save(
      { name, templateId, audience, values, mediaId },
      key,
      parsed.data.scheduleAt,
      false,
      c,
    );
    return ok({ campaignId: id, status: result.status }, 202);
  });
  return r;
}
