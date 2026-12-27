import { z } from "zod";
import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import pino from "pino";

const mode = z.enum(["mock", "live"]).default("mock");
const guard = z.literal("false").default("false");
const positive = z.coerce.number().int().positive();
const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  API_PORT: positive.max(65535).default(5000),
  MONGODB_URI: z
    .url({ protocol: /^mongodb(\+srv)?$/ })
    .default(
      "mongodb://127.0.0.1:27017/marketbridge?replicaSet=rs0&directConnection=true",
    ),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }).default("redis://127.0.0.1:6379"),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:5173")
    .transform((v) => v.split(",").map((x) => x.trim()))
    .pipe(
      z.array(
        z.url({ protocol: /^https?$/ }).refine((x) => new URL(x).origin === x),
      ),
    ),
  LOG_LEVEL: z
    .enum(["debug", "info", "warn", "error", "silent"])
    .default("info"),
  RATE_LIMIT_WINDOW_MS: positive.max(2147483647).default(900000),
  RATE_LIMIT_MAX_REQUESTS: positive.default(100),
  WORKER_CONCURRENCY: positive.max(100).default(5),
  WHATSAPP_PROVIDER_MODE: mode,
  EMAIL_PROVIDER_MODE: mode,
  PAYMENT_PROVIDER_MODE: mode,
  ALLOW_LIVE_CAMPAIGNS: guard,
  ALLOW_LIVE_PAYMENTS: guard,
});
export function parseEnv(input: NodeJS.ProcessEnv) {
  const result = schema.safeParse(input);
  if (!result.success)
    throw new Error(
      "Invalid configuration keys: " +
        result.error.issues.map((e) => e.path.join(".")).join(", "),
    );
  const env = result.data;
  if (
    env.NODE_ENV === "production" ||
    [
      env.WHATSAPP_PROVIDER_MODE,
      env.EMAIL_PROVIDER_MODE,
      env.PAYMENT_PROVIDER_MODE,
    ].includes("live")
  )
    throw new Error(
      "Production and live providers disabled until adapters are configured",
    );
  return env;
}
export type Settings = ReturnType<typeof parseEnv>;
export function loadEnv() {
  config({
    path: fileURLToPath(new URL("../../../.env", import.meta.url)),
    quiet: true,
  });
  return parseEnv(process.env);
}
export function logger(env: Settings, service: string) {
  return pino({
    level: env.LOG_LEVEL,
    base: { service },
    redact: [
      "password",
      "token",
      "authorization",
      "*.password",
      "*.token",
      "*.authorization",
    ],
  });
}
export function onShutdown(close: () => Promise<void>) {
  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    const timer = setTimeout(() => process.exit(1), 30000);
    timer.unref();
    try {
      await close();
    } catch {
      process.exitCode = 1;
    }
  }
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
