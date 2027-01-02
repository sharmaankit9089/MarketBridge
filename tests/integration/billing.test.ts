import { it, expect, vi } from "vitest";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { fixture } from "../auth-fixture.js";
import { keys, sign, allowed } from "../../packages/billing/src/index.js";
import { startBilling } from "../../apps/worker/src/billing.js";
it("isolates subscriptions and reconciles signed recurring charges exactly once", async () => {
  const f = await fixture(),
    { store: db, env, auth } = f,
    client = request(f.app);
  let stop: (() => Promise<void>) | undefined;
  try {
    const admin = (
      await auth.login(env.SUPER_ADMIN_EMAIL!, env.SUPER_ADMIN_PASSWORD!)
    ).data.accessToken;
    async function login(email: string) {
      const password = randomUUID();
      await auth.register("Owner", email, password);
      await db.users.updateOne({ email }, { $set: { status: "active" } });
      return (await auth.login(email, password)).data.accessToken;
    }
    const token = await login("owner@example.org"),
      other = await login("other@example.org");
    const post = (body: object, t = token, path = "billing") =>
      client
        .post("/api/v1/" + path)
        .auth(t, { type: "bearer" })
        .set("Origin", env.APP_URL)
        .set("X-MarketBridge", "1")
        .send(body);
    const shopId = (
      await post(
        {
          name: "City Repairs",
          category: "Electronics",
          email: "contact@example.org",
          publicId: "city-repairs",
          phone: "+919999999999",
          address: "Market Road, Delhi",
        },
        token,
        "shops",
      ).expect(201)
    ).body.data._id;
    await db.shops.updateOne({ _id: shopId }, { $set: { status: "active" } });
    const permitted = async () =>
      allowed((await db.shops.findOne({ _id: shopId }))!, "campaigns", env);
    expect(await permitted()).toBe(false);
    const plan = {
      name: "Starter",
      description: "Monthly",
      priceInPaise: 29900,
      features: ["customers", "templates"],
      staffLimit: 1,
      customerLimit: 1000,
      campaignEntitlements: true,
    };
    await post({ action: "plan", plan }).expect(403);
    const planId = (await post({ action: "plan", plan }, admin).expect(200))
      .body.data._id;
    const stage = async (name: string) =>
      (
        await client
          .get("/api/v1/shops?onboarding=" + name)
          .auth(admin, { type: "bearer" })
          .expect(200)
      ).body.data.total;
    expect(await stage("subscription")).toBe(1);
    const start = { action: "subscribe", shopId, planId };
    await post(start, other).expect(403);
    await post({ ...start, priceInPaise: 1 }).expect(400);
    const { subscriptionId, providerId } = (await post(start).expect(200)).body
      .data;
    await post(start).expect(409);
    const verify = {
      action: "verify",
      shopId,
      subscriptionId,
      paymentId: "pay_123",
    };
    await post({ ...verify, signature: "wrong" }).expect(401);
    await post({
      ...verify,
      signature: sign(keys(env).checkout, "pay_123|" + providerId),
    }).expect(200);
    expect(await permitted()).toBe(false);
    const mock = (event: string) =>
      post({ action: "mock", event, shopId, subscriptionId }).expect(200);
    await mock("activate");
    expect(await stage("subscription")).toBe(0);
    expect(await stage("whatsapp")).toBe(1);
    expect(await permitted()).toBe(true);
    const first = (await db.payments.findOne({ shopId }))!;
    const newer = (
      await post(
        { action: "plan", plan: { ...plan, priceInPaise: 49900 } },
        admin,
      ).expect(200)
    ).body.data;
    expect(newer.version).toBe(2);
    expect(first.amount).toBe(29900);
    const state = await db.simulator.findOne({ shopId });
    const raw = JSON.stringify({
      event: "subscription.charged",
      payload: { subscription: { entity: state }, payment: { entity: first } },
    });
    const hook = (sig: string) =>
      client
        .post("/api/v1/webhooks/razorpay")
        .set("Content-Type", "application/json")
        .set("X-Razorpay-Event-Id", "evt_123")
        .set("X-Razorpay-Signature", sig)
        .send(raw);
    await hook(sign(keys(env).hook, raw + " ")).expect(401);
    for (let i = 0; i < 2; i++)
      await hook(sign(keys(env).hook, raw)).expect(202);
    expect(
      await db.billingEvents.countDocuments({ shopId, processed: false }),
    ).toBe(1);
    await mock("fail");
    stop = await startBilling(f.db, env, f.db.mongo.name);
    await vi.waitFor(
      async () =>
        expect(
          await db.billingEvents.countDocuments({ shopId, processed: false }),
        ).toBe(0),
      { timeout: 20000 },
    );
    expect((await db.subscriptions.findOne({ shopId }))?.status).toBe(
      "pending",
    );
    expect(await permitted()).toBe(true);
    expect(await db.payments.countDocuments({ shopId })).toBe(2);
    expect(await db.mail.countDocuments({ kind: "paid" })).toBe(1);
    await mock("renew");
    await post({
      action: "change",
      shopId,
      subscriptionId,
      planId: newer._id,
    }).expect(200);
    expect((await db.subscriptions.findOne({ shopId }))?.planId).toBe(planId);
    await mock("renew");
    const dashboard = (
      await client
        .get("/api/v1/billing")
        .auth(admin, { type: "bearer" })
        .expect(200)
    ).body.data;
    expect(dashboard.stats).toMatchObject({
      mrr: 49900,
      collected: 109700,
      failed: 1,
      successful: 3,
    });
    await post({ action: "cancel", shopId, subscriptionId }).expect(200);
    await mock("renew");
    expect(await stage("subscription")).toBe(1);
    const cancelled = await db.subscriptions.findOne({
      _id: subscriptionId,
      shopId,
    });
    expect(cancelled?.cancelAtEnd).toBeUndefined();
    expect(cancelled?.nextCharge).toBeUndefined();
    expect(await permitted()).toBe(false);
    const second = (await post({ ...start, planId: newer._id }).expect(200))
      .body.data;
    for (const event of ["activate", "expire"])
      await post({
        action: "mock",
        event,
        shopId,
        subscriptionId: second.subscriptionId,
      }).expect(200);
    expect(await permitted()).toBe(false);
    await post(
      {
        action: "override",
        shopId,
        planId: newer._id,
        days: 2,
        reason: "Testing access",
      },
      admin,
    ).expect(200);
    expect(await permitted()).toBe(true);
    expect(
      allowed((await db.shops.findOne({ _id: shopId }))!, "campaigns", {
        ...env,
        PAYMENT_PROVIDER_MODE: "razorpay",
      }),
    ).toBe(false);
    expect(
      await db.audit.countDocuments({ shopId, action: "billing.override" }),
    ).toBe(1);
  } finally {
    await stop?.();
    await f.close();
  }
}, 120000);

