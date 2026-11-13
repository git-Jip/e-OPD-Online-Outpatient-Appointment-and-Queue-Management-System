import assert from "node:assert/strict";
import console from "node:console";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const entry = `
  import React from 'react'; import {createRoot} from 'react-dom/client';
  import {SecretaryAppointmentsPage} from '/src/pages/doctor-secretary/SecretaryAppointmentsPage.jsx';
  import {api} from '/src/services/api.js'; import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<main className="mx-auto max-w-6xl p-4 sm:p-6"><SecretaryAppointmentsPage/></main>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/secretary-concerns-browser"),
  plugins: [{
    name: "secretary-concerns-fixture", enforce: "pre",
    resolveId(id) { if (id === "/concerns-fixture.jsx") return "/__concerns-fixture.jsx"; },
    load(id) {
      if (id === "/__concerns-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(){}";
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/secretary/appointments") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/concerns-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, hmr: false, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "axios"] },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1360, height: 1000 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let concerns = [];
  const writes = [];
  let failLoad = true;
  let failSave = false;
  let offline = false;
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (pathname === "/api/doctor/appointments") return route.fulfill({ json: { appointments: [] } });
    assert.ok(pathname.startsWith("/api/doctor/managed-concerns"), pathname);
    if (request.method() === "GET") {
      if (failLoad) {
        failLoad = false;
        return route.fulfill({ status: 503, json: { message: "Concern choices could not be loaded." } });
      }
      return route.fulfill({ json: { concerns: [...concerns].sort((a, b) => a.label.localeCompare(b.label)) } });
    }
    const payload = request.method() === "DELETE" ? {} : request.postDataJSON();
    writes.push({ method: request.method(), pathname, payload });
    if (failSave) {
      failSave = false;
      return route.fulfill({ status: 409, json: { message: "This concern could not be saved. Try again." } });
    }
    let concern;
    if (request.method() === "POST") {
      concern = { id: `concern-${writes.length}`, label: payload.label, updatedAt: new Date().toISOString() };
      concerns.push(concern);
    } else if (request.method() === "PUT") {
      const id = pathname.split("/").at(-1);
      concern = { ...concerns.find((row) => row.id === id), label: payload.label, updatedAt: new Date().toISOString() };
      concerns = concerns.map((row) => row.id === id ? concern : row);
    } else {
      concerns = concerns.filter((row) => row.id !== pathname.split("/").at(-1));
    }
    return route.fulfill({ json: { concern, message: "Saved", ...(offline ? { offlinePending: true } : {}) } });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const screenshots = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-secretary-concerns-"));
  const list = () => page.getByRole("dialog", { name: "Patient concerns", exact: true });
  const editor = () => page.getByRole("dialog", { name: /^(Add|Edit) concern$/ });
  await page.goto(`${origin}/secretary/appointments`);
  await page.getByRole("button", { name: "Patient concerns", exact: true }).click();
  await expect(list().getByRole("alert")).toContainText("Concern choices could not be loaded.");
  await list().getByRole("button", { name: "Retry", exact: true }).click();
  await expect(list().getByText("No concerns added yet", { exact: true })).toBeVisible();
  await list().getByRole("button", { name: "Add concern", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await editor().getByLabel("Concern name").fill("Other concern");
  await editor().getByRole("button", { name: "Add concern", exact: true }).click();
  await expect(editor().getByRole("alert")).toContainText("already available");
  assert.equal(writes.length, 0);
  await editor().getByLabel("Concern name").fill("  Follow-up   visit  ");
  await editor().getByRole("button", { name: "Add concern", exact: true }).click();
  await expect(list()).toBeVisible();
  assert.equal(writes.at(-1).payload.label, "Follow-up visit");
  await list().getByRole("button", { name: "Follow-up visit", exact: true }).click();
  await editor().getByLabel("Concern name").fill("Follow-up consultation");
  failSave = true;
  await editor().getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(editor().getByRole("alert")).toContainText("Try again.");
  await expect(editor().getByLabel("Concern name")).toHaveValue("Follow-up consultation");
  await editor().getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(list().getByRole("button", { name: "Follow-up consultation", exact: true })).toBeVisible();

  offline = true;
  await list().getByRole("button", { name: "Add concern", exact: true }).click();
  await editor().getByLabel("Concern name").fill("General consultation");
  await editor().getByRole("button", { name: "Add concern", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "saved on this device" })).toBeVisible();
  await expect(list().getByRole("button", { name: "General consultation", exact: true })).toBeVisible();
  await expect(list().getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  await expect(list().getByRole("button", { name: "Remove", exact: true })).toHaveCount(0);
  await page.screenshot({ path: path.join(screenshots, "concerns-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(screenshots, "concerns-mobile.png"), fullPage: true });
  await list().getByRole("button", { name: "General consultation", exact: true }).focus();
  await page.keyboard.press("Enter");
  await editor().getByLabel("Concern name").fill("Unsaved wording");
  await page.screenshot({ path: path.join(screenshots, "concern-editor-mobile.png"), fullPage: true });
  await editor().getByRole("button", { name: "Remove", exact: true }).click();
  const confirmation = page.getByRole("alertdialog", { name: "Remove General consultation?", exact: true });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(editor().getByLabel("Concern name")).toHaveValue("Unsaved wording");
  await expect(editor().getByRole("button", { name: "Remove", exact: true })).toBeFocused();
  await editor().getByRole("button", { name: "Remove", exact: true }).click();
  await confirmation.getByRole("button", { name: "Remove concern", exact: true }).click();
  await expect(list().getByRole("button", { name: "General consultation", exact: true })).toHaveCount(0);
  await expect(list().getByRole("button", { name: "Follow-up consultation", exact: true })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "removed on this device" })).toBeVisible();
  const bounds = await list().boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390);
  await list().getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("button", { name: "Patient concerns", exact: true })).toBeFocused();
  assert.deepEqual(errors, []);
  console.log(`Secretary concern management passed empty/retry, add/edit/remove, saved-device feedback, keyboard and mobile checks. Screenshots: ${screenshots}`);
} finally {
  await browser?.close();
  await server.close();
}
