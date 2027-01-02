import { checkLayout } from "./layout.js";
import { test, expect } from "@playwright/test";
test("public routes, mobile navigation and light appearance", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => localStorage.setItem("mb-theme", "dark"));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Bring customers",
  );
  await expect(page.locator(".public")).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("link", { name: "Pricing", exact: true }).click();
  await expect(page.getByText(/Mock billing|Razorpay test plans/)).toBeVisible({
    timeout: 15000,
  });
  await checkLayout(page);
  for (const route of [
    "",
    "features",
    "about",
    "contact",
    "privacy",
    "terms",
    "register",
    "login",
    "status",
  ]) {
    await page.goto("/#/" + route);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator("html")).toHaveCSS(
      "color-scheme",
      /^(only light|light only)$/,
    );
    await checkLayout(page);
  }
  await page.goto("/#/admin");
  await expect(page).toHaveURL(/login/);
});
