import { nativeSelect, selectDropdown } from "../helpers/searchableSelect.js";
// Run from the repository root after building: node tests/browser/staff-payment-doctor-filter.test.mjs
/* global document, window */
import assert from "node:assert/strict";
import console from "node:console";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {StaffPaymentsPage} from '/src/pages/opd-staff/StaffPaymentsPage.jsx';
  import {PaymentWorkspacePage} from '/src/pages/common/PaymentWorkspacePage.jsx';
  import {getStaffPayments} from '/src/services/staffService.js';
  import {api} from '/src/services/api.js';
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
  }, react()],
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
        && (!params.get("type") || type === params.get("type"));
    });
    return route.fulfill({ json: { payments } });
  });
  const baseUrl = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(`${baseUrl}/staff/payments`);
  const cssFiles = await fs.readdir(path.join(root, "client/dist/assets"));
  const css = await fs.readFile(path.join(root, "client/dist/assets", cssFiles.find((name) => name.startsWith("index-") && name.endsWith(".css"))), "utf8");
  await page.addStyleTag({ content: css });
  const doctorFilter = page.getByRole("combobox", { name: "Filter payments by doctor" });
  const typeFilter = page.getByRole("combobox", { name: "Payment type", exact: true });
  await expect(doctorFilter).toBeVisible();
  await expect(nativeSelect(doctorFilter).locator("option")).toHaveCount(6);
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Verified records (4)", exact: true })).toBeVisible();
  await selectDropdown(doctorFilter, doctors[0].id);
  await expect(page.getByRole("button", { name: "Verified records (2)", exact: true })).toBeVisible();
  await expect(page.getByText("Alpha appointment", { exact: true })).toBeVisible();
  await expect(page.getByText("Alpha request", { exact: true })).toBeVisible();
  await expect(page.getByText("Namesake appointment", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Awaiting secretary review (1)", exact: true }).click();
  await expect(page.getByText("Alpha pending", { exact: true })).toBeVisible();
  await expect(nativeSelect(doctorFilter)).toHaveValue(doctors[0].id);
  await page.getByRole("button", { name: "Verified records (2)", exact: true }).click();
  await selectDropdown(typeFilter, "MEDICAL_REQUEST");
  await expect(page.getByRole("button", { name: "Verified records (1)", exact: true })).toBeVisible();
  await expect(page.getByText("Alpha request", { exact: true })).toBeVisible();
  assert.equal(queries.at(-1).doctorId, doctors[0].id);
  assert.equal(queries.at(-1).type, "MEDICAL_REQUEST");
  await selectDropdown(doctorFilter, doctors[3].id);
  await expect(page.getByText("No records match these filters in this view.")).toBeVisible();
  await selectDropdown(typeFilter, "ALL");
  await selectDropdown(doctorFilter, "");
  await expect(nativeSelect(doctorFilter).getByRole("option", { name: retiredDoctor.name, includeHidden: true })).toHaveCount(1);
  await selectDropdown(doctorFilter, retiredDoctor.id);
  await expect(page.getByText("Former doctor appointment", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Awaiting secretary review (0)", exact: true }).click();
  await expect(page.getByText("No records match these filters in this view.")).toBeVisible();
  await expect(nativeSelect(doctorFilter)).toHaveValue(retiredDoctor.id);
  await selectDropdown(doctorFilter, "");
  await expect(page.getByRole("button", { name: "Verified records (4)", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Verified records (4)", exact: true }).click();
  await selectDropdown(doctorFilter, doctors[0].id);
  await expect(page.getByText("Alpha appointment", { exact: true })).toBeVisible();
  const output = path.join(root, "test-results/staff-payment-doctor-filter");
  await fs.mkdir(output, { recursive: true });
  await page.screenshot({ path: path.join(output, "desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(doctorFilter).toBeVisible();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.screenshot({ path: path.join(output, "mobile.png"), fullPage: true });
  records.push({ ...payment("Newest unpaid", doctors[0], "UNPAID"), createdAt: "2026-10-21T01:00:00.000Z" });
  await page.goto(`${baseUrl}/default/payments`);
  await expect(page.getByRole("searchbox", { name: "Filter payments by patient name" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Filter payments by doctor" })).toHaveCount(0);
  await expect(page.getByText("Newest unpaid", { exact: true })).toBeVisible();
  const worklistText = await page.locator("main").innerText();
  assert.ok(worklistText.indexOf("Newest unpaid") < worklistText.indexOf("Bea pending") && worklistText.indexOf("Bea pending") < worklistText.indexOf("Alpha pending"), "Payment records use creation time and stable descending ids, not payment status or scheduled visit time.");
  await page.getByRole("searchbox").fill("Namesake");
  await page.getByRole("button", { name: "History (1)", exact: true }).click();
  await expect(page.getByText("Namesake appointment", { exact: true })).toBeVisible();
  await expect(page.getByText("Alpha appointment", { exact: true })).toHaveCount(0);
  assert.deepEqual(errors, []);
  console.log("Staff doctor filtering, combined filters, both views, counts, reset, mobile layout, and default patient search passed.");
} finally {
  await browser.close();
  await server.close();
}
