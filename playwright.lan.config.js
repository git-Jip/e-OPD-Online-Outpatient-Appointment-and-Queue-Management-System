import { defineConfig } from "@playwright/test";
import { loadEnvFile } from "node:process";
try { loadEnvFile("server/.env"); } catch { /* Explicit LAN_TEST_ADMIN_URL also works. */ }

export default defineConfig({
  testDir: "./tests/lan-browser", testMatch: /(?:shared-clinic|reconciliation|expired-review)\.spec\.js/,
  fullyParallel: false, workers: 1, reporter: "list", timeout: 120000,
  use: { browserName: "chromium", channel: "chrome", headless: true },
});
