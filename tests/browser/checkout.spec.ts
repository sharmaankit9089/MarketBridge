import { test, expect } from "@playwright/test";
import { randomUUID, createHmac } from "node:crypto";
import { once } from "node:events";
import { fixture } from "../auth-fixture.js";

test("hosted checkout simulation rejects forged callbacks and waits for provider activation", async ({
  page,
}) => {
  test.setTimeout(90000);
  const f = await fixture(),
    { store, auth, env } = f;
  const server = f.app.listen(0, "127.0.0.1");
  const original = globalThis.fetch;
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw Error("Fixture unavailable");
    const secret = randomUUID(),
      email = "checkout@example.org",
      password = randomUUID();
    Object.assign(env, {
      PAYMENT_PROVIDER_MODE: "razorpay",
      RAZORPAY_KEY_ID: "rzp_test_example",
      RAZORPAY_KEY_SECRET: secret,
      RAZORPAY_WEBHOOK_SECRET: randomUUID(),
    });
    const now = Math.floor(Date.now() / 1000);
    let paid = false;
    const state = {
      id: "sub_demo",
      plan_id: "plan_demo",
      status: "created",
      current_start: null,
      current_end: null,
      charge_at: null,
      paid_count: 0,
      total_count: 12,
    };
    globalThis.fetch = async (input, init) => {
      if (
        String(input) === "https://api.razorpay.com/v1/subscriptions" &&
        init?.method === "POST"
      )
        return Response.json(state);
      if (
        String(input) ===
          "https://api.razorpay.com/v1/subscriptions/sub_demo" &&
        init?.method === "GET"
      )
        return Response.json(
          paid
            ? {
                ...state,
                status: "active",
                current_start: now,
                current_end: now + 2592000,
                charge_at: now + 2592000,
                paid_count: 1,
              }
            : state,
        );
      throw Error("Unexpected external request");
    };
    await auth.register("Store owner", email, password);
    const owner = await store.users.findOneAndUpdate(
      { email },
      { $set: { status: "active" } },
    );
    const shopId = randomUUID();
    await store.shops.insertOne({
      _id: shopId,
      ownerId: owner!._id,
      name: "Test Books",
      category: "Books",
      description: "",
      address: "New Delhi",
      logo: "",
      email,
      phone: "9999999999",
      publicId: "test-books",
      timezone: "Asia/Kolkata",
      language: "en",
      status: "active",
      subscriptionStatus: "inactive",
      integrationStatus: "disconnected",
      onboardingStatus: "subscription",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await store.plans.insertOne({
      _id: randomUUID(),
      mode: "razorpay",
      name: "Trial",
      description: "Test plan",
      priceInPaise: 29900,
      features: ["customers"],
      customerLimit: 1000,
      staffLimit: 1,
      campaignEntitlements: true,
      currency: "INR",
      billingInterval: "monthly",
      version: 1,
      status: "active",
      razorpayPlanId: "plan_demo",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await page.route("**/api/v1/**", (route) => {
      const url = new URL(route.request().url());
      url.port = String(address.port);
      return route.continue({ url: url.href });
    });
    const signature = createHmac("sha256", secret)
      .update("pay_demo|sub_demo")
      .digest("hex");
    await page.route("https://checkout.razorpay.com/**", (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body:
          'let attempts=0;window.Razorpay=class{constructor(o){this.o=o} open(){if(this.o.subscription_id!=="sub_demo"||this.o.key!=="rzp_test_example")throw Error();this.o.handler({razorpay_payment_id:"pay_demo",razorpay_signature:attempts++===0?"bad":"' +
          signature +
          '"})}}',
      }),
    );
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await page.goto("/#/login");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await click("Sign in");
    await page.getByRole("link", { name: "My shops" }).click();
    await click("Open shop");
    await click("Subscription and Billing");
    const verify = () =>
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/billing") &&
          r.request().method() === "POST" &&
          r.request().postDataJSON().action === "verify",
      );
    let checks = 0;
    page.on("request", (r) => {
      if (
        r.url().endsWith("/billing") &&
        r.method() === "POST" &&
        r.postDataJSON().action === "verify"
      )
        checks++;
    });
    const invalid = verify();
    await click("Choose Trial");
    expect((await invalid).status()).toBe(401);
    expect(
      (await store.shops.findOne({ _id: shopId }))?.subscriptionStatus,
    ).toBe("inactive");
    await expect(page.getByText("Signature verification failed")).toBeVisible();
    expect(checks).toBe(1);
    const authorized = verify();
    await click("Open Checkout");
    expect((await authorized).status()).toBe(200);
    expect(
      (await store.shops.findOne({ _id: shopId }))?.subscriptionStatus,
    ).toBe("inactive");
    expect(checks).toBe(2);
    paid = true;
    await click("Open Checkout");
    await expect(page.getByText(/Trial v1 .*active/)).toBeVisible();
    expect(
      (await store.shops.findOne({ _id: shopId }))?.subscriptionStatus,
    ).toBe("active");
  } finally {
    globalThis.fetch = original;
    server.close();
    await f.close();
  }
});
