import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import console from "node:console";
import { chromium, expect } from "@playwright/test";
import { nativeSelect, selectDropdown } from "../helpers/searchableSelect.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const entry = `import React from 'react';import {createRoot} from 'react-dom/client';
import {BrowserRouter,Routes,Route} from 'react-router-dom';
import {MedicalRequestsPage} from '/src/pages/patient/MedicalRequestsPage.jsx';
import {PaymentPage} from '/src/pages/patient/PaymentPage.jsx';import {api} from '/src/services/api.js';import '/src/styles.css';
api.defaults.baseURL=location.origin+'/api';
createRoot(document.getElementById('root')).render(<BrowserRouter><main className="mx-auto max-w-[100rem] p-4 sm:p-8"><Routes><Route path="/patient/medical-requests" element={<MedicalRequestsPage/>}/><Route path="/patient/payments" element={<PaymentPage/>}/></Routes></main></BrowserRouter>);`;
const server = await createServer({ configFile: false, root: path.join(root, "client"), logLevel: "error",
  plugins: [{ name: "payment-first-fixture", enforce: "pre",
    resolveId(id) { if (id === "/payment-first-fixture.jsx") return "/__payment-first-fixture.jsx"; },
    load(id) {
      if (id === "/__payment-first-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(){}";
    },
    configureServer(instance) { instance.middlewares.use(async (req, res, next) => {
      if (!req.url.startsWith("/patient/")) return next();
      res.setHeader("Content-Type", "text/html");
      res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/payment-first-fixture.jsx"></script></body></html>'));
    }); },
  }, react(), tailwindcss()], resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});
await server.listen();
const browser = await chromium.launch({ headless: true, channel: "chrome" });
let checks = 0;
const check = async (name, test) => { await test(); checks++; console.log(`PASS ${name}`); };
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  const page = await context.newPage();
  const errors = []; const submitted = []; const unexpected = [];
  page.on("pageerror", error => errors.push(error.message));
  const visit = { id: "10000000-0000-4000-8000-000000000001", appointmentDate: "2026-12-07", startTime: "09:00", endTime: "09:30", bookingPath: "APPOINTMENT", status: "COMPLETED", doctor: { id: "doctor", name: "Maria Santos, MD", specialization: "Internal Medicine" } };
  const doctorRate = { requestType: "MEDICAL_CERTIFICATE", certificateKind: "DOCTOR_CERTIFICATE", priceRule: { id: "20000000-0000-4000-8000-000000000001", code: "REQUEST_MEDICAL_CERTIFICATE", name: "Medical certificate", amount: 200 } };
  const proofRate = { requestType: "MEDICAL_CERTIFICATE", certificateKind: "PROOF_OF_VISIT", priceRule: { id: "20000000-0000-4000-8000-000000000002", code: "REQUEST_PROOF_OF_VISIT", name: "Proof of visit", amount: 75 } };
  let rates = [doctorRate, proofRate]; let failSubmission = false;
  const payment = { id: "30000000-0000-4000-8000-000000000001", isPosted: true, status: "UNPAID", amountDue: 75, amountPaid: 0, subtotal: 75, totalDiscount: 0, method: "CASH", createdAt: "2026-12-07T01:00:00Z", medicalRequest: { id: "request", requestType: "MEDICAL_CERTIFICATE", serviceName: "Proof of visit", doctor: visit.doctor, appointment: visit, deliveryMethod: "ONLINE" }, lineItems: [{ label: "Proof of visit", amount: 75 }] };
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    const send = body => route.fulfill({ json: body });
    if (url.pathname === "/api/patient/medical-request-visits") return send({ visits: [visit] });
    if (url.pathname === "/api/patient/medical-request-price-rules") return send({ priceRules: rates });
    if (url.pathname === "/api/patient/medical-requests") {
      if (route.request().method() === "GET") return send({ requests: [] });
      submitted.push(route.request().postDataJSON());
      if (failSubmission) { failSubmission = false; return route.fulfill({ status: 503, json: { message: "Temporary connection failure" } }); }
      return send({ request: { id: "request", payment } });
    }
    if (url.pathname === "/api/patient/payments") return send({ payments: [payment], pageInfo: { total: 1, pageCount: 1 }, counts: { current: 1, history: 0 } });
    unexpected.push(url.pathname); return route.fulfill({ status: 500, json: { message: "Unexpected fixture request" } });
  });
  const url = `${server.resolvedUrls.local[0]}patient/medical-requests`;
  const screenshotDir = path.join(root, "output", "payment-first-certificates");
  await fs.mkdir(screenshotDir, { recursive: true });
  await page.goto(url);
  await check("the Medical Certificate category exposes simple dropdown choices with no certificate cards", async () => {
    await expect(page.getByRole("combobox", { name: "Certificate type", exact: true })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Certificate type", exact: true })).toHaveValue("DOCTOR_CERTIFICATE");
    await expect(page.getByText("Prepared and signed by your doctor after payment.", { exact: false })).toBeVisible();
    assert.equal(await page.getByRole("radio", { name: "Proof of visit", exact: true }).count(), 0);
  });
  await check("choosing proof updates the fee and processing guidance together", async () => {
    await page.getByLabel("Certificate type", { exact: true }).selectOption("PROOF_OF_VISIT");
    await expect(page.getByLabel("Request summary")).toContainText("₱75.00");
    await expect(page.getByLabel("Request summary")).toContainText("Proof of visit");
    await expect(page.getByText("Confirms your completed consultation.", { exact: false })).toBeVisible();
  });
  await page.getByLabel("Purpose", { exact: true }).fill("School attendance requirement");
  await check("desktop and small mobile layouts remain inside the viewport", async () => {
    await page.screenshot({ path: path.join(screenshotDir, "desktop.png"), fullPage: true });
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
      await expect(page.getByRole("button", { name: "Continue to payment", exact: true })).toBeEnabled();
      await page.screenshot({ path: path.join(screenshotDir, `mobile-${width}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 1440, height: 1100 });
  });
  await check("a submission failure preserves the form and retry key", async () => {
    failSubmission = true;
    await page.getByRole("button", { name: "Continue to payment", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Temporary connection failure");
    await expect(page.getByLabel("Purpose", { exact: true })).toHaveValue("School attendance requirement");
  });
  await check("continue opens the exact posted bill without claiming it has been paid", async () => {
    await page.getByRole("button", { name: "Continue to payment", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`bill=${payment.id}`));
    await expect(page.getByRole("dialog")).toBeVisible();
    assert.equal(submitted[0].submissionKey, submitted[1].submissionKey);
    assert.equal(submitted[1].certificateKind, "PROOF_OF_VISIT"); assert.equal(submitted[1].quotedAmount, 75);
    assert.equal(submitted[1].priceRuleId, proofRate.priceRule.id);
    await page.screenshot({ path: path.join(screenshotDir, "payment.png"), fullPage: true });
  });
  await check("missing proof pricing explains unavailability and blocks payment", async () => {
    rates = [doctorRate]; await page.goto(url);
    await page.getByLabel("Certificate type", { exact: true }).selectOption("PROOF_OF_VISIT");
    await expect(page.getByText("The clinic has not set a fee", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue to payment", exact: true })).toBeDisabled();
  });
  await check("other medical documents retain their document selection and use payment first", async () => {
    rates = [doctorRate, { requestType: "MEDICAL_ABSTRACT", priceRule: { id: "abstract", code: "REQUEST_MEDICAL_ABSTRACT", name: "Medical abstract", amount: 250 } }];
    await page.goto(url);
    const requestType = page.getByRole("combobox", { name: "Request type", exact: true });
    await selectDropdown(requestType, "abstract");
    assert.equal(await nativeSelect(requestType).inputValue(), "abstract");
    await expect(page.getByLabel("Certificate type", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Request summary")).toContainText("₱250.00");
  });
  await check("an unavailable saved signature explains the issue before a patient can pay", async () => {
    rates = [doctorRate, { ...proofRate, available: false, availabilityReason: "The doctor must save a signature before Proof of visit can be requested. Please contact the clinic." }];
    await page.goto(url);
    await page.getByLabel("Certificate type", { exact: true }).selectOption("PROOF_OF_VISIT");
    await expect(page.getByText("The doctor must save a signature", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue to payment", exact: true })).toBeDisabled();
  });
  assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
  console.log(`Payment-first certificate browser: ${checks} checks passed. Screenshots: ${screenshotDir}`);
} finally { await browser.close(); await server.close(); }
