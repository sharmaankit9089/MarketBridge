import { createApp } from "../../apps/api/src/app.js";
import { it, expect, vi } from "vitest";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { fixture } from "../auth-fixture.js";
import { authService } from "../../apps/api/src/modules/auth/service.js";
import { digest } from "@mb/database";

it("protects accounts across verification, session rotation, recovery and suspension", async () => {
  const f = await fixture();
  try {
    const client = request(f.app),
      root = "/api/v1/auth/";
    const post = (path: string, body: object = {}) =>
      client
        .post(root + path)
        .set("Origin", f.env.APP_URL)
        .set("X-MarketBridge", "1")
        .send(body);
    const email = "owner@example.org",
      password = randomUUID(),
      newPassword = randomUUID();
    const login = () => post("login", { email, password });
    const registration = { email, password, name: "Local owner" };
    const get = (path: string, access: string) =>
      client.get(root + path).auth(access, { type: "bearer" });
    const refresh = (cookie: string) => post("refresh").set("Cookie", cookie);
    const cookie = (res: request.Response) =>
      String(res.headers["set-cookie"]).split(";")[0]!;
    await client
      .post(root + "register")
      .send(registration)
      .expect(403);
    await post("register", { ...registration, role: "SUPER_ADMIN" }).expect(
      400,
    );
    const reg = await post("register", registration).expect(202);
    expect((await post("register", registration).expect(202)).body).toEqual(
      reg.body,
    );
    await login().expect(401);
    const first = await f.token("verify");
    await post("resend-verification", { email }).expect(202);
    await post("verify-email", { token: first }).expect(400);
    const token = await f.token("verify");
    expect((await f.store.users.findOne({ email }))?.verify?.hash).toBe(
      digest(token),
    );
    await post("verify-email", { token }).expect(200);
    await post("verify-email", { token }).expect(400);
    const session = await login().expect(200);
    expect(String(session.headers["set-cookie"])).toMatch(
      /HttpOnly; SameSite=Strict/,
    );
    const { accessToken, user } = session.body.data;
    expect(user.role).toBe("SHOP_OWNER");
    await get("me", accessToken).expect(200);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 16 * 60000);
      await expect(
        f.auth.authenticate("Bearer " + accessToken),
      ).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
    await get("me", accessToken + "bad").expect(401);
    await expect(
      authService(f.store, { ...f.env, JWT_AUDIENCE: "other" }).authenticate(
        "Bearer " + accessToken,
      ),
    ).rejects.toThrow();
    await expect(
      authService(f.store, { ...f.env, JWT_ISSUER: "other" }).authenticate(
        "Bearer " + accessToken,
      ),
    ).rejects.toThrow();
    expect((await get("sessions", accessToken).expect(200)).text).not.toContain(
      "hash",
    );
    const rotated = await refresh(cookie(session)).expect(200);
    expect(cookie(rotated)).not.toBe(cookie(session));
    await refresh(cookie(session)).expect(401);
    await refresh(cookie(rotated)).expect(401);
    await get("me", accessToken).expect(401);
    const logged = await login().expect(200);
    const generic = await post("forgot-password", { email }).expect(202);
    expect(
      (await post("forgot-password", { email: "missing@example.org" })).body,
    ).toEqual(generic.body);
    const expired = await f.token("reset");
    await f.store.users.updateOne(
      { email },
      { $set: { "reset.expiresAt": new Date(0) } },
    );
    await post("reset-password", { token: expired, newPassword }).expect(400);
    await post("forgot-password", { email }).expect(202);
    const reset = await f.token("reset");
    await post("reset-password", { token: reset, newPassword }).expect(200);
    await post("reset-password", { token: reset, newPassword }).expect(400);
    await refresh(cookie(logged)).expect(401);
    await get("me", logged.body.data.accessToken).expect(401);
    await login().expect(401);
    const next = await post("login", { email, password: newPassword }).expect(
      200,
    );
    const status = "accounts/" + user.id + "/status";
    await post(status, { status: "suspended" })
      .auth(next.body.data.accessToken, { type: "bearer" })
      .expect(403);
    await post("change-password", {
      currentPassword: newPassword,
      newPassword: password,
    })
      .auth(next.body.data.accessToken, { type: "bearer" })
      .expect(200);
    await refresh(cookie(next)).expect(401);
    const admin = await post("login", {
      email: f.env.SUPER_ADMIN_EMAIL,
      password: f.env.SUPER_ADMIN_PASSWORD,
    }).expect(200);
    const adminAuth = admin.body.data.accessToken;
    await post(status, { status: "suspended" })
      .auth(adminAuth, { type: "bearer" })
      .expect(200);
    await login().expect(401);
    await post(status, { status: "active" })
      .auth(adminAuth, { type: "bearer" })
      .expect(200);
    const last = await login().expect(200);
    await post("logout")
      .auth(last.body.data.accessToken, { type: "bearer" })
      .expect(200);
    await refresh(cookie(last)).expect(401);
    await get("me", last.body.data.accessToken).expect(401);
    for (let i = 0; i < 6; i++)
      await post("forgot-password", { email: "limited@example.org" }).expect(
        202,
      );
    await post("forgot-password", { email: "limited@example.org" }).expect(429);
  } finally {
    await f.close();
  }
}, 90000);

it("retries transient failures, suppresses duplicate dispatch and enforces the daily cap", async () => {
  let calls = 0;
  const f = await fixture(
    {
      async send() {
        calls++;
        if (calls === 1) throw new Error("temporary");
        return "test-message";
      },
    },
    2,
  );
  try {
    await f.auth.register("Owner", "mail@example.org", randomUUID());
    await vi.waitFor(
      async () =>
        expect(await f.store.mail.countDocuments({ status: "mock" })).toBe(1),
      { timeout: 20000, interval: 250 },
    );
    await f.auth.requestLink("mail@example.org", "verify");
    await new Promise((resolve) => setTimeout(resolve, 3500));
    expect(calls).toBe(2);
    expect(await f.store.mail.countDocuments({ status: "pending" })).toBe(1);
  } finally {
    await f.close();
  }
}, 35000);

it("authenticates and deduplicates delivery callbacks without sending live mail", async () => {
  const f = await fixture();
  try {
    const key = randomUUID(),
      messageId = randomUUID();
    const app = createApp(
      { ...f.env, EMAIL_PROVIDER_MODE: "live", BREVO_WEBHOOK_AUTH_SECRET: key },
      async () => true,
      { auth: f.auth, store: f.store },
    );
    await f.store.mail.insertOne({
      _id: randomUUID(),
      messageId: "<" + messageId + ">",
      status: "accepted",
      userId: randomUUID(),
      kind: "welcome",
      createdAt: new Date(),
    });
    const event = (event: string) =>
      request(app)
        .post("/api/v1/auth/brevo/events")
        .send({ event, "message-id": messageId });
    await event("delivered").expect(403);
    await event("delivered").auth(key, { type: "bearer" }).expect(204);
    await event("blocked").auth(key, { type: "bearer" }).expect(204);
    expect(
      (await f.store.mail.findOne({ messageId: "<" + messageId + ">" }))
        ?.status,
    ).toBe("delivered");
  } finally {
    await f.close();
  }
}, 30000);
