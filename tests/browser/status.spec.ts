import { test, expect } from "@playwright/test";
test("reports an outage then retries against the real API", async ({
  page,
}) => {
  await page.route("**/api/v1/health/ready", (route) => route.abort(), {
    times: 1,
  });
  await page.goto("/#/status");
  await expect(page.getByRole("status")).toHaveText("Services unavailable");
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.getByRole("status")).toHaveText("Services ready");
});
