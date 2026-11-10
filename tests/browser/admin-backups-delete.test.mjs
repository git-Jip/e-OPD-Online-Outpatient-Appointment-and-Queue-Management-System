// Run from the repository root: node tests/browser/admin-backups-delete.test.mjs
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
const directory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-backup-selection-"));
const entry = `
  import React from 'react';import {createRoot} from 'react-dom/client';
  import {AdminBackupPage} from '/src/pages/administrator/AdminBackupPage.jsx';
  import {api} from '/src/services/api.js';import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<main className="mx-auto max-w-7xl p-4 sm:p-6"><AdminBackupPage/></main>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: directory, logLevel: "error",
  plugins: [{ name: "isolated-backup-selection", enforce: "pre",
    resolveId(id) { if (id === "/backup-selection.jsx") return "/__backup-selection.jsx"; },
    load(id) {
      if (id === "/__backup-selection.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect,useRef} from 'react';
        export function useRealtimeRefresh(callback){const current=useRef(callback);current.current=callback;
          useEffect(()=>{const refresh=()=>current.current();window.addEventListener('backup-fixture-refresh',refresh);
            return()=>window.removeEventListener('backup-fixture-refresh',refresh)},[])}
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/admin/backups") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/backup-selection.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()], resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, directory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "axios"] },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const errors = [];
  const unexpected = [];
  const deletions = [];
  let reads = 0;
  page.on("pageerror", error => errors.push(error.message));
  const fixture = (id, status) => ({ id, status, fileName: `e-opd-backup-${id}.dump.enc`, fileSize: "659970",
    createdAt: "2026-11-09T16:34:56.000Z", errorMessage: status === "FAILED" ? "Earlier backup attempt failed." : null });
  let records = [fixture("one", "COMPLETED"), fixture("two", "FAILED"), fixture("three", "RESTORED"), fixture("four", "PENDING"), fixture("five", "COMPLETED")];
  let releaseFailure;
  const failureGate = new Promise(resolve => { releaseFailure = resolve; });
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/admin/backups" && request.method() === "GET") {
      reads++;
      return route.fulfill({ json: { backups: records } });
    }
    if (url.pathname === "/api/admin/backups" && request.method() === "DELETE") {
      const { backupIds } = request.postDataJSON();
      deletions.push(backupIds);
      if (deletions.length === 1) {
        await failureGate;
        return route.fulfill({ status: 503, json: { message: "Deletion is temporarily unavailable." } });
      }
      const deletedIds = deletions.length === 2 ? ["one"] : backupIds;
      records = records.filter(record => !deletedIds.includes(record.id));
      return route.fulfill({ json: { deletedIds, failures: deletions.length === 2 ? [{ id: "two", message: "The backup file is in use. Try again." }] : [] } });
    }
    if (url.pathname === "/api/admin/backups" && request.method() === "POST") {
      const backup = fixture("six", "COMPLETED");
      records = [backup, ...records];
      return route.fulfill({ json: { backup } });
    }
    if (url.pathname === "/api/admin/backups/three/download" && request.method() === "GET") {
      return route.fulfill({ contentType: "application/octet-stream", body: "fictional encrypted backup" });
    }
    unexpected.push(`${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 500, json: { message: "Unexpected fixture request." } });
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/admin/backups`);
  const row = id => page.getByRole("row").filter({ hasText: `e-opd-backup-${id}.dump.enc` });
  const checkbox = id => page.getByRole("checkbox", { name: `Select e-opd-backup-${id}.dump.enc`, exact: true });
  const selectAll = page.getByRole("checkbox", { name: "Select all deletable backups", exact: true });
  const remove = page.getByRole("button", { name: "Delete selected", exact: true });
  const dialog = page.getByRole("alertdialog");
  await expect(checkbox("one")).toBeVisible();
  await expect(remove).toBeDisabled();
  await expect(checkbox("four")).toBeDisabled();
  await checkbox("one").check();
  await checkbox("two").check();
  await expect(selectAll).toHaveJSProperty("indeterminate", true);
  await selectAll.check();
  await expect(page.getByText("4 selected", { exact: true })).toBeVisible();
  await expect(checkbox("four")).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Clear selection", exact: true })).toHaveCount(0);
  await selectAll.uncheck();
  await expect(remove).toBeDisabled();
  await checkbox("one").check();
  await checkbox("two").check();
  await remove.click();
  await expect(dialog).toContainText("Permanently delete 2 selected backups");
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await dialog.press("Escape");
  await expect(dialog).toHaveCount(0);
  assert.deepEqual(deletions, []);
  await expect(checkbox("one")).toBeChecked();
  await remove.click();
  await dialog.getByRole("button", { name: "Delete backups", exact: true }).click();
  await expect.poll(() => deletions.length).toBe(1);
  const readsBeforeRefresh = reads;
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("backup-fixture-refresh")));
  assert.equal(reads, readsBeforeRefresh);
  await expect(page.getByRole("button", { name: "Create backup", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
  await expect(checkbox("one")).toBeDisabled();
  await dialog.press("Escape");
  await expect(dialog).toBeVisible();
  releaseFailure();
  await expect(dialog.getByRole("alert")).toContainText("Deletion is temporarily unavailable.");
  await expect(checkbox("one")).toBeChecked();
  await dialog.getByRole("button", { name: "Delete backups", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row("one")).toHaveCount(0);
  await expect(checkbox("two")).toBeChecked();
  await expect(row("three")).toBeVisible();
  await expect(page.getByText("1 selected", { exact: true })).toBeVisible();
  await expect(page.getByText(/1 backup could not be deleted/u)).toBeVisible();
  assert.deepEqual(deletions, [["one", "two"], ["one", "two"]]);
  await remove.click();
  await dialog.getByRole("button", { name: "Delete backups", exact: true }).click();
  await expect(row("two")).toHaveCount(0);
  await expect(remove).toBeDisabled();
  assert.deepEqual(deletions.at(-1), ["two"]);
  const download = page.waitForEvent("download");
  await row("three").getByRole("button", { name: "Download", exact: true }).click();
  assert.equal((await download).suggestedFilename(), "e-opd-backup-three.dump.enc");
  await page.getByRole("button", { name: "Create backup", exact: true }).click();
  await expect(row("six")).toBeVisible();
  await checkbox("three").check();
  records = records.filter(record => record.id !== "three");
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("backup-fixture-refresh")));
  await expect(row("three")).toHaveCount(0);
  await expect(remove).toBeDisabled();
  await page.screenshot({ path: path.join(directory, "backup-selection-desktop.png"), fullPage: true });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
    await checkbox("five").check();
    await remove.click();
    await expect(dialog).toBeVisible();
    await page.screenshot({ path: path.join(directory, `backup-delete-${width}.png`), fullPage: true });
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await checkbox("five").uncheck();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  console.log(`Backup browser checks passed: individual/select-all selection, pending exclusion, cancel, busy lock, failure/retry, partial deletion, refresh, download/create, and mobile dialogs. Screenshots: ${directory}`);
} finally {
  await browser?.close();
  await server.close();
}
