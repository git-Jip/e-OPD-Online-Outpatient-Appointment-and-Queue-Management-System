/* global window, Event, document */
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
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "hospital-backup-browser-"));
const previews = path.join(os.tmpdir(), "eopd-hospital-backup-preview");
await fs.mkdir(previews, { recursive: true });
const entry = [
  "import React from 'react'; import {createRoot} from 'react-dom/client';",
  "import {MemoryRouter,Routes,Route} from 'react-router-dom';",
  "import {DashboardLayout} from '/src/layouts/DashboardLayout.jsx';",
  "import {AdminBackupPage} from '/src/pages/administrator/AdminBackupPage.jsx';",
  "import {HospitalMaintenanceBoundary} from '/src/components/backup/HospitalMaintenanceBoundary.jsx';",
  "import {api} from '/src/services/api.js'; import '/src/styles.css';",
  "api.defaults.baseURL=location.origin+'/api';",
  "createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={['/admin/backups']}><HospitalMaintenanceBoundary><Routes><Route element={<DashboardLayout/>}><Route path='/admin/backups' element={<AdminBackupPage/>}/></Route></Routes></HospitalMaintenanceBoundary></MemoryRouter>);",
].join("\n");
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporary, logLevel: "error",
  plugins: [{
    name: "hospital-backup-fixture", enforce: "pre",
    resolveId(id) { if (id === "/backup-fixture.jsx") return "/__backup-fixture.jsx"; },
    load(id) {
      if (id === "/__backup-fixture.jsx") return entry;
      const name = id.replaceAll("\\", "/");
      if (name.endsWith("/contexts/AuthContext.jsx")) return "export const useAuth=()=>({user:{id:'fixture-admin',role:'ADMIN',displayName:'Fixture Administrator'},logout:async()=>{}});";
      if (name.endsWith("/hooks/useRealtimeRefresh.js")) return "export const useRealtimeRefresh=()=>{};";
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/admin/backups") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/backup-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, temporary] } },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
  const errors = [];
  const databaseOnlyRequests = [];
  page.on("pageerror", error => errors.push(error.message));
  const firstId = "2026-11-15T21-27-49-595Z-82a1e95e-b86e-4f16-900c-d9e275da8e27";
  const failedId = "2026-11-15T20-57-49-595Z-82a1e95e-b86e-4f16-900c-d9e275da8e28";
  const report = {
    rehearsalId: "test-report", snapshotId: firstId, successful: true, source: "b2",
    startedAt: "2026-11-15T21:28:19Z", completedAt: "2026-11-15T21:28:32Z", durationMs: 12421,
    checks: { documents: { files: 14, references: 42 }, doctorPictures: 1 }, errors: [],
  };
  const data = {
    configured: true, schedulingEnabled: false, retentionConfigured: false,
    localAvailabilityChecked: true, managedByHospitalWorker: false,
    operation: null, lastOperation: null, issues: [], rehearsals: [report],
    snapshots: [{
      snapshotId: firstId, capturedAt: "2026-11-15T21:27:49Z", snapshotBytes: "2000000",
      localVerifiedAt: "2026-11-15T21:27:52Z", offsiteVerifiedAt: "2026-11-15T21:28:19Z",
      localAvailable: true, failures: [], canRetry: false, latestTest: report,
      localStoredBytes: "4000000", offsiteStoredBytes: "4000000",
    }, {
      snapshotId: failedId, capturedAt: "2026-11-15T20:57:49Z", snapshotBytes: "2000000",
      localVerifiedAt: "2026-11-15T20:57:52Z", localAvailable: true,
      offsiteFailure: "B2_REQUEST_FAILED", failures: ["B2_REQUEST_FAILED"], canRetry: true, attemptCount: 1,
    }],
  };
  data.snapshots.push(...Array.from({ length: 9 }, (_value, index) => ({
    ...data.snapshots[0], snapshotId: firstId.slice(0, -2) + String(index + 30),
    capturedAt: new Date(Date.UTC(2026, 10, 14, 9 - index)).toISOString(), latestTest: null,
  })));
  let polls = 0;
  let operations = 0;
  let testSource = "";
  let protectionChecks = 0;
  let failRefresh = false;
  let restoreConfirmation;
  const decisions = [];
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (url.pathname.startsWith("/api/admin/backups") && !url.pathname.startsWith("/api/admin/backups/hospital")) {
      databaseOnlyRequests.push(method + " " + url.pathname);
    }
    if (url.pathname === "/api/maintenance") return route.fulfill({ json: data.recovery ?? { active: false, phase: "IDLE" } });
    if (url.pathname === "/api/admin/backups/hospital") {
      if (method === "POST") {
        operations++;
        polls = 0;
        data.operation = { id: "create-operation", kind: "create", startedAt: new Date().toISOString() };
        return route.fulfill({ status: 202, json: { operation: data.operation } });
      }
      if (failRefresh) return route.fulfill({ status: 503, json: { message: "Fixture refresh failed." } });
      if (data.operation && ++polls >= 2) {
        data.lastOperation = { ...data.operation, successful: true };
        if (data.operation.kind === "restore") data.recovery = {
          active: true, phase: "REVIEW", restoreId: "3a0e6453-e8be-42d6-8e31-9b1d45e5c115", canReopen: true, canRollback: true,
          checks: { modules: { patients: 13, visits: 45, payments: 33 }, documents: { files: 14 }, doctorPictures: 1 },
          financialReview: { preservedReceipts: 1, quarantinedBills: 1, missingBills: [], changedBills: [] },
          suppressedMessages: 2, providers: { checked: 1, failed: [], reconciliationRequired: 1 }, cleanupErrors: [],
        };
        data.operation = null;
      }
      const totalPages = Math.max(1, Math.ceil(data.snapshots.length / 5));
      const selectedPage = Math.min(Number(url.searchParams.get("page") || 1), totalPages);
      return route.fulfill({ json: { ...data,
        pagination: { page: selectedPage, totalPages, total: data.snapshots.length, pageSize: 5 },
        snapshots: data.snapshots.slice((selectedPage - 1) * 5, selectedPage * 5),
      } });
    }
    if (url.pathname.endsWith("/restore/decision")) {
      const input = request.postDataJSON(); decisions.push(input);
      data.recovery = { ...data.recovery, active: input.decision === "rollback", phase: input.decision === "rollback" ? "ROLLED_BACK" : "COMPLETE",
        canRollback: false, canReopen: input.decision === "rollback" };
      return route.fulfill({ json: data.recovery });
    }
    if (url.pathname.endsWith("/restore")) {
      restoreConfirmation = request.postDataJSON();
      operations++; polls = 0;
      data.operation = { id: "production-operation", kind: "restore", snapshotId: firstId, startedAt: new Date().toISOString() };
      return route.fulfill({ status: 202, json: { operation: data.operation } });
    }
    if (url.pathname.endsWith("/retention")) return route.fulfill({ json: {
      state: ++protectionChecks === 1 ? "UNKNOWN" : "LOCKED",
      lockedUntil: "2027-01-01T00:00:00Z", checkedAt: new Date().toISOString(), legalHold: false,
    } });
    if (url.pathname.endsWith("/retry")) {
      operations++;
      data.snapshots[1].canRetry = false;
      data.snapshots[1].failures = [];
      data.snapshots[1].offsiteFailure = null;
      data.snapshots[1].offsiteVerifiedAt = "2026-11-15T21:00:00Z";
      data.operation = { id: "retry-operation", kind: "retry", snapshotId: failedId, startedAt: new Date().toISOString() };
      polls = 0;
      return route.fulfill({ status: 202, json: { operation: data.operation } });
    }
    if (url.pathname.endsWith("/rehearse")) {
      operations++;
      testSource = request.postDataJSON().source;
      data.operation = { id: "restore-operation", kind: "rehearse", snapshotId: firstId, startedAt: new Date().toISOString() };
      polls = 0;
      return route.fulfill({ status: 202, json: { operation: data.operation } });
    }
    if (url.pathname === "/api/admin/backups") return route.fulfill({ json: { backups: [{
      id: "legacy-id", fileName: "older-database.dump.enc", status: "COMPLETED", createdAt: "2026-11-01T12:00:00Z", fileSize: "400000",
    }] } });
    if (url.pathname === "/api/notifications") return route.fulfill({ json: { notifications: [], unreadCount: 0 } });
    return route.fulfill({ json: {} });
  });
  const origin = "http://127.0.0.1:" + server.httpServer.address().port;
  await page.goto(origin + "/admin/backups");
  await expect(page.getByRole("heading", { name: "Complete backups", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Database-only backups" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Restore database", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Create database backup", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete selected", exact: true })).toHaveCount(0);
  await expect(page.getByText("older-database.dump.enc", { exact: true })).toHaveCount(0);

  const backupRows = page.getByRole("region", { name: "Complete hospital backups" }).locator("table").first().locator("tbody tr");
  await expect(backupRows).toHaveCount(5);
  await expect(page.getByRole("navigation", { name: "Complete backup pages" })).toContainText("Page 1 of 3 · 11 snapshots · 5 per page");
  const firstLatestTest = backupRows.first().locator("td").nth(4);
  const secondLatestTest = backupRows.nth(1).locator("td").nth(4);
  await expect(firstLatestTest.getByText("Passed", { exact: true })).toBeVisible();
  await expect(firstLatestTest).toContainText("B2");
  await expect(secondLatestTest).toHaveText("Not tested");
  await page.getByRole("button", { name: "Details", exact: true }).first().click();
  await expect(firstLatestTest.getByText("Passed", { exact: true })).toBeVisible();
  await expect(secondLatestTest).toHaveText("Not tested");
  await backupRows.nth(1).getByRole("button", { name: "Details", exact: true }).click();
  await expect(firstLatestTest.getByText("Passed", { exact: true })).toBeVisible();
  await expect(secondLatestTest).toHaveText("Not tested");
  await backupRows.first().getByRole("button", { name: "Details", exact: true }).click();
  await expect(page.getByRole("button", { name: "Restore to production", exact: true })).toBeDisabled();
  await expect(page.getByText("14 files · 42 document references · 1 doctor photo")).toBeVisible();
  await page.getByRole("button", { name: "Check protection" }).click();
  await expect(page.getByText("The key cannot read Object Lock metadata.")).toBeVisible();
  await page.getByRole("button", { name: "Check protection" }).click();
  await expect(page.getByText(/Locked until/)).toBeVisible();
  await page.getByLabel("Backup copy").selectOption("b2");
  await page.getByRole("button", { name: "Test restore", exact: true }).click();
  await expect(page.getByText(/Restore test running/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Create backup", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Create database backup", exact: true })).toHaveCount(0);
  await expect(page.getByText(/Operation completed/)).toBeVisible({ timeout: 10000 });
  assert.equal(testSource, "b2");
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByRole("button", { name: "Retry", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Create backup", exact: true })).toBeEnabled({ timeout: 10000 });
  await page.getByRole("button", { name: "Create backup", exact: true }).click();
  await expect(page.getByText(/Backup running/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Create backup", exact: true })).toBeEnabled({ timeout: 10000 });
  assert.equal(operations, 3);
  failRefresh = true;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Fixture refresh failed.");
  failRefresh = false;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Page 2 of 3 · 11 snapshots")).toBeVisible();
  await expect(backupRows).toHaveCount(5);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Page 3 of 3 · 11 snapshots")).toBeVisible();
  await expect(backupRows).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  await expect(page.getByText("Page 2 of 3 · 11 snapshots")).toBeVisible();
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  await expect(page.getByText("Page 1 of 3 · 11 snapshots")).toBeVisible();
  await page.getByRole("button", { name: "Details", exact: true }).first().click();
  await page.getByLabel("Backup copy").selectOption("b2");
  await page.getByRole("button", { name: "Restore to production", exact: true }).click();
  const restoreDialog = page.getByRole("alertdialog", { name: "Restore hospital system" });
  await expect(restoreDialog.getByRole("button", { name: "Begin hospital recovery" })).toBeDisabled();
  await restoreDialog.getByLabel("Type this snapshot identifier").fill("wrong");
  await expect(restoreDialog.getByRole("button", { name: "Begin hospital recovery" })).toBeDisabled();
  await restoreDialog.getByLabel("Type this snapshot identifier").fill(firstId);
  await restoreDialog.getByRole("button", { name: "Begin hospital recovery" }).click();
  await expect(page.getByRole("region", { name: "Hospital recovery review" })).toBeVisible({ timeout: 10000 });
  assert.deepEqual(restoreConfirmation, { source: "b2", confirmation: firstId });
  await expect(page.getByRole("button", { name: "Create backup", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Review and reopen system" }).click();
  const reopenDialog = page.getByRole("alertdialog", { name: "Reopen hospital system" });
  await expect(reopenDialog.getByRole("button", { name: "Reopen system", exact: true })).toBeDisabled();
  await reopenDialog.getByRole("checkbox").check();
  await reopenDialog.getByRole("button", { name: "Reopen system", exact: true }).click();
  await expect(page.getByRole("region", { name: "Hospital recovery review" })).toHaveCount(0);
  assert.equal(decisions[0].acknowledgeRecovery, true);
  assert.equal(decisions[0].decision, "reopen");
  data.recovery = { ...data.recovery, active: true, phase: "REVIEW", canRollback: true, canReopen: true };
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await page.getByRole("button", { name: "Restore safety database", exact: true }).click();
  await page.getByRole("alertdialog", { name: "Restore safety database" }).getByRole("button", { name: "Restore safety database", exact: true }).click();
  await expect(page.getByText("The safety database has been restored. Review the result and reopen when ready.")).toBeVisible();
  assert.equal(decisions[1].decision, "rollback");
  await page.getByRole("button", { name: "Review and reopen system" }).click();
  await reopenDialog.getByRole("checkbox").check();
  await reopenDialog.getByRole("button", { name: "Reopen system", exact: true }).click();
  await expect(page.getByRole("region", { name: "Hospital recovery review" })).toHaveCount(0);
  const completedRecovery = { ...data.recovery };
  data.recovery = { ...completedRecovery, active: true, phase: "QUIESCING" };
  await page.evaluate(() => window.dispatchEvent(new Event("eopd:hospital-maintenance")));
  await expect(page.getByRole("heading", { name: "Hospital system recovery" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create backup", exact: true })).toHaveCount(0);
  data.recovery = { ...completedRecovery, active: true, phase: "ROLLED_BACK", canReopen: true };
  await page.evaluate(() => window.dispatchEvent(new Event("eopd:hospital-maintenance")));
  await expect(page.getByRole("button", { name: "Review and reopen system" })).toBeVisible();
  data.recovery = completedRecovery;
  await page.evaluate(() => window.dispatchEvent(new Event("eopd:hospital-maintenance")));
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await page.getByRole("button", { name: "Details", exact: true }).first().click();
  await page.screenshot({ path: path.join(previews, "desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Test restore", exact: true })).toBeVisible();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.screenshot({ path: path.join(previews, "mobile.png"), fullPage: true });
  data.rehearsals = Array.from({ length: 7 }, (_value, index) => ({ ...report, rehearsalId: "report-" + index }));
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await page.getByText("Recent restore tests", { exact: true }).click();
  const restoreRows = page.locator("details table tbody tr");
  const restorePages = page.getByRole("navigation", { name: "Restore test pages" });
  await expect(restoreRows).toHaveCount(5);
  await expect(restorePages).toContainText("Showing 1–5 of 7 tests");
  await restorePages.getByRole("button", { name: "Next page of restore tests", exact: true }).click();
  await expect(restoreRows).toHaveCount(2);
  await expect(restorePages).toContainText("Showing 6–7 of 7 tests");
  data.rehearsals = [report];
  data.snapshots = data.snapshots.slice(0, 1);
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(restoreRows).toHaveCount(1);
  await expect(restorePages).toHaveCount(0);
  const pages = page.getByRole("navigation", { name: "Complete backup pages" });
  await expect(pages).toContainText("Page 1 of 1 · 1 snapshot · 5 per page");
  await expect(pages.getByRole("button", { name: "Previous", exact: true })).toBeDisabled();
  await expect(pages.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
  data.configured = false;
  data.localAvailabilityChecked = false;
  data.managedByHospitalWorker = true;
  data.snapshots[0].localAvailable = false;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  const localCopy = backupRows.first().locator("td").nth(2);
  await expect(localCopy).toContainText("Not checked here");
  await expect(localCopy).toContainText("Last verified");
  await expect(localCopy.getByText("Unavailable", { exact: true })).toHaveCount(0);
  await expect(page.getByText("B2 cleanup needs a separate retention key.", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Managed on hospital PC/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Create backup", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Test restore", exact: true })).toBeDisabled();
  await page.setViewportSize({ width: 1440, height: 1080 });
  await page.screenshot({ path: path.join(previews, "hosted.png"), fullPage: true });
  data.configured = true;
  data.localAvailabilityChecked = true;
  data.managedByHospitalWorker = false;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(localCopy.getByText("Unavailable", { exact: true })).toBeVisible();
  assert.deepEqual(errors, []);
  assert.deepEqual(databaseOnlyRequests, [], "The page must not read or mutate database-only backups.");
  console.log("Admin backup UI passed desktop/mobile rendering, five-row pagination including a single page, hosted drive uncertainty, async actions, recovery controls, retry, copy selection and error recovery.");
  console.log("Previews saved in " + previews);
} finally {
  await browser?.close();
  await server.close();
  const absolute = await fs.realpath(temporary);
  assert.equal(path.dirname(absolute), await fs.realpath(os.tmpdir()));
  assert(path.basename(absolute).startsWith("hospital-backup-browser-"));
  await fs.rm(absolute, { recursive: true, force: true });
}
