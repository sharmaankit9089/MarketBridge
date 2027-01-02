import { test, expect } from "@playwright/test";
test("public routes, mobile navigation and theme", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Bring customers",
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("link", { name: "Pricing", exact: true }).click();
  await expect(page.getByText(/Mock billing|Razorpay test plans/)).toBeVisible({
    timeout: 15000,
  });
  await page.getByRole("button", { name: "Use dark mode" }).click();
  for (const route of [
    "",
    "features",
    "about",
    "contact",
    "privacy",
    "terms",
    "register",
    "login",
  ]) {
    await page.goto("/#/" + route);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
  await page.goto("/#/admin");
  await expect(page).toHaveURL(/login/);
});
