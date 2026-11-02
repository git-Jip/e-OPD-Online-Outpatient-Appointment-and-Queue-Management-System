import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testIgnore: /(?:connection-required|pwa-install|pwa-updates)\.spec\.js/,
  fullyParallel: false,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:5173",
    browserName: "chromium",
    channel: "chrome",
    headless: true,
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "npm run dev:server",
      url: "http://127.0.0.1:4000/api/health",
      reuseExistingServer: true,
      timeout: 120000,
    },
    {
      command: "npm --prefix client run dev -- --host 127.0.0.1",
      url: "http://127.0.0.1:5173/login",
      reuseExistingServer: true,
      timeout: 120000,
    },
  ],
});
