import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e", testMatch: /offline-(vault|unlock|sync|staff-registration|secretary-queue|secretary-queue-core|secretary-modules|doctor-diagnosis|cash|qualification|dashboard)\.spec\.js/, fullyParallel: false, workers: 1,
  reporter: "list", timeout: 45000,
  use: { baseURL: "http://127.0.0.1:4178", browserName: "chromium", channel: "chrome", headless: true,
    serviceWorkers: "allow", trace: "retain-on-failure" },
  // No API server, clinic database or external identity fixtures are started.
  webServer: { command: "npm run build && npm --prefix client run preview -- --host 127.0.0.1 --port 4178 --strictPort",
    url: "http://127.0.0.1:4178/offline", reuseExistingServer: false, timeout: 120000 },
});
