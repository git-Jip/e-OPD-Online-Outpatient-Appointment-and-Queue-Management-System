/* global document, window */
// Run from the repository root: node tests/browser/staff-report-payment-method.test.mjs
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import console from "node:console";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";
import { selectDropdown } from "../helpers/searchableSelect.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const temporaryDirectory = path.join(root, "node_modules/.cache/eopd-staff-reports");
await fs.mkdir(temporaryDirectory, { recursive: true });
const { build } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const entryId = path.join(root, "client/report-fixture.jsx").replaceAll("\\", "/");
const origin = "http://reports.fixture.test";
const entry = `
  import React from 'react';import {createRoot} from 'react-dom/client';
  import {StaffReportsPage} from '/src/pages/opd-staff/StaffReportsPage.jsx';
  import {api} from '/src/services/api.js';import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  const createObjectURL=URL.createObjectURL.bind(URL);
  URL.createObjectURL=blob=>{window.fixtureDownloadBlob=blob;return createObjectURL(blob);};
  createRoot(document.getElementById('root')).render(<main className="mx-auto max-w-7xl p-4 sm:p-6"><StaffReportsPage/></main>);
`;
const built = await build({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [{
    name: "staff-report-payment-method-fixture", enforce: "pre",
    resolveId(id) { if (id.replaceAll("\\", "/") === entryId) return entryId; },
    load(id) {
      if (id.replaceAll("\\", "/") === entryId) return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(){}";
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  build: { write: false, minify: false, lib: { entry: entryId, formats: ["iife"], name: "ReportsFixture" } },
});
const outputs = (Array.isArray(built) ? built : [built]).flatMap(result => result.output);
const script = outputs.filter(output => output.type === "chunk").map(output => output.code).join("\n");
const css = outputs.filter(output => output.type === "asset" && output.fileName.endsWith(".css"))
  .map(output => output.source).join("\n").replace(/@import[^;]+;/gu, "");

let browser;
try {
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Singapore", acceptDownloads: true });
  await page.clock.setFixedTime(new Date("2026-12-08T04:00:00Z"));
  const errors = [], writes = [], exports = [];
  page.on("pageerror", error => errors.push(error.message));
  let failNextGeneration = false, failNextExport = false, empty = false;
  let latest;
  const snapshots = new Map();
  function preview(body) {
    const filters = { dateFrom: body.dateFrom || null, dateTo: body.dateTo || null, ...(body.type === "PAYMENTS" ? { channel: body.channel ?? "ALL" } : {}) };
    const headers = body.type === "PAYMENTS" ? [
      { key: "date", label: "Record Date" }, { key: "patient", label: "Patient" }, { key: "doctor", label: "Doctor" },
      { key: "paid", label: "Amount Paid", align: "right" }, { key: "method", label: "Method" },
    ] : [{ key: "date", label: "Date" }, { key: "patient", label: "Patient" }, { key: "doctor", label: "Doctor" }, { key: "status", label: "Status" }];
    const rows = empty ? [] : Array.from({ length: body.type === "PAYMENTS" ? 35 : 2 }, (_, index) => ({
      date: "2026-12-08", patient: `Fixture Patient ${index + 1}`, doctor: "Sample Doctor, MD", paid: "200.00", status: "COMPLETED",
      method: body.channel === "CASH" ? "Cash" : ["GCash", "Maya", "GCash (QR Ph)", "E-wallet (not recorded)"][index % 4],
    }));
    return { type: body.type, filters, headers, rows, generatedAt: "2026-12-08T04:00:00.000Z", generatedBy: { name: "Sample Staff", position: "OPD Staff" },
      summary: body.type === "PAYMENTS" ? { label: "Total", values: { paid: String(rows.length * 200) } } : { label: `Total: ${rows.length} records`, values: null },
      exportToken: `fixture-token-${writes.length}` };
  }
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/staff/reports/export") {
      assert.equal(request.method(), "POST");
      const body = request.postDataJSON(); exports.push(body);
      assert.deepEqual(Object.keys(body).sort(), ["format", "token"]);
      assert.ok(snapshots.has(body.token), "Only a generated preview can be downloaded.");
      if (failNextExport) { failNextExport = false; return route.fulfill({ status: 409, json: { message: "This report preview has expired or is unavailable. Generate the report again." } }); }
      return route.fulfill({ contentType: body.format === "PDF" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        body: Buffer.from(body.format === "PDF" ? "%PDF-1.4\nFixture report" : "PK-fixture-spreadsheet") });
    }
    if (url.pathname.startsWith("/api/")) {
      assert.equal(url.pathname, "/api/staff/reports", "No history, archive, or stored-report endpoint should be called.");
      assert.equal(request.method(), "POST", "The report page must never fetch a saved-report register.");
      const body = request.postDataJSON(); writes.push(body);
      assert.equal(body.format, undefined, "Choose file formats after generating the preview.");
      if (failNextGeneration) { failNextGeneration = false; return route.fulfill({ status: 503, json: { message: "Report data is temporarily unavailable." } }); }
      latest = preview(body); snapshots.set(latest.exportToken, latest);
      return route.fulfill({ status: 201, json: { report: latest } });
    }
    if (url.pathname === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: script });
    return route.fulfill({ contentType: "text/html", body: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>` });
  });
  await page.goto(`${origin}/staff/reports`);
  const generate = page.getByRole("button", { name: "Generate report", exact: true });
  const result = page.getByRole("region", { name: "Report preview", exact: true });
  const table = page.getByRole("table");
  await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible();
  assert.equal(writes.length, 0);
  await expect(page.getByRole("button", { name: /^(Active|Archived|Archive|Restore|Delete)$/ })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Format", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Download PDF" })).toHaveCount(0);
  await selectDropdown(page.getByRole("combobox", { name: "Report type", exact: true }), "PAYMENTS");
  await selectDropdown(page.getByRole("combobox", { name: "Payment method", exact: true }), "ONLINE");
  await generate.click();
  await expect(result).toBeVisible();
  await expect(result.getByRole("heading", { name: "Payments report", exact: true })).toBeVisible();
  await expect(table.locator("tbody tr")).toHaveCount(25);
  await expect(table.getByRole("cell", { name: "GCash", exact: true }).first()).toBeVisible();
  await expect(table.getByRole("cell", { name: "Maya", exact: true }).first()).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "Status", exact: true })).toHaveCount(0);
  await expect(table.getByRole("columnheader", { name: "Amount Due", exact: true })).toHaveCount(0);
  await expect(table.getByRole("columnheader", { name: "Amount Paid", exact: true })).toBeVisible();
  await expect(table.locator("tfoot")).toContainText("7,000.00");
  await expect(result).toContainText("35 records");
  await result.getByRole("button", { name: "Next page of report rows" }).click();
  await expect(table.locator("tbody tr")).toHaveCount(10);
  await expect(table).toContainText("Fixture Patient 35");
  await expect(table.locator("tfoot")).toContainText("7,000.00");
  for (const format of ["PDF", "XLSX"]) {
    const pending = page.waitForEvent("download");
    await result.getByRole("button", { name: `Download ${format}`, exact: true }).click();
    const download = await pending;
    assert.match(download.suggestedFilename(), new RegExp(`^payments-online-.*\\.${format.toLowerCase()}$`));
    assert.equal(exports.at(-1).token, latest.exportToken);
    assert.equal(writes.length, 1, "Downloading must not regenerate or save a report.");
  }
  const screenshots = path.join(temporaryDirectory, "preview");
  await fs.mkdir(screenshots, { recursive: true });
  await result.getByRole("button", { name: "Previous page of report rows" }).click();
  await page.screenshot({ path: path.join(screenshots, "desktop.png"), fullPage: true });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "Only the report table may scroll horizontally.");
    await page.screenshot({ path: path.join(screenshots, `mobile-${width}.png`), fullPage: true });
  }
  failNextExport = true;
  await result.getByRole("button", { name: "Download PDF", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Generate the report again");
  await expect(table).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await selectDropdown(page.getByRole("combobox", { name: "Time period", exact: true }), "CUSTOM");
  await expect(result).toHaveCount(0);
  await page.getByLabel("Date from", { exact: true }).fill("2026-12-09");
  await page.getByLabel("Date to", { exact: true }).fill("2026-12-08");
  await generate.click();
  assert.equal(writes.length, 1, "An invalid date range must not request a report.");
  await page.getByLabel("Date from", { exact: true }).fill("2026-12-01");
  await generate.click();
  await expect(result).toBeVisible();
  assert.equal(writes.at(-1).dateFrom, "2026-12-01");
  assert.equal(writes.at(-1).dateTo, "2026-12-08");
  await selectDropdown(page.getByRole("combobox", { name: "Report type", exact: true }), "APPOINTMENTS");
  await expect(page.getByRole("combobox", { name: "Payment method", exact: true })).toHaveCount(0);
  failNextGeneration = true;
  await generate.click();
  await expect(page.getByRole("alert")).toContainText("Report data is temporarily unavailable.");
  await expect(result).toHaveCount(0);
  assert.equal(writes.at(-1).channel, undefined);
  await generate.click();
  await expect(table.getByRole("columnheader", { name: "Status", exact: true })).toBeVisible();
  await selectDropdown(page.getByRole("combobox", { name: "Report type", exact: true }), "DOCTOR_SCHEDULES");
  await expect(page.getByRole("combobox", { name: "Time period", exact: true })).toHaveCount(0);
  empty = true;
  await generate.click();
  await expect(table).toContainText("No records match these filters.");
  await expect(table.locator("tfoot")).toContainText("Total: 0 records");
  assert.deepEqual(writes.at(-1), { type: "DOCTOR_SCHEDULES" });
  const pendingEmpty = page.waitForEvent("download");
  await result.getByRole("button", { name: "Download XLSX", exact: true }).click();
  await pendingEmpty;
  assert.deepEqual(errors, []);
  console.log(`PASS: preview-only reports, all-row totals, actual payment labels, both downloads, date validation, no history requests, failure recovery, and responsive tables. Screenshots: ${screenshots}`);
} finally { await browser?.close(); }
