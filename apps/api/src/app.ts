import { dashboardRoutes } from "./modules/dashboard/routes.js";
import { billingRoutes, razorpayHook } from "./modules/billing/routes.js";
import { campaignRoutes } from "./modules/campaigns/routes.js";
import { templateRoutes } from "./modules/templates/routes.js";
import { customerRoutes } from "./modules/customers/routes.js";
import { webhooks } from "./modules/whatsapp/webhooks.js";
import { whatsappRoutes } from "./modules/whatsapp/routes.js";
import { shopRoutes } from "./modules/shops/routes.js";
import express, { type ErrorRequestHandler } from "express";
import { randomUUID } from "node:crypto";
import helmet from "helmet";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import { logger, type Settings } from "@mb/config";
import { healthSchema, errorSchema } from "@mb/shared";

import { HttpError } from "./error.js";
import { routes } from "./modules/auth/routes.js";
import type { Auth } from "./modules/auth/service.js";
import type { Accounts } from "@mb/database";
export function createApp(
  env: Settings,
  ready: () => Promise<boolean>,
  services?: { auth: Auth; store: Accounts },
) {
  const app = express();
  const log = logger(env, "api");
  if (env.NODE_ENV === "production") app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    const requestId = randomUUID();
    const start = Date.now();
    res.setHeader("X-Request-Id", requestId);
    res.setHeader("Cache-Control", "no-store");
    res.on("finish", () =>
      log.info(
        {
          requestId,
          method: req.method,
          status: res.statusCode,
          durationMs: Date.now() - start,
        },
        "request",
      ),
    );
    next();
  });
  app.use(
    helmet(),
    cors({
      credentials: true,
      origin: env.CORS_ORIGINS,
      exposedHeaders: ["X-Request-Id"],
    }),
  );
  const api = express.Router();
  app.use("/api/v1", api);
  if (services)
    api.use("/webhooks/razorpay", razorpayHook(env, services.store));
  if (services) api.use("/webhooks/whatsapp", webhooks(env, services.store));
  api.get("/health/live", (_, res) => {
    res.json(
      healthSchema.parse({
        success: true,
        message: "API is live",
        data: { status: "live" },
      }),
    );
  });
  api.get("/health/ready", async (_, res) => {
    if (!(await ready().catch(() => false)))
      throw new HttpError(503, "NOT_READY", "Dependencies unavailable");
    res.json(
      healthSchema.parse({
        success: true,
        message: "Services ready",
        data: { status: "ready" },
      }),
    );
  });
  api.use(
    rateLimit({
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      limit: env.RATE_LIMIT_MAX_REQUESTS,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      handler: (_req, _res, next) =>
        next(new HttpError(429, "RATE_LIMITED", "Too many requests")),
    }),
  );
  if (services)
    api.use(
      "/campaigns",
      express.json({ limit: "512kb" }),
      campaignRoutes(env, services.auth, services.store),
    );
  if (services) api.use(dashboardRoutes(env, services.store, services.auth));
  api.use(express.json({ limit: "64kb" }));
  if (services)
    api.use("/billing", billingRoutes(env, services.auth, services.store));
  if (services)
    api.use("/shops", templateRoutes(env, services.auth, services.store));
  if (services) api.use(customerRoutes(env, services.auth, services.store));
  if (services)
    api.use("/shops", whatsappRoutes(env, services.auth, services.store));
  if (services)
    api.use("/shops", shopRoutes(env, services.auth, services.store));
  if (services) api.use("/auth", routes(env, services.auth, services.store));
  app.use(() => {
    throw new HttpError(404, "NOT_FOUND", "Route not found");
  });
  const handle: ErrorRequestHandler = (err, _, res, next) => {
    if (res.headersSent) return next(err);
    const error =
      err instanceof HttpError
        ? err
        : err?.status === 413
          ? new HttpError(413, "TOO_LARGE", "Payload too large")
          : err?.status === 400
            ? new HttpError(400, "INVALID_REQUEST", "Invalid request")
            : new HttpError(500, "INTERNAL_ERROR", "Internal server error");
    res.status(error.status).json(
      errorSchema.parse({
        success: false,
        error: {
          code: error.code,
          message: error.message,
          requestId: res.getHeader("X-Request-Id"),
        },
      }),
    );
  };
  app.use(handle);
  return app;
}