it("allows another checkout after an explicit rejection and blocks retries on unknown outcomes", async () => {
  const f = await fixture();
  const { store: db, env, auth } = f;
  const stub = vi.fn();
  try {
    const email = "subscriber@example.org",
      password = randomUUID();
    await auth.register("Shop owner", email, password);
    await db.users.updateOne({ email }, { $set: { status: "active" } });
    const token = (await auth.login(email, password)).data.accessToken;
    const post = (t: string, path: string, body: object) =>
      request(f.app)
        .post("/api/v1/" + path)
        .auth(t, { type: "bearer" })
        .set("Origin", env.APP_URL)
        .set("X-MarketBridge", "1")
        .send(body);
    const shopId = (
      await post(token, "shops", {
        name: "Local Books",
        publicId: "local-books",
        email,
        category: "Books",
        phone: "+919999999999",
        address: "New Delhi",
      }).expect(201)
    ).body.data._id;
    await db.shops.updateOne({ _id: shopId }, { $set: { status: "active" } });
    const admin = (
      await auth.login(env.SUPER_ADMIN_EMAIL!, env.SUPER_ADMIN_PASSWORD!)
    ).data.accessToken;
    vi.stubGlobal("fetch", stub);
    Object.assign(env, {
      PAYMENT_PROVIDER_MODE: "razorpay",
      RAZORPAY_KEY_ID: "rzp_test_fixture",
      RAZORPAY_KEY_SECRET: "test-only",
      RAZORPAY_WEBHOOK_SECRET: "test-hook",
    });
    stub.mockResolvedValueOnce(Response.json({ id: "plan_demo" }));
    const planId = (
      await post(admin, "billing", {
        action: "plan",
        plan: {
          name: "Books",
          description: "Trial",
          priceInPaise: 20000,
          features: [],
          customerLimit: 10,
          staffLimit: 1,
          campaignEntitlements: false,
        },
      }).expect(200)
    ).body.data._id;
    const start = () =>
      post(token, "billing", { action: "subscribe", shopId, planId });
    stub.mockResolvedValueOnce(
      Response.json({ error: { code: "BAD_REQUEST_ERROR" } }, { status: 400 }),
    );
    await start().expect(502);
    expect(await db.subscriptions.countDocuments({ shopId, open: true })).toBe(
      0,
    );
    stub.mockRejectedValueOnce(new Error("provider timed out"));
    await start().expect(502);
    await start().expect(409);
    expect(stub).toHaveBeenCalledTimes(3);
    expect(
      await db.subscriptions.countDocuments({
        shopId,
        open: true,
        syncError: true,
      }),
    ).toBe(1);
  } finally {
    vi.unstubAllGlobals();
    await f.close();
  }
}, 90000);
