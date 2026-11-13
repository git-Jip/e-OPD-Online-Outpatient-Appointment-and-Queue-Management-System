// Runs the real payment page against isolated, fictional HTTP fixtures.
// Run from the repository root: node tests/browser/patient-payment-history.test.mjs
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
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {BrowserRouter} from 'react-router-dom';
  import {PaymentPage} from '/src/pages/patient/PaymentPage.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<BrowserRouter><main className="p-4"><PaymentPage/></main></BrowserRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  plugins: [{
    name: "isolated-payment-history", enforce: "pre",
    resolveId(id) { if (id === "/payment-fixture.jsx") return "/__payment-fixture.jsx"; },
    load(id) {
      if (id === "/__payment-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(){}";
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!req.url.startsWith("/patient/payments")) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/payment-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});
await server.listen();
const browser = await chromium.launch({ headless: true, channel: "chrome" });
try {
  const context = await browser.newContext({ viewport: { width: 1360, height: 1000 }, timezoneId: "Asia/Manila" });
  const page = await context.newPage();
  const errors = [];
  const queries = [];
  let holdCashResponse = false;
  let releaseCashResponse;
  page.on("pageerror", (error) => errors.push(error.message));
  const doctor = { name: "Fictional Doctor", specialization: "General Medicine" };
  const history = Array.from({ length: 25 }, (_, index) => ({
    id: `history-${index}`, method: index < 12 ? "E_WALLET" : "CASH", status: "VERIFIED",
    subtotal: 200, amountDue: 200, amountPaid: 200, totalDiscount: 0, lineItems: [],
    paidAt: index < 12 ? "2026-10-01T10:00:00+08:00" : "2026-09-25T10:00:00+08:00",
    ...(index < 12 ? { medicalRequest: { requestType: "MEDICAL_CERTIFICATE", serviceName: "Medical certificate", doctor } }
      : { appointment: { bookingPath: "APPOINTMENT", doctor, appointmentDate: "2026-09-25" } }),
  }));
  const current = { ...history[24], id: "current", status: "UNPAID", amountPaid: 0, paidAt: null, verifiedAt: null };
  let currentRecords = [current];
  const paymentChoices = [];
  await context.route("**/api/patient/payments/current/pay", async (route) => {
    const choice = route.request().postDataJSON();
    paymentChoices.push(choice);
    currentRecords = currentRecords.map((payment) => ({
      ...payment,
      method: choice.method,
      onsitePaymentRequestedAt: choice.method === "CASH" ? new Date().toISOString() : null,
    }));
    await route.fulfill({ json: { payment: currentRecords[0] } });
  });
  await context.route("**/api/patient/payments?**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    queries.push(Object.fromEntries(params));
    if (holdCashResponse && params.get("method") === "CASH") {
      holdCashResponse = false;
      await new Promise((resolve) => { releaseCashResponse = resolve; });
    }
    let rows = params.get("view") === "HISTORY" ? history : currentRecords;
    if (params.get("view") === "HISTORY") {
      const type = params.get("type");
      const method = params.get("method");
      rows = rows.filter((row) => (!method || method === "ALL" || row.method === method)
        && (!type || type === "ALL" || (type === "MEDICAL_REQUEST" ? row.medicalRequest : row.appointment?.bookingPath === type))
        && (!params.get("dateFrom") || row.paidAt.slice(0, 10) >= params.get("dateFrom"))
        && (!params.get("dateTo") || row.paidAt.slice(0, 10) <= params.get("dateTo")));
    }
    const pageNumber = Number(params.get("page"));
    await route.fulfill({ json: {
      payments: rows.slice((pageNumber - 1) * 10, pageNumber * 10),
      pageInfo: { page: pageNumber, pageCount: Math.max(1, Math.ceil(rows.length / 10)), total: rows.length },
      counts: { current: currentRecords.length, history: 25 }, summary: { balance: 200, pending: 0 },
    } });
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/patient/payments`);
  const screenshotDirectory = process.env.EOPD_TEST_SCREENSHOT_DIR || await fs.mkdtemp(path.join(os.tmpdir(), "eopd-patient-payments-"));
  await fs.mkdir(screenshotDirectory, { recursive: true });
  await expect(page.getByRole("button", { name: "Current", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Current", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("navigation", { name: "Payment views" }).getByRole("button")).toHaveText(["Current", "Payment history"]);
  for (const label of ["All", "To pay", "Pending", "Needs correction"]) {
    await expect(page.getByRole("button", { name: label, exact: true })).toHaveCount(0);
  }
  await expect(page.getByText("Under review", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Next page of payments" })).toHaveCount(0);
  await expect(page.getByText("Amount due", { exact: true })).toBeVisible();
  const currentBill = page.getByRole("article");
  await expect(currentBill.getByRole("button")).toHaveCount(1);
  await expect(currentBill.getByText("Subtotal", { exact: true })).toHaveCount(0);
  await expect(currentBill.getByText("Discount", { exact: true })).toHaveCount(0);
  await expect(currentBill.getByRole("button", { name: /View bill/ })).toHaveCount(0);
  await currentBill.getByRole("button", { name: "Pay now", exact: true }).click();
  const billDialog = page.getByRole("dialog", { name: "Bill breakdown" });
  await expect(billDialog.getByText("Subtotal", { exact: true })).toBeVisible();
  await expect(billDialog.getByText("Discount", { exact: true })).toBeVisible();
  await expect(billDialog.getByRole("button", { name: "Close", exact: true })).toHaveCount(0);
  const closeBreakdown = billDialog.getByRole("button", { name: "Close bill breakdown", exact: true });
  const closeBreakdownBounds = await closeBreakdown.boundingBox();
  assert.ok(closeBreakdownBounds.width >= 44 && closeBreakdownBounds.height >= 44);
  const closeBreakdownIconBounds = await closeBreakdown.locator("svg").boundingBox();
  assert.ok(closeBreakdownIconBounds.width >= 24 && closeBreakdownIconBounds.height >= 24);
  await billDialog.getByRole("radio", { name: /^Cash\b/ }).click();
  await expect(billDialog.getByRole("button", { name: "Pay Cash", exact: true })).toBeVisible();
  await billDialog.getByRole("button", { name: "Pay Cash", exact: true }).click();
  await expect(billDialog).toHaveCount(0);
  assert.equal(paymentChoices.at(-1).method, "CASH");
  assert.equal(paymentChoices.at(-1).amountPaid, 0);
  await expect(currentBill.getByText("Pay onsite", { exact: true })).toBeVisible();
  await expect(currentBill.getByRole("button", { name: "Pay now", exact: true })).toBeFocused();
  await page.screenshot({ path: path.join(screenshotDirectory, "payment-current-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
  await page.screenshot({ path: path.join(screenshotDirectory, "payment-current-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 320, height: 800 });
  assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
  await expect(currentBill.getByRole("button", { name: "Pay now", exact: true })).toBeVisible();
  await page.screenshot({ path: path.join(screenshotDirectory, "payment-current-320.png"), fullPage: true });
  await page.setViewportSize({ width: 1360, height: 1000 });
  await currentBill.getByRole("button", { name: "Pay now", exact: true }).click();
  await expect(billDialog.getByRole("heading", { name: "Choose how to pay", exact: true })).toBeVisible();
  await expect(billDialog.getByText("Cash", { exact: true })).toBeVisible();
  await expect(billDialog.getByRole("button", { name: "Pay Cash", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  currentRecords = [{ ...current, method: "ONLINE", paymentQr: { active: true, expiresAt: new Date(Date.now() + 300_000).toISOString() } }];
  await page.reload();
  await expect(currentBill.getByText("Payment pending", { exact: true })).toBeVisible();
  await expect(currentBill.getByRole("button", { name: "Pay now", exact: true })).toHaveCount(0);
  await currentBill.getByRole("button", { name: "View payment", exact: true }).click();
  await expect(billDialog.getByRole("heading", { name: "Pay using the clinic QR", exact: true })).toBeVisible();
  await expect(billDialog.getByText(/Ask your doctor’s secretary for the QR code/)).toBeVisible();
  await expect(billDialog.getByText(/QR expires/)).toBeVisible();
  await expect(billDialog.getByRole("radiogroup")).toHaveCount(0);
  await expect(billDialog.getByRole("button", { name: /^(Pay Cash|Pay online)$/ })).toHaveCount(0);
  await page.screenshot({ path: path.join(screenshotDirectory, "payment-pending-qr-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
  await page.screenshot({ path: path.join(screenshotDirectory, "payment-pending-qr-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1360, height: 1000 });
  await billDialog.getByRole("button", { name: "Close bill breakdown", exact: true }).click();
  await expect(currentBill.getByRole("button", { name: "View payment", exact: true })).toBeFocused();

  currentRecords = [{ ...current, method: "ONLINE", paymentQr: { active: true, expiresAt: new Date(Date.now() - 1000).toISOString() } }];
  await page.reload();
  await currentBill.getByRole("button", { name: "Pay now", exact: true }).click();
  await expect(billDialog.getByRole("heading", { name: "Choose how to pay", exact: true })).toBeVisible();
  await expect(billDialog.getByRole("button", { name: "Pay online", exact: true })).toBeVisible();
  await billDialog.getByRole("radio", { name: /^Cash\b/ }).click();
  await expect(billDialog.getByRole("button", { name: "Pay Cash", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  currentRecords = [{ ...current, status: "PENDING_VERIFICATION", amountPaid: 200 }];
  await page.reload();
  await currentBill.getByRole("button", { name: "View payment", exact: true }).click();
  await expect(billDialog.getByRole("heading", { name: "Payment verification pending", exact: true })).toBeVisible();
  await expect(billDialog.getByRole("radiogroup")).toHaveCount(0);
  await expect(billDialog.getByRole("button", { name: /^(Pay Cash|Pay online)$/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  currentRecords = [{ ...current, status: "REJECTED", rejectionReason: "Please check your payment reference." }];
  await page.reload();
  await expect(currentBill.getByText("Please check your payment reference.", { exact: true })).toBeVisible();
  await expect(currentBill.getByRole("button", { name: "Pay now", exact: true })).toBeVisible();
  currentRecords = [current];
  await page.reload();
  await expect(currentBill).toBeVisible();
  assert.equal(queries.at(-1).filter, "ALL", "Current bills load together without a status filter.");
  await expect(page.getByRole("button", { name: "Next page of payments" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Pay now", exact: true })).toBeVisible();
  currentRecords = [];
  await page.reload();
  await expect(page.getByRole("heading", { name: "No bills to pay", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "All", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Next page of payments" })).toHaveCount(0);
  await page.screenshot({ path: path.join(screenshotDirectory, "payment-empty-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
  await page.screenshot({ path: path.join(screenshotDirectory, "payment-empty-mobile.png"), fullPage: true });
  await page.getByRole("button", { name: "View payment history", exact: true }).click();
  await expect(page.getByRole("button", { name: "Payment history", exact: true })).toHaveAttribute("aria-pressed", "true");
  currentRecords = [current];
  await page.setViewportSize({ width: 1360, height: 1000 });
  await page.reload();
  await expect(page.getByRole("region", { name: "Payment history filters" })).toHaveCount(0);
  await page.getByRole("button", { name: "Payment history", exact: true }).click();
  const filters = page.getByRole("region", { name: "Payment history filters" });
  const status = filters.getByRole("status");
  await expect(status).toHaveText("25 of 25 records");
  await expect(filters.getByRole("button")).toHaveCount(0);
  await page.getByRole("button", { name: "Next page of payments" }).click();
  await expect(page.getByText("Page 2 of 3", { exact: true })).toBeVisible();
  await selectDropdown(filters.getByLabel("Transaction type"), "MEDICAL_REQUEST");
  await expect(status).toHaveText("12 of 25 records");
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await selectDropdown(filters.getByLabel("Payment method"), "E_WALLET");
  await expect.poll(() => queries.at(-1)?.method).toBe("E_WALLET");
  await filters.getByLabel("Date from").fill("2026-10-01");
  await expect.poll(() => queries.at(-1)?.dateFrom).toBe("2026-10-01");
  await filters.getByLabel("Date to").fill("2026-10-01");
  await expect.poll(() => queries.at(-1)?.dateTo).toBe("2026-10-01");
  await expect(status).toHaveText("12 of 25 records");
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  assert.equal(queries.at(-1).page, "1");
  assert.equal(queries.at(-1).dateFrom, "2026-10-01");
  await page.getByRole("button", { name: "Next page of payments" }).click();
  await expect(page.getByText("Page 2 of 2", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "View receipt for Medical certificate" })).toHaveCount(2);
  await page.getByRole("button", { name: "View receipt for Medical certificate" }).first().click();
  await expect(page.getByRole("dialog", { name: "Payment receipt" })).toBeVisible();
  const closeReceipt = page.getByRole("button", { name: "Close payment receipt", exact: true });
  await expect(page.getByRole("button", { name: "Close receipt", exact: true })).toHaveCount(0);
  const closeReceiptBounds = await closeReceipt.boundingBox();
  assert.ok(closeReceiptBounds.width >= 44 && closeReceiptBounds.height >= 44, "Receipt close has a large hit target.");
  const closeIconBounds = await closeReceipt.locator("svg").boundingBox();
  assert.ok(closeIconBounds.width >= 24 && closeIconBounds.height >= 24, "Receipt close icon is visible at 24px.");
  await closeReceipt.click();
  await page.getByRole("button", { name: "Current", exact: true }).click();
  await expect(page.getByRole("button", { name: "Next page of payments" })).toHaveCount(0);
  assert.equal(queries.at(-1).method, undefined);
  assert.equal(queries.at(-1).type, undefined);
  await page.getByRole("button", { name: "Payment history", exact: true }).click();
  await expect(status).toHaveText("12 of 25 records");
  await selectDropdown(filters.getByLabel("Payment method"), "FULL_DISCOUNT");
  await expect(status).toHaveText("0 of 25 records");
  await expect(page.getByText("No payments match these filters. Try another date, type, or payment method.")).toBeVisible();
  await selectDropdown(filters.getByLabel("Transaction type"), "ALL");
  await selectDropdown(filters.getByLabel("Payment method"), "ALL");
  await filters.getByLabel("Date from").fill("");
  await filters.getByLabel("Date to").fill("");
  await expect.poll(() => queries.at(-1)?.dateTo).toBe("");
  await expect(status).toHaveText("25 of 25 records");
  await expect(filters.getByLabel("Date from")).toHaveValue("");
  await expect(nativeSelect(filters.getByLabel("Payment method"))).toHaveValue("ALL");
  await filters.getByLabel("Date from").fill("2026-10-02");
  await expect(status).toHaveText("0 of 25 records");
  const beforeInvalid = queries.length;
  await filters.getByLabel("Date to").fill("2026-10-01");
  await expect(filters.getByRole("alert")).toHaveText("Date to must be on or after date from.");
  await expect(filters.getByLabel("Date to")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("button", { name: "Next page of payments" })).toHaveCount(0);
  assert.equal(queries.length, beforeInvalid);
  await filters.getByLabel("Date to").fill("2026-10-02");
  await expect(filters.getByRole("alert")).toHaveCount(0);
  await expect.poll(() => queries.at(-1)?.dateTo).toBe("2026-10-02");
  await filters.getByLabel("Date from").fill("");
  await filters.getByLabel("Date to").fill("");
  await expect.poll(() => queries.at(-1)?.dateTo).toBe("");
  await expect(status).toHaveText("25 of 25 records");

  holdCashResponse = true;
  await selectDropdown(filters.getByLabel("Payment method"), "CASH");
  await expect.poll(() => typeof releaseCashResponse).toBe("function");
  await selectDropdown(filters.getByLabel("Payment method"), "E_WALLET");
  await expect(status).toHaveText("12 of 25 records");
  const staleResponse = page.waitForResponse((response) => new URL(response.url()).searchParams.get("method") === "CASH");
  releaseCashResponse();
  await (await staleResponse).finished();
  await page.evaluate(() => new Promise((resolve) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve))));
  await expect(status).toHaveText("12 of 25 records");
  await selectDropdown(filters.getByLabel("Payment method"), "ALL");
  await expect(status).toHaveText("25 of 25 records");
  if (screenshotDirectory) {
    await fs.mkdir(screenshotDirectory, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDirectory, "payment-history-desktop.png"), fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(filters.getByLabel("Date to")).toBeVisible();
  await expect(filters.getByRole("button")).toHaveCount(0);
  await selectDropdown(filters.getByLabel("Payment method"), "CASH");
  await expect(status).toHaveText("13 of 25 records");
  assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
  if (screenshotDirectory) await page.screenshot({ path: path.join(screenshotDirectory, "payment-history-mobile.png"), fullPage: true });
  assert.deepEqual(errors, []);
  process.stdout.write(`Payment browser checks passed: summary removal, current bills, empty states, automatic filters, pagination reset, receipts, tab isolation, date validation, stale response protection, desktop and mobile. Screenshots: ${screenshotDirectory}\n`);
} finally {
  await browser.close();
  await server.close();
}
