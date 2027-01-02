import { Router } from "express";
import { z } from "zod";
import type { Accounts } from "@mb/database";
import type { Settings } from "@mb/config";
import type { Auth } from "../auth/service.js";
import { HttpError } from "../../error.js";
import { connections } from "./service.js";
const graphId = z.string().regex(/^\d{1,30}$/);
export const result = z.strictObject({
  state: z.string().regex(/^[\w-]{43}$/),
  code: z.string().min(1).max(4096),
  wabaId: graphId,
  phoneNumberId: graphId.optional(),
  coexistence: z.boolean(),
  pin: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});
export function whatsappRoutes(env: Settings, auth: Auth, db: Accounts) {
  const router = Router(),
    service = connections(env, db);
  router.all("/:id/whatsapp{/:action}", async (req, res) => {
    const actor = await auth.authenticate(req.headers.authorization);
    const { id, action } = req.params;
    if (!z.uuid().safeParse(id).success)
      throw new HttpError(404, "NOT_FOUND", "Shop unavailable");
    const ok = (data: unknown) =>
      res.json({ success: true, message: "Operation successful", data });
    if (req.method === "GET" && !action)
      return ok(await service.view(actor, id!));
    if (
      req.method !== "POST" ||
      !req.is("application/json") ||
      req.get("X-MarketBridge") !== "1" ||
      !env.CORS_ORIGINS.includes(req.get("Origin") ?? "")
    )
      throw new HttpError(403, "FORBIDDEN", "Request denied");
    if (action === "start") return ok(await service.start(actor, id!));
    if (action === "complete") {
      const parsed = result.safeParse(req.body);
      if (
        !parsed.success ||
        (!parsed.data.coexistence &&
          (!parsed.data.phoneNumberId ||
            (env.WHATSAPP_PROVIDER_MODE === "live" && !parsed.data.pin)))
      )
        throw new HttpError(
          400,
          "INVALID_REQUEST",
          "Incomplete signup response",
        );
      return ok(
        await service.complete(actor, id!, parsed.data.state, parsed.data),
      );
    }
    if (action === "health" || action === "disconnect")
      return ok(
        await service.manage(actor, id!, action, req.body?.localOnly === true),
      );
    throw new HttpError(404, "NOT_FOUND", "Unknown operation");
  });
  return router;
}
