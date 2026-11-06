// Run from the repository root: node tests/browser/direct-medical-request-preparation.test.mjs
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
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
const cacheDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-direct-medical-requests-"));
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter} from 'react-router-dom';
  import {DoctorMedicalRequestsPage} from '/src/pages/doctor/DoctorMedicalRequestsPage.jsx';
  import {SecretaryMedicalRequestsPage} from '/src/pages/doctor-secretary/SecretaryMedicalRequestsPage.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  const Page=location.pathname.startsWith('/secretary/')?SecretaryMedicalRequestsPage:DoctorMedicalRequestsPage;
  createRoot(document.getElementById('root')).render(<MemoryRouter><main className="mx-auto max-w-7xl p-4"><Page/></main></MemoryRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: cacheDirectory, logLevel: "error",
  plugins: [{
    name: "isolated-direct-medical-requests", enforce: "pre",
    resolveId(id) { if (id === "/direct-medical-requests.jsx") return "/__direct-medical-requests.jsx"; },
    load(id) {
      if (id === "/__direct-medical-requests.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(){}";
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!["/doctor/medical-requests", "/secretary/medical-requests"].includes(req.url)) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/direct-medical-requests.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, cacheDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1360, height: 1000 }, timezoneId: "Asia/Manila" });
  await page.clock.install({ time: new Date("2026-10-30T10:00:00+08:00") });
  const errors = [];
  const writes = [];
  const unexpected = [];
  const dialogs = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("dialog", async (dialog) => { dialogs.push(dialog.message()); await dialog.dismiss(); });
  const fixture = (id, name, status, deliveryMethod = "ONLINE") => ({
    id, requestType: "MEDICAL_CERTIFICATE", status, deliveryMethod,
    purpose: "School requirement", details: "Requested directly after a completed consultation.",
    patient: { id: `patient-${id}`, name, contactNumber: "09171234567", email: `${id}@eopd.test` },
    appointment: { id: `appointment-${id}`, appointmentDate: "2026-10-29", startTime: "08:00", endTime: "08:30", bookingPath: "APPOINTMENT" },
    document: null, priceRule: { name: "Medical certificate", amount: 150 },
    payment: { amountDue: 150, status: "UNPAID", isPosted: false },
    createdAt: "2026-10-30T01:00:00.000Z", updatedAt: "2026-10-30T01:00:00.000Z",
  });
  let requests = [fixture("submitted", "Elena Santos", "PENDING", "HOSPITAL_PICKUP"), fixture("legacy", "Marco Reyes", "IN_REVIEW"),
    { ...fixture("abstract", "Lina Cruz", "PENDING"), requestType: "MEDICAL_ABSTRACT", priceRule: { name: "Medical abstract", amount: 200 } },
    { ...fixture("prepared-certificate", "Nora Lim", "READY_FOR_RELEASE"), document: {
      fileName: "prepared.pdf", mimeType: "application/pdf", fileSize: 28, uploadedAt: "2026-10-30T02:00:00Z", issuedDate: "2026-10-30", validUntil: null,
    } }];
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname === "/api/doctor/medical-requests") {
      return route.fulfill({ json: { requests, summary: { total: requests.length } } });
    }
    if (request.method() === "GET" && url.pathname === "/api/doctor/certificates/patients") {
      return route.fulfill({ json: {
        patients: [], signature: null, doctor: { name: "Juan Test Doctor", licenseNumber: "1234567" },
        pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
      } });
    }
    if (request.method() === "GET" && url.pathname === "/api/doctor/certificates") {
      return route.fulfill({ json: { certificates: [], counts: { DRAFT: 0, READY_FOR_RELEASE: 0, ISSUED: 0 } } });
    }
    if (request.method() === "POST" && url.pathname === "/api/doctor/medical-requests/abstract/document") {
      writes.push({ method: "POST", path: url.pathname });
      assert.match(request.headers()["content-type"], /multipart\/form-data/);
      requests = requests.map((item) => item.id === "abstract" ? { ...item, status: "READY_FOR_RELEASE", document: {
        fileName: "abstract.pdf", mimeType: "application/pdf", fileSize: 28, uploadedAt: "2026-10-30T02:00:00Z", issuedDate: null, validUntil: null,
      } } : item);
      return route.fulfill({ json: { request: requests.find((item) => item.id === "abstract") } });
    }
    if (request.method() === "PATCH" && url.pathname === "/api/doctor/medical-requests/legacy") {
      const input = request.postDataJSON();
      writes.push({ method: "PATCH", path: url.pathname, input });
      assert.equal(input.status, "REJECTED", "Secretary must never send an approval transition.");
      requests = requests.map((item) => item.id === "legacy" ? { ...item, status: "REJECTED", rejectionReason: input.rejectionReason } : item);
      return route.fulfill({ json: { request: requests.find((item) => item.id === "legacy") } });
    }
    unexpected.push(`${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 404, json: { message: "Unexpected fixture request" } });
  });

  const baseUrl = `http://127.0.0.1:${server.httpServer.address().port}`;
  const article = (name) => page.locator("article").filter({ has: page.getByRole("heading", { name, exact: true }) });
  await page.goto(`${baseUrl}/doctor/medical-requests`);
  await page.getByRole("tab", { name: "Patient requests", exact: true }).click();
  await expect(article("Elena Santos")).toBeVisible();
  await expect(article("Marco Reyes")).toBeVisible();
  for (const name of ["Elena Santos", "Marco Reyes", "Nora Lim"]) {
    const certificate = article(name);
    await expect(certificate.getByRole("button", { name: "Prepare certificate", exact: true })).toBeEnabled();
    await expect(certificate.getByRole("button", { name: /^(Upload|Replace) document$/ })).toHaveCount(0);
    await certificate.getByRole("button", { name: "View details", exact: true }).click();
    await expect(certificate.locator('input[type="file"]')).toHaveCount(0);
    await expect(certificate.getByLabel("Certificate issue date", { exact: true })).toHaveCount(0);
    await expect(certificate.getByLabel("Valid until (optional)", { exact: true })).toHaveCount(0);
    await expect(certificate.getByRole("button", { name: "Upload and notify patient", exact: true })).toHaveCount(0);
    await certificate.getByRole("button", { name: "Hide details", exact: true }).click();
  }
  await expect(article("Elena Santos").getByText("Submitted", { exact: true })).toBeVisible();
  await expect(article("Marco Reyes").getByText("Being prepared", { exact: true })).toBeVisible();
  await expect(article("Elena Santos").getByText("Pick it up at the hospital", { exact: true })).toBeVisible();
  await expect(page.getByText(/approved by|approved medical requests|secretary approval/i)).toHaveCount(0);
  await article("Lina Cruz").getByRole("button", { name: "Upload document", exact: true }).click();
  await article("Lina Cruz").locator('input[type="file"]').setInputFiles({ name: "abstract.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\nFictional abstract\n") });
  await article("Lina Cruz").getByRole("button", { name: "Upload and notify patient", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  await expect(article("Lina Cruz").getByText("With secretary", { exact: true })).toBeVisible();
  assert.equal(writes[0].method, "POST", "Doctor prepares a submitted request without approval first.");
  await expect(article("Lina Cruz").locator("button").filter({ hasText: /^Replace document$/ })).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);

  await page.setViewportSize({ width: 1360, height: 1000 });
  await page.goto(`${baseUrl}/secretary/medical-requests`);
  await expect(page.getByRole("heading", { name: "Certificates & Requests", exact: true })).toBeVisible();
  await expect(article("Elena Santos")).toBeVisible();
  await expect(article("Marco Reyes")).toBeVisible();
  await expect(article("Elena Santos").getByText("Submitted", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /approve/i })).toHaveCount(0);
  await expect(page.getByText(/approve valid|needs review|requests need review|approved and sent/i)).toHaveCount(0);
  await expect(article("Elena Santos").getByText("Pick it up at the hospital", { exact: true })).toBeVisible();
  await expect(article("Lina Cruz").getByRole("button", { name: "Reject", exact: true })).toHaveCount(0);
  await article("Marco Reyes").getByRole("button", { name: "View details", exact: true }).click();
  const requestDetails = page.getByRole("dialog", { name: "Request details", exact: true });
  await expect(requestDetails).toContainText("Requested directly after a completed consultation.");
  await requestDetails.getByRole("button", { name: "Reject", exact: true }).click();
  await requestDetails.getByRole("textbox", { name: "Rejection reason", exact: true }).fill("The requested document is unavailable for this consultation.");
  await requestDetails.getByRole("button", { name: "Confirm rejection", exact: true }).click();
  await expect(requestDetails).toHaveCount(0);
  await expect(article("Marco Reyes")).toHaveCount(0);
  assert.equal(writes.at(-1).input.status, "REJECTED");
  const historyTab = page.getByRole("tab", { name: /^History/u });
  await historyTab.click();
  await expect(historyTab).toHaveAttribute("aria-selected", "true");
  await expect(article("Marco Reyes")).toBeVisible();
  await article("Marco Reyes").getByRole("button", { name: "View details", exact: true }).click();
  await expect(requestDetails).toContainText("The requested document is unavailable for this consultation.");
  await requestDetails.getByRole("button", { name: "Close", exact: true }).last().click();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  assert.deepEqual(dialogs, []);
  process.stdout.write("Direct medical request browser checks passed: certificate cards use their editor without upload/replace/file/date panels, other document uploads remain available without approval, secretary active work and rejection/history remain available, delivery choices and mobile layout are preserved.\n");
} finally {
  await browser?.close();
  await server.close();
}
