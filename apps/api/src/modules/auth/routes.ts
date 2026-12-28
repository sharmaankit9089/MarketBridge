import { Router, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { parseCookie } from "cookie";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Settings } from "@mb/config";
import { digest, type Accounts } from "@mb/database";
import { HttpError } from "../../error.js";
import { profile, type Auth } from "./service.js";
const email = z.email().max(254).toLowerCase();
const password = z
  .string()
  .min(12)
  .refine((p) => Buffer.byteLength(p) <= 72);
const token = z.string().regex(/^[-_A-Za-z0-9]{43}$/);
function input<T>(schema: z.ZodType<T>, body: unknown) {
  const result = schema.safeParse(body);
  if (!result.success)
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "Check your details. Passwords require 12 characters and at most 72 bytes.",
    );
  return result.data;
}
function ok(
  res: Response,
  data: unknown = {},
  message = "Operation successful",
) {
  res.json({ success: true, message, data });
}
const generic = (res: Response) =>
  ok(res.status(202), {}, "If eligible, you will receive an email shortly.");
const cookie = "mb_refresh";
export function routes(env: Settings, auth: Auth, db: Accounts) {
  const router = Router();
  const options = {
    httpOnly: true,
    secure: env.NODE_ENV === "production" || env.APP_URL.startsWith("https:"),
    sameSite: "strict" as const,
    path: "/api/v1/auth",
  };
  function grant(res: Response, result: Awaited<ReturnType<Auth["login"]>>) {
    res.cookie(cookie, result.refresh, {
      ...options,
      expires: result.expiresAt,
    });
    ok(res, result.data);
  }
  router.post("/brevo/events", async (req, res) => {
    const key = env.BREVO_WEBHOOK_AUTH_SECRET;
    if (
      env.EMAIL_PROVIDER_MODE !== "live" ||
      !key ||
      !timingSafeEqual(
        Buffer.from(digest(req.headers.authorization ?? "")),
        Buffer.from(digest("Bearer " + key)),
      )
    )
      throw new HttpError(403, "FORBIDDEN", "Access denied");
    const event = input(
      z.object({ event: z.string(), "message-id": z.string().min(1) }),
      req.body,
    );
    const status =
      event.event === "delivered"
        ? "delivered"
        : [
              "hard_bounce",
              "hardBounce",
              "hard_bounced",
              "blocked",
              "invalid",
              "error",
            ].includes(event.event)
          ? "bounced"
          : null;
    const id = event["message-id"].replace(/^<|>$/g, "");
    if (status)
      await db.mail.updateOne(
        { messageId: { $in: [id, "<" + id + ">"] }, status: "accepted" },
        { $set: { status, updatedAt: new Date() } },
      );
    res.sendStatus(204);
  });
  router.use((req, _res, next) => {
    if (
      req.method !== "GET" &&
      (!env.CORS_ORIGINS.includes(req.headers.origin ?? "") ||
        req.get("X-MarketBridge") !== "1" ||
        !req.is("application/json"))
    )
      throw new HttpError(403, "CSRF", "Request origin rejected");
    next();
  });
  const limit = (max: number, byEmail = false) =>
    rateLimit({
      windowMs: 900000,
      limit: max,
      ...(byEmail
        ? {
            keyGenerator: (req) =>
              digest(
                typeof req.body?.email === "string"
                  ? req.body.email.toLowerCase()
                  : "invalid",
              ),
          }
        : {}),
      legacyHeaders: false,
      standardHeaders: "draft-8",
      handler: (_req, _res, next) =>
        next(new HttpError(429, "RATE_LIMITED", "Try again later")),
    });
  router.use(
    [
      "/register",
      "/login",
      "/forgot-password",
      "/resend-verification",
      "/verify-email",
      "/change-password",
      "/reset-password",
    ],
    limit(40),
  );
  router.use(
    ["/register", "/forgot-password", "/resend-verification"],
    limit(6, true),
  );
  router.post("/register", async (req, res) => {
    const data = input(
      z.strictObject({
        name: z.string().trim().min(1).max(80),
        email,
        password,
      }),
      req.body,
    );
    await auth.register(data.name, data.email, data.password);
    generic(res);
  });
  for (const [path, kind] of [
    ["/forgot-password", "reset"],
    ["/resend-verification", "verify"],
  ] as const) {
    router.post(path, async (req, res) => {
      await auth.requestLink(
        input(z.strictObject({ email }), req.body).email,
        kind,
      );
      generic(res);
    });
  }
  router.post("/verify-email", async (req, res) => {
    await auth.verify(input(z.strictObject({ token }), req.body).token);
    ok(res);
  });
  router.post("/reset-password", async (req, res) => {
    const data = input(
      z.strictObject({ token, newPassword: password }),
      req.body,
    );
    await auth.replacePassword(data.newPassword, { token: data.token });
    res.clearCookie(cookie, options);
    ok(res);
  });
  router.post("/login", limit(10, true), async (req, res) => {
    const data = input(z.strictObject({ email, password }), req.body);
    grant(res, await auth.login(data.email, data.password));
  });
  router.post("/refresh", limit(60), async (req, res) => {
    grant(
      res,
      await auth.rotate(parseCookie(req.headers.cookie ?? "")[cookie] ?? ""),
    );
  });
  router.get("/me", async (req, res) =>
    ok(res, profile((await auth.authenticate(req.headers.authorization)).user)),
  );
  router.get("/sessions", async (req, res) => {
    const { user, id } = await auth.authenticate(req.headers.authorization);
    ok(
      res,
      user.sessions
        .filter((s) => s.expiresAt > new Date())
        .map((s) => ({
          id: s.id,
          current: s.id === id,
          createdAt: s.createdAt,
          expiresAt: s.expiresAt,
        })),
    );
  });
  router.post("/logout", async (req, res) => {
    const { user, id } = await auth.authenticate(req.headers.authorization);
    await auth.revoke(user._id, id);
    res.clearCookie(cookie, options);
    ok(res);
  });
  router.post("/sessions/:id/revoke", async (req, res) => {
    const { user } = await auth.authenticate(req.headers.authorization);
    await auth.revoke(user._id, input(z.uuid(), req.params.id));
    ok(res);
  });
  router.post("/change-password", async (req, res) => {
    const { user } = await auth.authenticate(req.headers.authorization);
    const data = input(
      z.strictObject({ currentPassword: password, newPassword: password }),
      req.body,
    );
    await auth.replacePassword(data.newPassword, {
      user,
      currentPassword: data.currentPassword,
    });
    res.clearCookie(cookie, options);
    ok(res);
  });
  router.post("/accounts/:id/status", async (req, res) => {
    const { user } = await auth.authenticate(req.headers.authorization);
    const { status } = input(
      z.strictObject({ status: z.enum(["suspended", "active"]) }),
      req.body,
    );
    await auth.setStatus(user, input(z.uuid(), req.params.id), status);
    ok(res);
  });
  return router;
}
