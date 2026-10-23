import { defineConfig } from "@playwright/test";
import process from "node:process";
import existing from "./playwright.config.js";

// Qualification owns separate ports and refuses to reuse a running clinic app.
// Its parent runner supplies only the disposable test database and integrations.
export default defineConfig({ ...existing, workers: 1,
  use: { ...existing.use, baseURL: "http://127.0.0.1:5179" },
  webServer: [
    { command: "npm run dev:server", url: "http://127.0.0.1:4009/api/health", reuseExistingServer: false, timeout: 120000,
      env: { ...process.env, PORT: "4009", CLIENT_URL: "http://127.0.0.1:5179" } },
    { command: "npm --prefix client run dev -- --host 127.0.0.1 --port 5179 --strictPort", url: "http://127.0.0.1:5179/login", reuseExistingServer: false, timeout: 120000,
      env: { ...process.env, VITE_API_URL: "http://127.0.0.1:4009/api" } },
  ],
});
