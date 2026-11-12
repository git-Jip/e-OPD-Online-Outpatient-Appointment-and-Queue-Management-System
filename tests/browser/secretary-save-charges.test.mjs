/* global window, document */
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
  import React from 'react'; import {createRoot} from 'react-dom/client';
  import {BrowserRouter} from 'react-router-dom';
  import {SecretaryPaymentsPage} from '/src/pages/doctor-secretary/SecretaryPaymentsPage.jsx';
  import {PaymentPage} from '/src/pages/patient/PaymentPage.jsx';
  import {api} from '/src/services/api.js'; import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<BrowserRouter><main className="mx-auto max-w-7xl p-4 sm:p-6">{location.pathname.startsWith('/patient')?<PaymentPage/>:<SecretaryPaymentsPage/>}</main></BrowserRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/save-charges-browser"),
  plugins: [{ name: "save-charges-fixture", enforce: "pre",
    resolveId(id) { if (id === "/charges-fixture.jsx") return "/__save-charges.jsx"; },
    load(id) {
      if (id === "/__save-charges.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect} from 'react'; export function useRealtimeRefresh(callback){
          useEffect(()=>{window.addEventListener('clinic:refresh',callback);return()=>window.removeEventListener('clinic:refresh',callback)},[callback]);
        }`;
    },
    configureServer(instance) { instance.middlewares.use(async (req, res, next) => {
      if (!["/secretary/payments", "/patient/payments"].includes(req.url)) return next();
      res.setHeader("Content-Type", "text/html");
      res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/charges-fixture.jsx"></script></body></html>'));
    }); },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, hmr: false, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Manila" });
  const page = await context.newPage();
  const patientPage = await context.newPage();
  const errors = [];
  for (const tab of [page, patientPage]) tab.on("pageerror", error => errors.push(error.message));
  const doctor = { id: "doctor-one", name: "Dr. Fictional Cruz", specialization: "Internal medicine", roomNumber: "104" };
  const baseRate = { id: "base-rate", code: "OPD_CONSULTATION", name: "Consultation", amount: 500, isActive: true };
  const dressingRate = { id: "dressing-rate", code: "WOUND_DRESSING", name: "Wound dressing", amount: 200, isActive: true };
  const rates = [baseRate, dressingRate];
  const seniorDiscount = { id: "fd270e57-f739-4a56-b8be-ddfca59a0dde", name: "Senior Citizen", valueType: "PERCENTAGE", value: 20, isActive: true };
  let failDiscountRules = true;
  const fixture = (id, name) => ({
    id, servicePriceRule: { ...baseRate }, subtotal: 500, totalDiscount: 0, amountDue: 500, amountPaid: 0,
    method: "CASH", status: "UNPAID", isPosted: false, paidAt: null, verifiedAt: null,
    lineItems: [{ id: `${id}-base`, label: "Consultation", amount: 500, quantity: 1, unitAmount: 500, sortOrder: 0 }],
    appointment: { id: `appointment-${id}`, appointmentDate: "2026-10-30", startTime: "09:00", endTime: "09:30", bookingPath: "APPOINTMENT", status: "COMPLETED", patient: { id: `patient-${id}`, name, contactNumber: "09171234567" }, doctor },
  });
  const bills = [fixture("with-services", "Fictional Ana Cruz"), fixture("no-extras", "Fictional Ben Reyes")];
  let failSave = false;
  let holdSave = false;
  let releaseSave;
  const writes = [];
  const historyQueries = [];
  const pageInfo = rows => ({ page: 1, pageCount: 1, total: rows.length });
  await context.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "GET") {
      if (url.pathname === "/api/doctor/payments/reconciliation") return route.fulfill({ json: { exceptions: [], nextCursor: null } });
      if (url.pathname === "/api/doctor/price-rules") return route.fulfill({ json: { priceRules: rates } });
      if (url.pathname === "/api/doctor/discount-rules") {
        return failDiscountRules
          ? route.fulfill({ status: 503, json: { message: "Discount rules are unavailable." } })
          : route.fulfill({ json: { discountRules: [seniorDiscount] } });
      }
      if (url.pathname === "/api/doctor/appointments") return route.fulfill({ json: { appointments: bills.map(bill => bill.appointment), summary: { total: bills.length } } });
      if (url.pathname === "/api/doctor/payments/history") {
        const filters = Object.fromEntries(url.searchParams);
        historyQueries.push(filters);
        const rows = bills.filter(bill => bill.status === "VERIFIED" &&
          bill.appointment.patient.name.toLowerCase().includes((filters.search ?? "").toLowerCase()));
        const historyPage = Number(filters.page ?? 1);
        const pageSize = Number(filters.pageSize ?? 10);
        return route.fulfill({ json: { payments: rows.slice((historyPage - 1) * pageSize, historyPage * pageSize), pageInfo: { page: historyPage, pageCount: Math.max(1, Math.ceil(rows.length / pageSize)), total: rows.length } } });
      }
      if (url.pathname === "/api/doctor/payments") return route.fulfill({ json: { payments: bills } });
      if (url.pathname === "/api/patient/payments") {
        const current = bills.filter(bill => bill.isPosted && bill.status !== "VERIFIED");
        const history = bills.filter(bill => bill.isPosted && bill.status === "VERIFIED");
        const rows = url.searchParams.get("view") === "HISTORY" ? history : current;
        return route.fulfill({ json: { payments: rows, pageInfo: pageInfo(rows), counts: { current: current.length, history: history.length }, summary: { balance: current.reduce((sum, bill) => sum + bill.amountDue, 0), pending: 0 } } });
      }
    }
    assert.equal(request.method(), "POST", "The charge editor should save once through the existing bill endpoint.");
    const match = url.pathname.match(/^\/api\/doctor\/appointments\/(appointment-[a-z-]+)\/payment$/);
    assert.ok(match, `Unexpected charge write: ${url.pathname}`);
    const data = request.postDataJSON();
    writes.push({ path: url.pathname, data });
    if (failSave) {
      failSave = false;
      return route.fulfill({ status: 409, json: { message: "Charges could not be saved. Please try again." } });
    }
    if (holdSave) {
      holdSave = false;
      await new Promise(resolve => { releaseSave = resolve; });
    }
    const bill = bills.find(item => item.appointment.id === match[1]);
    assert.ok(bill);
    bill.lineItems = [bill.lineItems[0], ...data.lineItems.map((item, index) => ({
      ...item, id: `extra-${index}`, unitAmount: item.amount, amount: item.amount * item.quantity, sortOrder: index + 1,
    }))];
    bill.subtotal = data.subtotal;
    bill.totalDiscount = data.totalDiscount;
    if (data.discountRuleId === seniorDiscount.id) {
      bill.appliedDiscount = { id: seniorDiscount.id, name: seniorDiscount.name, amount: data.totalDiscount };
    } else if (data.discountRuleId === null) {
      bill.appliedDiscount = null;
    }
    bill.amountDue = data.subtotal - data.totalDiscount;
    bill.isPosted = true;
    if (bill.subtotal > 0 && bill.amountDue === 0) {
      bill.status = "VERIFIED"; bill.method = "FULL_DISCOUNT";
      bill.verifiedAt = "2026-10-30T03:00:00Z";
    }
    return route.fulfill({ json: { payment: bill, message: "Charges saved." } });
  });
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  const output = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-save-charges-"));
  const row = name => page.locator('article[role="button"]').filter({ has: page.getByText(name, { exact: true }) });
  await patientPage.goto(`${base}/patient/payments`);
  await expect(patientPage.getByRole("heading", { name: "No bills to pay", exact: true })).toBeVisible();
  await page.goto(`${base}/secretary/payments`);
  const search = page.getByRole("searchbox", { name: "Filter payments by patient name", exact: true });
  await expect(page.getByRole("button", { name: "Search", exact: true })).toHaveCount(0);
  await expect(search.locator("..").locator("svg")).toHaveCount(1);
  assert.ok(await search.evaluate(input => Number.parseFloat(window.getComputedStyle(input).paddingLeft) >= 40), "Search text must leave room for its magnifier.");
  await search.fill("Ben");
  await expect(row("Fictional Ana Cruz")).toHaveCount(0);
  await expect(row("Fictional Ben Reyes")).toBeVisible();
  await search.fill("Ana");
  await search.press("Enter");
  await expect(row("Fictional Ana Cruz")).toBeVisible();
  await expect(row("Fictional Ben Reyes")).toHaveCount(0);
  await search.fill("");
  await expect(row("Fictional Ben Reyes")).toBeVisible();
  assert.equal(writes.length, 0, "Filtering payments must never save a bill.");
  await row("Fictional Ana Cruz").click();
  await expect(page.getByRole("button", { name: /Review and post bill|Post bill to patient|^Post bill$/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Prepare charges", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Prepare charges", exact: true });
  await expect(dialog.getByText("Discount options could not load.", { exact: true })).toBeVisible();
  failDiscountRules = false;
  await dialog.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(dialog.getByText("Discount options could not load.", { exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Add service", exact: true }).click();
  await expect(dialog.getByRole("combobox", { name: "Additional service 1", exact: true })).toHaveCount(0);
  await expect(dialog.locator('select[name="servicePriceRuleId"]')).toHaveCount(1);
  await dialog.getByRole("textbox", { name: "Service name 1", exact: true }).fill("Wound dressing");
  await dialog.getByRole("spinbutton", { name: "Service unit price 1", exact: true }).fill("200");
  await expect(dialog.getByRole("spinbutton", { name: "Service unit price 1", exact: true })).toHaveValue("200");
  await expect(dialog.getByRole("spinbutton", { name: "Service unit price 1", exact: true })).toBeEditable();
  await dialog.getByRole("spinbutton", { name: "Service quantity 1", exact: true }).fill("0");
  await dialog.getByRole("button", { name: "Save charges", exact: true }).click();
  assert.equal(writes.length, 0, "Invalid service quantity must not be submitted.");
  await dialog.getByRole("spinbutton", { name: "Service quantity 1", exact: true }).fill("2");
  await dialog.locator('input[name="totalDiscount"]').fill("100");
  await expect(dialog.getByText("₱400.00", { exact: true })).toBeVisible();
  await expect(dialog.getByText("₱800.00", { exact: true })).toBeVisible();
  failSave = true;
  await dialog.getByRole("button", { name: "Save charges", exact: true }).click();
  await expect(dialog.getByText("Charges could not be saved. Please try again.", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("spinbutton", { name: "Service quantity 1", exact: true })).toHaveValue("2");
  await expect(dialog.locator('input[name="totalDiscount"]')).toHaveValue("100");
  assert.equal(bills[0].isPosted, false);
  await page.evaluate(() => window.dispatchEvent(new window.Event("clinic:refresh")));
  await expect(dialog.getByRole("spinbutton", { name: "Service quantity 1", exact: true })).toHaveValue("2");
  await page.screenshot({ path: path.join(output, "desktop-charges.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(output, "mobile-charges.png"), fullPage: true });
  holdSave = true;
  await dialog.getByRole("button", { name: "Save charges", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Saving...", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Add service", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("spinbutton", { name: "Service quantity 1", exact: true })).toBeDisabled();
  await expect.poll(() => Boolean(releaseSave)).toBe(true);
  releaseSave();
  await expect(dialog).toHaveCount(0);
  assert.equal(writes.at(-1).data.subtotal, 900);
  assert.equal(writes.at(-1).data.totalDiscount, 100);
  assert.equal(writes.at(-1).data.amountPaid, 0);
  assert.deepEqual(writes.at(-1).data.lineItems, [{ label: "Wound dressing", amount: 200, quantity: 2 }]);
  await patientPage.reload();
  await expect(patientPage.getByRole("button", { name: "Pay now", exact: true })).toBeVisible();
  await patientPage.getByRole("button", { name: "Pay now", exact: true }).click();
  const patientBill = patientPage.getByRole("dialog");
  await expect(patientBill).toContainText("Wound dressing");
  await expect(patientBill.getByText("2 × ₱200.00", { exact: true })).toBeVisible();
  await expect(patientBill.getByText("₱800.00", { exact: true })).toBeVisible();
  await patientPage.setViewportSize({ width: 390, height: 844 });
  assert.ok(await patientPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await patientPage.screenshot({ path: path.join(output, "patient-bill.png"), fullPage: true });

  // Rates may change later, but reopening the saved charge retains its snapshot.
  dressingRate.amount = 350;
  await page.reload();
  await row("Fictional Ana Cruz").click();
  await page.getByRole("button", { name: "Edit charges", exact: true }).click();
  const editDialog = page.getByRole("dialog", { name: "Edit charges", exact: true });
  await expect(editDialog.getByRole("spinbutton", { name: "Service unit price 1", exact: true })).toHaveValue("200");
  await expect(editDialog.getByRole("spinbutton", { name: "Service quantity 1", exact: true })).toHaveValue("2");
  await editDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await row("Fictional Ben Reyes").click();
  await page.getByRole("button", { name: "Prepare charges", exact: true }).click();
  await page.getByRole("dialog", { name: "Prepare charges", exact: true }).getByRole("button", { name: "Save charges", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  assert.equal(writes.at(-1).data.subtotal, 500);
  assert.deepEqual(writes.at(-1).data.lineItems, []);

  bills[0].status = "VERIFIED"; bills[0].amountPaid = 800;
  bills[0].paidAt = "2026-10-30T02:00:00Z"; bills[0].verifiedAt = bills[0].paidAt;
  await page.reload();
  await page.getByRole("button", { name: /^History \(1\)$/ }).click();
  await row("Fictional Ana Cruz").click();
  await expect(page.getByRole("button", { name: /Save charges|Prepare charges|Edit charges|Add service/ })).toHaveCount(0);
  await patientPage.reload();
  await patientPage.getByRole("button", { name: "Payment history", exact: true }).click();
  await patientPage.getByRole("button", { name: /View receipt for/ }).click();
  await expect(patientPage.getByRole("dialog").getByText("2 × ₱200.00", { exact: true })).toBeVisible();
  await patientPage.screenshot({ path: path.join(output, "patient-receipt.png"), fullPage: true });
  await page.reload();
  await row("Fictional Ben Reyes").click();
  await page.getByRole("button", { name: "Edit charges", exact: true }).click();
  const discountType = editDialog.getByRole("combobox", { name: "Discount type", exact: true });
  const discountAmount = editDialog.getByRole("spinbutton", { name: "Discount amount", exact: true });
  await expect(editDialog.getByText("Loading discount options…", { exact: true })).toHaveCount(0);
  await discountType.click();
  await editDialog.getByRole("option", { name: "Senior Citizen (20%)", exact: true }).click();
  await expect(discountAmount).toHaveValue("100");
  await expect(discountAmount).not.toBeEditable();
  await expect(editDialog.getByText("₱400.00", { exact: true })).toBeVisible();
  await editDialog.getByRole("button", { name: "Save charges", exact: true }).click();
  await expect(editDialog).toHaveCount(0);
  assert.equal(writes.at(-1).data.discountRuleId, seniorDiscount.id);
  assert.equal(writes.at(-1).data.totalDiscount, 100);

  Object.assign(seniorDiscount, { name: "Revised Senior Rate", value: 25, isActive: false });
  await row("Fictional Ben Reyes").click();
  await page.getByRole("button", { name: "View breakdown (1)", exact: true }).click();
  await expect(page.getByText("Senior Citizen", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit charges", exact: true }).click();
  await expect(discountType).toHaveValue("Keep Senior Citizen");
  await expect(discountAmount).toHaveValue("100");
  await editDialog.getByRole("button", { name: "Save charges", exact: true }).click();
  await expect(editDialog).toHaveCount(0);
  assert.equal(Object.hasOwn(writes.at(-1).data, "discountRuleId"), false);
  assert.equal(writes.at(-1).data.totalDiscount, 100);

  await row("Fictional Ben Reyes").click();
  await page.getByRole("button", { name: "Edit charges", exact: true }).click();
  await discountType.click();
  await editDialog.getByRole("option", { name: "Manual or no discount", exact: true }).click();
  await discountAmount.fill("500");
  await editDialog.getByRole("button", { name: "Save charges", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Charges saved. The bill is fully discounted; no payment is due.", { exact: true })).toBeVisible();
  assert.equal(writes.at(-1).data.discountRuleId, null);

  // Live history search must query the entire history, including later pages.
  for (let index = 1; index <= 22; index += 1) {
    const bill = fixture(`history-${index}`, `Archived Fictional Patient ${String(index).padStart(2, "0")}`);
    bills.push({ ...bill, status: "VERIFIED", isPosted: true, amountPaid: 500, paidAt: "2026-10-30T02:00:00Z", verifiedAt: "2026-10-30T02:00:00Z" });
  }
  await page.reload();
  await page.getByRole("button", { name: "History (24)", exact: true }).click();
  await page.getByRole("button", { name: "Next page of payment history", exact: true }).click();
  await expect(page.getByText("Page 2 of 3", { exact: true })).toBeVisible();
  const writesBeforeSearch = writes.length;
  await search.fill("Archived Fictional Patient 22");
  await expect(row("Archived Fictional Patient 22")).toBeVisible();
  assert.equal(historyQueries.at(-1).page, "1", "A changed search starts on the first history page.");
  assert.equal(historyQueries.at(-1).search, "Archived Fictional Patient 22");
  await expect(page.getByRole("button", { name: "Next page of payment history", exact: true })).toHaveCount(0);
  await search.fill("");
  await expect(page.getByText("Page 1 of 3", { exact: true })).toBeVisible();
  assert.equal(writes.length, writesBeforeSearch, "History filtering must not change a payment.");
  assert.deepEqual(errors, []);
  console.log(`PASS: secretary charge editing, saved named-discount snapshots, manual discounts, patient visibility, payment history and mobile fit. Screenshots: ${output}`);
} finally {
  await browser?.close();
  await server.close();
}
