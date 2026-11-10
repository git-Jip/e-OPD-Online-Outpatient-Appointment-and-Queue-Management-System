// Run from the repository root: node tests/browser/admin-audit-trail.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";
import { nativeSelect, selectDropdown } from "../helpers/searchableSelect.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-admin-audit-"));
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {AdminAuditPage} from '/src/pages/administrator/AdminAuditPage.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(
    <main className="mx-auto max-w-7xl p-4 sm:p-6"><AdminAuditPage/></main>
  );
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{
    name: "isolated-admin-audit", enforce: "pre",
    resolveId(id) { if (id === "/admin-audit-fixture.jsx") return "/__admin-audit-fixture.jsx"; },
    load(id) {
      if (id === "/__admin-audit-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect,useRef} from 'react';
        export function useRealtimeRefresh(callback){
          const current=useRef(callback);current.current=callback;
          useEffect(()=>{const refresh=()=>current.current();window.addEventListener('audit-fixture-refresh',refresh);
            return()=>window.removeEventListener('audit-fixture-refresh',refresh)},[]);
        }
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/admin/audit-trail") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/admin-audit-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, temporaryDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "axios"] },
});

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  // The clinic has already entered the new year while this browser is still in December.
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "America/Los_Angeles" });
  await page.clock.setFixedTime(new Date("2026-12-31T16:30:00.000Z"));
  const errors = [];
  const reads = [];
  const unexpected = [];
  page.on("pageerror", error => errors.push(error.message));
  const record = (index, outcome, action) => ({
    id: `audit-${index}`, action, entityType: "USER", entityId: `record-${index}`,
    actor: { id: `actor-${index}`, name: `Example administrator ${index}`, email: `admin-${index}@example.test` },
    actorLabel: `Example administrator ${index}`, actorRole: "ADMIN", outcome,
    reason: "Fixture review reason.", changedFields: ["status"], requestId: `request-${index}`,
    ipAddress: "192.0.2.8", userAgent: "Example browser",
    oldValues: { status: "INACTIVE" }, newValues: { status: "ACTIVE" }, createdAt: "2026-11-08T16:30:00.000Z",
  });
  const firstPage = [record(1, "SUCCESS", "USER_STATUS_CHANGED"), record(2, "FAILED", "AUTH_SIGN_IN_FAILED"),
    record(3, "DENIED", "AUTH_ACCESS_DENIED"), record(4, "UNKNOWN", "USER_CREATED")];
  const secondPage = [record(5, "SUCCESS", "ROLE_PERMISSIONS_UPDATED")];
  const filteredPage = [record(6, "DENIED", "AUTH_ACCESS_DENIED")];
  let failNext = true;
  let failFilters = true;
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== "GET" || url.pathname !== "/api/admin/audit-trail") {
      unexpected.push(`${request.method()} ${url.pathname}`);
      return route.fulfill({ status: 500, json: { message: "Unexpected audit fixture request." } });
    }
    const query = Object.fromEntries(url.searchParams);
    reads.push(query);
    assert.equal(query.exact, "true");
    assert.equal(query.limit, "20");
    assert.equal(query.period, undefined);
    const filtered = query.outcome === "DENIED";
    if (query.cursor && failNext || filtered && failFilters) {
      if (query.cursor) failNext = false;
      if (filtered) failFilters = false;
      return route.fulfill({ status: 503, json: { message: "Audit records are temporarily unavailable." } });
    }
    const auditTrails = filtered ? filteredPage : query.cursor ? secondPage : firstPage;
    return route.fulfill({ json: { auditTrails, nextCursor: !filtered && !query.cursor ? "cursor-page-two" : null,
      filters: { actions: ["USER_STATUS_CHANGED", "AUTH_ACCESS_DENIED"], entityTypes: ["USER"] } } });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(`${origin}/admin/audit-trail`);
  await expect(page.getByRole("heading", { name: "Audit trail", exact: true })).toBeVisible();
  const entries = page.getByRole("article");
  const next = page.getByRole("button", { name: "Next page of audit entries", exact: true });
  const previous = page.getByRole("button", { name: "Previous page of audit entries", exact: true });
  const retry = page.getByRole("button", { name: "Retry loading audit records", exact: true });
  const apply = page.getByRole("button", { name: "Apply", exact: true });
  const period = page.getByRole("combobox", { name: "Period", exact: true });
  const moreFilters = page.locator("form summary");
  await expect(entries).toHaveCount(4);
  assert.deepEqual(reads.at(-1), { limit: "20", exact: "true" });
  await expect(page.getByRole("combobox")).toHaveCount(3);
  const detailedControls = page.locator('form details input[role="combobox"]');
  await expect(detailedControls).toHaveCount(3);
  for (const control of await detailedControls.all()) await expect(control).toBeHidden();
  await expect(page.getByLabel("Entries per page", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Date from", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Date to", { exact: true })).toHaveCount(0);
  await expect(nativeSelect(period).locator("option")).toHaveText(["All dates", "Today", "Last 7 days", "Last 30 days", "Custom range"]);
  await page.screenshot({ path: path.join(temporaryDirectory, "audit-filters-desktop.png"), fullPage: true });
  await expect(previous).toBeDisabled();

  // A refused page must not relabel the preceding page's records as the next page.
  await next.click();
  await expect(page.getByRole("alert")).toContainText("Audit records are temporarily unavailable.");
  await expect(entries).toHaveCount(0);
  await expect(retry).toBeVisible();
  await expect(next).toBeDisabled();
  await retry.click();
  await expect(entries).toHaveCount(1);
  await expect(entries.first()).toContainText("Role permissions updated");
  await expect(page.getByText("Page 2", { exact: true })).toBeVisible();
  assert.equal(reads.at(-1).cursor, "cursor-page-two");
  await expect(next).toBeDisabled();
  await previous.click();
  await expect(entries).toHaveCount(4);
  await expect(page.getByText("Page 1", { exact: true })).toBeVisible();
  assert.equal(reads.at(-1).cursor, undefined);

  // The shared badge must provide both a readable result and a matching shape.
  for (const [index, label, tone] of [[0, "Successful", "success"], [1, "Failed", "danger"], [2, "Denied", "danger"], [3, "Not recorded", "slate"]]) {
    const badge = entries.nth(index).getByText(label, { exact: true });
    await expect(badge.locator("svg[aria-hidden=true]")).toHaveCount(1);
    await expect(badge).toHaveClass(new RegExp(`bg-${tone}-50`, "u"));
  }
  await entries.first().getByText("View recorded details", { exact: true }).click();
  await expect(entries.first().getByText("actor-1", { exact: true })).toBeVisible();
  await expect(entries.first().getByText("request-1", { exact: true })).toBeVisible();
  await expect(entries.first().getByText("192.0.2.8", { exact: true })).toBeVisible();
  await expect(entries.first().locator("pre")).toContainText('"before"');
  await expect(entries.first().locator("pre")).toContainText('"after"');

  // Presets use inclusive Philippine dates, independent of the browser's time zone.
  for (const [value, dateFrom] of [["TODAY", "2027-01-01"], ["LAST_7_DAYS", "2026-12-26"], ["LAST_30_DAYS", "2026-12-03"]]) {
    await selectDropdown(period, value);
    await apply.click();
    await expect(entries).toHaveCount(4);
    assert.deepEqual(reads.at(-1), { dateFrom, dateTo: "2027-01-01", limit: "20", exact: "true" });
  }
  await page.clock.setFixedTime(new Date("2027-01-01T16:30:00.000Z"));
  await next.click();
  await expect(page.getByText("Page 2", { exact: true })).toBeVisible();
  await expect(entries).toHaveCount(1);
  assert.equal(reads.at(-1).dateFrom, "2026-12-03");
  assert.equal(reads.at(-1).dateTo, "2027-01-01");
  await previous.click();
  await expect(entries).toHaveCount(4);
  const beforeRefresh = reads.length;
  // Draft changes do not affect the applied range used by a live refresh.
  await selectDropdown(period, "ALL");
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("audit-fixture-refresh")));
  await expect.poll(() => reads.length).toBe(beforeRefresh + 1);
  assert.equal(reads.at(-1).dateTo, "2027-01-01");
  await apply.click();
  await expect(entries).toHaveCount(4);
  assert.deepEqual(reads.at(-1), { limit: "20", exact: "true" });

  // Failed filter application must not display records fetched under the old filters.
  await selectDropdown(period, "CUSTOM");
  const beforeInvalidRange = reads.length;
  await page.getByLabel("Date from", { exact: true }).fill("2026-11-08");
  await apply.click();
  assert.equal(reads.length, beforeInvalidRange, "A custom range needs both dates.");
  await page.getByLabel("Date to", { exact: true }).fill("2026-11-07");
  await apply.click();
  assert.equal(reads.length, beforeInvalidRange, "Reversed custom dates must be refused before fetching.");
  await page.getByLabel("Date to", { exact: true }).fill("2026-11-09");
  await moreFilters.press("Enter");
  await expect(page.getByRole("combobox", { name: "Action", exact: true })).toBeVisible();
  await selectDropdown(page.getByRole("combobox", { name: "Action", exact: true }), "AUTH_ACCESS_DENIED");
  await selectDropdown(page.getByRole("combobox", { name: "Record type", exact: true }), "USER");
  await selectDropdown(page.getByRole("combobox", { name: "Role at action", exact: true }), "ADMIN");
  await selectDropdown(page.getByRole("combobox", { name: "Result", exact: true }), "DENIED");
  await selectDropdown(page.getByRole("combobox", { name: "Area", exact: true }), "SECURITY");
  await moreFilters.press("Enter");
  for (const control of await detailedControls.all()) await expect(control).toBeHidden();
  await expect(moreFilters).toHaveText("More filters (3)");
  await apply.click();
  await expect(retry).toBeVisible();
  await expect(entries).toHaveCount(0);
  await expect(next).toBeDisabled();
  await expect(previous).toBeDisabled();
  await retry.click();
  await expect(entries).toHaveCount(1);
  await expect(entries.first()).toContainText("Example administrator 6");
  assert.deepEqual(reads.at(-1), { action: "AUTH_ACCESS_DENIED", entityType: "USER", category: "SECURITY", outcome: "DENIED", actorRole: "ADMIN",
    dateFrom: "2026-11-08", dateTo: "2026-11-09", limit: "20", exact: "true" });

  // Leaving Custom range clears its dates from the request and retains detailed filters.
  await selectDropdown(period, "ALL");
  await apply.click();
  await expect(entries).toHaveCount(1);
  assert.deepEqual(reads.at(-1), { action: "AUTH_ACCESS_DENIED", entityType: "USER", category: "SECURITY", outcome: "DENIED", actorRole: "ADMIN", limit: "20", exact: "true" });
  await expect(page.getByLabel("Date from", { exact: true })).toHaveCount(0);
  await selectDropdown(period, "CUSTOM");
  await expect(page.getByLabel("Date from", { exact: true })).toHaveValue("2026-11-08");
  await expect(page.getByLabel("Date to", { exact: true })).toHaveValue("2026-11-09");
  await moreFilters.press("Enter");
  await expect(page.getByRole("combobox", { name: "Action", exact: true })).toHaveAttribute("data-value", "AUTH_ACCESS_DENIED");
  await page.screenshot({ path: path.join(temporaryDirectory, "audit-filters-expanded.png"), fullPage: true });

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(entries.first()).toBeVisible();
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true,
      `${width}px audit layout must not overflow.`);
    await page.screenshot({ path: path.join(temporaryDirectory, `audit-trail-${width}.png`), fullPage: true });
    await moreFilters.click();
    await selectDropdown(period, "ALL");
    await expect(page.getByRole("combobox")).toHaveCount(3);
    await page.screenshot({ path: path.join(temporaryDirectory, `audit-filters-simple-${width}.png`), fullPage: true });
    await selectDropdown(period, "CUSTOM");
    await moreFilters.click();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  process.stdout.write(`Audit trail browser checks passed: simple filters, Philippine date presets, custom validation, detailed filter retention, fixed pagination, failure/retry, recorded details, and 390/320px layouts. Screenshots: ${temporaryDirectory}\n`);
} finally {
  await browser?.close();
  await server.close();
}
