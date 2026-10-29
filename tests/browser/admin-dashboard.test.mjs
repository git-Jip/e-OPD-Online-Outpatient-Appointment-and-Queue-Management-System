// Run from the repository root: node tests/browser/admin-dashboard.test.mjs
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
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter} from 'react-router-dom';
  import {AdminDashboard} from '/src/pages/administrator/AdminDashboard.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(
    <MemoryRouter><main className="mx-auto max-w-7xl p-4 sm:p-6"><AdminDashboard/></main></MemoryRouter>
  );
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/admin-dashboard-browser"),
  plugins: [{
    name: "isolated-admin-dashboard", enforce: "pre",
    resolveId(id) { if (id === "/admin-dashboard-fixture.jsx") return "/__admin-dashboard-fixture.jsx"; },
    load(id) {
      if (id === "/__admin-dashboard-fixture.jsx") return entry;
      const normalized = id.replaceAll("\\", "/");
      if (normalized.endsWith("/contexts/AuthContext.jsx")) return `export function useAuth(){return {user:{firstName:'Jeff',displayName:'Jeff Example',role:'ADMIN'}}}`;
      if (normalized.endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect} from 'react';
        export function useRealtimeRefresh(callback){useEffect(()=>{window.addEventListener('clinic:refresh',callback);return()=>window.removeEventListener('clinic:refresh',callback)},[callback])}
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/admin/dashboard") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/admin-dashboard-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Singapore" });
  await page.clock.install({ time: new Date("2026-10-29T09:00:00+08:00") });
  const errors = [];
  const reads = [];
  const writes = [];
  page.on("pageerror", error => errors.push(error.message));
  const person = (id, name, role, status, createdAt) => ({ id, name, role, status, createdAt, email: `${id}@example.test` });
  const people = [
    person("account-one", "Angel Reyes", "PATIENT", "ACTIVE", "2026-10-29T00:50:00.000Z"),
    person("account-two", "Beatrice Lim", "DOCTOR", "INACTIVE", "2026-10-28T03:00:00.000Z"),
    person("account-three", "Carlo Santos", "DOCTOR_SECRETARY", "SUSPENDED", "2026-10-27T03:00:00.000Z"),
    person("account-four", "Diana Cruz", "OPD_STAFF", "ARCHIVED", "2026-10-26T03:00:00.000Z"),
    person("account-five", "Eva Ramos", "ADMIN", "ACTIVE", "2026-10-25T03:00:00.000Z"),
  ];
  const audit = (id, action, name, entityType, createdAt) => ({
    id, action, entityType, entityId: `record-${id}`, createdAt,
    actor: name ? { id: `actor-${id}`, name, email: `${id}@example.test` } : null,
    oldValues: { status: "INACTIVE" }, newValues: { status: "ACTIVE" }, ipAddress: "192.0.2.8",
  });
  const logs = [
    audit("audit-first", "USER_STATUS_CHANGED", "Rosa Mendoza", "USER", "2026-10-29T00:45:00.000Z"),
    audit("audit-second", "USER_CREATED", "Mario Diaz", "USER", "2026-10-29T00:30:00.000Z"),
    audit("audit-third", "ROLE_PERMISSIONS_UPDATED", "Nora Flores", "ROLE", "2026-10-29T00:15:00.000Z"),
    audit("audit-fourth", "BACKUP_CREATED", null, "BACKUP", "2026-10-28T23:00:00.000Z"),
    audit("audit-fifth", "USER_ROLE_ASSIGNED", "Paolo Torres", "USER", "2026-10-28T22:00:00.000Z"),
    audit("audit-oldest", "USER_MFA_RECOVERY_PARTIAL", "Omitted oldest actor", "USER", "2026-10-28T21:00:00.000Z"),
  ];
  const backupRecord = (id, status, createdAt, completedAt = null) => ({
    id, status, createdAt, completedAt, restoredAt: null,
    fileName: `${id}.backup`, fileSize: completedAt ? "123456" : null,
    checksum: completedAt ? "example-checksum" : null, errorMessage: status === "FAILED" ? "Example backup failure" : null,
  });
  const newestFailure = backupRecord("latest-failed", "FAILED", "2026-10-29T00:55:00.000Z");
  const newerStartedSuccess = backupRecord("newer-start", "COMPLETED", "2026-10-28T04:00:00.000Z", "2026-10-28T04:10:00.000Z");
  const lastCompleted = backupRecord("older-start-later-finish", "COMPLETED", "2026-10-28T03:00:00.000Z", "2026-10-28T04:20:00.000Z");
  const baseline = {
    totals: { accounts: 1280, active: 1100, suspended: 15, archived: 70 },
    accounts: people, audit: [logs[2], logs[0], logs[5], logs[4], logs[1], logs[3]],
    backups: [newerStartedSuccess, newestFailure, lastCompleted],
  };
  let state = baseline;
  const failures = new Map();
  const sources = ["accounts", "active", "suspended", "archived", "audit", "backups"];
  let gate = null;
  const sourceKey = url => {
    if (url.pathname === "/api/admin/users") return ({ ACTIVE: "active", SUSPENDED: "suspended", ARCHIVED: "archived" })[url.searchParams.get("status")] ?? (url.searchParams.has("status") ? null : "accounts");
    return ({ "/api/admin/audit-trail": "audit", "/api/admin/backups": "backups" })[url.pathname] ?? null;
  };
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== "GET") {
      writes.push({ method: request.method(), path: url.pathname });
      return route.fulfill({ status: 405, json: { message: "Dashboard must not change records." } });
    }
    const source = sourceKey(url);
    assert.ok(sources.includes(source), "Administrator dashboard should use only six bounded existing sources, without downloads or archive totals.");
    if (["accounts", "active", "suspended", "archived"].includes(source)) {
      assert.equal(url.searchParams.get("page"), "1", "Never use the capped unpaged account listing for totals.");
      assert.equal(url.searchParams.get("pageSize"), source === "accounts" ? "5" : "1");
      assert.deepEqual([...url.searchParams.keys()].sort(), source === "accounts" ? ["page", "pageSize"] : ["page", "pageSize", "status"]);
    } else if (source === "audit") {
      assert.equal(url.searchParams.get("limit"), "5");
      assert.deepEqual([...url.searchParams.keys()], ["limit"]);
    } else assert.equal(url.searchParams.size, 0);
    reads.push(source);
    const pending = gate;
    if (pending) await pending.promise;
    if (failures.has(source)) return route.fulfill({ status: failures.get(source), json: { message: "Dashboard source unavailable in this fixture." } });
    let json;
    if (source === "audit") json = { auditTrails: state.audit, filters: { actions: [], entityTypes: [] } };
    else if (source === "backups") json = { backups: state.backups };
    else {
      const pageSize = source === "accounts" ? 5 : 1;
      const total = state.totals[source];
      json = { users: source === "accounts" ? state.accounts : state.accounts.slice(0, 1),
        pageInfo: { page: 1, pageSize, total, pageCount: total === undefined ? 1 : Math.max(1, Math.ceil(total / pageSize)) } };
    }
    return route.fulfill({ json });
  });
  const nextResponses = () => Promise.all(sources.map(source =>
    page.waitForResponse(response => response.request().method() === "GET" && sourceKey(new URL(response.url())) === source).then(response => response.finished()),
  ));
  const update = async () => {
    const responses = nextResponses();
    await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("clinic:refresh")));
    await responses;
  };
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/admin/dashboard`);
  const overview = page.locator('dl[aria-label="Administrator account overview"]');
  const metric = label => overview.locator("dt").filter({ hasText: new RegExp(`^${label}$`) }).locator("xpath=following-sibling::dd[1]");
  const activity = page.getByRole("region", { name: "Recent activity", exact: true });
  const backups = page.getByRole("region", { name: "Backup overview", exact: true });
  const accounts = page.getByRole("region", { name: "Recent accounts", exact: true });
  const tools = page.getByRole("region", { name: "Administration tools", exact: true });
  const lastCompletedTime = backups.getByText("Last completed", { exact: true }).locator("..").locator("time");
  const metrics = { "Total accounts": ["accounts", "1,280"], "Active accounts": ["active", "1,100"], "Suspended accounts": ["suspended", "15"], "Archived accounts": ["archived", "70"] };
  await expect(page.getByRole("heading", { level: 1, name: /Jeff/ })).toBeVisible();
  for (const [label, [, expected]] of Object.entries(metrics)) await expect(metric(label)).toHaveText(expected);
  const roles = { PATIENT: "Patient", DOCTOR: "Doctor", DOCTOR_SECRETARY: "Secretary", OPD_STAFF: "OPD staff", ADMIN: "Administrator" };
  const statuses = { ACTIVE: "Active", INACTIVE: "Inactive", SUSPENDED: "Suspended", ARCHIVED: "Archived" };
  await expect(accounts.getByRole("listitem")).toHaveCount(5);
  for (const account of people) {
    const row = accounts.getByText(account.name, { exact: true }).locator("xpath=ancestor::li[1]");
    await expect(row.getByText(roles[account.role], { exact: true })).toBeVisible();
    await expect(row.getByText(statuses[account.status], { exact: true })).toBeVisible();
    await expect(row.locator("time")).toHaveAttribute("datetime", account.createdAt);
  }
  assert.deepEqual(await accounts.locator("time").evaluateAll(elements => elements.map(element => element.getAttribute("datetime"))), people.map(account => account.createdAt));
  await expect(activity.getByRole("listitem")).toHaveCount(5);
  assert.deepEqual(await activity.locator("time").evaluateAll(elements => elements.map(element => element.getAttribute("datetime"))), logs.slice(0, 5).map(log => log.createdAt));
  await expect(activity).toContainText("User status changed");
  await expect(activity).toContainText("Role permissions updated");
  await expect(activity).toContainText("System · Backup");
  for (const log of logs.slice(0, 5)) {
    if (log.actor) await expect(activity).toContainText(log.actor.name);
    await expect(activity.getByText(log.action, { exact: true })).toHaveCount(0);
    await expect(activity.getByText(log.entityId, { exact: true })).toHaveCount(0);
  }
  await expect(activity.getByText("Omitted oldest actor", { exact: true })).toHaveCount(0);
  assert.doesNotMatch(await activity.innerText(), /192\.0\.2\.8|oldValues|newValues/);
  await expect(backups.getByText("Failed", { exact: true })).toBeVisible();
  await expect(backups.locator("time").first()).toHaveAttribute("datetime", newestFailure.createdAt);
  await expect(lastCompletedTime).toHaveAttribute("datetime", lastCompleted.completedAt);
  for (const backup of baseline.backups) await expect(backups.getByText(backup.fileName, { exact: true })).toHaveCount(0);
  for (const [label, href] of [["Manage users", "/admin/users"], ["View users", "/admin/users"], ["View audit trail", "/admin/audit-trail"], ["View backups", "/admin/backups"], ["Access privileges", "/admin/privileges"], ["Archives", "/admin/archives"]]) await expect(page.getByRole("link", { name: label, exact: true })).toHaveAttribute("href", href);
  await expect(page.getByRole("button", { name: /Refresh|Create|Restore|Download|Suspend|Archive/i })).toHaveCount(0);
  await expect(page.getByText(/^Updated\s/)).toHaveCount(0);
  await expect(page.getByText(/system ready|healthy|encrypted/i)).toHaveCount(0);
  const screenshots = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-admin-dashboard-"));
  const sections = [activity, backups, accounts, tools];
  assert.deepEqual(await page.locator("section[aria-labelledby] > div h2, section[aria-labelledby] > h2").allTextContents(), ["Recent activity", "Backup overview", "Recent accounts", "Administration tools"]);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth) <= width + 1, `Administrator dashboard must fit ${width}px without horizontal scrolling.`);
    const boxes = await Promise.all(sections.map(section => section.boundingBox()));
    assert.ok(boxes.every(Boolean), "All dashboard sections must have layout boxes.");
    for (let index = 0; index < boxes.length; index++) {
      const box = boxes[index];
      for (const other of boxes.slice(index + 1)) assert.ok(box.x + box.width <= other.x + 1 || other.x + other.width <= box.x + 1 || box.y + box.height <= other.y + 1 || other.y + other.height <= box.y + 1, `Dashboard sections must not overlap at ${width}px.`);
      if (width < 768 && index < boxes.length - 1) assert.ok(box.y + box.height <= boxes[index + 1].y + 1, "Mobile sections must read activity, backup, accounts, then tools.");
    }
    await page.screenshot({ path: path.join(screenshots, `dashboard-${width}.png`), fullPage: true, animations: "disabled" });
  }
  console.log(`SCREENSHOTS: ${screenshots}`);
  await page.setViewportSize({ width: 1440, height: 1000 });

  // A failed count or panel must not turn the other successful sources into zero or unavailable.
  for (const source of sources) {
    failures.clear();
    failures.set(source, source === "audit" ? 403 : 503);
    await update();
    for (const [label, [dependency, expected]] of Object.entries(metrics)) await expect(metric(label)).toHaveText(source === dependency ? "—" : expected);
    for (const [dependency, region, unavailable, sample] of [["accounts", accounts, "Accounts unavailable", "Angel Reyes"], ["audit", activity, "Activity unavailable", "Rosa Mendoza · User"], ["backups", backups, "Backup information unavailable", "Failed"]]) {
      await expect(region.getByText(source === dependency ? unavailable : sample, { exact: true })).toBeVisible();
      if (source === dependency) await expect(region.getByText(sample, { exact: true })).toHaveCount(0);
    }
    await expect(page.getByRole("alert")).toContainText(/unavailable/i);
  }
  failures.clear();
  for (const source of sources) failures.set(source, 503);
  await update();
  for (const label of Object.keys(metrics)) await expect(metric(label)).toHaveText("—");
  for (const [region, label] of [[activity, "Activity unavailable"], [backups, "Backup information unavailable"], [accounts, "Accounts unavailable"]]) await expect(region.getByText(label, { exact: true })).toBeVisible();
  await expect(page.getByText("No recent activity", { exact: true })).toHaveCount(0);
  await expect(page.getByText("No backup records", { exact: true })).toHaveCount(0);
  await page.screenshot({ path: path.join(screenshots, "sources-unavailable.png"), fullPage: true, animations: "disabled" });
  failures.clear();
  state = { ...baseline, totals: { ...baseline.totals, active: undefined } };
  await update();
  await expect(metric("Active accounts")).toHaveText("—");
  await expect(metric("Total accounts")).toHaveText("1,280");
  await expect(accounts.getByText("Angel Reyes", { exact: true })).toBeVisible();

  // Only an actual completion timestamp can populate Last completed, regardless of start order.
  const completed = backupRecord("new-completed", "COMPLETED", "2026-10-29T00:57:00.000Z", "2026-10-29T00:57:10.000Z");
  const restored = { ...backupRecord("new-restored", "RESTORED", "2026-10-29T00:59:00.000Z", "2026-10-29T00:59:10.000Z"), restoredAt: "2026-10-29T01:00:00.000Z" };
  for (const [record, label] of [[completed, "Completed"], [restored, "Restored"]]) {
    state = { ...baseline, backups: [...baseline.backups, record] };
    await update();
    await expect(backups.getByText(label, { exact: true })).toBeVisible();
    await expect(lastCompletedTime).toHaveAttribute("datetime", record.completedAt);
  }
  state = { ...baseline, backups: Array.from({ length: 100 }, (_, index) => backupRecord(`unfinished-${index}`, index === 0 ? "PENDING" : "FAILED", new Date(Date.parse("2026-10-29T00:59:00.000Z") - index * 60_000).toISOString())) };
  await update();
  await expect(backups.getByText("Pending", { exact: true })).toBeVisible();
  await expect(backups.getByText("No completed backup in recent records", { exact: true })).toBeVisible();
  await expect(backups.getByText("No backup records", { exact: true })).toHaveCount(0);
  await expect(lastCompletedTime).toHaveCount(0);
  await page.screenshot({ path: path.join(screenshots, "pending-no-completion.png"), fullPage: true, animations: "disabled" });

  state = { accounts: [], audit: [], backups: [], totals: { accounts: 0, active: 0, suspended: 0, archived: 0 } };
  await update();
  for (const label of Object.keys(metrics)) await expect(metric(label)).toHaveText("0");
  await expect(activity.getByText("No recent activity", { exact: true })).toBeVisible();
  await expect(backups.getByText("No backup records", { exact: true })).toBeVisible();
  await expect(accounts.getByText("No accounts found", { exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.screenshot({ path: path.join(screenshots, "empty-dashboard.png"), fullPage: true, animations: "disabled" });

  const added = person("new-admin", "Newly added administrator", "ADMIN", "ACTIVE", "2026-10-29T01:00:00.000Z");
  state = { ...baseline, accounts: [added, ...people.slice(0, 4)], totals: { ...baseline.totals, accounts: 1281, active: 1101 } };
  let release;
  gate = { promise: new Promise(resolve => { release = resolve; }) };
  const beforeCoalescing = reads.length;
  const coalesced = nextResponses();
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("clinic:refresh")));
  await expect.poll(() => reads.length).toBe(beforeCoalescing + 6);
  await page.evaluate(() => {
    globalThis.dispatchEvent(new globalThis.Event("clinic:refresh"));
    globalThis.dispatchEvent(new globalThis.Event("clinic:refresh"));
    globalThis.document.dispatchEvent(new globalThis.Event("visibilitychange"));
  });
  release();
  gate = null;
  await coalesced;
  await expect(accounts.getByText(added.name, { exact: true })).toBeVisible();
  await expect(metric("Total accounts")).toHaveText("1,281");
  assert.equal(reads.length, beforeCoalescing + 6);

  state = { ...state, totals: { ...state.totals, archived: 71 } };
  await page.evaluate(() => Object.defineProperty(globalThis.document, "visibilityState", { configurable: true, get: () => "hidden" }));
  const beforeHidden = reads.length;
  await page.clock.fastForward(60_000);
  assert.equal(reads.length, beforeHidden);
  await expect(metric("Archived accounts")).toHaveText("70");
  const visible = nextResponses();
  await page.evaluate(() => {
    Object.defineProperty(globalThis.document, "visibilityState", { configurable: true, get: () => "visible" });
    globalThis.document.dispatchEvent(new globalThis.Event("visibilitychange"));
  });
  await visible;
  await expect(metric("Archived accounts")).toHaveText("71");
  assert.equal(reads.length, beforeHidden + 6);
  state = { ...state, totals: { ...state.totals, accounts: 1282 } };
  await page.clock.fastForward(60_000);
  await expect.poll(() => reads.length).toBe(beforeHidden + 12);
  await expect(metric("Total accounts")).toHaveText("1,282");
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
  console.log("PASS: admin dashboard uses bounded global totals, readable activity/account states and truthful backup completion, with independent failures, automatic refresh and 1440/390/320px layouts without writes.");
} finally {
  await browser?.close();
  await server.close();
}
