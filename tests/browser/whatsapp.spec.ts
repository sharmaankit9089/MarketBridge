import { test, expect } from "@playwright/test";
import { createHmac, randomUUID } from "node:crypto";
import { once } from "node:events";
import { fixture, testGrant } from "../auth-fixture.js";
test("active owner authorizes, checks, reconnects and disconnects a mock account", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await fixture();
  const stop = await f.webhooks();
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
      billing: testGrant(),
      subscriptionStatus: "active",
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
    await click("WhatsApp Integration");
    await click("Connect WhatsApp");
    await click("Authorize mock account");
    await expect(
      page.getByText("Mock mode · connected", { exact: true }),
    ).toBeVisible();
    await click("WhatsApp Templates");
    await click("Sync templates");
    await expect(
      page.getByText("MARKETING · APPROVED", { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await click("Select for marketing");
    await expect(
      page.getByRole("button", { name: "Selected for marketing" }),
    ).toBeVisible();
    await click("New template");
    await page.getByLabel("Template name").fill("new_offer");
    await page.getByLabel("Message body").fill("Hello {{1}}, visit us today!");
    await page.getByLabel(/Variable examples/).fill("Priya");
    await expect(page.getByText("Hello Priya, visit us today!")).toBeVisible();
    await click("Save draft");
    await click("Submit for approval");
    await expect(
      page.getByText("MARKETING · PENDING", { exact: true }),
    ).toBeVisible();
    await click("QR Codes");
    await click("Generate QR code");
    const preview = page.getByRole("img", { name: "WhatsApp QR preview" });
    await expect(preview).toBeVisible();
    for (const format of ["PNG", "SVG"]) {
      const pending = page.waitForEvent("download");
      await page.getByText("Download " + format).click();
      expect((await pending).suggestedFilename()).toBe(
        "whatsapp." + format.toLowerCase(),
      );
    }
    await page.emulateMedia({ media: "print" });
    await expect(preview).toBeVisible();
    await expect(page.getByText("Refresh customers")).toBeHidden();
    await page.emulateMedia({ media: "screen" });
    const account = (await f.store.whatsapp.findOne({}))!;
    const qr = (await f.store.qr.findOne({ shopId: account.shopId }))!;
    const body = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          id: account.wabaId,
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: account.phoneNumberId },
                contacts: [
                  { wa_id: "919123456789", profile: { name: "Asha" } },
                ],
                messages: [
                  {
                    from: "919123456789",
                    timestamp: String(Math.floor(Date.now() / 1000)),
                    id: randomUUID(),
                    type: "text",
                    text: { body: qr.message },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    const response = await fetch(
      "http://127.0.0.1:" + address.port + "/api/v1/webhooks/whatsapp",
      {
        method: "POST",
        body,
        headers: {
          "Content-Type": "application/json",
          "X-Hub-Signature-256":
            "sha256=" +
            createHmac("sha256", f.env.META_APP_SECRET)
              .update(body)
              .digest("hex"),
        },
      },
    );
    expect(response.status).toBe(200);
    await expect
      .poll(
        () => f.store.customers.countDocuments({ shopId: account.shopId }),
        { timeout: 20000 },
      )
      .toBe(1);
    await click("Customers");
    await click("Refresh customers");
    await click("Asha");
    await expect(page.getByText("Marketing consent history")).toBeVisible();
    await expect(page.getByText(/qr · v2/)).toBeVisible();
    await page.getByLabel("Tags, separated by commas").fill("Regular");
    await click("Save tags");
    await expect(page.getByRole("cell", { name: "Regular" })).toBeVisible();
    await click("Broadcast Campaigns");
    await click("New campaign");
    await page.getByLabel("Campaign name").fill("Friday sale");
    await click("Continue campaign");
    await page
      .getByRole("combobox", { name: /Approved template/ })
      .selectOption({ index: 1 });
    await click("Continue campaign");
    await page.getByLabel("Audience tag").fill("Regular");
    await click("Continue campaign");
    await expect(page.getByText(/Hi Asha/)).toBeVisible();
    await click("Continue campaign");
    await click("Continue campaign");
    await click("Send mock campaign");
    await click("Cancel unsent");
    await expect(
      page.locator("article").filter({ hasText: "Friday sale" }),
    ).toContainText("CANCELLED");
    await click("Customers");
    await click("Asha");
    for (const format of ["CSV", "Excel"]) {
      const responsePromise = page.waitForResponse(
        (response) =>
          response.request().method() === "GET" &&
          response.url().includes("format="),
      );
      const pending = page
        .waitForEvent("download", { timeout: 25000 })
        .catch(() => null);
      await click("Export " + format);
      expect((await responsePromise).status(), format).toBe(200);
      expect((await pending)?.suggestedFilename()).toBe(
        format === "CSV" ? "customers.csv" : "customers.xlsx",
      );
    }
    page.once("dialog", (dialog) => dialog.accept());
    await click("Delete customer");
    await expect(page.getByText(/No customers yet/)).toBeVisible();
    await click("WhatsApp Integration");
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
    await stop();
    await f.close();
  }
});
