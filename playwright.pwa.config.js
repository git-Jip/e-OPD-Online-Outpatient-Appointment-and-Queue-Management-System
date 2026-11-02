import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e", testMatch: /(?:connection-required|pwa-install|pwa-updates)\.spec\.js/,
  fullyParallel: false, workers: 1, reporter: "list", timeout: 30000,
  use: { baseURL: "http://127.0.0.1:4178", browserName: "chromium", channel: "chrome",
    headless: true, serviceWorkers: "allow", trace: "retain-on-failure" },
  // Static production PWA only; no database, identity provider or production server.
  webServer: { command: "npm --prefix client run preview -- --host 127.0.0.1 --port 4178 --strictPort",
    url: "http://127.0.0.1:4178", reuseExistingServer: false, timeout: 30000 },
});
