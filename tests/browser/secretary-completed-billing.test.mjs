// Run from the repository root: node tests/browser/secretary-completed-billing.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-completed-billing-"));
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{
    name: "isolated-completed-billing", enforce: "pre",
    resolveId(id) { if (id === "/billing-fixture.jsx") return "/__billing-fixture.jsx"; },
    load(id) {
      if (id === "/__billing-fixture.jsx") return `
        import React from 'react';import {createRoot} from 'react-dom/client';
        import {SecretaryPaymentsPage} from '/src/pages/doctor-secretary/SecretaryPaymentsPage.jsx';
        import {api} from '/src/services/api.js';import '/src/styles.css';
        api.defaults.baseURL=location.origin+'/api';
        createRoot(document.getElementById('root')).render(<main className="p-6"><SecretaryPaymentsPage/></main>);
      `;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect,useRef} from 'react';export function useRealtimeRefresh(callback){const current=useRef(callback);current.current=callback;
        useEffect(()=>{const refresh=()=>current.current();window.addEventListener('billing-refresh',refresh);return()=>window.removeEventListener('billing-refresh',refresh);},[]);}
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/secretary/payments") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/billing-fixture.jsx"></script></body></html>'));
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
  const page = await browser.newPage({ viewport: { width: 1360, height: 1000 } });
  const errors = [], unexpected = [], writes = [];
  page.on("pageerror", error => errors.push(error.message));
  const visit = (id, appointmentDate) => ({ id, appointmentDate, startTime: "09:00", endTime: "10:00", bookingPath: "SCHEDULE", status: "COMPLETED",
    patient: { id: `patient-${id}`, name: `Fictional ${id}` }, doctor: { id: "doctor", name: "Fictional doctor" } });
  const past = { ...visit("older", "2026-11-02"), bookingPath: "APPOINTMENT" }, current = visit("completed", "2026-11-04");
  const appointmentRate = { id: "appointment-rate", code: "OPD_CONSULTATION", name: "By appointment consultation", amount: 180 };
  const scheduleRate = { id: "schedule-rate", code: "OPD_SCHEDULE_CONSULTATION", name: "By schedule consultation", amount: 200 };
  let priceRules = [];
  const confirmed = { ...visit("confirmed-appointment", "2026-11-04"), bookingPath: "APPOINTMENT", status: "CONFIRMED" };
  const inConsultation = { ...visit("in-consultation-schedule", "2026-11-04"), status: "IN_CONSULTATION" };
  const completedAppointment = { ...visit("saved-completed-appointment", "2026-11-04"), bookingPath: "APPOINTMENT" };
  const savedBill = (id, appointment, subtotal) => ({ id, appointment, subtotal, totalDiscount: 0, amountDue: subtotal, amountPaid: 0,
    isPosted: true, status: "UNPAID", method: "CASH", lineItems: [{ id: `${id}-base`, label: "Consultation fee", amount: subtotal, sortOrder: 0 }] });
  const medicalRequestBill = { ...savedBill("medical-request-payment", null, 100), medicalRequest: {
    id: "medical-request", requestType: "MEDICAL_CERTIFICATE", serviceName: "Medical certificate", deliveryMethod: "PICKUP",
    patient: { id: "patient-medical-request", name: "Fictional medical request" }, doctor: current.doctor,
    appointment: confirmed,
  } };
  let unbilled = [past], payments = [
    savedBill("premature-appointment-payment", confirmed, 200),
    savedBill("premature-schedule-payment", inConsultation, 200),
    savedBill("completed-appointment-payment", completedAppointment, 300),
    medicalRequestBill,
  ];
  await page.route("**/api/**", async route => {
    const request = route.request(), url = new URL(request.url());
    const json = body => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (request.method() === "POST" && url.pathname === "/api/doctor/appointments/completed/payment") {
      writes.push(request.postDataJSON());
      const payment = { id: "saved-payment", appointment: current, servicePriceRule: scheduleRate, subtotal: 250, totalDiscount: 0, amountDue: 250, amountPaid: 0,
        isPosted: true, status: "UNPAID", method: "CASH", lineItems: [
          { id: "base", label: scheduleRate.name, amount: 200, sortOrder: 0 },
          { id: "extra", label: "Dressing", amount: 50, unitPrice: 50, quantity: 1, sortOrder: 1 },
        ] };
      payments = [...payments.filter(entry => entry.id !== payment.id), payment]; unbilled = [past]; return json({ payment });
    }
    if (request.method() === "GET") {
      if (url.pathname === "/api/doctor/payments") return json({ payments, unbilledAppointments: unbilled });
      if (url.pathname === "/api/doctor/appointments") return json({ appointments: [] });
      if (url.pathname === "/api/doctor/price-rules") return json({ priceRules });
      if (url.pathname === "/api/doctor/payments/history") return json({ payments: [], pageInfo: { total: 0, pageCount: 1, page: 1, pageSize: 10 } });
      if (url.pathname === "/api/doctor/payments/reconciliation") return json({ exceptions: [], nextCursor: null });
    }
    unexpected.push(`${request.method()} ${url.pathname}`); return route.fulfill({ status: 404, json: { message: "Unexpected fixture request" } });
  });
  await page.goto(`${server.resolvedUrls.local[0]}secretary/payments`);
  const row = label => page.getByRole("button").filter({ has: page.getByText(label, { exact: true }) });
  const expectEligibleSavedBills = async () => {
    await expect(row("Fictional saved-completed-appointment")).toHaveCount(1);
    await expect(row("Fictional saved-completed-appointment").getByText("₱300.00", { exact: true })).toBeVisible();
    await expect(row("Fictional medical request")).toHaveCount(1);
    await expect(row("Fictional medical request").getByText("₱100.00", { exact: true })).toBeVisible();
    await expect(row("Fictional confirmed-appointment")).toHaveCount(0);
    await expect(row("Fictional in-consultation-schedule")).toHaveCount(0);
  };
  await expect(row("Fictional older")).toBeVisible();
  await expect(row("Fictional older").getByText("Not set", { exact: true })).toBeVisible();
  await expectEligibleSavedBills();
  priceRules = [appointmentRate, scheduleRate];
  unbilled = [current, past];
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("billing-refresh")));
  await expect(row("Fictional completed")).toBeVisible();
  await expect(row("Fictional completed").getByText("₱200.00", { exact: true })).toBeVisible();
  await expect(row("Fictional older").getByText("₱180.00", { exact: true })).toBeVisible();
  await expectEligibleSavedBills();
  await row("Fictional completed").click();
  await expect(page.getByRole("button", { name: "Record payment received", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Prepare charges", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Prepare charges", exact: true });
  const amount = dialog.getByRole("spinbutton", { name: "Base amount", exact: true });
  await expect(amount).toHaveValue("200");
  await expect(amount).toHaveAttribute("readonly", "");
  await expect(dialog.getByRole("combobox", { name: "Base consultation fee", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Add service", exact: true }).click();
  await dialog.getByRole("textbox", { name: "Service name 1", exact: true }).fill("Dressing");
  await dialog.getByRole("spinbutton", { name: "Service unit price 1", exact: true }).fill("50");
  await dialog.getByRole("button", { name: "Save charges", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row("Fictional completed")).toHaveCount(1);
  await expect(row("Fictional completed").getByText("₱250.00", { exact: true })).toBeVisible();
  await expect(row("Fictional completed").getByText("Not set", { exact: true })).toHaveCount(0);
  await expectEligibleSavedBills();
  assert.equal(writes.length, 1); assert.equal(writes[0].subtotal, 250); assert.equal(writes[0].amountPaid, 0);
  assert.equal(writes[0].servicePriceRuleId, scheduleRate.id);
  priceRules = [appointmentRate, { ...scheduleRate, amount: 400 }];
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("billing-refresh")));
  await row("Fictional completed").click();
  await expect(page.getByRole("button", { name: "Edit charges", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Record payment received", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit charges", exact: true }).click();
  const editDialog = page.getByRole("dialog", { name: "Edit charges", exact: true });
  await expect(editDialog.getByRole("spinbutton", { name: "Base amount", exact: true })).toHaveValue("200");
  await expect(editDialog.getByRole("spinbutton", { name: "Service unit price 1", exact: true })).toHaveValue("50");
  await editDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.screenshot({ path: path.join(temporaryDirectory, "completed-billing.png"), fullPage: true });
  assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
  process.stdout.write(`Secretary completed billing browser passed: appointment and schedule fees appear immediately, unfinished visits excluded, saved amounts preserved after rate changes, additional services included, and no duplicate bills. Screenshot: ${temporaryDirectory}\n`);
} finally {
  await browser?.close();
  await server.close();
}
