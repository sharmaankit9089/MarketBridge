import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { fixture } from "../auth-fixture.js";
test("active owner authorizes, checks, reconnects and disconnects a mock account", async ({
  page,
}) => {
  test.setTimeout(120000);
  const f = await fixture();
  const server = f.app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Test API unavailable");
    const email = "owner@example.org",
      password = randomUUID();
    await f.auth.register("Shop owner", email, password);
    const user = await f.store.users.findOneAndUpdate(
      { email },
      { $set: { status: "active" }, $unset: { verify: "" } },
    );
    await f.store.shops.insertOne({
      _id: randomUUID(),
      ownerId: user!._id,
      name: "Demo Repairs",
      category: "Retail",
      description: "",
      address: "New Delhi",
      logo: "",
      email,
      phone: "9999999999",
      publicId: "demo",
      timezone: "Asia/Kolkata",
      language: "en",
      status: "active",
      subscriptionStatus: "inactive",
      integrationStatus: "disconnected",
      onboardingStatus: "subscription",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await page.route("**/api/v1/**", (route) => {
      const url = new URL(route.request().url());
      url.port = String(address.port);
      return route.continue({ url: url.href });
    });
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await page.goto("/#/login");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await click("Sign in");
    await page.getByRole("link", { name: "My shops" }).click();
    await click("Open shop");
    await click("Connect WhatsApp");
    await click("Authorize mock account");
    await expect(
      page.getByText("Mock mode · connected", { exact: true }),
    ).toBeVisible();
    await click("Check connection");
    await click("Reconnect WhatsApp");
    await click("Authorize mock account");
    page.once("dialog", (dialog) => dialog.accept());
    await click("Disconnect");
    await expect(
      page.getByText("Mock mode · disconnected", { exact: true }),
    ).toBeVisible();
  } finally {
    server.close();
    await f.close();
  }
});
