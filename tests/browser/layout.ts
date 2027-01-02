import { expect, type Page } from "@playwright/test";

export async function checkLayout(page: Page) {
  await expect(
    page.getByRole("button", { name: /use (dark|light) mode/i }),
  ).toHaveCount(0);
  const initial = page.viewportSize()!;
  for (const [width, height] of [
    [280, 653],
    [320, 568],
    [390, 844],
    [667, 375],
    [768, 1024],
    [960, 600],
    [961, 600],
    [1024, 768],
    [1366, 768],
    [1920, 1080],
    [2560, 1440],
    [3840, 2160],
  ] as const) {
    await page.setViewportSize({ width, height });
    const issues = await page.evaluate(() => {
      const errors: string[] = [];
      if (document.documentElement.scrollWidth > innerWidth)
        errors.push("Page overflows");
      for (const el of document.querySelectorAll<HTMLElement>(
        ".shops, .shops section, .numbers > div, .chart, .hero, .top, .actions, .auth-view section, .benefits article, .status-view, .datarow, .shops form",
      )) {
        if (el.scrollWidth > el.clientWidth + 1)
          errors.push(el.className || el.tagName);
      }
      const viewport = document.documentElement.clientWidth;
      for (const wrap of document.querySelectorAll(".public .wrap")) {
        const { left, right } = wrap.getBoundingClientRect();
        if (left > 96 || Math.abs(viewport - right - left) > 1)
          errors.push("Public margins are too wide or uneven");
        if (viewport === 1366 && Math.abs(left - 93) > 1)
          errors.push("Laptop margin changed");
      }
      const main = document.querySelector(".shops")?.getBoundingClientRect();
      if (main) {
        const desk = document.querySelector(".desk")!.getBoundingClientRect();
        if (main.left - desk.left > 64 || desk.right - main.right > 64)
          errors.push("Workspace margins are too wide");
        const first = document
          .querySelector(".desk > header > :first-child")!
          .getBoundingClientRect();
        const last = document
          .querySelector(".desk > header > :last-child")!
          .getBoundingClientRect();
        if (
          Math.abs(first.left - main.left) > 1 ||
          Math.abs(last.right - main.right) > 1
        )
          errors.push("Header and workspace edges differ");
      }
      return errors;
    });
    expect(issues, page.url().split("?")[0] + " at " + width).toEqual([]);
  }
  await page.setViewportSize(initial);
}
