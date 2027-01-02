import { it, expect } from "vitest";
import { parseEnv } from "@mb/config";
import { randomBytes } from "node:crypto";
const key = () => randomBytes(32).toString("hex");
const origin = "https://app.example.org";
const fixture = {
  NODE_ENV: "production",
  APP_URL: origin,
  API_URL: "https://api.example.org",
  PORT: "10000",
  CORS_ORIGINS: origin,
  MONGODB_URI: "mongodb+srv://fixture:fixture@db.example.org/isolated",
  REDIS_URL: "rediss://default:fixture@cache.example.org:6379",
  JWT_ACCESS_SECRET: key(),
  JWT_REFRESH_SECRET: key(),
  DATA_ENCRYPTION_KEY: key(),
  EMAIL_PROVIDER_MODE: "live",
  BREVO_API_KEY: key(),
  BREVO_WEBHOOK_AUTH_SECRET: key(),
  BREVO_SENDER_EMAIL: "fixture@example.org",
  WHATSAPP_PROVIDER_MODE: "live",
  META_APP_ID: "123",
  META_EMBEDDED_SIGNUP_CONFIG_ID: "456",
  META_GRAPH_API_VERSION: "v27.0",
  META_WEBHOOK_VERIFY_TOKEN: key(),
  META_APP_SECRET: key(),
  PAYMENT_PROVIDER_MODE: "live",
  RAZORPAY_MODE: "live",
  RAZORPAY_KEY_ID: "rzp_live_fixture",
  RAZORPAY_KEY_SECRET: key(),
  RAZORPAY_WEBHOOK_SECRET: key(),
  ALLOW_LIVE_PAYMENTS: "true",
};
it("validates production settings offline and defaults to disabled campaigns", () => {
  expect(parseEnv(fixture)).toMatchObject({
    API_PORT: 10000,
    ALLOW_LIVE_CAMPAIGNS: "false",
    PAYMENT_PROVIDER_MODE: "razorpay",
  });
  expect(
    parseEnv({
      ...fixture,
      ALLOW_LIVE_CAMPAIGNS: "true",
      CAMPAIGN_DAILY_BUDGET: "1",
      WA_MARKETING_UNIT_COST: "0.5",
    }).ALLOW_LIVE_CAMPAIGNS,
  ).toBe("true");
});
it("rejects unsafe production combinations without revealing secrets", () => {
  for (const patch of [
    { NODE_ENV: "development" },
    { EMAIL_PROVIDER_MODE: "mock" },
    { WHATSAPP_PROVIDER_MODE: "mock" },
    { PAYMENT_PROVIDER_MODE: "mock" },
    { ALLOW_LIVE_CAMPAIGNS: "true" },
    { ALLOW_LIVE_PAYMENTS: "false" },
    { RAZORPAY_KEY_ID: "rzp_test_fixture" },
    { JWT_ACCESS_SECRET: "" },
    { JWT_REFRESH_SECRET: fixture.DATA_ENCRYPTION_KEY },
    { REDIS_URL: "redis://localhost" },
    { MONGODB_URI: fixture.MONGODB_URI + "?tls=false" },
    { CORS_ORIGINS: origin + ",http://app.example.org" },
  ]) {
    expect(() => parseEnv({ ...fixture, ...patch })).toThrow();
  }
});
