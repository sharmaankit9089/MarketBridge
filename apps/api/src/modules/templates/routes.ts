import { Router } from "express";
import { z } from "zod";
import { templateDraft } from "@mb/shared";
import type { Accounts } from "@mb/database";
import type { Settings } from "@mb/config";
import type { Auth } from "../auth/service.js";
import { HttpError } from "../../error.js";
import { templates } from "./service.js";
export function templateRoutes(env: Settings, auth: Auth, db: Accounts) {
  const router = Router();
  router.all("/:id/templates{/:action}", async (req, res) => {
    const { user } = await auth.authenticate(req.headers.authorization);
    const { id, action } = req.params;
    if (!id || !z.uuid().safeParse(id).success)
      throw new HttpError(404, "NOT_FOUND", "Shop unavailable");
    const service = await templates(db, env, id, user._id);
    const ok = (data: unknown) =>
      res.json({ success: true, message: "Operation successful", data });
    if (!action && req.method === "GET") return ok(await service.list());
    if (
      req.method !== "POST" ||
      !req.is("application/json") ||
      req.get("X-MarketBridge") !== "1" ||
      !env.CORS_ORIGINS.includes(req.get("Origin") ?? "")
    )
      throw new HttpError(403, "FORBIDDEN", "Request denied");
    if (action === "sync") return ok(await service.sync());
    if (action === "draft") {
      const parsed = templateDraft.safeParse(req.body);
      if (parsed.success) return ok(await service.draft(parsed.data));
    }
    const parsed = z.strictObject({ id: z.uuid() }).safeParse(req.body);
    if (parsed.success && (action === "select" || action === "submit"))
      return ok(await service[action](parsed.data.id));
    throw new HttpError(400, "INVALID_REQUEST", "Invalid template input");
  });
  return router;
}
