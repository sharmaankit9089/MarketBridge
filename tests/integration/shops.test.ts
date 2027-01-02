import { it, expect, vi } from "vitest";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { fixture, testGrant } from "../auth-fixture.js";
import {
  requireCampaignAccess,
  entitlements,
} from "../../apps/api/src/modules/shops/entitlements.js";
import { directory, workspace } from "@mb/shared";
const profile = {
  name: "City Repairs",
  category: "Electronics",
  email: "contact@example.org",
  publicId: "city-repairs",
  phone: "+919999999999",
  address: "Market Road, Delhi",
};
it("isolates shop data, staff, tickets, audit events and campaign entitlements", async () => {
  const f = await fixture();
  try {
    const { store, auth } = f;
    async function identity(email: string) {
      const password = randomUUID();
      await auth.register("Test owner", email, password);
      await store.users.updateOne(
        { email },
        { $set: { status: "active" }, $unset: { verify: "" } },
      );
      const { data } = await auth.login(email, password);
      return { email, id: data.user.id, token: data.accessToken };
    }
    const a = await identity("a@example.org"),
      b = await identity("b@example.org"),
      c = await identity("staff@example.org");
    const admin = (
      await auth.login(f.env.SUPER_ADMIN_EMAIL!, f.env.SUPER_ADMIN_PASSWORD!)
    ).data.accessToken;
    const client = request(f.app),
      root = "/api/v1/shops";
    const get = (token: string, path = "") =>
      client.get(root + path).auth(token, { type: "bearer" });
    const send = (
      token: string,
      path: string,
      body: object = {},
      method: "post" | "patch" | "put" | "delete" = "post",
    ) =>
      client[method](root + path)
        .auth(token, { type: "bearer" })
        .set("Origin", f.env.APP_URL)
        .set("X-MarketBridge", "1")
        .send(body);
    await client.get(root).expect(401);
    await client
      .post(root)
      .auth(a.token, { type: "bearer" })
      .set("Origin", "https://untrusted.example")
      .set("X-MarketBridge", "1")
      .send(profile)
      .expect(403);
    await client
      .post(root)
      .auth(a.token, { type: "bearer" })
      .set("Origin", f.env.APP_URL)
      .send(profile)
      .expect(403);
    await send(a.token, "", { ...profile, ownerId: b.id }).expect(400);
    const A = (await send(a.token, "", profile).expect(201)).body.data._id;
    await send(b.token, "", profile).expect(409);
    const B = (
      await send(b.token, "", {
        ...profile,
        publicId: "second-business",
        name: "Second Business",
      }).expect(201)
    ).body.data._id;
    const dashboard = (token: string, path = "") =>
      client.get("/api/v1/dashboard" + path).auth(token, { type: "bearer" });
    await dashboard(a.token).expect(403);
    await dashboard(b.token, "?shopId=" + A).expect(403);
    expect(
      (await dashboard(a.token, "?shopId=" + A).expect(200)).body.data.metrics[
        "QR scans"
      ],
    ).toBe(0);
    for (const tab of [
      "overview",
      "campaigns",
      "integrations",
      "subscriptions",
    ])
      await dashboard(admin, "?tab=" + tab).expect(200);
    const left = "/" + A,
      right = "/" + B;
    expect(
      directory.parse((await get(a.token)).body.data).shops.map((s) => s._id),
    ).toEqual([A]);
    await get(a.token, right).expect(404);
    await send(b.token, left, profile, "put").expect(404);
    await send(b.token, left + "/support", {
      subject: "hello",
      body: "example",
    }).expect(404);
    await send(a.token, left + "/status", { action: "approve" }).expect(403);
    await get(a.token, "/platform/audit").expect(403);
    await get(a.token, "/platform/support").expect(403);
    await send(a.token, left + "/staff", {
      email: c.email,
      permissions: [],
    }).expect(403);
    expect(
      (await get(admin, "?status=pending&q=city&onboarding=approval")).body.data
        .total,
    ).toBe(1);
    for (const path of [left, right])
      await send(admin, path + "/status", { action: "approve" }).expect(200);
    await send(admin, left + "/status", { action: "approve" }).expect(409);
    for (const _id of [A, B])
      await store.shops.updateOne({ _id }, { $set: { billing: testGrant() } });
    await send(
      a.token,
      left,
      { ...profile, timezone: "Asia/Kolkata", language: "hi" },
      "put",
    ).expect(200);
    await send(a.token, left + "/staff", {
      email: c.email,
      permissions: ["admin"],
    }).expect(400);
    await send(a.token, left + "/staff", {
      email: c.email,
      permissions: ["campaigns", "profile"],
    }).expect(201);
    const invitation = directory.parse((await get(c.token)).body.data)
      .invitations[0]!;
    const memberId = invitation._id;
    await vi.waitFor(
      async () => {
        const mail = await store.mail.findOne({
          "invitation.memberId": memberId,
        });
        expect(mail?.invitation?.shopId).toBe(A);
        expect(mail?.status).toBe("mock");
      },
      { timeout: 20000, interval: 300 },
    );
    await send(b.token, "/invitations/" + memberId + "/accept").expect(404);
    await send(c.token, "/invitations/" + memberId + "/accept").expect(200);
    await send(c.token, "/invitations/" + memberId + "/accept").expect(404);
    const view = workspace.parse((await get(c.token, left)).body.data);
    expect(view.role).toBe("SHOP_STAFF");
    expect(view.staff).toHaveLength(0);
    expect(view.canCampaign).toBe(true);
    await send(
      c.token,
      left,
      { ...profile, name: "Updated", language: "hi" },
      "put",
    ).expect(200);
    await send(c.token, left, { ...profile, email: c.email }, "put").expect(
      403,
    );
    await send(c.token, left + "/staff", {
      email: b.email,
      permissions: [],
    }).expect(403);
    await send(
      b.token,
      right + "/staff/" + memberId,
      { permissions: [] },
      "patch",
    ).expect(404);
    await send(b.token, right + "/staff/" + memberId, {}, "delete").expect(404);
    const campaign = (
      id: string,
      shop: string,
      mode: "test" | "production" = "test",
    ) => requireCampaignAccess(store, id, shop, entitlements(mode));
    await campaign(c.id, A);
    await expect(campaign(a.id, A, "production")).rejects.toThrow();
    await expect(campaign(a.id, B)).rejects.toThrow();
    await send(
      a.token,
      left + "/staff/" + memberId,
      { permissions: [] },
      "patch",
    ).expect(200);
    await expect(campaign(c.id, A)).rejects.toThrow();
    await send(c.token, left, profile, "put").expect(403);
    await send(admin, left + "/status", { action: "suspend" }).expect(200);
    await expect(campaign(a.id, A)).rejects.toThrow();
    await campaign(b.id, B);
    await send(a.token, left, profile, "put").expect(403);
    await get(c.token, left).expect(403);
    await send(a.token, left + "/support", {
      subject: "Review",
      body: "Please check suspension",
    }).expect(201);
    const ticket = (await get(admin, "/platform/support")).body.data.items[0]
      ._id;
    await send(admin, right + "/support/" + ticket + "/resolve", {
      reply: "Incorrect tenant",
    }).expect(404);
    await send(a.token, left + "/support/" + ticket + "/resolve", {
      reply: "Bypass",
    }).expect(403);
    await send(admin, left + "/support/" + ticket + "/resolve", {
      reply: "Approved again",
    }).expect(200);
    await send(admin, left + "/status", { action: "reactivate" }).expect(200);
    await campaign(a.id, A);
    await send(a.token, left + "/staff/" + memberId, {}, "delete").expect(200);
    await get(c.token, left).expect(404);
    const details = workspace.parse((await get(a.token, left)).body.data);
    expect(details.support[0]?.reply).toBe("Approved again");
    expect(
      details.notifications.some((n) => n.message.includes("Support replied")),
    ).toBe(true);
    expect((await get(b.token, right)).body.data.support).toHaveLength(0);
    const events = workspace.parse((await get(admin, left)).body.data).activity;
    expect(events.every((event) => event.shopId === A)).toBe(true);
    expect(events.map((event) => event.action)).toEqual(
      expect.arrayContaining([
        "shop.created",
        "staff.invited",
        "staff.accepted",
        "staff.permissions.updated",
        "shop.suspend",
        "shop.reactivate",
        "support.resolved",
        "staff.removed",
      ]),
    );
    expect(
      (await get(admin, "/platform/audit")).body.data.total,
    ).toBeGreaterThan(events.length);
  } finally {
    await f.close();
  }
}, 120000);
