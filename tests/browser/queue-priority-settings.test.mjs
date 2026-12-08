// Run from the repository root: node tests/browser/queue-priority-settings.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import console from "node:console";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const cache = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-queue-settings-"));
assert.equal(path.dirname(cache), os.tmpdir());
assert.ok(path.basename(cache).startsWith("eopd-queue-settings-"));
const artifacts = path.join(root, "node_modules/.cache/queue-priority-settings");
await fs.mkdir(artifacts, { recursive: true });
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter} from 'react-router-dom';
  import {SecretaryQueuePage} from '/src/pages/doctor-secretary/SecretaryQueuePage.jsx';
  import {api} from '/src/services/api.js';
  import {setPwaConnectionAvailable} from '/src/services/pwaActivity.js';
  import {setPwaOfflineConnectionAvailable} from '/src/services/pwaOffline/index.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  // Mirror the app-level connectivity updates normally supplied by PwaExperience.
  const connection=()=>{setPwaConnectionAvailable(navigator.onLine);setPwaOfflineConnectionAvailable(navigator.onLine);};
  window.addEventListener('online',connection);window.addEventListener('offline',connection);
  createRoot(document.getElementById('root')).render(
    <MemoryRouter><main className="mx-auto max-w-7xl p-4 sm:p-6"><SecretaryQueuePage/></main></MemoryRouter>
  );
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: cache, logLevel: "error",
  plugins: [{
    name: "isolated-queue-settings", enforce: "pre",
    resolveId(id) { if (id === "/queue-settings-fixture.jsx") return "/__queue-settings-fixture.jsx"; },
    load(id) {
      if (id === "/__queue-settings-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect,useRef} from 'react';
        export function useRealtimeRefresh(callback){
          const current=useRef(callback);current.current=callback;
          useEffect(()=>{const refresh=()=>current.current();window.addEventListener('fixture-refresh',refresh);
            return()=>window.removeEventListener('fixture-refresh',refresh);},[]);
        }
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/secretary/queue") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/queue-settings-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, cache, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Manila" });
  await page.clock.install({ time: new Date("2026-12-08T09:00:00+08:00") });
  const errors = [], unexpected = [], writes = [];
  let interval = 3, saveGate, releaseSave;
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/**", async route => {
    const request = route.request(), url = new URL(request.url());
    if (request.method() === "GET" && url.pathname === "/api/doctor/appointments") {
      return route.fulfill({ json: { appointments: [], queueSession: null, priorityInterval: interval } });
    }
    if (request.method() === "PATCH" && url.pathname === "/api/doctor/queue-priority-settings") {
      const input = request.postDataJSON(); writes.push(input);
      if (saveGate) await saveGate;
      if (input.expectedPriorityInterval !== interval) return route.fulfill({ status: 409, json: { message: "The priority interval changed. Close and reopen settings to review the latest value." } });
      interval = input.priorityInterval;
      return route.fulfill({ json: { priorityInterval: interval, affectedSessions: 0 } });
    }
    unexpected.push(`${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 500, json: { message: "Unexpected fixture request." } });
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/secretary/queue`);
  const settings = page.getByRole("button", { name: /Queue settings/ });
  await expect(settings).toBeEnabled();
  await expect(settings).toContainText("Every 3");
  await expect(page.getByRole("heading", { name: "No patients in this queue" })).toBeVisible();
  await page.screenshot({ path: path.join(artifacts, "queue-settings-button-desktop.png"), fullPage: true });
  await settings.click();
  const dialog = page.getByRole("dialog", { name: "Priority queue settings" });
  const field = dialog.getByRole("spinbutton", { name: "Priority interval" });
  const save = dialog.getByRole("button", { name: "Save changes", exact: true });
  await expect(field).toHaveValue("3");
  for (const invalid of ["1", "101", "2.5", ""]) {
    await field.fill(invalid); await save.click(); assert.equal(writes.length, 0);
  }
  await field.fill("2");
  await expect(dialog.getByText("One priority patient after 1 regular patient.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0); assert.equal(writes.length, 0);
  await expect(settings).toContainText("Every 3");
  await settings.click();
  await field.fill("4");
  interval = 5;
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("fixture-refresh")));
  await expect(settings).toContainText("Every 5");
  await expect(field).toHaveValue("4", "A background refresh must not replace an unsaved draft.");
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("Close and reopen");
  assert.deepEqual(writes, [{ priorityInterval: 4, expectedPriorityInterval: 3 }]);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await settings.click(); await expect(field).toHaveValue("5");
  await field.fill("2");
  saveGate = new Promise(resolve => { releaseSave = resolve; });
  await save.evaluate(button => { button.click(); button.click(); });
  await expect.poll(() => writes.length).toBe(2);
  await expect(dialog.getByRole("button", { name: "Saving...", exact: true })).toBeDisabled();
  releaseSave(); saveGate = null;
  await expect(dialog).toHaveCount(0);
  await expect(settings).toContainText("Every 2");
  assert.deepEqual(writes[1], { priorityInterval: 2, expectedPriorityInterval: 5 });
  assert.equal(writes.length, 2);
  await page.reload(); await expect(settings).toContainText("Every 2");
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await settings.click();
    await expect(dialog).toBeVisible();
    assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth));
    await page.screenshot({ path: path.join(artifacts, `queue-settings-dialog-${width}.png`), fullPage: true });
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  }
  await page.context().setOffline(true);
  await expect(settings).toBeDisabled();
  assert.equal(writes.length, 2);
  await page.context().setOffline(false);
  await expect(settings).toBeEnabled();
  await page.getByLabel("Queue date", { exact: true }).fill("2026-12-07");
  await expect(settings).toHaveCount(0);
  assert.deepEqual(unexpected, []); assert.deepEqual(errors, []);
  console.log("Queue settings browser: empty queue, cancel, validation, stale edits, single save, reload, offline and mobile layouts passed.");
  console.log(`Screenshots: ${artifacts}`);
} finally {
  await browser?.close();
  await server.close();
  // Delete only the verified directory created for this fixture.
  await fs.rm(cache, { recursive: true, force: true });
}
