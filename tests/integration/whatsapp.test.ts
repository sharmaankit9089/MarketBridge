import { it, expect, vi } from "vitest";
import { createHmac, randomUUID } from "node:crypto";
import request from "supertest";
import { fixture, testGrant } from "../auth-fixture.js";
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
        .set("Origin", env.APP_URL)
        .set("X-MarketBridge", "1")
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
      await store.shops.updateOne(
        { _id: id },
        { $set: { billing: testGrant(), status: "active" } },
      );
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
    const timestamp = String(Math.floor(Date.now() / 1000) - 100);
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
    const base = "/api/v1/shops/" + a.id,
      crm = base + "/customers";
    const get = (path: string, token = a.token) =>
      client.get(path).auth(token, { type: "bearer" });
    const write = (
      path: string,
      method: "post" | "delete" | "patch" = "post",
      data = {},
      token = a.token,
    ) =>
      client[method](path)
        .auth(token, { type: "bearer" })
        .set("Origin", env.APP_URL)
        .set("X-MarketBridge", "1")
        .send(data);
    await get(crm, b.token).expect(403);
    await write(base + "/qr", "post", {}, b.token).expect(403);
    const library = base + "/templates";
    const sample = {
      name: "fresh_offer",
      language: "en_US",
      body: "Hello {{1}}, your offer awaits!",
      examples: ["Asha"],
      footer: "Reply STOP",
      buttons: ["More"],
      header: "IMAGE",
      mediaHandle: "4:mock",
    };
    await get(library, b.token).expect(403);
    await write(library + "/draft", "post", {
      ...sample,
      status: "APPROVED",
    }).expect(400);
    const created = (
      await write(library + "/draft", "post", sample).expect(200)
    ).body.data.rows[0];
    expect(created.status).toBe("DRAFT");
    const selection = (id: string) =>
      write(library + "/select", "post", { id });
    await selection(created._id).expect(409);
    await write(library + "/submit", "post", { id: created._id }).expect(200);
    await selection(created._id).expect(409);
    await write(library + "/submit", "post", { id: created._id }).expect(409);
    const synced = (await write(library + "/sync").expect(200)).body.data;
    expect(synced.rows).toHaveLength(4);
    const approved = (await store.templates.findOne({
      shopId: a.id,
      status: "APPROVED",
    }))!;
    await selection(
      (await store.templates.findOne({ shopId: a.id, status: "PAUSED" }))!._id,
    ).expect(409);
    await selection(approved._id).expect(200);
    await write(
      "/api/v1/shops/" + b.id + "/templates/select",
      "post",
      { id: approved._id },
      b.token,
    ).expect(409);
    expect(
      (await get("/api/v1/shops/" + b.id + "/templates", b.token)).body.data
        .rows,
    ).toHaveLength(0);
    const nextStep = async () => {
      const list = await get("/api/v1/shops", a.token).expect(200);
      return list.body.data.shops[0].onboardingStatus;
    };
    expect(await nextStep()).toBe("qr");
    const generate = async () =>
      (await write(base + "/qr").expect(200)).body.data;
    const oldQr = await generate(),
      qr = await generate();
    expect(qr.url).not.toBe(oldQr.url);
    expect(await nextStep()).toBe("ready");
    expect(qr.png).toMatch(/^data:image\/png;base64,iVBOR/);
    expect(Buffer.from(qr.svg.split(",")[1], "base64").toString()).toContain(
      "<svg",
    );
    await client.get(new URL(oldQr.url).pathname).expect(404);
    await client
      .get(new URL(qr.url).pathname + "?next=https://example.org")
      .expect(302)
      .expect(
        "Location",
        "https://wa.me/" + qr.phone + "?text=" + encodeURIComponent(qr.message),
      );
    expect((await get(base + "/qr")).body.data.scans).toBe(1);
    expect(await store.customers.countDocuments()).toBe(1);
    expect(
      (await store.customers.findOne({ shopId: a.id }))?.marketingConsent,
    ).toBe(false);
    const inbound = async (
      account: typeof first,
      text: string,
      offset: number,
      hidden = false,
    ) => {
      const sender = hidden
        ? { from_user_id: "IN.123456789123456789" }
        : { from: "919999999999" };
      const message = {
        ...(hidden ? {} : sender),
        id: randomUUID(),
        type: "text",
        timestamp: String(Number(timestamp) + offset),
        text: { body: text },
      };
      const value = {
        metadata: { phone_number_id: account.phoneNumberId },
        contacts: [
          {
            ...(hidden
              ? { user_id: sender.from_user_id }
              : { wa_id: sender.from }),
            profile: { name: hidden ? "Hidden" : "=FORMULA" },
          },
        ],
        messages: [message],
      };
      const raw = JSON.stringify({
        object: payload.object,
        entry: [
          { id: account.wabaId, changes: [{ field: "messages", value }] },
        ],
      });
      await signed(raw).expect(200);
      await signed(raw).expect(200);
    };
    await inbound(first, qr.message, 1);
    await inbound(second, "Hi", 2);
    await inbound(first, "Hello", 3, true);
    await vi.waitFor(
      async () => expect(await store.customers.countDocuments()).toBe(3),
      { timeout: 30000, interval: 400 },
    );
    await vi.waitFor(
      async () =>
        expect(await store.consents.countDocuments({ shopId: a.id })).toBe(1),
      { timeout: 20000, interval: 500 },
    );
    const customer = (await store.customers.findOne({
      shopId: a.id,
      phone: "919999999999",
    }))!;
    expect(customer.marketingConsent).toBe(true);
    expect(customer.interactions).toBe(2);
    expect(
      (await store.customers.findOne({ shopId: b.id }))?.marketingConsent,
    ).toBe(false);
    expect((await get(crm + "?q=hidden")).body.data.rows[0].phone).toBeNull();
    const staffUser = (await store.shops.findOne({ _id: b.id }))!.ownerId;
    const staffId = randomUUID();
    await store.staff.insertOne({
      _id: staffId,
      shopId: a.id,
      userId: staffUser,
      email: "staff@example.org",
      status: "active",
      permissions: ["customers"],
    });
    await get(crm, b.token).expect(200);
    await get(crm + "?format=csv", b.token).expect(403);
    await write(crm + "/" + customer._id, "delete", {}, b.token).expect(403);
    await store.staff.updateOne(
      { _id: staffId, shopId: a.id },
      { $set: { permissions: [] } },
    );
    await get(crm, b.token).expect(403);
    await write(crm + "/" + customer._id, "patch", {
      tags: ["VIP", "VIP"],
    }).expect(200);
    expect(
      (await get(crm + "?tag=VIP&consentStatus=subscribed&q=99999")).body.data
        .total,
    ).toBe(1);
    expect((await get(crm + "?page=2")).body.data.rows).toHaveLength(0);
    await get(crm + "?format=csv", b.token).expect(403);
    const download = async (format: string) =>
      Buffer.from(
        (await get(crm + "?format=" + format).expect(200)).body.data.content,
        "base64",
      );
    expect((await download("csv")).toString()).toContain("'=FORMULA");
    expect((await download("xlsx")).subarray(0, 2).toString()).toBe("PK");
    await inbound(first, "STOP", 4);
    await vi.waitFor(
      async () =>
        expect(
          (await get(crm + "?consentStatus=opted_out")).body.data.total,
        ).toBe(1),
      { timeout: 20000, interval: 500 },
    );
    expect(await store.consents.countDocuments({ shopId: a.id })).toBe(2);
    await inbound(first, "SUBSCRIBE", 5);
    const wait = async (fn: () => Promise<boolean>) =>
      vi.waitFor(async () => expect(await fn()).toBe(true), {
        timeout: 30000,
        interval: 400,
      });
    await wait(
      async () => (await store.consents.countDocuments({ shopId: a.id })) === 3,
    );
    const history = (await get(crm + "/" + customer._id).expect(200)).body.data;
    expect(history.events.map((e: { status: string }) => e.status)).toEqual([
      "subscribed",
      "opted_out",
      "subscribed",
    ]);
    await get(crm + "/" + customer._id, b.token).expect(403);
    const peer = { shopId: b.id, phone: "919999999999" };
    await wait(
      async () =>
        !!(await store.customers.findOne({ ...peer, "reply.state": "sent" })),
    );
    const prompt = (await store.customers.findOne(peer))!.reply!;
    expect(prompt.kind).toBe("prompt");
    async function answer(choice: string, offset: number) {
      const msg = {
        id: randomUUID(),
        timestamp: String(Number(timestamp) + offset),
        type: "interactive",
        context: { id: prompt.providerId },
        from: peer.phone,
        interactive: { button_reply: { id: choice + "." + prompt.id } },
      };
      const value = {
        metadata: { phone_number_id: second.phoneNumberId },
        messages: [msg],
      };
      await signed(
        JSON.stringify({
          object: payload.object,
          entry: [
            { id: second.wabaId, changes: [{ field: "messages", value }] },
          ],
        }),
      ).expect(200);
    }
    await answer("no", 6);
    await wait(
      async () =>
        !!(await store.customers.findOne({
          ...peer,
          consentStatus: "opted_out",
        })),
    );
    await inbound(second, "Hi", 7);
    await answer("yes", 8);
    await wait(
      async () =>
        !!(await store.customers.findOne({ ...peer, interactions: 4 })),
    );
    expect((await store.customers.findOne(peer))!.reply).toBeUndefined();
    expect((await store.customers.findOne(peer))!.marketingConsent).toBe(false);
    expect(
      await store.consents.countDocuments({ shopId: b.id, source: "button" }),
    ).toBe(1);
    await write(
      "/api/v1/shops/" + b.id + "/customers/" + customer._id,
      "delete",
      {},
      b.token,
    ).expect(404);
    await write(crm + "/" + customer._id, "delete").expect(200);
    expect(await store.consents.countDocuments({ shopId: a.id })).toBe(0);
    expect(await store.customers.countDocuments({ shopId: b.id })).toBe(1);
    const privateId = "IN.123456789123456789";
    const hidden = { shopId: a.id, whatsappUserId: privateId };
    await wait(
      async () =>
        !!(await store.customers.findOne({ ...hidden, "reply.state": "sent" })),
    );
    const question = (await store.customers.findOne(hidden))!.reply!;
    const positive = {
      id: randomUUID(),
      timestamp: String(Number(timestamp) + 9),
      type: "interactive",
      context: { id: question.providerId },
      from_user_id: privateId,
      interactive: { button_reply: { id: "yes." + question.id } },
    };
    const change = {
      field: "messages",
      value: { metadata, messages: [positive] },
    };
    const affirmative = JSON.stringify({
      object: payload.object,
      entry: [{ id: first.wabaId, changes: [change] }],
    });
    await signed(affirmative).expect(200);
    await signed(affirmative).expect(200);
    await wait(
      async () =>
        !!(await store.customers.findOne({
          ...hidden,
          marketingConsent: true,
          "reply.kind": "confirmation",
          "reply.state": "sent",
        })),
    );
    expect(
      await store.consents.countDocuments({ shopId: a.id, source: "button" }),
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
    expect(await nextStep()).toBe("whatsapp");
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
}, 180000);
