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
    await fill("Business name", "Demo Workshop");
    await fill("Public ID", "demo-workshop");
    await fill("Category", "Repairs");
    await fill("Business email", email);
    await fill("Phone", "9876543210");
    await fill("Address", "Delhi, India");
    await click("Create shop");
    await expect(
      page.getByText("Profile submitted for approval."),
    ).toBeVisible();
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
  } finally {
    server.close();
    await f.close();
  }
});
