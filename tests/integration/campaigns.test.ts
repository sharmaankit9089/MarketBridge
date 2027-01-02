import { it, expect, vi } from "vitest";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { fixture, testGrant } from "../auth-fixture.js";
import { startCampaigns } from "../../apps/worker/src/campaigns.js";
import { processWebhook } from "../../apps/worker/src/whatsapp.js";
import {
  MockWhatsAppProvider,
  RetryableRejection,
  DefiniteRejection,
} from "../../apps/api/src/modules/whatsapp/provider.js";
it("launches isolated campaigns and reconciles durable deliveries after downtime", async () => {
  const f = await fixture(),
    db = f.store,
    client = request(f.app);
  let close: (() => Promise<void>) | undefined;
  try {
    const env = f.env;
    expect(env.WHATSAPP_PROVIDER_MODE).toBe("mock");
    Object.assign(env, {
      CAMPAIGN_GLOBAL_PER_SECOND: 1000,
      CAMPAIGN_SHOP_PER_SECOND: 1000,
      CAMPAIGN_DAILY_LIMIT: 10010,
      WA_MARKETING_UNIT_COST: 0.1,
      CAMPAIGN_DAILY_BUDGET: 1001,
    });
    const email = randomUUID() + "@example.org",
      password = randomUUID();
    await f.auth.register("Owner", email, password);
    await db.users.updateOne({ email }, { $set: { status: "active" } });
    const token = (await f.auth.login(email, password)).data.accessToken;
    const shop = (
      await client
        .post("/api/v1/shops")
        .set("Origin", env.APP_URL)
        .set("X-MarketBridge", "1")
        .auth(token, { type: "bearer" })
        .send({
          name: "Test shop",
          category: "Retail",
          email,
          address: "Delhi",
          phone: "9999999999",
          publicId: randomUUID(),
        })
        .expect(201)
    ).body.data;
    const shopId: string = shop._id;
    await db.shops.updateOne(
      { _id: shopId },
      { $set: { billing: testGrant(), status: "active" } },
    );
    const post = (path: string, data: object, key = randomUUID()) =>
      client
        .post("/api/v1/" + path)
        .auth(token, { type: "bearer" })
        .set("Origin", env.APP_URL)
        .set("X-MarketBridge", "1")
        .set("Idempotency-Key", key)
        .send(data);
    const path = "shops/" + shopId + "/",
      q = "?shopId=" + shopId;
    const { state, mock } = (await post(path + "whatsapp/start", {})).body.data;
    await post(path + "whatsapp/complete", {
      state,
      ...mock,
      coexistence: false,
    }).expect(200);
    await post(path + "templates/sync", {}).expect(200);
    const template = (await db.templates.findOne({
      shopId,
      status: "APPROVED",
    }))!;
    const now = new Date(),
      customers = Array.from({ length: 10001 }, (_, i) => ({
        _id: randomUUID(),
        shopId,
        name: "Pat " + i,
        phone: null,
        whatsappUserId: "mock-" + i,
        identities: ["mock-" + i],
        source: "qr" as const,
        tags: [i < 10000 ? "bulk" : "other"],
        consentWaba: mock.wabaId,
        marketingConsent: i < 10000,
        consentStatus:
          i < 10000 ? ("subscribed" as const) : ("opted_out" as const),
        consentAt: now,
        firstInteractionAt: now,
        lastInteractionAt: now,
        createdAt: now,
        updatedAt: now,
        interactions: 1,
      }));
    await db.customers.insertMany(customers);
    const input = {
      name: "Sale",
      templateId: template._id,
      values: ["{name}"],
      audience: { consentStatus: "subscribed" },
    };
    const est = (await post("campaigns/estimate" + q, input).expect(200)).body
      .data;
    expect(est).toMatchObject({
      selected: 10001,
      eligible: 10000,
      estimate: 1000,
    });
    await post("campaigns?shopId=" + randomUUID(), input).expect(403);
    const small = {
      ...input,
      audience: {
        ...input.audience,
        ids: customers.slice(0, 4).map((c) => c._id),
      },
    };
    const draft = (
      await post("campaigns" + q, { ...small, draft: true }).expect(201)
    ).body.data.campaignId;
    await post("campaigns/" + draft + "/schedule" + q, {
      scheduleAt: new Date(Date.now() + 60000).toISOString(),
    }).expect(202);
    await post("campaigns/" + draft + "/cancel" + q, {}).expect(200);
    expect(
      await db.recipients.countDocuments({
        shopId,
        campaignId: draft,
        status: "CANCELLED",
      }),
    ).toBe(4);
    const key = randomUUID(),
      begin = Date.now();
    const id = (
      await post(
        "campaigns" + q,
        { ...input, audience: { ...input.audience, tag: "bulk" } },
        key,
      ).expect(202)
    ).body.data.campaignId;
    const apiMs = Date.now() - begin;
    expect(
      (
        await post(
          "campaigns" + q,
          { ...input, audience: { ...input.audience, tag: "bulk" } },
          key,
        )
      ).body.data.campaignId,
    ).toBe(id);
    await post("campaigns" + q, input, key).expect(409);
    await post("campaigns" + q, input).expect(409);
    expect(
      await db.recipients.countDocuments({
        shopId,
        campaignId: id,
        status: "PENDING",
      }),
    ).toBe(10000);
    const provider = new MockWhatsAppProvider(),
      prefix = f.db.mongo.name + "-campaigns";
    close = await startCampaigns(f.db, env, prefix, provider);
    const wait = async (campaignId: string, status: string) =>
      vi.waitFor(
        async () =>
          expect(
            (await db.campaigns.findOne({ shopId, _id: campaignId }))?.status,
          ).toBe(status),
        { timeout: 240000, interval: 700 },
      );
    await wait(id, "COMPLETED");
    expect(
      await db.recipients.countDocuments({
        shopId,
        campaignId: id,
        status: "ACCEPTED",
      }),
    ).toBe(10000);
    console.log(
      "MOCK 10000 API ms",
      apiMs,
      "total including replay checks ms",
      Date.now() - begin,
    );
    const recipient = (await db.recipients.findOne({
      shopId,
      campaignId: id,
    }))!;
    for (const delivery of ["read", "delivered", "sent"] as const) {
      const _id = randomUUID();
      await db.events.insertOne({
        _id,
        shopId,
        kind: "status",
        delivery,
        messageKey: recipient.messageKey,
        occurredAt: now,
        receivedAt: now,
        state: "pending",
        connectionId: (await db.whatsapp.findOne({ shopId }))!._id,
        revision: null,
      });
      await processWebhook(db, shopId, _id, env.DATA_ENCRYPTION_KEY);
    }
    const stats = (
      await client
        .get("/api/v1/campaigns/" + id + "/analytics" + q)
        .auth(token, { type: "bearer" })
        .expect(200)
    ).body.data;
    expect(stats).toMatchObject({
      read: 1,
      delivered: 1,
      sent: 1,
      accepted: 10000,
    });
    await close();
    close = undefined;
    const scheduled = (
      await post("campaigns" + q, {
        ...small,
        scheduleAt: new Date(Date.now() + 2500).toISOString(),
      }).expect(202)
    ).body.data.campaignId;
    await db.customers.updateOne(
      { _id: customers[0]!._id, shopId },
      { $set: { marketingConsent: false } },
    );
    const send = vi
      .spyOn(provider, "sendTemplate")
      .mockRejectedValueOnce(new RetryableRejection())
      .mockRejectedValueOnce(new DefiniteRejection())
      .mockRejectedValueOnce(new Error("timeout"));
    close = await startCampaigns(f.db, env, prefix, provider);
    await wait(scheduled, "PARTIALLY_FAILED");
    expect(send).toHaveBeenCalledTimes(4);
    for (const status of ["SKIPPED", "FAILED", "UNKNOWN", "ACCEPTED"] as const)
      expect(
        await db.recipients.countDocuments({
          shopId,
          campaignId: scheduled,
          status,
        }),
      ).toBe(1);
  } finally {
    await close?.();
    await f.close();
  }
}, 360000);
