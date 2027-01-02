import { Router } from "express";
import { z } from "zod";
import type { Settings } from "@mb/config";
import type { Accounts } from "@mb/database";
import type { Auth } from "../auth/service.js";
import { HttpError } from "../../error.js";
import { dashboard } from "./service.js";
export function dashboardRoutes(env: Settings, db: Accounts, auth: Auth) {
  const routes = Router(),
    service = dashboard(db, env);
  const ok = (data: unknown) => ({
    success: true,
    message: "Dashboard loaded",
    data,
  });
  routes.get("/pricing", async (_, res) => {
    res.json(ok(await service.pricing()));
  });
  routes.get("/dashboard", async (req, res) => {
    const { user } = await auth.authenticate(req.headers.authorization);
    const query = z
      .strictObject({
        shopId: z.uuid().optional(),
        page: z.coerce.number().int().positive().max(100000).default(1),
        tab: z
          .enum(["overview", "campaigns", "subscriptions", "integrations"])
          .default("overview"),
      })
      .safeParse(req.query);
    if (!query.success)
      throw new HttpError(400, "INVALID_INPUT", "Invalid dashboard query");
    const { shopId, page, tab } = query.data;
    res.json(
      ok(
        shopId
          ? await service.overview(user, shopId)
          : await service.platform(user, tab, page),
      ),
    );
  });
  return routes;
}
