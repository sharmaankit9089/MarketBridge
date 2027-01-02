import { createHmac, randomBytes } from "node:crypto";
export { vault } from "./vault.js";
const localKey = () => randomBytes(32).toString("hex");

import { z } from "zod";
import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import pino from "pino";

const mode = z.enum(["mock", "live"]).default("mock");
const guard = z.enum(["false", "true"]).default("false");
const positive = z.coerce.number().int().positive();
const optional = z.string().optional();
const secret = z.preprocess(
  (v) => v || undefined,
  z.string().min(32).default(localKey),
);
const cost = z.preprocess(
  (v) => (v === "" || v === undefined ? null : v),
  z.coerce.number().finite().min(0).nullable(),
);
const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  API_URL: z
    .url({ protocol: /^https?$/ })
    .refine((v) => new URL(v).origin === v)
    .default("http://localhost:5000"),
  APP_URL: z
    .url({ protocol: /^https?$/ })
    .refine((v) => new URL(v).origin === v)
    .default("http://localhost:5173"),
  JWT_ACCESS_SECRET: secret,
  JWT_REFRESH_SECRET: secret,
  JWT_ACCESS_EXPIRY: z
    .string()
    .regex(/^([1-9]|[12]\d|30)m$/)
    .default("15m"),
  JWT_REFRESH_EXPIRY: z
    .string()
    .regex(/^([1-9]|[12]\d|30)d$/)
    .default("7d"),
  JWT_ISSUER: z.string().min(1).default("marketbridge"),
  JWT_AUDIENCE: z.string().min(1).default("marketbridge-web"),
  PASSWORD_RESET_EXPIRY_MINUTES: positive.max(60).default(15),
  EMAIL_VERIFICATION_EXPIRY_MINUTES: positive.max(2880).default(1440),
  SUPER_ADMIN_EMAIL: z.email().toLowerCase().or(z.literal("")).optional(),
  SUPER_ADMIN_PASSWORD: optional,
  BREVO_API_KEY: optional,
  BREVO_API_BASE_URL: z
    .literal("https://api.brevo.com/v3")
    .default("https://api.brevo.com/v3"),
  BREVO_SENDER_EMAIL: z.email().or(z.literal("")).optional(),
  BREVO_SENDER_NAME: z.string().min(1).default("MarketBridge"),
  BREVO_REPLY_TO_EMAIL: z.email().or(z.literal("")).optional(),
  BREVO_WEBHOOK_AUTH_SECRET: optional,
  BREVO_EMAIL_DAILY_LIMIT: positive.default(300),
  SHOP_APPROVAL_REQUIRED: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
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
  WA_CONSENT_PER_MINUTE: positive.max(600).default(30),
  WA_COST_CURRENCY: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .default("INR"),
  WA_SERVICE_UNIT_COST: cost,
  WA_MARKETING_UNIT_COST: cost,
  WA_LIVE_CONSENT_REPLIES: z.enum(["true", "false"]).default("false"),
  WA_LIVE_TEMPLATE_SUBMISSION: z.enum(["true", "false"]).default("false"),
  DATA_ENCRYPTION_KEY: z.preprocess(
    (v) => v || undefined,
    z
      .string()
      .regex(/^[a-fA-F0-9]{64}$/)
      .default(localKey),
  ),
  META_APP_SECRET: secret,
  META_WEBHOOK_VERIFY_TOKEN: z.preprocess(
    (v) => v || undefined,
    z.string().min(16).default(localKey),
  ),
  META_GRAPH_API_VERSION: z.preprocess(
    (v) => v || undefined,
    z
      .string()
      .regex(/^v\d+\.0$/)
      .default("v27.0"),
  ),
  META_APP_ID: optional,
  META_EMBEDDED_SIGNUP_CONFIG_ID: optional,
  WHATSAPP_WORKER_CONCURRENCY: positive.max(50).default(5),
  EMAIL_PROVIDER_MODE: mode,
  PAYMENT_PROVIDER_MODE: z.enum(["mock", "razorpay"]).default("mock"),
  RAZORPAY_MODE: z.enum(["test", "live"]).default("test"),
  RAZORPAY_KEY_ID: optional,
  RAZORPAY_KEY_SECRET: optional,
  RAZORPAY_WEBHOOK_SECRET: optional,
  SUBSCRIPTION_GRACE_PERIOD_DAYS: z.coerce
    .number()
    .int()
    .min(0)
    .max(30)
    .default(3),
  SUBSCRIPTION_TOTAL_COUNT: positive.max(100).default(12),
  CAMPAIGN_CONCURRENCY: positive.max(32).default(4),
  CAMPAIGN_GLOBAL_PER_SECOND: positive.max(5000).default(300),
  CAMPAIGN_SHOP_PER_SECOND: positive.max(5000).default(100),
  CAMPAIGN_DAILY_LIMIT: positive.max(1000000).default(10000),
  CAMPAIGN_DAILY_BUDGET: cost,
  CAMPAIGN_PRICE_COUNTRY: z
    .string()
    .regex(/^(?:[A-Z]{2}|GLOBAL)$/)
    .default("GLOBAL"),
  CAMPAIGN_PRICE_SOURCE: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .default("Operator configuration"),
  CAMPAIGN_PRICE_EFFECTIVE_FROM: z.iso.datetime().optional(),
  ALLOW_LIVE_CAMPAIGNS: guard,
  ALLOW_LIVE_PAYMENTS: guard,
});
export function parseEnv(input: NodeJS.ProcessEnv) {
  const result = schema.safeParse({
    ...input,
    API_PORT: input.PORT ?? input.API_PORT,
    PAYMENT_PROVIDER_MODE:
      input.PAYMENT_PROVIDER_MODE === "live"
        ? "razorpay"
        : input.PAYMENT_PROVIDER_MODE,
  });
  if (!result.success)
    throw new Error(
      "Invalid configuration keys: " +
        result.error.issues.map((e) => e.path.join(".")).join(", "),
    );
  const env = result.data;
  if (env.WHATSAPP_PROVIDER_MODE === "mock" && !input.META_APP_SECRET) {
    env.META_APP_SECRET = createHmac(
      "sha256",
      Buffer.from(env.DATA_ENCRYPTION_KEY, "hex"),
    )
      .update("marketbridge/mock-webhook/v1")
      .digest("hex");
  }
  if (
    env.PAYMENT_PROVIDER_MODE === "razorpay" &&
    (!new RegExp("^rzp_" + env.RAZORPAY_MODE + "_[A-Za-z0-9]+$").test(
      env.RAZORPAY_KEY_ID ?? "",
    ) ||
      !env.RAZORPAY_KEY_SECRET ||
      !env.RAZORPAY_WEBHOOK_SECRET ||
      env.RAZORPAY_KEY_SECRET === env.RAZORPAY_WEBHOOK_SECRET)
  )
    throw new Error(
      "Separate Razorpay credentials and webhook secret required",
    );

  const production = env.NODE_ENV === "production";
  const live = env.RAZORPAY_MODE === "live";
  if (
    live !== (env.ALLOW_LIVE_PAYMENTS === "true") ||
    live !== production ||
    (env.ALLOW_LIVE_CAMPAIGNS === "true" &&
      (!production ||
        env.WA_MARKETING_UNIT_COST === null ||
        env.CAMPAIGN_DAILY_BUDGET === null))
  )
    throw new Error("Check production action gates, pricing and budget");
  if (production) {
    const mongo = new URL(env.MONGODB_URI),
      redis = new URL(env.REDIS_URL);
    const secrets = [
      input.JWT_ACCESS_SECRET,
      input.JWT_REFRESH_SECRET,
      input.DATA_ENCRYPTION_KEY,
      input.META_APP_SECRET,
      input.META_WEBHOOK_VERIFY_TOKEN,
      env.BREVO_WEBHOOK_AUTH_SECRET,
      env.RAZORPAY_WEBHOOK_SECRET,
      env.RAZORPAY_KEY_SECRET,
      env.BREVO_API_KEY,
    ];
    if (
      env.PAYMENT_PROVIDER_MODE !== "razorpay" ||
      env.WHATSAPP_PROVIDER_MODE !== "live" ||
      env.EMAIL_PROVIDER_MODE !== "live" ||
      !env.API_URL.startsWith("https://") ||
      !env.CORS_ORIGINS.includes(env.APP_URL) ||
      env.CORS_ORIGINS.some((x) => !x.startsWith("https://")) ||
      mongo.protocol !== "mongodb+srv:" ||
      !mongo.password ||
      mongo.pathname.length < 2 ||
      [...mongo.searchParams.keys()].some((k) => /^(tls|ssl)/i.test(k)) ||
      redis.protocol !== "rediss:" ||
      !redis.password ||
      redis.search ||
      secrets.some((x) => !x?.trim()) ||
      new Set(secrets).size !== secrets.length
    )
      throw new Error(
        "Production requires live adapters, distinct persistent secrets, HTTPS origins and authenticated TLS storage",
      );
  }
  if (
    env.WHATSAPP_PROVIDER_MODE === "live" &&
    (env.NODE_ENV === "test" ||
      !input.DATA_ENCRYPTION_KEY ||
      !input.META_APP_SECRET ||
      !input.META_WEBHOOK_VERIFY_TOKEN ||
      !/^\d+$/.test(env.META_APP_ID ?? "") ||
      !/^\d+$/.test(env.META_EMBEDDED_SIGNUP_CONFIG_ID ?? "") ||
      !input.META_GRAPH_API_VERSION ||
      !env.APP_URL.startsWith("https:") ||
      env.META_APP_SECRET === env.META_WEBHOOK_VERIFY_TOKEN)
  )
    throw new Error(
      "Live WhatsApp requires HTTPS, Meta credentials, version, verification token and encryption key",
    );
  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET)
    throw new Error("Use independent signing keys");
  if (
    Boolean(env.SUPER_ADMIN_EMAIL) !== Boolean(env.SUPER_ADMIN_PASSWORD) ||
    (env.SUPER_ADMIN_PASSWORD &&
      (env.SUPER_ADMIN_PASSWORD.length < 12 ||
        Buffer.byteLength(env.SUPER_ADMIN_PASSWORD) > 72))
  )
    throw new Error("Invalid bootstrap settings");
  if (
    env.EMAIL_PROVIDER_MODE === "live" &&
    (!env.BREVO_API_KEY?.trim() ||
      !env.BREVO_SENDER_EMAIL ||
      env.NODE_ENV === "test" ||
      !input.JWT_ACCESS_SECRET ||
      !input.JWT_REFRESH_SECRET)
  )
    throw new Error(
      "Live email requires sender, API key and persistent signing keys",
    );
  if (
    env.BREVO_WEBHOOK_AUTH_SECRET &&
    env.BREVO_WEBHOOK_AUTH_SECRET.length < 32
  )
    throw new Error("Weak webhook secret");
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
      ...[
        "cookie",
        "accessToken",
        "refreshToken",
        "passwordHash",
        "apiKey",
        "secret",
        "signature",
        "rawBody",
        "payload",
        "phone",
        "email",
      ].flatMap((key) => [key, "*." + key, "*.*." + key]),
      "req.headers.authorization",
      "req.headers.cookie",
      "headers.authorization",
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
