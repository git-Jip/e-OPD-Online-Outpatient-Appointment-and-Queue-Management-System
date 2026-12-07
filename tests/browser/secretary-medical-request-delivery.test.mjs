// Run from the repository root: node tests/browser/secretary-medical-request-delivery.test.mjs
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
const cacheDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-secretary-delivery-"));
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
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect,useRef} from 'react';
        export function useRealtimeRefresh(callback){
          const current=useRef(callback);current.current=callback;
          useEffect(()=>{const refresh=()=>current.current();window.addEventListener('delivery-fixture-refresh',refresh);
            return()=>window.removeEventListener('delivery-fixture-refresh',refresh);},[]);
        }
      `;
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
  const errors = [];
  const unexpected = [];
  const actions = [];
  const documentReads = [];
  const urls = { created: [], revoked: [] };
  page.on("pageerror", (error) => errors.push(error.message));
  await page.exposeFunction("recordDeliveryUrl", (action, url) => urls[action].push(url));
  await page.addInitScript(() => {
    const create = globalThis.URL.createObjectURL.bind(globalThis.URL);
    const revoke = globalThis.URL.revokeObjectURL.bind(globalThis.URL);
    globalThis.URL.createObjectURL = (blob) => { const url = create(blob); globalThis.recordDeliveryUrl("created", url); return url; };
    globalThis.URL.revokeObjectURL = (url) => { globalThis.recordDeliveryUrl("revoked", url); return revoke(url); };
  });
  const fixture = (id, name, deliveryMethod, paymentStatus = "VERIFIED", hasOnlineAccount = true) => ({
    id, requestType: "MEDICAL_CERTIFICATE", status: "READY_FOR_RELEASE", deliveryMethod,
    purpose: "School requirement", details: "",
    patient: { id: `patient-${id}`, name, contactNumber: "09171234567", email: hasOnlineAccount ? `${id}@eopd.test` : null, hasOnlineAccount },
    appointment: null,
    document: { fileName: `${id}.pdf`, mimeType: "application/pdf", fileSize: 28, issuedDate: "2026-10-30", uploadedAt: "2026-10-30T01:00:00Z" },
    payment: { id: `bill-${id}`, amountDue: 200, amountPaid: paymentStatus === "VERIFIED" ? 200 : 0, status: paymentStatus, isPosted: true },
    createdAt: "2026-10-30T01:00:00.000Z", updatedAt: "2026-10-30T01:00:00.000Z", completedAt: null,
  });
  let createdCertificate;
  let savedCertificate;
  const requests = [fixture("pickup", "Tomas Pickup", "HOSPITAL_PICKUP", "VERIFIED", false), fixture("online", "Amelia Online", "ONLINE"),
    fixture("unpaid", "Jefferson Unpaid", "HOSPITAL_PICKUP", "UNPAID"), fixture("unlinked", "Counter Online", "ONLINE", "VERIFIED", false)];
  requests[2].purpose = "Employment document";
  let failCompletion = true;
  let releaseSend;
  const sendGate = new Promise((resolve) => { releaseSend = resolve; });
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname === "/api/doctor/medical-requests") return route.fulfill({ json: { requests } });
    if (request.method() === "GET" && url.pathname === "/api/doctor/certificates/patients") return route.fulfill({ json: { patients: [{ id: "online-walkin", name: "Ramon Account Walkin", dateOfBirth: "1980-01-01", hasOnlineAccount: true, visits: [] }], doctor: { name: "Dr. Test", licenseNumber: "TEST-1", specialization: "ENT" }, signature: null, pagination: { page: 1, totalPages: 1 } } });
    if (request.method() === "GET" && url.pathname === "/api/doctor/certificates") return route.fulfill({ json: { certificates: [], counts: { DRAFT: 0, READY_FOR_RELEASE: 0, ISSUED: 0 } } });
    if (request.method() === "POST" && url.pathname === "/api/doctor/certificates") {
      createdCertificate = request.postDataJSON();
      return route.fulfill({ status: 201, json: { certificateId: "new-pickup" } });
    }
    if (url.pathname === "/api/doctor/certificates/new-pickup" && ["GET", "PUT"].includes(request.method())) {
      if (request.method() === "PUT") savedCertificate = request.postDataJSON();
      return route.fulfill({ json: { status: "DRAFT", revision: 1, context: { patientId: "online-walkin", patientName: "Ramon Account Walkin", dateOfBirth: "1980-01-01", hasOnlineAccount: true, doctorName: "Dr. Test", licenseNumber: "TEST-1", specialization: "ENT", purpose: "Medical certificate", deliveryMethod: "HOSPITAL_PICKUP", canEdit: true }, draft: savedCertificate?.draft ?? null, versions: [], signature: null } });
    }
    const document = url.pathname.match(/^\/api\/doctor\/medical-requests\/([^/]+)\/document$/u);
    if (document && request.method() === "GET") {
      const item = requests.find((row) => row.id === document[1]);
      assert.equal(item.payment.status, "VERIFIED");
      documentReads.push(item.id);
      return route.fulfill({ contentType: "application/pdf", body: Buffer.from("%PDF-1.4\n%%EOF\n") });
    }
    const fulfill = url.pathname.match(/^\/api\/doctor\/medical-requests\/([^/]+)\/fulfill$/u);
    if (fulfill && request.method() === "PATCH") {
      const input = request.postDataJSON();
      const item = requests.find((row) => row.id === fulfill[1]);
      assert.equal(item.payment.status, "VERIFIED");
      actions.push({ id: item.id, action: input.action });
      if (input.action === "COMPLETE_PICKUP") {
        assert.equal(item.deliveryMethod, "HOSPITAL_PICKUP");
        if (failCompletion) { failCompletion = false; return route.fulfill({ status: 409, json: { message: "The document changed. Refresh and try again." } }); }
        item.completedAt = "2026-10-30T02:00:00Z";
      } else {
        assert.equal(input.action, "SEND_ONLINE"); assert.equal(item.deliveryMethod, "ONLINE"); assert.equal(item.patient.hasOnlineAccount, true);
        await sendGate;
      }
      item.status = "RELEASED";
      return route.fulfill({ json: { request: item } });
    }
    unexpected.push(`${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 404, json: { message: "Unexpected mocked delivery request" } });
  });
  const baseUrl = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(`${baseUrl}/secretary/medical-requests`);
  const card = (name) => page.getByRole("article").filter({ has: page.getByRole("heading", { name, exact: true }) });
  const pickup = card("Tomas Pickup");
  const online = card("Amelia Online");
  const unpaid = card("Jefferson Unpaid");
  const search = page.getByRole("searchbox", { name: "Search requests", exact: true });
  await expect(page.getByRole("tab", { name: /^Active requests/u })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: /^Active requests/u }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: /^History/u })).toBeFocused();
  await expect(page.getByRole("tabpanel")).toContainText("No request history yet");
  await page.keyboard.press("Home");
  await expect(page.getByRole("tab", { name: /^Active requests/u })).toBeFocused();
  await expect(page.getByRole("article")).toHaveCount(4);
  await page.screenshot({ path: path.join(cacheDirectory, "delivery-worklist-desktop.png"), fullPage: true });
  await search.fill("JEFFERSON");
  await expect(unpaid).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(1);
  await search.fill("online@eopd.test");
  await expect(online).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(1);
  await search.fill("Employment document");
  await expect(unpaid).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(1);
  await search.fill("09171234567");
  await expect(page.getByRole("article")).toHaveCount(4);
  await search.fill("No matching patient");
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "No matching requests", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(search).toHaveValue("");
  await expect(page.getByRole("article")).toHaveCount(4);
  assert.deepEqual(actions, [], "Searching must never perform a delivery action.");
  await expect(pickup.getByRole("button", { name: "Print certificate", exact: true })).toBeVisible();
  await expect(pickup.getByRole("button", { name: "Mark as completed", exact: true })).toBeVisible();
  await expect(unpaid.getByRole("button", { name: /Print|Mark as completed|Retry sending/u })).toHaveCount(0);
  await expect(unpaid.getByRole("link", { name: "Open payments", exact: true })).toHaveAttribute("href", "/secretary/payments");
  await expect(unpaid.getByText("Ready for delivery", { exact: true })).toHaveCount(0);
  await expect(card("Counter Online").getByRole("button", { name: "Retry sending", exact: true })).toBeDisabled();
  await pickup.getByRole("button", { name: "Print certificate", exact: true }).click();
  const preview = page.getByRole("dialog", { name: "Print certificate", exact: true });
  await expect(preview.getByTitle("Medical request document")).toHaveAttribute("src", /^blob:/u);
  await expect(preview).toContainText("Printing does not mark the request as completed.");
  assert.deepEqual(documentReads, ["pickup"]); assert.deepEqual(actions, []);
  assert.equal(requests[0].status, "READY_FOR_RELEASE");
  const previewUrl = await preview.getByTitle("Medical request document").getAttribute("src");
  await preview.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect.poll(() => urls.revoked.includes(previewUrl)).toBe(true);
  await pickup.getByRole("button", { name: "Mark as completed", exact: true }).click();
  const confirmation = page.getByRole("alertdialog", { name: "Mark as completed?", exact: true });
  await expect(confirmation).toContainText("printed document has been handed to Tomas Pickup");
  await expect(confirmation.getByRole("button", { name: "Not yet", exact: true })).toBeFocused();
  await confirmation.getByRole("button", { name: "Not yet", exact: true }).click();
  assert.deepEqual(actions, []);
  await pickup.getByRole("button", { name: "Mark as completed", exact: true }).click();
  await confirmation.getByRole("button", { name: "Mark as completed", exact: true }).click();
  await expect(confirmation.getByRole("alert")).toHaveText("The document changed. Refresh and try again.");
  await expect(pickup).toBeVisible(); assert.equal(requests[0].status, "READY_FOR_RELEASE");
  await confirmation.getByRole("button", { name: "Mark as completed", exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(pickup).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("Medical request completed.");
  await page.getByRole("tab", { name: /^History/u }).click();
  await expect(pickup).toContainText("Completed");
  await expect(pickup.getByRole("button", { name: "Print certificate", exact: true })).toBeVisible();
  await expect(pickup.getByRole("button", { name: "Mark as completed", exact: true })).toHaveCount(0);
  await expect(pickup.getByText(/Collected/u)).toHaveCount(0);
  await page.getByRole("tab", { name: /^Active requests/u }).click();
  await online.getByRole("button", { name: "Retry sending", exact: true }).click();
  await expect(online.getByRole("button", { name: "Sending...", exact: true })).toBeDisabled();
  releaseSend();
  await expect(online).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("Document sent to the patient.");
  assert.deepEqual(actions.map((item) => item.action), ["COMPLETE_PICKUP", "COMPLETE_PICKUP", "SEND_ONLINE"]);
  await page.getByRole("tab", { name: /^History/u }).click();
  await expect(online).toContainText("Sent to patient");
  await expect(online.getByRole("button", { name: "View copy", exact: true })).toBeVisible();
  await expect(online.getByRole("button", { name: "Retry sending", exact: true })).toHaveCount(0);
  await expect(online.getByText("Delivered to the patient's account", { exact: true })).toBeVisible();
  const automatic = fixture("automatic", "Lina Automatic", "ONLINE", "UNPAID");
  requests.unshift(automatic);
  await page.getByRole("tab", { name: /^Active requests/u }).click();
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("delivery-fixture-refresh")));
  const automaticCard = card("Lina Automatic");
  await expect(automaticCard).toBeVisible();
  await expect(automaticCard.getByText("Sends automatically after preparation and verified payment.", { exact: true })).toBeVisible();
  await expect(automaticCard.getByRole("button", { name: "Retry sending", exact: true })).toHaveCount(0);
  automatic.payment.status = "VERIFIED";
  automatic.payment.amountPaid = 200;
  automatic.status = "RELEASED";
  automatic.completedAt = "2026-10-30T02:00:00Z";
  const beforeAutomatic = actions.length;
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("delivery-fixture-refresh")));
  await expect(automaticCard).toHaveCount(0);
  await page.getByRole("tab", { name: /^History/u }).click();
  await expect(automaticCard).toContainText("Sent to patient");
  await expect(automaticCard.getByRole("button", { name: "Retry sending", exact: true })).toHaveCount(0);
  assert.equal(actions.length, beforeAutomatic, "Automatic delivery is reflected from the server without a client send action.");
  requests.splice(requests.findIndex((item) => item.id === automatic.id), 1);
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("delivery-fixture-refresh")));
  await expect(automaticCard).toHaveCount(0);
  await page.screenshot({ path: path.join(cacheDirectory, "delivery-history-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
  await page.screenshot({ path: path.join(cacheDirectory, "delivery-history-mobile.png"), fullPage: true });
  await page.goto(`${baseUrl}/doctor/medical-requests`);
  const workspace = page.getByRole("region", { name: "Certificate workspace", exact: true });
  const patientName = workspace.getByRole("combobox", { name: "Patient name", exact: true });
  await patientName.fill("Ramon");
  await workspace.getByRole("option", { name: /Ramon Account Walkin/u }).click();
  await expect(workspace.getByRole("radio", { name: "Send it online", exact: true })).toBeEnabled();
  await workspace.getByRole("radio", { name: "Pick it up at the hospital", exact: true }).check();
  await workspace.getByRole("textbox", { name: /^Findings and diagnosis/u }).fill("This patient prefers a printed certificate at the hospital.");
  await workspace.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(workspace.getByRole("status")).toContainText("Draft saved");
  assert.equal(createdCertificate.patientId, "online-walkin");
  assert.equal(createdCertificate.deliveryMethod, "HOSPITAL_PICKUP", "A walk-in with an online account may still choose hospital handover.");
  assert.equal(savedCertificate.draft.statement, "This patient prefers a printed certificate at the hospital.");
  await expect(workspace.getByRole("radio")).toHaveCount(0);
  await expect(workspace.getByText("Pick it up at the hospital", { exact: true })).toBeVisible();

  // A response larger than one page exercises the real worklist slicing without
  // adding records or making delivery actions against an application database.
  const extraHistory = Array.from({ length: 21 }, (_, index) => ({
    ...fixture(`history-${index + 1}`, `Archived Patient ${String(index + 1).padStart(2, "0")}`, "HOSPITAL_PICKUP"),
    status: "RELEASED", createdAt: new Date(Date.parse("2026-10-30T04:00:00Z") - index * 60000).toISOString(),
    completedAt: "2026-10-30T05:00:00Z",
  }));
  const extraActive = Array.from({ length: 12 }, (_, index) => fixture(
    `active-${index + 1}`, `Active Patient ${String(index + 1).padStart(2, "0")}`, "HOSPITAL_PICKUP",
  ));
  requests.unshift(...extraHistory, ...extraActive);
  await page.setViewportSize({ width: 1360, height: 1000 });
  await page.goto(`${baseUrl}/secretary/medical-requests`);
  const previousPage = page.getByRole("button", { name: "Previous page of requests", exact: true });
  const nextPage = page.getByRole("button", { name: "Next page of requests", exact: true });
  const patientNames = () => page.getByRole("article").getByRole("heading").allTextContents();
  await expect(page.getByRole("heading", { name: "Certificates & Requests", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Active requests", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "History", exact: true })).toBeVisible();
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(10);
  assert.deepEqual(await patientNames(), extraActive.slice(0, 10).map((item) => item.patient.name));
  await expect(previousPage).toBeDisabled(); await expect(nextPage).toBeEnabled();
  await nextPage.click();
  await expect(page.getByText("Page 2 of 2", { exact: true })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(4);
  await expect(nextPage).toBeDisabled();
  await search.fill("Active Patient 01");
  await expect(page.getByText("Page 1 of 1", { exact: true })).toBeVisible();
  assert.deepEqual(await patientNames(), ["Active Patient 01"]);
  await search.fill("");
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await nextPage.click();
  await page.getByRole("tab", { name: "History", exact: true }).click();
  await expect(page.getByText("Page 1 of 3", { exact: true })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(10);
  assert.deepEqual(await patientNames(), extraHistory.slice(0, 10).map((item) => item.patient.name));
  await nextPage.click();
  await expect(page.getByText("Page 2 of 3", { exact: true })).toBeVisible();
  assert.deepEqual(await patientNames(), extraHistory.slice(10, 20).map((item) => item.patient.name));
  await nextPage.click();
  await expect(page.getByText("Page 3 of 3", { exact: true })).toBeVisible();
  assert.deepEqual(await patientNames(), ["Archived Patient 21", "Tomas Pickup", "Amelia Online"]);
  await expect(nextPage).toBeDisabled();
  await search.fill("Archived Patient 01");
  await expect(page.getByText("Page 1 of 1", { exact: true })).toBeVisible();
  assert.deepEqual(await patientNames(), ["Archived Patient 01"]);
  await search.fill("");
  await expect(page.getByText("Page 1 of 3", { exact: true })).toBeVisible();
  await page.screenshot({ path: path.join(cacheDirectory, "request-pagination-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await nextPage.click();
  await expect(page.getByText("Page 2 of 3", { exact: true })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(10);
  assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
  await page.screenshot({ path: path.join(cacheDirectory, "request-pagination-mobile.png"), fullPage: true });
  await previousPage.click();
  await expect(page.getByText("Page 1 of 3", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1360, height: 1000 });
  await nextPage.click(); await nextPage.click();
  for (let index = requests.length - 1; index >= 0; index--) {
    if (requests[index].id.startsWith("history-") && Number(requests[index].id.split("-")[1]) > 10) requests.splice(index, 1);
  }
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("delivery-fixture-refresh")));
  await expect(page.getByText("Page 2 of 2", { exact: true })).toBeVisible();
  assert.deepEqual(await patientNames(), ["Tomas Pickup", "Amelia Online"]);
  await previousPage.click();
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await nextPage.click();
  for (let index = requests.length - 1; index >= 0; index--) {
    if (requests[index].id.startsWith("history-")) requests.splice(index, 1);
  }
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("delivery-fixture-refresh")));
  await expect(page.getByText("Page 1 of 1", { exact: true })).toBeVisible();
  await expect(previousPage).toBeDisabled(); await expect(nextPage).toBeDisabled();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
  await page.screenshot({ path: path.join(cacheDirectory, "request-pagination-single-page-mobile.png"), fullPage: true });
  assert.deepEqual(actions.map((item) => item.action), ["COMPLETE_PICKUP", "COMPLETE_PICKUP", "SEND_ONLINE"], "Paging and searching cannot change request delivery.");
  assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
  process.stdout.write(`Secretary delivery UI passed: patient/contact/document-purpose search and empty results, active/history tabs, ten-record pagination and preserved order, search/tab resets and shrinking-list page clamp, own-bill payment gate, print-only GET, explicit handover confirmation and failed-retry retention, pickup Completed history, automatic delivery refresh and online send retry, account gate, busy locks and object URL cleanup. Screenshots: ${cacheDirectory}\n`);
} finally { await browser?.close(); await server.close(); }
