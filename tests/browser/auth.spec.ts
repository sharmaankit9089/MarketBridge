import { checkLayout } from "./layout.js";
import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { fixture } from "../auth-fixture.js";
test("register, verify, sign in, reload, sign out and recover", async ({
  page,
}) => {
  test.setTimeout(90000);
  const f = await fixture();
  const server = f.app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw Error("Test server unavailable");
    await page.route("**/api/v1/**", (route) => {
      const url = new URL(route.request().url());
      url.port = String(address.port);
      return route.continue({ url: url.href });
    });
    const password = randomUUID(),
      email = "test@example.org";
    const fill = (name: string, value: string) =>
      page.getByLabel(name, { exact: true }).fill(value);
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await page.goto("/#/register");
    await fill("Full name", "Demo Owner");
    await fill("Email address", email);
    await fill("Password", password);
    await click("Register");
    await expect(page.getByRole("status")).toContainText("eligible");
    await page.goto("/#/verify?token=" + (await f.token("verify")));
    await click("Verify email");
    await expect(page.getByRole("status")).toContainText("verified");
    await page.getByRole("link", { name: "Sign in" }).click();
    await fill("Email address", email);
    await fill("Password", password);
    await click("Sign in");
    await expect(page.getByText(email)).toBeVisible();
    await page.reload();
    await expect(page.getByText(email)).toBeVisible();
    await click("Sign out");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await fill("Email address", email);
    await click("Send reset link");
    await expect(page.getByRole("status")).toContainText("eligible");
    await page.goto("/#/reset?token=" + (await f.token("reset")));
    await fill("New password", randomUUID());
    await click("Reset password");
    await expect(page.getByRole("status")).toContainText("Password updated");
  } finally {
    server.close();
    await f.close();
  }
});

test("owner creates shop and requests approval, admin approves and resolves ticket", async ({
  page,
}) => {
  test.setTimeout(90000);
  const f = await fixture();
  const server = f.app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw Error("Test server unavailable");
    await page.route("**/api/v1/**", (route) => {
      const url = new URL(route.request().url());
      url.port = String(address.port);
      return route.continue({ url: url.href });
    });
    const password = randomUUID(),
      email = "test@example.org";
    const fill = (name: string, value: string) =>
      page.getByLabel(name, { exact: true }).fill(value);
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();

    await f.auth.register("Owner", email, password);
    await f.store.users.updateOne(
      { email },
      { $set: { status: "active" }, $unset: { verify: "" } },
    );
    await page.goto("/#/login");
    await fill("Email address", email);
    await fill("Password", password);
    await click("Sign in");
    await page.getByRole("link", { name: "My shops" }).click();
    await page.getByLabel("Business name", { exact: true }).waitFor();
    await checkLayout(page);
    await fill("Business name", "Demo Workshop");
    await fill("Public ID", "demo-workshop");
    await fill("Category", "Repairs");
    await fill("Business email", email);
    await fill("Phone", "9876543210");
    await fill("Address", "Delhi, India");
    await click("Create shop");
    await click("Notifications");
    await expect(
      page.getByText("Profile submitted for approval."),
    ).toBeVisible();
    await click("Help and Support");
    await fill("Subject", "Approval status");
    await fill("Request", "When will my review finish?");
    await click("Send request");
    await expect(page.getByText("When will my review finish?")).toBeVisible();
    await page.getByRole("link", { name: "Account" }).click();
    await click("Sign out");

    await fill("Email address", f.env.SUPER_ADMIN_EMAIL!);
    await fill("Password", f.env.SUPER_ADMIN_PASSWORD!);
    await click("Sign in");
    await page.getByRole("link", { name: "Manage businesses" }).click();
    for (const name of [
      "Integration Health",
      "Subscriptions",
      "Campaign Monitoring",
      "Platform Settings",
      "Payments",
      "Support Tickets",
    ]) {
      await click(name);
      await expect(page.locator(".desk>header strong")).toHaveText(name);
      await expect(page.locator(".shops section").first()).toBeVisible();
    }
    await click("Businesses");
    await page.getByRole("button", { name: "Open shop" }).waitFor();
    await checkLayout(page);
    await click("Open shop");
    await page.getByRole("button", { name: /approve shop/i }).click();
    await expect(
      page.getByRole("button", { name: /suspend shop/i }),
    ).toBeVisible();
    await fill("Reply", "Ready for setup");
    await click("Resolve request");
    await expect(page.getByText("Ready for setup")).toBeVisible();
    await click("Audit log");
    await expect(page.getByText(/shop\.approve/)).toBeVisible();
    await click("Subscription Plans");
    await page.getByText("Create a monthly plan", { exact: true }).click();
    await checkLayout(page);
    await fill("Plan name", "Starter");
    await fill("Plan description", "Monthly access");
    await click("Publish plan");
    await expect(
      page.getByRole("button", { name: "Archive Starter" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Account", exact: true }).click();
    await click("Sign out");
    await fill("Email address", email);
    await fill("Password", password);
    await click("Sign in");
    await page.getByRole("link", { name: "My shops" }).click();
    await page.getByRole("button", { name: "Open shop" }).waitFor();
    await checkLayout(page);
    await click("Open shop");
    await expect(page.getByText("Total customers")).toBeVisible();
    await checkLayout(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      page.getByRole("navigation", { name: "Shop navigation" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    for (const name of ["Settings", "Team", "Analytics", "Overview"]) {
      await click(name);
      await expect(page.locator(".desk>header strong")).toHaveText(name);
    }
    await click("Subscription and Billing");
    await checkLayout(page);
    await click("Choose Starter");
    await click("Authorize mock payment");
    await expect(page.getByText(/Starter v1 · active/)).toBeVisible();
    await click("Simulate failed payment");
    await expect(page.getByText(/Payment failed\./)).toBeVisible();
    await click("Simulate renewal");
    await expect(page.getByText(/Starter v1 · active/)).toBeVisible();
    await click("Simulate expiry");
    await expect(page.getByText(/Starter v1 .*expired/)).toBeVisible();
    await click("Customers");
    await expect(
      page.getByRole("button", { name: "Export CSV" }),
    ).toBeVisible();
    await checkLayout(page);
    const download = page.waitForEvent("download", { timeout: 15000 });
    await click("Export CSV");
    expect((await download).suggestedFilename()).toBe("customers.csv");
  } finally {
    server.close();
    await f.close();
  }
});
