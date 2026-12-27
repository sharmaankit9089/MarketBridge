import { describe, it, expect } from "vitest";
import request from "supertest";
import { parseEnv } from "@mb/config";
import { errorSchema, healthSchema } from "@mb/shared";
import { createApp } from "../../apps/api/src/app.js";
const config = parseEnv({ NODE_ENV: "test", LOG_LEVEL: "silent" });
describe("startup", () => {
  it("defaults to mock and locked live actions", () => {
    expect(config.EMAIL_PROVIDER_MODE).toBe("mock");
    expect(config.ALLOW_LIVE_PAYMENTS).toBe("false");
  });
  it.each([
    { NODE_ENV: "production" },
    { API_PORT: "0" },
    { REDIS_URL: "https://example.com" },
    { MONGODB_URI: "bad" },
    { CORS_ORIGINS: "*" },
    { ALLOW_LIVE_CAMPAIGNS: "true" },
    { PAYMENT_PROVIDER_MODE: "live" },
  ])("rejects %o", (values) => {
    expect(() => parseEnv(values)).toThrow();
  });
});
describe("HTTP", () => {
  const app = createApp(config, async () => {
    throw new Error("private");
  });
  it("keeps liveness independent from readiness", async () => {
    const live = await request(app).get("/api/v1/health/live").expect(200);
    expect(healthSchema.parse(live.body).data.status).toBe("live");
    const failure = await request(app).get("/api/v1/health/ready").expect(503);
    expect(errorSchema.parse(failure.body).error.requestId).toBe(
      failure.headers["x-request-id"],
    );
    expect(failure.text).not.toContain("private");
  });
  it("allows only configured origins and sets security headers", async () => {
    const ok = createApp(config, async () => true);
    await request(ok)
      .get("/api/v1/health/ready")
      .set("Origin", "http://localhost:5173")
      .expect("Access-Control-Allow-Origin", "http://localhost:5173")
      .expect("X-Content-Type-Options", "nosniff")
      .expect(200);
    const res = await request(ok)
      .get("/api/v1/health/ready")
      .set("Origin", "https://example.com")
      .expect(200);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
  it("rejects malformed JSON, unversioned routes and excess requests", async () => {
    const limited = createApp(
      { ...config, RATE_LIMIT_MAX_REQUESTS: 1 },
      async () => true,
    );
    await request(limited).post("/api/v1/x").type("json").send("{").expect(400);
    await request(limited).get("/api/v1/x").expect(429);
    await request(limited).get("/health/live").expect(404);
  });
});
