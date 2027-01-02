import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { Settings } from "@mb/config";
import type { Accounts } from "@mb/database";
import { business, permissions, shopStatus } from "@mb/shared";
import type { Auth } from "../auth/service.js";
import { HttpError } from "../../error.js";
import { shopService } from "./service.js";
const page = z.coerce.number().int().min(1).max(100000).default(1);
export const query = z.strictObject({
  page,
  q: z.string().trim().max(100).optional(),
  status: shopStatus.optional(),
  onboarding: z
    .enum(["approval", "subscription", "whatsapp", "qr", "ready"])
    .optional(),
});
const invite = z.strictObject({
  email: z.email().max(254).toLowerCase(),
  permissions,
});
function parse<T>(schema: z.ZodType<T>, data: unknown) {
  const result = schema.safeParse(data);
  if (!result.success)
    throw new HttpError(
      400,
      "INVALID_INPUT",
      "Check the submitted fields: " +
        result.error.issues
          .map((i) => i.path.join(".") || "request")
          .join(", "),
    );
  return result.data;
}
export function shopRoutes(env: Settings, auth: Auth, store: Accounts) {
  const router = Router(),
    service = shopService(store, env);
  router.use((req, _res, next) => {
    if (
      req.method !== "GET" &&
      (!env.CORS_ORIGINS.includes(req.get("Origin") ?? "") ||
        req.get("X-MarketBridge") !== "1" ||
        !req.is("application/json"))
    )
      throw new HttpError(403, "FORBIDDEN", "Request denied");
    next();
  });
  const user = (req: Request) =>
    auth.authenticate(req.headers.authorization).then((a) => a.user);
  const id = (req: Request, key = "id") => parse(z.uuid(), req.params[key]);
  async function send(res: Response, result: Promise<unknown>, code = 200) {
    try {
      res.status(code).json({
        success: true,
        message: "Operation successful",
        data: (await result) ?? {},
      });
    } catch (e) {
      if (e instanceof Error && "code" in e && e.code === 11000)
        throw new HttpError(
          409,
          "ALREADY_EXISTS",
          "Shop, identifier or staff membership already exists",
        );
      throw e;
    }
  }
  router.get("/", async (req, res) =>
    send(res, service.directory(await user(req), parse(query, req.query))),
  );
  router.post("/", async (req, res) =>
    send(res, service.create(await user(req), parse(business, req.body)), 201),
  );
  router.get("/platform/:kind", async (req, res) =>
    send(
      res,
      service.platform(
        await user(req),
        parse(page, req.query.page),
        parse(z.enum(["support", "audit"]), req.params.kind),
      ),
    ),
  );
  router.post("/invitations/:invite/accept", async (req, res) =>
    send(res, service.accept(await user(req), id(req, "invite"))),
  );
  router.get("/:id", async (req, res) =>
    send(res, service.detail(await user(req), id(req))),
  );
  router.put("/:id", async (req, res) =>
    send(
      res,
      service.update(await user(req), id(req), parse(business, req.body)),
    ),
  );
  router.post("/:id/staff", async (req, res) => {
    const data = parse(invite, req.body);
    await send(
      res,
      service.invite(await user(req), id(req), data.email, data.permissions),
      201,
    );
  });
  router.patch("/:id/staff/:member", async (req, res) =>
    send(
      res,
      service.staff(
        await user(req),
        id(req),
        id(req, "member"),
        parse(z.strictObject({ permissions }), req.body).permissions,
      ),
    ),
  );
  router.delete("/:id/staff/:member", async (req, res) =>
    send(res, service.staff(await user(req), id(req), id(req, "member"))),
  );
  router.post("/:id/support", async (req, res) =>
    send(
      res,
      service.ticket(
        await user(req),
        id(req),
        parse(
          z.strictObject({
            subject: z.string().trim().min(3).max(100),
            body: z.string().trim().min(3).max(2000),
          }),
          req.body,
        ),
      ),
      201,
    ),
  );
  router.post("/:id/support/:ticket/resolve", async (req, res) =>
    send(
      res,
      service.resolve(
        await user(req),
        id(req),
        id(req, "ticket"),
        parse(
          z.strictObject({ reply: z.string().trim().min(1).max(2000) }),
          req.body,
        ).reply,
      ),
    ),
  );
  router.post("/:id/status", async (req, res) =>
    send(
      res,
      service.transition(
        await user(req),
        id(req),
        parse(
          z.strictObject({
            action: z.enum(["approve", "suspend", "reactivate"]),
          }),
          req.body,
        ).action,
      ),
    ),
  );
  return router;
}
