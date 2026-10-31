/* global document, window */
// Run from the repository root: node tests/browser/staff-report-archive.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";
import { selectDropdown } from "../helpers/searchableSelect.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-staff-report-archive-"));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const entry = `
  import React from 'react';import {createRoot} from 'react-dom/client';
  import {StaffReportsPage} from '/src/pages/opd-staff/StaffReportsPage.jsx';
  import {api} from '/src/services/api.js';import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<main className="mx-auto max-w-7xl p-4 sm:p-6"><StaffReportsPage/></main>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{
    name: "staff-report-archive-fixture", enforce: "pre",
    resolveId(id) { if (id === "/report-archive-fixture.jsx") return "/__report-archive-fixture.jsx"; },
    load(id) {
      if (id === "/__report-archive-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(){}";
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/staff/reports") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/report-archive-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, temporaryDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "axios"] },
});

const report = (id, overrides = {}) => ({
  id, type: "APPOINTMENTS", format: "XLSX", status: "READY", filters: null,
  fileName: `${id}.xlsx`, createdAt: "2026-10-20T08:00:00.000Z", archivedAt: null, ...overrides,
});
const errors = [], unexpected = [];
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });

  async function fixture(initialReports) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Singapore" });
    page.on("pageerror", error => errors.push(error.message));
    const reports = globalThis.structuredClone(initialReports), queries = [], mutations = [], failures = new Map(), failureMessages = new Map();
    let delayNextList = null, failNextList = null;
    await page.route("**/api/**", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.pathname === "/api/staff/reports" && request.method() === "GET") {
        const query = Object.fromEntries(url.searchParams);
        queries.push(query);
        const view = query.view ?? "ACTIVE";
        assert.ok(["ACTIVE", "ARCHIVED"].includes(view), `Unsupported report view: ${view}`);
        const filtered = reports.filter(item => Boolean(item.archivedAt) === (view === "ARCHIVED")
          && (!query.type || item.type === query.type) && (!query.format || item.format === query.format));
        const start = Number(query.cursor ?? 0), limit = Number(query.limit ?? 10);
        const response = { reports: globalThis.structuredClone(filtered.slice(start, start + limit)), nextCursor: start + limit < filtered.length ? String(start + limit) : null };
        const pendingDelay = delayNextList;
        delayNextList = null;
        if (pendingDelay) {
          pendingDelay.started(query);
          await pendingDelay.wait;
        }
        if (failNextList) {
          const message = failNextList;
          failNextList = null;
          return route.fulfill({ status: 503, json: { message } });
        }
        return route.fulfill({ json: response });
      }
      const match = /^\/api\/staff\/reports\/([^/]+)(?:\/(archive|restore))?$/u.exec(url.pathname);
      if (match && (request.method() === "DELETE" || request.method() === "POST" && match[2])) {
        const id = decodeURIComponent(match[1]), action = match[2] ?? "delete";
        mutations.push({ id, action });
        const item = reports.find(candidate => candidate.id === id);
        assert.ok(item, "Only isolated fixture reports may be changed.");
        assert.notEqual(item.status, "GENERATING", "Generating reports must never be submitted for mutation.");
        const key = `${action}:${id}`, remainingFailures = failures.get(key) ?? 0;
        if (remainingFailures > 0) {
          failures.set(key, remainingFailures - 1);
          return route.fulfill({ status: 503, json: { message: failureMessages.get(key) ?? `Fixture ${action} failed for ${id}.` } });
        }
        if (action === "delete") reports.splice(reports.indexOf(item), 1);
        else item.archivedAt = action === "archive" ? "2026-10-31T08:00:00.000Z" : null;
        return route.fulfill({ json: { message: `Report ${action} completed.`, report: item } });
      }
      unexpected.push(`${request.method()} ${url.pathname}`);
      return route.fulfill({ status: 500, json: { message: "Unexpected fixture request" } });
    });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/staff/reports`);
    await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible();
    const table = page.getByRole("table", { name: "Generated reports", exact: true });
    const checkbox = id => page.getByRole("checkbox", { name: `Select ${reports.find(item => item.id === id)?.fileName ?? `${id}.xlsx`}`, exact: true });
    const toolbar = action => page.getByRole("button", { name: action, exact: true });
    const view = name => page.getByRole("group", { name: "Report view", exact: true }).getByRole("button", { name, exact: true });
    const count = async (number, pageNumber = 1) => {
      const archived = await view("Archived").getAttribute("aria-pressed") === "true";
      await expect(page.getByText(`${number} ${archived ? "archived" : "generated"} reports on this page`, { exact: true })).toBeVisible();
      await expect(page.getByText(`Page ${pageNumber}`, { exact: true })).toBeVisible();
    };
    const dialog = page.getByRole("alertdialog");
    const open = async (action, ids) => {
      for (const id of ids) await checkbox(id).check();
      await toolbar(action === "restore" ? "Restore selected" : action === "archive" ? "Archive" : "Delete").click();
      const verb = action[0].toUpperCase() + action.slice(1);
      await expect(dialog).toHaveAccessibleName(ids.length === 1 ? `${verb} report?` : `${verb} these ${ids.length} reports?`);
    };
    const confirm = async (action, number = 1) => {
      const verb = action[0].toUpperCase() + action.slice(1);
      await dialog.getByRole("button", { name: number === 1 ? `${verb} report` : `${verb} ${number} reports`, exact: true }).click();
    };
    await expect(table).toBeVisible();
    return {
      page, reports, queries, mutations, failures, failureMessages, table, checkbox, toolbar, view, count, dialog, open, confirm,
      failList(message) { failNextList = message; },
      delayList() {
        let release, started;
        const wait = new Promise(resolve => { release = resolve; });
        const begun = new Promise(resolve => { started = resolve; });
        delayNextList = { wait, started };
        return { release, begun };
      },
    };
  }

  // Archive, restore, and permanent deletion use toolbar selection and confirmation.
  {
    const f = await fixture([
      report("single"), report("bulk-one", { type: "PAYMENTS", format: "PDF", fileName: "bulk-one.pdf" }),
      report("bulk-two", { type: "QUEUE", status: "FAILED", errorMessage: "Fixture generation failed." }),
      report("generating", { status: "GENERATING", fileName: null }),
      report("archived-one", { archivedAt: "2026-10-25T08:00:00.000Z" }),
      report("archived-two", { archivedAt: "2026-10-25T08:00:00.000Z" }),
    ]);
    await f.count(4);
    await expect(f.view("Active")).toHaveAttribute("aria-pressed", "true");
    assert.equal(f.queries[0].view ?? "ACTIVE", "ACTIVE");
    await expect(f.toolbar("Archive")).toBeDisabled();
    await expect(f.toolbar("Delete")).toBeDisabled();
    await expect(f.table.getByRole("button", { name: /^(Archive|Restore|Delete)/u })).toHaveCount(0);
    await expect(f.table.getByRole("checkbox")).toHaveCount(4); // Header plus three mutable rows.
    const selectAll = f.page.getByRole("checkbox", { name: "Select all reports on this page", exact: true });
    await selectAll.check();
    for (const id of ["single", "bulk-one", "bulk-two"]) await expect(f.checkbox(id)).toBeChecked();
    await selectAll.uncheck();
    await f.page.screenshot({ path: path.join(temporaryDirectory, "reports-archive-desktop.png"), fullPage: true });
    await f.open("archive", ["single"]);
    await expect(f.dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await f.dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.deepEqual(f.mutations, [], "Cancel must not archive any report.");
    await expect(f.checkbox("single")).toBeChecked();
    await f.toolbar("Archive").click();
    await f.confirm("archive");
    await expect(f.dialog).toHaveCount(0);
    await f.count(3);
    await expect(f.checkbox("single")).toHaveCount(0);
    await expect(f.toolbar("Archive")).toBeDisabled();

    await f.view("Archived").click();
    await f.count(3);
    assert.equal(f.queries.at(-1).view, "ARCHIVED");
    await expect(f.checkbox("single").locator("xpath=ancestor::tr").getByRole("button", { name: "Download XLSX", exact: true })).toBeVisible();
    await expect(f.toolbar("Restore selected")).toBeDisabled();
    await expect(f.toolbar("Archive")).toHaveCount(0);
    await f.open("restore", ["single"]);
    await f.confirm("restore");
    await f.count(2);
    await expect(f.checkbox("single")).toHaveCount(0);

    await f.open("delete", ["archived-one"]);
    await f.dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal(f.mutations.filter(item => item.action === "delete").length, 0);
    await f.toolbar("Delete").click();
    await f.confirm("delete");
    await f.count(1);
    await expect(f.checkbox("archived-one")).toHaveCount(0);

    await f.view("Active").click();
    await f.count(4);
    await f.open("delete", ["single"]);
    await f.confirm("delete");
    await f.count(3);
    await expect(f.checkbox("single")).toHaveCount(0);
    await f.open("archive", ["bulk-one", "bulk-two"]);
    await f.confirm("archive", 2);
    await f.count(1);
    await expect(selectAll).toBeDisabled();
    await expect(f.toolbar("Archive")).toBeDisabled();
    await f.view("Archived").click();
    await f.count(3);
    await f.open("restore", ["bulk-one", "bulk-two"]);
    await f.confirm("restore", 2);
    await f.count(1);
    await f.view("Active").click();
    await f.count(3);
    await f.open("delete", ["bulk-one", "bulk-two"]);
    await f.confirm("delete", 2);
    await f.count(1);
    assert.deepEqual(f.mutations.filter(item => item.id === "generating"), []);
    await f.page.close();
  }

  // Failed actions keep the report and selection available; retry is explicit.
  {
    const f = await fixture([report("retry"), report("partial-one"), report("partial-two")]);
    await f.count(3);
    for (const action of ["archive", "restore", "delete"]) {
      if (action === "restore") {
        await f.view("Archived").click();
        await f.count(1);
      } else if (action === "delete") {
        await f.view("Active").click();
        await f.count(3);
      }
      f.failures.set(`${action}:retry`, 1);
      await f.open(action, ["retry"]);
      await f.confirm(action);
      await expect(f.dialog.getByRole("alert")).toContainText(`Fixture ${action} failed for retry.`);
      await expect(f.checkbox("retry")).toBeChecked();
      await expect(f.dialog.getByRole("button", { name: `${action[0].toUpperCase() + action.slice(1)} report`, exact: true })).toBeEnabled();
      await f.confirm(action);
      await expect(f.dialog).toHaveCount(0);
      await f.count(action === "archive" || action === "delete" ? 2 : 0);
    }
    f.failures.set("archive:partial-two", 1);
    await f.open("archive", ["partial-one", "partial-two"]);
    await f.confirm("archive", 2);
    await expect(f.dialog.getByRole("alert")).toContainText("Fixture archive failed for partial-two.");
    await expect(f.checkbox("partial-one")).toHaveCount(0);
    await expect(f.checkbox("partial-two")).toBeChecked();
    await expect(f.dialog).toHaveAccessibleName("Archive report?");
    await f.dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await f.count(1);
    await expect(f.checkbox("partial-two")).toBeChecked();
    await f.toolbar("Archive").click();
    await f.confirm("archive");
    await f.count(0);
    assert.deepEqual(f.mutations.filter(item => item.id === "partial-one"), [{ id: "partial-one", action: "archive" }], "Retry must not resubmit successful targets.");
    await f.page.close();
  }

  // Ten long failures stay in a bounded, independently scrollable mobile error region.
  {
    const f = await fixture(Array.from({ length: 10 }, (_, index) => report(`mobile-failure-${index + 1}`, {
      fileName: `appointments-completed-outpatient-visits-2026-10-01-through-2026-10-31-department-${index + 1}-generated-report.xlsx`,
    })));
    await f.count(10);
    await f.page.setViewportSize({ width: 390, height: 844 });
    for (const item of f.reports) {
      const key = `archive:${item.id}`;
      f.failures.set(key, 1);
      f.failureMessages.set(key, `Fixture archive failed for ${item.id}. The generated report could not be moved because the report storage service is temporarily unavailable. Keep this selection and try again after the connection recovers.`);
    }
    await f.page.getByRole("checkbox", { name: "Select all reports on this page", exact: true }).check();
    await f.toolbar("Archive").click();
    await f.confirm("archive", 10);
    const errorRegion = f.dialog.getByRole("region", { name: "Report action errors", exact: true });
    await expect(errorRegion).toContainText("Fixture archive failed for mobile-failure-10.");
    const cancel = f.dialog.getByRole("button", { name: "Cancel", exact: true });
    const retry = f.dialog.getByRole("button", { name: "Archive 10 reports", exact: true });
    await expect(cancel).toBeEnabled();
    await expect(retry).toBeEnabled();
    const assertWithinViewport = async (locator, label) => {
      const box = await locator.boundingBox(), viewport = f.page.viewportSize();
      assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height, `${label} must be fully inside the mobile viewport.`);
    };
    await assertWithinViewport(f.dialog, "The report failure dialog");
    await assertWithinViewport(cancel, "Cancel");
    await assertWithinViewport(retry, "Archive 10 reports");
    assert.equal(await errorRegion.evaluate(element => element.scrollHeight > element.clientHeight), true, "Ten long errors must scroll within the error region.");
    const scrollY = await f.page.evaluate(() => window.scrollY);
    await errorRegion.hover();
    await f.page.mouse.wheel(0, 900);
    await expect.poll(() => errorRegion.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    assert.equal(await f.page.evaluate(() => window.scrollY), scrollY, "Scrolling errors must not move the page behind the dialog.");
    await assertWithinViewport(cancel, "Cancel after scrolling errors");
    await assertWithinViewport(retry, "Archive 10 reports after scrolling errors");
    await errorRegion.focus();
    await expect(errorRegion).toBeFocused();
    await f.page.keyboard.press("Tab");
    await expect(cancel).toBeFocused();
    await f.page.keyboard.press("Tab");
    await expect(retry).toBeFocused();
    await f.page.screenshot({ path: path.join(temporaryDirectory, "reports-archive-mobile-bulk-failures.png") });
    await f.page.keyboard.press("Shift+Tab");
    await f.page.keyboard.press("Enter");
    await expect(f.dialog).toHaveCount(0);
    await f.count(10);
    await expect(f.page.getByRole("checkbox", { name: "Select all reports on this page", exact: true })).toBeChecked();
    assert.equal(f.mutations.length, 10, "Cancel after failure must not retry any action.");
    assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "Long report filenames and errors must not overflow the mobile page.");
    await f.page.close();
  }

  // Filter, view, and page transitions clear selection; stale requests cannot replace a newer view.
  {
    const f = await fixture([
      ...Array.from({ length: 12 }, (_, index) => report(`page-${index + 1}`, { type: index % 2 ? "QUEUE" : "APPOINTMENTS" })),
      report("archived-race", { archivedAt: "2026-10-25T08:00:00.000Z", type: "QUEUE", format: "PDF", fileName: "archived-race.pdf" }),
    ]);
    await f.count(10);
    await f.checkbox("page-1").check();
    await selectDropdown(f.page.getByRole("combobox", { name: "Filter by type", exact: true }), "QUEUE");
    await f.count(6);
    await expect(f.toolbar("Archive")).toBeDisabled();
    await f.checkbox("page-2").check();
    await selectDropdown(f.page.getByRole("combobox", { name: "Filter by format", exact: true }), "XLSX");
    await f.count(6);
    await expect(f.checkbox("page-2")).not.toBeChecked();
    await selectDropdown(f.page.getByRole("combobox", { name: "Filter by type", exact: true }), "ALL");
    await selectDropdown(f.page.getByRole("combobox", { name: "Filter by format", exact: true }), "ALL");
    await f.count(10);
    await f.checkbox("page-1").check();
    await f.page.getByRole("button", { name: "Next page of reports", exact: true }).click();
    await f.count(2, 2);
    await expect(f.toolbar("Archive")).toBeDisabled();
    await f.page.getByRole("checkbox", { name: "Select all reports on this page", exact: true }).check();
    await f.toolbar("Archive").click();
    await f.confirm("archive", 2);
    await f.count(10);
    await expect(f.page.getByText("Page 1", { exact: true })).toBeVisible();
    await expect(f.page.getByRole("button", { name: "Previous page of reports", exact: true })).toBeDisabled();
    await expect(f.page.getByRole("button", { name: "Next page of reports", exact: true })).toBeDisabled();
    assert.ok(f.queries.some(query => query.cursor === "10"), "The fixture must exercise a subsequent page.");
    await f.checkbox("page-1").check();
    await f.view("Archived").click();
    await f.count(3);
    await expect(f.toolbar("Restore selected")).toBeDisabled();
    await f.view("Active").click();
    await f.count(10);
    await expect(f.checkbox("page-1")).not.toBeChecked();

    const pending = f.delayList();
    await selectDropdown(f.page.getByRole("combobox", { name: "Filter by type", exact: true }), "QUEUE");
    const delayedQuery = await pending.begun;
    assert.equal(delayedQuery.view ?? "ACTIVE", "ACTIVE");
    await f.view("Archived").click();
    await f.count(2);
    const response = f.page.waitForResponse(item => {
      const url = new URL(item.url());
      return url.pathname === "/api/staff/reports" && url.searchParams.get("type") === "QUEUE" && url.searchParams.get("view") !== "ARCHIVED";
    });
    pending.release();
    await response;
    await f.page.evaluate(() => new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))));
    await f.count(2);
    await expect(f.checkbox("archived-race")).toBeVisible();
    await expect(f.checkbox("page-2")).toHaveCount(0);

    f.failList("Fixture list unavailable.");
    await f.view("Active").click();
    await expect(f.page.getByText("Fixture list unavailable.", { exact: true })).toBeVisible();
    await expect(f.toolbar("Archive")).toBeDisabled();
    await f.view("Archived").click();
    await f.count(2);
    await f.page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "Reports controls must fit a 390px viewport.");
    await f.checkbox("archived-race").check();
    await f.toolbar("Delete").click();
    await expect(f.dialog).toBeVisible();
    assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "The report confirmation must fit a 390px viewport.");
    await f.page.screenshot({ path: path.join(temporaryDirectory, "reports-archive-mobile-confirmation.png"), fullPage: true });
    await f.dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await f.page.screenshot({ path: path.join(temporaryDirectory, "reports-archive-mobile.png"), fullPage: true });
    assert.ok(f.queries.every(query => query.limit === "10"), "Report lists must remain cursor paginated.");
    await f.page.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  process.stdout.write(`Staff report archive passed: archive/restore/delete confirmations, cancellation, bulk actions, generating exclusion, failures and retry, partial failure retention, all-ten mobile failures with independent error scrolling and keyboard-reachable buttons, selection clearing, stale response isolation, empty-page recovery, list failure and 390px layout. Screenshots: ${temporaryDirectory}\n`);
} finally {
  await browser?.close();
  await server.close();
}
