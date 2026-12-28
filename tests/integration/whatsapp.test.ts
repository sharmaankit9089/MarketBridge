import { it, expect, vi } from "vitest";
import { createHmac, randomUUID } from "node:crypto";
import request from "supertest";
import { fixture } from "../auth-fixture.js";
import { vault } from "../../apps/api/src/modules/whatsapp/crypto.js";
import { digest } from "@mb/database";
it("binds enrollment to owner, session and tenant and processes signed WhatsApp events once", async () => {
  const f = await fixture();
  const { store, auth, env } = f,
    client = request(f.app);
  let stop: (() => Promise<void>) | undefined;
  try {
    async function owner() {
      const email = randomUUID() + "@example.org",
        password = randomUUID();
      await auth.register("Owner", email, password);
      await store.users.updateOne(
        { email },
        { $set: { status: "active" }, $unset: { verify: "" } },
      );
      const login = async () =>
        (await auth.login(email, password)).data.accessToken;
      const token = await login();
      const shop = await client
        .post("/api/v1/shops")
        .auth(token, { type: "bearer" })
        .send({
          name: "WhatsApp test",
          category: "Retail",
          email,
          address: "New Delhi",
          phone: "9999999999",
          publicId: randomUUID(),
        })
        .expect(201);
      const id: string = shop.body.data._id;
      const path = "/api/v1/shops/" + id + "/whatsapp";
      await client.get(path).auth(token, { type: "bearer" }).expect(403);
      await store.shops.updateOne({ _id: id }, { $set: { status: "active" } });
      function post(action: string, data: object = {}, bearer = token) {
        return client
          .post(path + "/" + action)
          .auth(bearer, { type: "bearer" })
          .set("Origin", env.APP_URL)
          .set("X-MarketBridge", "1")
          .send(data);
      }
      async function start() {
        const { state, mock } = (await post("start").expect(200)).body.data;
        return { state, ...mock, coexistence: false };
      }
      return { token, id, path, post, start, login };
    }
    const a = await owner(),
      b = await owner();
    const signup = await a.start();
    await a.post("complete", signup, b.token).expect(403);
    await a.post("complete", signup, await a.login()).expect(400);
    await b.post("complete", signup).expect(400);
    const response = await a.post("complete", signup).expect(200);
    expect(response.body.data.account.status).toBe("connected");
    expect(response.text).not.toMatch(/encryptedToken|access_token|secret/i);
    await a.post("complete", signup).expect(400);
    const old = await b.start();
    await store.signups.updateOne(
      { _id: digest(old.state) },
      { $set: { expiresAt: new Date(0) } },
    );
    await b.post("complete", old).expect(400);
    const another = await b.start();
    await b.post("complete", { ...another, coexistence: true }).expect(200);
    const first = (await store.whatsapp.findOne({ shopId: a.id }))!;
    const second = (await store.whatsapp.findOne({ shopId: b.id }))!;
    expect(first.wabaId).not.toBe(second.wabaId);
    expect(second.coexistence).toBe(true);
    const box = vault(env.DATA_ENCRYPTION_KEY);
    const plaintext = box.open(
      first.encryptedToken,
      ["whatsapp", "mock", a.id, first.wabaId, first.phoneNumberId].join(":"),
    );
    expect(JSON.stringify(first)).not.toContain(plaintext);
    expect(() =>
      box.open(
        first.encryptedToken,
        ["whatsapp", "mock", b.id, first.wabaId, first.phoneNumberId].join(":"),
      ),
    ).toThrow();
    await a.post("health").expect(200);
    const hook = "/api/v1/webhooks/whatsapp";
    const query = {
      "hub.mode": "subscribe",
      "hub.challenge": "123",
      "hub.verify_token": env.META_WEBHOOK_VERIFY_TOKEN,
    };
    await client.get(hook).query(query).expect(200, "123");
    await client
      .get(hook)
      .query({ ...query, "hub.verify_token": "invalid" })
      .expect(403);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const metadata = { phone_number_id: first.phoneNumberId };
    const payload = {
      object: "whatsapp_business_account",
      entry: [
        {
          id: first.wabaId,
          changes: [
            {
              field: "messages",
              value: {
                metadata,
                messages: [
                  {
                    id: "wamid.in",
                    from: "919999999999",
                    timestamp,
                    type: "text",
                    text: { body: "PRIVATE_TEXT" },
                  },
                ],
                statuses: ["read", "sent", "delivered"].map((status) => ({
                  id: "wamid.out",
                  timestamp,
                  status,
                })),
              },
            },
            { field: "other", value: { metadata } },
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: second.phoneNumberId },
                messages: [{ id: "wamid.unknown", timestamp, type: "image" }],
              },
            },
          ],
        },
      ],
    };
    const body = JSON.stringify(payload, null, 2);
    const signed = (text: string, raw = text) =>
      client
        .post(hook)
        .type("json")
        .set(
          "X-Hub-Signature-256",
          "sha256=" +
            createHmac("sha256", env.META_APP_SECRET)
              .update(text)
              .digest("hex"),
        )
        .send(raw);
    await client.post(hook).send(payload).expect(401);
    await signed(body, JSON.stringify(payload)).expect(401);
    await signed("{}").expect(400);
    await signed(body).expect(200);
    await signed(JSON.stringify(payload)).expect(200);
    expect(await store.events.countDocuments()).toBe(6);
    expect(
      await store.events.countDocuments({ state: "pending", shopId: a.id }),
    ).toBe(4);
    expect(await store.events.countDocuments({ state: "unknown" })).toBe(1);
    expect(await store.events.countDocuments({ state: "unsupported" })).toBe(1);
    expect(await store.events.countDocuments({ shopId: b.id })).toBe(0);
    expect(JSON.stringify(await store.events.find().toArray())).not.toMatch(
      /PRIVATE_TEXT|919999999999/,
    );
    stop = await f.webhooks();
    await vi.waitFor(
      async () =>
        expect(await store.events.countDocuments({ state: "processed" })).toBe(
          4,
        ),
      { timeout: 30000, interval: 500 },
    );
    expect((await store.receipts.findOne({ shopId: a.id }))?.delivery).toBe(
      "read",
    );
    await signed(body).expect(200);
    expect(
      await store.audit.countDocuments({
        shopId: a.id,
        action: "whatsapp.webhook.message",
      }),
    ).toBe(1);
    const revoke = {
      object: payload.object,
      entry: [
        {
          id: first.wabaId,
          changes: [
            { field: "account_update", value: { event: "PARTNER_REMOVED" } },
          ],
        },
      ],
    };
    await signed(JSON.stringify(revoke)).expect(200);
    await vi.waitFor(
      async () =>
        expect((await store.whatsapp.findOne({ shopId: a.id }))?.status).toBe(
          "attention",
        ),
      { timeout: 20000, interval: 300 },
    );
    await a.post("complete", await a.start()).expect(200);
    expect(
      (await store.whatsapp.findOne({ shopId: a.id }))?.encryptedToken,
    ).not.toBe(first.encryptedToken);
    await a.post("disconnect").expect(200);
    expect(await store.whatsapp.findOne({ shopId: a.id })).toBeNull();
    expect((await store.shops.findOne({ _id: a.id }))?.integrationStatus).toBe(
      "disconnected",
    );
    expect((await store.whatsapp.findOne({ shopId: b.id }))?.status).toBe(
      "connected",
    );
    await store.shops.updateOne(
      { _id: b.id },
      { $set: { status: "suspended" } },
    );
    await b.post("start").expect(403);
  } finally {
    await stop?.();
    await f.close();
  }
}, 120000);
