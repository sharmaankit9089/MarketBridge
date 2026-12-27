import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/browser",
  use: { baseURL: "http://localhost:5173" },
  webServer: [
    {
      command: "node apps/api/dist/server.js",
      url: "http://localhost:5000/api/v1/health/ready",
      reuseExistingServer: true,
    },
    {
      command: "pnpm --filter @mb/web dev",
      url: "http://localhost:5173",
      reuseExistingServer: true,
    },
  ],
});
