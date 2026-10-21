import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/lan-browser", testMatch: /lan-device\.spec\.js/,
  fullyParallel: false, workers: 1, reporter: "list", timeout: 30000,
  use: { browserName: "chromium", channel: "chrome", headless: true },
});
