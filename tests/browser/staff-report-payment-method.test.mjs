/* global document, window */
// Run from the repository root: node tests/browser/staff-report-payment-method.test.mjs
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";
import { nativeSelect, selectDropdown } from "../helpers/searchableSelect.js";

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
  await page.clock.setFixedTime(new Date("2026-11-04T04:00:00Z"));
  const errors = [], unexpected = [], writes = [], queries = [], downloadRequests = [];
  page.on("pageerror", error => errors.push(error.message));
  const reports = [
    { id: "legacy", type: "PATIENT_VISITS", format: "CSV", filters: null },
    { id: "appointments", type: "APPOINTMENTS", format: "CSV", filters: { channel: "CASH" } },
  ].map(report => ({ ...report, status: "READY", createdAt: "2026-10-20T08:00:00.000Z", fileName: `${report.id}.${report.format.toLowerCase()}` }));
  let failNextGeneration = false;
  const contentTypes = { XLSX: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", PDF: "application/pdf", CSV: "text/csv" };
  // Download transport fixture only; workbook contents are covered by server tests.
  const fileBody = report => report.format === "XLSX"
    ? Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(`Isolated ${report.filters?.channel ?? "ALL"} workbook fixture`)])
    : Buffer.from(report.format === "PDF"
      ? `%PDF-1.4\n% Isolated ${report.filters?.channel ?? "ALL"} report download fixture\n%%EOF\n`
      : `Method,Amount\n${report.filters?.channel ?? "ALL"},200\n`);
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    assert.equal(url.origin, origin, "The fixture never contacts a real service.");
    if (url.pathname === "/fixture.js") return route.fulfill({ contentType: "application/javascript", body: script });
    if (url.pathname === "/fixture.css") return route.fulfill({ contentType: "text/css", body: css });
    if (url.pathname === "/staff/reports") return route.fulfill({ contentType: "text/html", body:
      '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>' });
    if (url.pathname === "/favicon.ico") return route.fulfill({ status: 204 });
    if (url.pathname === "/api/staff/reports" && request.method() === "GET") {
      queries.push(Object.fromEntries(url.searchParams));
      const filtered = reports.filter(report => (!url.searchParams.has("type") || report.type === url.searchParams.get("type"))
        && (!url.searchParams.has("format") || report.format === url.searchParams.get("format")));
      return route.fulfill({ json: { reports: filtered, nextCursor: null } });
    }
    if (url.pathname === "/api/staff/reports" && request.method() === "POST") {
      const input = request.postDataJSON();
      assert.notEqual(input.type, "PATIENT_VISITS", "Retired report types cannot be generated.");
      assert.ok(["XLSX", "PDF"].includes(input.format), "New reports must use Excel or PDF.");
      writes.push(input);
      if (failNextGeneration) {
        failNextGeneration = false;
        return route.fulfill({ status: 503, json: { message: "Report generation is temporarily unavailable." } });
      }
      const report = { id: `generated-${writes.length}`, type: input.type, format: input.format, filters: { ...input },
        status: "READY", createdAt: "2026-10-31T08:00:00.000Z", fileName: `report-${writes.length}.${input.format.toLowerCase()}` };
      reports.unshift(report);
      return route.fulfill({ status: 201, json: { report } });
    }
    const downloadMatch = /^\/api\/staff\/reports\/([^/]+)\/download$/u.exec(url.pathname);
    if (downloadMatch && request.method() === "GET") {
      const report = reports.find(item => item.id === downloadMatch[1]);
      assert.ok(report, "Only fixture reports may be downloaded.");
      downloadRequests.push(report.id);
      return route.fulfill({ contentType: contentTypes[report.format], body: fileBody(report) });
    }
    unexpected.push(`${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 500, json: { message: "Unexpected fixture request" } });
  });
  await page.goto(`${origin}/staff/reports`);
  await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible();
  await expect(page.getByText("2 generated reports on this page", { exact: true })).toBeVisible();
  await expect(page.getByText("Page 1", { exact: true })).toBeVisible();
  const type = page.getByRole("combobox", { name: "Report type", exact: true });
  const typeFilter = page.getByRole("combobox", { name: "Filter by type", exact: true });
  const activeTypes = ["Appointments", "Queue", "Payments", "Doctor schedules"];
  assert.deepEqual(await nativeSelect(type).locator("option").allTextContents(), activeTypes);
  assert.deepEqual(await nativeSelect(typeFilter).locator("option").allTextContents(), ["All types", ...activeTypes]);
  await type.click();
  await expect(page.getByRole("option", { name: "Completed patient visits", exact: true })).toHaveCount(0);
  await expect(page.getByRole("option", { name: "Doctor schedules", exact: true })).toBeVisible();
  await page.screenshot({ path: path.join(temporaryDirectory, "active-report-options.png"), fullPage: true });
  await type.press("Escape");
  const format = page.getByRole("combobox", { name: "Format", exact: true });
  const formatFilter = page.getByRole("combobox", { name: "Filter by format", exact: true });
  const period = page.getByRole("combobox", { name: "Time period", exact: true });
  const method = page.getByRole("combobox", { name: "Payment method", exact: true });
  const generate = page.getByRole("button", { name: "Generate report", exact: true });
  await expect(nativeSelect(format)).toHaveValue("XLSX");
  assert.deepEqual(await nativeSelect(format).locator("option").allTextContents(), ["Excel (.xlsx)", "PDF (printable)"]);
  assert.deepEqual(await nativeSelect(formatFilter).locator("option").allTextContents(), ["All formats", "Excel (.xlsx)", "PDF"]);
  assert.deepEqual(await nativeSelect(period).locator("option").allTextContents(), ["All dates", "This day", "This week", "This month", "Custom range"]);
  await expect(nativeSelect(format).locator('option[value="CSV"]')).toHaveCount(0);
  await expect(nativeSelect(formatFilter).locator('option[value="CSV"]')).toHaveCount(0);
  await expect(method).toHaveCount(0);
  await expect(page.getByText("Cash only", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Online only", { exact: true })).toHaveCount(0);
  await selectDropdown(type, "PAYMENTS");
  await expect(method).toBeVisible();
  await expect(nativeSelect(method)).toHaveValue("ALL");
  assert.deepEqual(await nativeSelect(method).locator("option").allTextContents(), ["All payment methods", "Cash", "Online"]);

  const submit = async expected => {
    const count = writes.length;
    await generate.click();
    await expect.poll(() => writes.length).toBe(count + 1);
    await expect(generate).toBeEnabled();
    assert.deepEqual(writes.at(-1), expected);
    await expect(page.getByText(`${reports.length} generated reports on this page`, { exact: true })).toBeVisible();
    await expect(page.getByText("Page 1", { exact: true })).toBeVisible();
  };
  await submit({ type: "PAYMENTS", format: "XLSX", dateFrom: "", dateTo: "", channel: "ALL" });
  await expect(page.getByText("Cash only", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Online only", { exact: true })).toHaveCount(0);

  await selectDropdown(method, "CASH");
  await selectDropdown(period, "CUSTOM");
  await page.getByLabel("Date from", { exact: true }).fill("2026-10-01");
  await page.getByLabel("Date to", { exact: true }).fill("2026-10-07");
  await submit({ type: "PAYMENTS", format: "XLSX", dateFrom: "2026-10-01", dateTo: "2026-10-07", channel: "CASH" });
  const cashReport = reports[0];
  const cashRow = page.getByRole("row").filter({ has: page.getByText("Cash only", { exact: true }) });
  await expect(cashRow).toHaveCount(1);
  await expect(cashRow.getByRole("cell").filter({ hasText: "PAYMENTS" })).toContainText("PAYMENTS");
  const downloadAndCheck = async (row, report) => {
    const pendingDownload = page.waitForEvent("download");
    const pendingResponse = page.waitForResponse(response => new URL(response.url()).pathname === `/api/staff/reports/${report.id}/download`);
    await row.getByRole("button", { name: `Download ${report.format}`, exact: true }).click();
    const download = await pendingDownload;
    assert.equal((await pendingResponse).headers()["content-type"], contentTypes[report.format]);
    assert.equal(download.suggestedFilename(), report.fileName);
    // Verify the actual download Blob without depending on a host download folder.
    const bytes = Buffer.from(await page.evaluate(async () =>
      Array.from(new Uint8Array(await window.fixtureDownloadBlob.arrayBuffer()))));
    assert.deepEqual(bytes, fileBody(report));
    if (report.format === "XLSX") {
      assert.equal(download.suggestedFilename().endsWith(".xlsx"), true);
      assert.equal(bytes.subarray(0, 2).toString("ascii"), "PK");
    }
    assert.equal(downloadRequests.at(-1), report.id);
  };
  await downloadAndCheck(cashRow, cashReport);
  const legacyReport = reports.find(report => report.id === "legacy");
  const legacyRow = page.getByRole("row").filter({ has: page.getByRole("cell", { name: "PATIENT VISITS", exact: true }) })
    .filter({ has: page.getByRole("button", { name: "Download CSV", exact: true }) });
  await expect(legacyRow.getByRole("cell", { name: "CSV", exact: true })).toBeVisible();
  await downloadAndCheck(legacyRow, legacyReport);
  await selectDropdown(formatFilter, "XLSX");
  await expect(page.getByText("2 generated reports on this page", { exact: true })).toBeVisible();
  await expect(page.getByText("Page 1", { exact: true })).toBeVisible();
  assert.equal(queries.at(-1).format, "XLSX");
  await expect(page.getByRole("button", { name: "Download CSV", exact: true })).toHaveCount(0);
  await selectDropdown(formatFilter, "ALL");
  await expect(legacyRow.getByRole("button", { name: "Download CSV", exact: true })).toBeVisible();

  await selectDropdown(method, "ONLINE");
  await selectDropdown(format, "PDF");
  await selectDropdown(period, "THIS_WEEK");
  await submit({ type: "PAYMENTS", format: "PDF", dateFrom: "2026-11-02", dateTo: "2026-11-08", channel: "ONLINE" });
  const onlineReport = reports[0];
  const onlineRow = page.getByRole("row").filter({ has: page.getByText("Online only", { exact: true }) });
  await expect(onlineRow).toHaveCount(1);
  await expect(onlineRow.getByRole("cell").filter({ hasText: "PAYMENTS" })).toContainText("PAYMENTS");
  await downloadAndCheck(onlineRow, onlineReport);
  await page.screenshot({ path: path.join(temporaryDirectory, "reports-desktop.png"), fullPage: true });

  await selectDropdown(method, "CASH");
  await selectDropdown(period, "CUSTOM");
  await page.getByLabel("Date from", { exact: true }).fill("2026-10-08");
  await page.getByLabel("Date to", { exact: true }).fill("2026-10-12");
  const failedPayload = { type: "PAYMENTS", format: "PDF", dateFrom: "2026-10-08", dateTo: "2026-10-12", channel: "CASH" };
  failNextGeneration = true;
  await submit(failedPayload);
  await expect(page.getByText("Report generation is temporarily unavailable.", { exact: true })).toBeVisible();
  await expect(nativeSelect(method)).toHaveValue("CASH");
  await expect(nativeSelect(format)).toHaveValue("PDF");
  await expect(nativeSelect(period)).toHaveValue("CUSTOM");
  await expect(page.getByLabel("Date from", { exact: true })).toHaveValue("2026-10-08");
  await expect(page.getByLabel("Date to", { exact: true })).toHaveValue("2026-10-12");
  await submit(failedPayload);
  await expect(page.getByText("Report generation is temporarily unavailable.", { exact: true })).toHaveCount(0);

  // A retained payment choice must never leak into another report's request.
  for (const reportType of ["APPOINTMENTS", "QUEUE", "DOCTOR_SCHEDULES"]) {
    await selectDropdown(type, reportType);
    await expect(method).toHaveCount(0);
    const range = reportType === "DOCTOR_SCHEDULES" ? { dateFrom: "", dateTo: "" } : { dateFrom: "2026-10-08", dateTo: "2026-10-12" };
    await submit({ type: reportType, format: "PDF", ...range });
    assert.equal(Object.hasOwn(writes.at(-1), "channel"), false);
  }
  await selectDropdown(type, "PAYMENTS");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(method).toBeVisible();
  await expect(page.getByLabel("Date from", { exact: true })).toBeVisible();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "The reports page must fit a 390px viewport.");
  await method.click();
  await expect(page.getByRole("option", { name: "All payment methods", exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: "Cash", exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: "Online", exact: true })).toBeVisible();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "The payment method popup must fit a 390px viewport.");
  await method.press("Escape");
  await page.screenshot({ path: path.join(temporaryDirectory, "reports-mobile.png"), fullPage: true });
  for (const [preset, dateFrom, dateTo] of [
    ["THIS_DAY", "2026-11-04", "2026-11-04"],
    ["THIS_WEEK", "2026-11-02", "2026-11-08"],
    ["THIS_MONTH", "2026-11-01", "2026-11-30"],
  ]) {
    await selectDropdown(period, preset);
    await expect(page.getByLabel("Date from", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Date to", { exact: true })).toHaveCount(0);
    await submit({ type: "PAYMENTS", format: "PDF", dateFrom, dateTo, channel: "CASH" });
  }
  assert.deepEqual(downloadRequests, [cashReport.id, legacyReport.id, onlineReport.id]);
  assert.ok(writes.every(write => write.format !== "CSV"), "Legacy CSV downloads must not reenable CSV generation.");
  assert.ok(queries.every(query => query.limit === "10" && !Object.hasOwn(query, "channel")), "Report scope is stored per report, not applied to the report list request.");
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  process.stdout.write(`Staff report payment methods passed: Excel default, Cash XLSX, Online PDF, legacy CSV download, Excel filter, date ranges, download blobs, scoped labels, failure retention, nonpayment isolation and 390px layout. Screenshots: ${temporaryDirectory}\n`);
} finally {
  await browser?.close();
}
