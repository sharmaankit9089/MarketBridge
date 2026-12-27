import express, { type ErrorRequestHandler } from "express";
import { randomUUID } from "node:crypto";
import helmet from "helmet";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import { logger, type Settings } from "@mb/config";
import { healthSchema, errorSchema } from "@mb/shared";

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
export function createApp(env: Settings, ready: () => Promise<boolean>) {
  const app = express();
  const log = logger(env, "api");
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
    cors({ origin: env.CORS_ORIGINS, exposedHeaders: ["X-Request-Id"] }),
  );
  const api = express.Router();
  app.use("/api/v1", api);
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
  api.use(express.json({ limit: "64kb" }));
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
    res
      .status(error.status)
      .json(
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
