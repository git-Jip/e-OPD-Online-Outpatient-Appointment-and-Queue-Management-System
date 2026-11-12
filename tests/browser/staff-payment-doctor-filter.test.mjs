import { nativeSelect, selectDropdown } from "../helpers/searchableSelect.js";
// Run from the repository root after building: node tests/browser/staff-payment-doctor-filter.test.mjs
/* global document, window */
import assert from "node:assert/strict";
import console from "node:console";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-staff-payment-pages-"));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {StaffPaymentsPage} from '/src/pages/opd-staff/StaffPaymentsPage.jsx';
  import {PaymentWorkspacePage} from '/src/pages/common/PaymentWorkspacePage.jsx';
  import {getStaffPayments} from '/src/services/staffService.js';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<main className="p-4">{
    location.pathname === '/staff/payments' ? <StaffPaymentsPage/> :
    <PaymentWorkspacePage getPaymentRecords={getStaffPayments} canRecordPayments={false} filterPaymentsByDate={false}/>
  }</main>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  plugins: [{
    name: "isolated-staff-payment-filter", enforce: "pre",
    resolveId(id) { if (id === "/payment-fixture.jsx") return "/__payment-fixture.jsx"; },
    load(id) {
      if (id === "/__payment-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(){}";
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!req.url.endsWith("/payments")) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/payment-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "axios"] },
});
await server.listen();
const browser = await chromium.launch({ headless: true, channel: "chrome" });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const errors = [];
  const queries = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const doctors = [
    { id: "11111111-1111-4111-8111-111111111111", name: "Alex Santos" },
    { id: "22222222-2222-4222-8222-222222222222", name: "Alex Santos" },
    { id: "33333333-3333-4333-8333-333333333333", name: "Bea Cruz" },
    { id: "44444444-4444-4444-8444-444444444444", name: "Dina Reyes" },
  ];
  const retiredDoctor = { id: "55555555-5555-4555-8555-555555555555", name: "Eva Ramos" };
  const payment = (id, doctor, status, type = "APPOINTMENT") => ({
    id, status, method: "CASH", subtotal: 200, amountDue: 200,
    createdAt: "2026-10-20T01:00:00.000Z",
    amountPaid: status === "VERIFIED" ? 200 : 0, totalDiscount: 0,
    paidAt: status === "VERIFIED" ? "2026-10-20T08:00:00.000Z" : null,
    ...(type === "MEDICAL_REQUEST" ? {
      medicalRequest: { doctor, patient: { name: id }, requestType: "MEDICAL_CERTIFICATE" },
    } : {
      appointment: { doctor, patient: { name: id }, bookingPath: type, appointmentDate: "2026-10-20", startTime: "09:00" },
    }),
  });
  const records = [
    payment("Alpha appointment", doctors[0], "VERIFIED"),
    payment("Alpha request", doctors[0], "VERIFIED", "MEDICAL_REQUEST"),
    payment("Alpha pending", doctors[0], "PENDING_VERIFICATION", "SCHEDULE"),
    payment("Namesake appointment", doctors[1], "VERIFIED"),
    payment("Bea pending", doctors[2], "PENDING_VERIFICATION"),
    payment("Former doctor appointment", retiredDoctor, "VERIFIED"),
  ];
  await context.route("**/api/staff/doctors", (route) => route.fulfill({ json: { doctors } }));
  await context.route("**/api/staff/payments**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    queries.push(Object.fromEntries(params));
    const payments = records.filter((record) => {
      const doctor = record.appointment?.doctor ?? record.medicalRequest?.doctor;
      const type = record.medicalRequest ? "MEDICAL_REQUEST" : record.appointment.bookingPath;
      return (!params.get("doctorId") || doctor.id === params.get("doctorId"))
        && (!params.get("type") || params.get("type") === "ALL" || type === params.get("type"))
        && (!params.get("channel") || params.get("channel") === "ALL"
          || (params.get("channel") === "CASH" && record.method === "CASH")
          || (params.get("channel") === "ONLINE" && (record.method === "ONLINE"
            || (["CARD", "E_WALLET"].includes(record.method)
              && (record.paymongoPaymentId || record.paymongoCheckoutSessionId || record.paymongoPaymentIntentId)))));
    });
    if (!params.get("page")) return route.fulfill({ json: { payments } });
    const counts = { history: payments.filter(record => record.status === "VERIFIED").length, worklist: payments.filter(record => record.status === "PENDING_VERIFICATION").length };
    const view = params.get("view");
    const rows = payments.filter(record => view === "ALL"
      ? ["VERIFIED", "PENDING_VERIFICATION"].includes(record.status)
      : record.status === (view === "WORKLIST" ? "PENDING_VERIFICATION" : "VERIFIED"))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id));
    const pageSize = Number(params.get("pageSize") || 10), pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
    const page = Math.min(Number(params.get("page")), pageCount);
    return route.fulfill({ json: { payments: rows.slice((page - 1) * pageSize, page * pageSize), counts, doctors: [...doctors, retiredDoctor], pageInfo: { page, pageSize, pageCount, total: rows.length } } });
  });
  const baseUrl = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(`${baseUrl}/staff/payments`);
  const cssFiles = await fs.readdir(path.join(root, "client/dist/assets"));
  const css = await fs.readFile(path.join(root, "client/dist/assets", cssFiles.find((name) => name.startsWith("index-") && name.endsWith(".css"))), "utf8");
  await page.addStyleTag({ content: css });
  const doctorFilter = page.getByRole("combobox", { name: "Filter payments by doctor" });
  const typeFilter = page.getByRole("combobox", { name: "Payment type", exact: true });
  const methodFilter = page.getByRole("combobox", { name: "Payment method", exact: true });
  await expect(methodFilter).toBeVisible();
  await expect(doctorFilter).toBeVisible();
  await expect(nativeSelect(doctorFilter).locator("option")).toHaveCount(6);
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Payment record views" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Paid records|Awaiting secretary review/u })).toHaveCount(0);
  await expect(page.locator("article")).toHaveCount(6);
  await selectDropdown(doctorFilter, doctors[0].id);
  await expect(page.locator("article")).toHaveCount(3);
  await expect(page.getByText("Alpha appointment", { exact: true })).toBeVisible();
  await expect(page.getByText("Alpha request", { exact: true })).toBeVisible();
  await expect(page.getByText("Namesake appointment", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Alpha pending", { exact: true })).toBeVisible();
  await page.getByText("Alpha pending", { exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByText("Alpha appointment", { exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Payment receipt", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog").getByText("Paid transaction", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog").getByText("Paid", { exact: true })).toBeVisible();
  const closeReceipt = page.getByRole("button", { name: "Close payment receipt", exact: true });
  await expect(page.getByRole("button", { name: "Close receipt", exact: true })).toHaveCount(0);
  const closeReceiptBounds = await closeReceipt.boundingBox();
  assert.ok(closeReceiptBounds.width >= 44 && closeReceiptBounds.height >= 44, "Receipt close has a large hit target.");
  const closeIconBounds = await closeReceipt.locator("svg").boundingBox();
  assert.ok(closeIconBounds.width >= 24 && closeIconBounds.height >= 24, "Receipt close icon is visible at 24px.");
  await closeReceipt.click();
  await expect(nativeSelect(doctorFilter)).toHaveValue(doctors[0].id);
  await selectDropdown(typeFilter, "MEDICAL_REQUEST");
  await expect(page.locator("article")).toHaveCount(1);
  await expect(page.getByText("Alpha request", { exact: true })).toBeVisible();
  assert.equal(queries.at(-1).doctorId, doctors[0].id);
  assert.equal(queries.at(-1).type, "MEDICAL_REQUEST");
  await selectDropdown(doctorFilter, doctors[3].id);
  await expect(page.getByText("No records match these filters.")).toBeVisible();
  await selectDropdown(typeFilter, "ALL");
  await selectDropdown(doctorFilter, "");
  await expect(nativeSelect(doctorFilter).getByRole("option", { name: retiredDoctor.name, includeHidden: true })).toHaveCount(1);
  await selectDropdown(doctorFilter, retiredDoctor.id);
  await expect(page.getByText("Former doctor appointment", { exact: true })).toBeVisible();
  await expect(nativeSelect(doctorFilter)).toHaveValue(retiredDoctor.id);
  await selectDropdown(doctorFilter, "");
  await expect(page.locator("article")).toHaveCount(6);
  await selectDropdown(doctorFilter, doctors[0].id);
  await expect(page.getByText("Alpha appointment", { exact: true })).toBeVisible();
  await page.screenshot({ path: path.join(output, "desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(doctorFilter).toBeVisible();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.screenshot({ path: path.join(output, "mobile.png"), fullPage: true });
  // Verified and pending records share one read-only list; filters reset pagination.
  for (let index = 1; index <= 21; index += 1) records.push({ ...payment(`Paged history ${String(index).padStart(2, "0")}`, doctors[2], "VERIFIED"), createdAt: "2026-10-22T01:00:00.000Z" });
  for (let index = 1; index <= 12; index += 1) records.push(payment(`Paged review ${index}`, doctors[2], "PENDING_VERIFICATION"));
  await selectDropdown(doctorFilter, "");
  await expect(page.getByText("Page 1 of 4", { exact: true })).toBeVisible();
  await expect(page.locator("article")).toHaveCount(10);
  await page.getByText("Paged history 21", { exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Payment receipt", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close payment receipt", exact: true }).click();
  const next = page.getByRole("button", { name: "Next page of payment records", exact: true });
  const previous = page.getByRole("button", { name: "Previous page of payment records", exact: true });
  await expect(previous).toBeDisabled(); await next.click();
  await expect(page.getByText("Page 2 of 4", { exact: true })).toBeVisible();
  await expect(nativeSelect(doctorFilter).getByRole("option", { name: retiredDoctor.name, includeHidden: true })).toHaveCount(1);
  assert.equal(queries.at(-1).page, "2"); assert.equal(queries.at(-1).pageSize, "10");
  await next.click(); await expect(page.getByText("Page 3 of 4", { exact: true })).toBeVisible();
  await next.click(); await expect(page.getByText("Page 4 of 4", { exact: true })).toBeVisible(); await expect(next).toBeDisabled();
  await selectDropdown(doctorFilter, doctors[0].id);
  await expect(page.getByText("Page 1 of 1", { exact: true })).toBeVisible();
  assert.equal(queries.at(-1).page, "1");
  await selectDropdown(doctorFilter, "");
  await expect(page.getByText("Page 1 of 4", { exact: true })).toBeVisible(); await next.click();
  await expect(page.getByText("Page 2 of 4", { exact: true })).toBeVisible();
  await page.screenshot({ path: path.join(output, "paginated-mobile.png"), fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: path.join(output, "paginated-desktop.png"), fullPage: true });
  assert.equal(queries.at(-1).view, "ALL");
  await selectDropdown(typeFilter, "SCHEDULE"); await expect(page.getByText("Page 1 of 1", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Verify|Record payment|Prepare charges/u })).toHaveCount(0);
  // A gateway card/wallet remains Online, while onsite card/wallet and full discounts stay in All.
  const methodRecord = (id, doctor, method, status = "VERIFIED", type = "APPOINTMENT", gateway = {}) => ({
    ...payment(id, doctor, status, type), method, createdAt: "2026-10-23T01:00:00.000Z", ...gateway,
  });
  records.push(
    methodRecord("Online certificate", doctors[0], "ONLINE", "VERIFIED", "MEDICAL_REQUEST"),
    methodRecord("Online card", doctors[0], "CARD", "VERIFIED", "APPOINTMENT", { paymongoPaymentId: "pay_fixture" }),
    methodRecord("Online wallet", doctors[2], "E_WALLET", "PENDING_VERIFICATION", "SCHEDULE", { paymongoPaymentIntentId: "pi_fixture" }),
    methodRecord("Onsite card", doctors[0], "CARD"),
    methodRecord("Onsite wallet", doctors[0], "E_WALLET"),
    methodRecord("Full discount", doctors[0], "FULL_DISCOUNT"),
  );
  await selectDropdown(typeFilter, "ALL");
  await expect(page.getByText("Page 1 of 5", { exact: true })).toBeVisible();
  await selectDropdown(methodFilter, "CASH");
  await expect(page.getByText("Page 1 of 4", { exact: true })).toBeVisible();
  await expect(page.getByText("Online card", { exact: true })).toHaveCount(0);
  await next.click(); await expect(page.getByText("Page 2 of 4", { exact: true })).toBeVisible();
  await selectDropdown(methodFilter, "ONLINE");
  await expect(page.getByText("Page 1 of 1", { exact: true })).toBeVisible();
  await expect(page.locator("article")).toHaveCount(3);
  for (const name of ["Online card", "Online wallet", "Online certificate"]) await expect(page.getByText(name, { exact: true })).toBeVisible();
  for (const name of ["Onsite card", "Onsite wallet", "Full discount"]) await expect(page.getByText(name, { exact: true })).toHaveCount(0);
  assert.equal(queries.at(-1).channel, "ONLINE");
  assert.equal(queries.at(-1).page, "1");
  await selectDropdown(doctorFilter, doctors[0].id);
  await expect(page.locator("article")).toHaveCount(2);
  await selectDropdown(typeFilter, "MEDICAL_REQUEST");
  await expect(page.locator("article")).toHaveCount(1);
  await expect(page.getByText("Online certificate", { exact: true })).toBeVisible();
  assert.equal(queries.at(-1).channel, "ONLINE"); assert.equal(queries.at(-1).doctorId, doctors[0].id); assert.equal(queries.at(-1).type, "MEDICAL_REQUEST");
  await selectDropdown(doctorFilter, doctors[3].id);
  await expect(page.getByText("No records match these filters.")).toBeVisible();
  await selectDropdown(doctorFilter, ""); await selectDropdown(typeFilter, "ALL");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(methodFilter).toBeVisible();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.screenshot({ path: path.join(output, "method-filter-mobile.png"), fullPage: true });
  await selectDropdown(methodFilter, "ALL");
  await expect(page.getByText("Page 1 of 5", { exact: true })).toBeVisible();
  await expect(page.getByText("Full discount", { exact: true })).toBeVisible();
  records.push({ ...payment("Newest unpaid", doctors[0], "UNPAID"), createdAt: "2026-10-21T01:00:00.000Z" });
  await page.goto(`${baseUrl}/default/payments`);
  await expect(page.getByRole("searchbox", { name: "Filter payments by patient name" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Filter payments by doctor" })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Payment method", exact: true })).toHaveCount(0);
  await expect(page.getByText("Newest unpaid", { exact: true })).toBeVisible();
  const worklistText = await page.locator("main").innerText();
  assert.ok(worklistText.indexOf("Newest unpaid") < worklistText.indexOf("Bea pending") && worklistText.indexOf("Bea pending") < worklistText.indexOf("Alpha pending"), "Payment records use creation time and stable descending ids, not payment status or scheduled visit time.");
  await page.getByRole("searchbox").fill("Namesake");
  await page.getByRole("button", { name: "History (1)", exact: true }).click();
  await expect(page.getByText("Namesake appointment", { exact: true })).toBeVisible();
  await expect(page.getByText("Alpha appointment", { exact: true })).toHaveCount(0);
  assert.deepEqual(errors, []);
  console.log(`Staff combined records passed: no view tabs, verified receipts, pending read-only, doctor/type filters, pagination, reset, mobile layout and default patient search. Screenshots: ${output}`);
} finally {
  await browser.close();
  await server.close();
}
