import { Router } from "express";
import { z } from "zod";
import type { Settings } from "@mb/config";
import type { Accounts } from "@mb/database";
import type { Auth } from "../auth/service.js";
import { HttpError } from "../../error.js";
import { crm } from "./service.js";
export const tag = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[^,\r\n]+$/);
export const query = z.strictObject({
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  consentStatus: z.enum(["subscribed", "unknown", "opted_out"]).optional(),
  source: z.enum(["qr", "whatsapp"]).optional(),
  tag: tag.optional(),
  format: z.enum(["csv", "xlsx"]).optional(),
});
const invalid = () =>
  new HttpError(400, "INVALID_REQUEST", "Invalid customer request");
export function customerRoutes(env: Settings, auth: Auth, db: Accounts) {
  const router = Router(),
    service = crm(db, env);
  router.get("/q/:code", async (req, res) => {
    if (!z.uuid().safeParse(req.params.code).success) throw invalid();
    res.redirect(302, await service.scan(req.params.code));
  });
  router.all("/shops/:id/:area{/:target}", async (req, res, next) => {
    const { id, area, target } = req.params;
    if (area !== "customers" && area !== "qr") return next();
    const { user } = await auth.authenticate(req.headers.authorization);
    if (!id || !z.uuid().safeParse(id).success) throw invalid();
    const get = req.method === "GET";
    if (
      !get &&
      (!env.CORS_ORIGINS.includes(req.get("Origin") ?? "") ||
        req.get("X-MarketBridge") !== "1" ||
        !req.is("application/json"))
    )
      throw new HttpError(403, "FORBIDDEN", "Request denied");
    const shop = await service.access(
      id,
      user._id,
      area === "qr" || req.method === "DELETE" || !!req.query.format,
      get && !target && area !== "qr" && !!req.query.format,
    );
    const ok = (data: unknown) =>
      res.json({ success: true, message: "Operation successful", data });
    if (area === "qr") {
      if (target || (!get && req.method !== "POST")) throw invalid();
      return ok(await service.qr(shop, user._id, !get));
    }
    if (get && !target) {
      const parsed = query.safeParse(req.query);
      if (!parsed.success) throw invalid();
      return ok(
        await service.list(id, user._id, parsed.data, parsed.data.format),
      );
    }
    if (!target || !z.uuid().safeParse(target).success) throw invalid();
    if (get) return ok(await service.history(id, target));
    if (req.method === "DELETE")
      return ok(await service.edit(id, user._id, target));
    const parsed = z
      .strictObject({ tags: z.array(tag).max(20) })
      .safeParse(req.body);
    if (req.method !== "PATCH" || !parsed.success) throw invalid();
    return ok(await service.edit(id, user._id, target, parsed.data.tags));
  });
  return router;
}
