// Runs the real medical-request page with isolated, fictional HTTP fixtures.
// Run from the repository root: node tests/browser/patient-medical-request-visits.test.mjs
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
  import {MedicalRequestsPage} from '/src/pages/patient/MedicalRequestsPage.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<BrowserRouter><main className="p-4"><MedicalRequestsPage/></main></BrowserRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  plugins: [{
    name: "isolated-medical-request-visits", enforce: "pre",
    resolveId(id) { if (id === "/medical-request-fixture.jsx") return "/__medical-request-fixture.jsx"; },
    load(id) {
      if (id === "/__medical-request-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(){}";
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!req.url.startsWith("/patient/medical-requests")) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/medical-request-fixture.jsx"></script></body></html>'));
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
  const unexpectedRequests = [];
  const priceVisits = [];
  const submissions = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const appointment = {
    id: "10000000-0000-4000-8000-000000000001", appointmentDate: "2026-10-28",
    startTime: "09:00", endTime: "09:30", bookingPath: "APPOINTMENT", status: "COMPLETED",
    doctor: { id: "appointment-doctor", name: "Elena Santos", specialization: "Internal Medicine" },
  };
  const schedule = {
    id: "10000000-0000-4000-8000-000000000002", appointmentDate: "2026-10-27",
    startTime: "08:00", endTime: "12:00", bookingPath: "SCHEDULE", status: "COMPLETED",
    doctor: { id: "schedule-doctor", name: "Dr. Marco Reyes", specialization: "Pediatrics" },
  };
  const newerAppointment = { ...appointment, id: "10000000-0000-4000-8000-000000000003", appointmentDate: "2026-10-29" };
  const certificate = { requestType: "MEDICAL_CERTIFICATE", priceRule: {
    id: "20000000-0000-4000-8000-000000000001", code: "REQUEST_MEDICAL_CERTIFICATE", name: "Medical certificate", amount: 150,
  } };
  const abstract = { requestType: "MEDICAL_ABSTRACT", priceRule: {
    id: "20000000-0000-4000-8000-000000000002", code: "REQUEST_MEDICAL_ABSTRACT", name: "Medical abstract", amount: 250,
  } };
  const oldRequest = {
    id: "old-request", requestType: "MEDICAL_CERTIFICATE", purpose: "Previous school requirement",
    status: "PENDING", createdAt: "2026-10-01T00:00:00Z", preferredDate: "2026-10-15",
    priceRule: certificate.priceRule, appointment: { ...appointment, id: "historical-visit", appointmentDate: "2026-09-15" }, payment: null,
  };
  let eligibleVisits = [appointment, schedule];
  let requests = [oldRequest];
  let visitsFailure = false;
  let priceFailure = false;
  let noDocumentTypes = false;
  let submitConflict = false;
  let visitQueries = 0;
  let holdSchedulePrice = false;
  let releaseSchedulePrice;
  let holdVisits = false;
  let releaseVisits;
  await context.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/patient/medical-request-visits") {
      visitQueries += 1;
      if (holdVisits) {
        holdVisits = false;
        await new Promise((resolve) => { releaseVisits = resolve; });
      }
      return route.fulfill(visitsFailure
        ? { status: 503, json: { message: "We could not load your completed visits." } }
        : { json: { visits: eligibleVisits } });
    }
    if (url.pathname === "/api/patient/medical-request-price-rules") {
      const visitId = url.searchParams.get("appointmentId");
      priceVisits.push(visitId);
      if (holdSchedulePrice && visitId === schedule.id) {
        holdSchedulePrice = false;
        await new Promise((resolve) => { releaseSchedulePrice = resolve; });
      }
      if (!eligibleVisits.some((visit) => visit.id === visitId)) {
        return route.fulfill({ status: 409, json: { message: "Choose your latest completed visit." } });
      }
      return route.fulfill(priceFailure
        ? { status: 503, json: { message: "We could not load document types." } }
        : { json: { priceRules: noDocumentTypes ? [] : visitId === schedule.id ? [abstract] : [certificate] } });
    }
    if (url.pathname === "/api/patient/medical-requests") {
      if (request.method() === "POST") {
        const payload = request.postDataJSON();
        submissions.push(payload);
        if (submitConflict) {
          submitConflict = false;
          return route.fulfill({ status: 409, json: { message: "Choose your latest completed visit." } });
        }
        const created = {
          ...oldRequest, ...payload, id: `created-${submissions.length}`,
          priceRule: [certificate, abstract].find((entry) => entry.priceRule.id === payload.priceRuleId)?.priceRule,
          appointment: eligibleVisits.find((visit) => visit.id === payload.appointmentId),
        };
        requests = [created, ...requests];
        return route.fulfill({ status: 201, json: { request: created } });
      }
      return route.fulfill({ json: { requests } });
    }
    unexpectedRequests.push(`${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 404, json: { message: "Unexpected fixture request" } });
  });

  const baseUrl = `http://127.0.0.1:${server.httpServer.address().port}/patient/medical-requests`;
  const screenshotDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-medical-request-visits-"));
  const appointmentRadio = page.getByRole("radio", { name: /^By appointment visit on/ });
  const scheduleRadio = page.getByRole("radio", { name: /^By schedule visit on/ });
  const requestType = page.getByRole("combobox", { name: "Request type", exact: true });
  const submit = page.getByRole("button", { name: "Submit request", exact: true });
  const onlineRadio = page.getByRole("radio", { name: "Send it online", exact: true });
  const pickupRadio = page.getByRole("radio", { name: "Pick it up at the hospital", exact: true });
  const summary = page.getByRole("complementary", { name: "Request summary", exact: true });

  await page.goto(baseUrl);
  await expect(appointmentRadio).toHaveCount(1);
  await expect(scheduleRadio).toHaveCount(1);
  await expect(appointmentRadio).not.toBeChecked();
  await expect(scheduleRadio).not.toBeChecked();
  await expect(page.getByText("Dr. Marco Reyes", { exact: true })).toHaveCount(1);
  await expect(page.getByText(/Dr\.\s*Dr\./)).toHaveCount(0);
  await expect(submit).toBeDisabled();
  await expect(page.getByText(/preferred release/i)).toHaveCount(0);
  await expect(page.locator('input[name="preferredDate"]')).toHaveCount(0);
  await expect(page.getByText("Online soft copy", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Hospital pickup", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Related appointment", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "View Medical certificate request details", exact: true })).toBeVisible();
  assert.equal(priceVisits.length, 0, "Prices should load only after a visit is selected.");
  await appointmentRadio.check();
  await expect.poll(() => priceVisits.at(-1)).toBe(appointment.id);
  await expect(nativeSelect(requestType)).toHaveValue(certificate.priceRule.id);
  await expect(requestType).toHaveValue("Medical certificate");
  await expect(onlineRadio).toBeChecked();
  await expect(pickupRadio).not.toBeChecked();
  await expect(summary.getByText("Send it online", { exact: true })).toBeVisible();
  await page.getByLabel("Purpose", { exact: true }).fill("School enrollment requirement");
  await page.screenshot({ path: path.join(screenshotDirectory, "medical-request-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
  await page.screenshot({ path: path.join(screenshotDirectory, "medical-request-mobile.png"), fullPage: true });
  await submit.click();
  await expect.poll(() => submissions.length).toBe(1);
  assert.equal(submissions[0].appointmentId, appointment.id);
  assert.equal(submissions[0].priceRuleId, certificate.priceRule.id);
  assert.equal(submissions[0].requestType, "MEDICAL_CERTIFICATE");
  assert.equal(submissions[0].deliveryMethod, "ONLINE");
  assert.equal(Object.hasOwn(submissions[0], "preferredDate"), false);
  await expect(appointmentRadio).toBeChecked();
  await expect(page.getByLabel("Purpose", { exact: true })).toHaveValue("");

  await page.setViewportSize({ width: 1360, height: 1000 });
  await scheduleRadio.check();
  await expect(nativeSelect(requestType)).toHaveValue(abstract.priceRule.id);
  await selectDropdown(requestType, abstract.priceRule.id);
  await pickupRadio.check();
  await expect(summary.getByText("Pick it up at the hospital", { exact: true })).toBeVisible();
  await page.getByLabel("Purpose", { exact: true }).fill("Follow-up care summary");
  await page.screenshot({ path: path.join(screenshotDirectory, "medical-request-pickup-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
  await page.screenshot({ path: path.join(screenshotDirectory, "medical-request-pickup-mobile.png"), fullPage: true });
  await submit.click();
  await expect.poll(() => submissions.length).toBe(2);
  assert.equal(submissions[1].appointmentId, schedule.id);
  assert.equal(submissions[1].priceRuleId, abstract.priceRule.id);
  assert.equal(submissions[1].requestType, "MEDICAL_ABSTRACT");
  assert.equal(submissions[1].deliveryMethod, "HOSPITAL_PICKUP");
  assert.equal(Object.hasOwn(submissions[1], "preferredDate"), false);
  const pickupRequestRow = page.getByRole("button", { name: "View Medical abstract request details", exact: true });
  await expect(pickupRequestRow.getByText("Pick it up at the hospital", { exact: true })).toBeVisible();
  await pickupRequestRow.click();
  const detailsDialog = page.getByRole("dialog", { name: "Medical abstract", exact: true });
  await expect(detailsDialog.getByText("Pick it up at the hospital", { exact: true })).toBeVisible();
  await expect(detailsDialog.getByText(/preferred release/i)).toHaveCount(0);
  await page.getByRole("button", { name: "Close medical request details", exact: true }).click();
  await page.setViewportSize({ width: 1360, height: 1000 });
  await expect(page.getByRole("button", { name: "View Medical certificate request details", exact: true }).first()).toBeVisible();

  // A slower response for another doctor must not overwrite the chosen visit's document types.
  await appointmentRadio.check();
  await expect(nativeSelect(requestType)).toHaveValue(certificate.priceRule.id);
  holdSchedulePrice = true;
  const scheduleResponse = page.waitForResponse((response) => new URL(response.url()).searchParams.get("appointmentId") === schedule.id);
  await scheduleRadio.check();
  await expect.poll(() => Boolean(releaseSchedulePrice)).toBe(true);
  await appointmentRadio.check();
  await expect(nativeSelect(requestType)).toHaveValue(certificate.priceRule.id);
  releaseSchedulePrice();
  await (await scheduleResponse).finished();
  await page.evaluate(() => new Promise((resolve) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve))));
  await expect(appointmentRadio).toBeChecked();
  await expect(nativeSelect(requestType)).toHaveValue(certificate.priceRule.id);

  priceFailure = true;
  await scheduleRadio.check();
  await expect(page.getByRole("button", { name: "Reload document types", exact: true })).toBeVisible();
  await expect(submit).toBeDisabled();
  priceFailure = false;
  await page.getByRole("button", { name: "Reload document types", exact: true }).click();
  await expect(nativeSelect(requestType)).toHaveValue(abstract.priceRule.id);

  // A newer completed visit invalidates an old selection without losing the patient's draft.
  await appointmentRadio.check();
  await expect(nativeSelect(requestType)).toHaveValue(certificate.priceRule.id);
  await page.getByLabel("Purpose", { exact: true }).fill("Employment medical requirement");
  await page.getByRole("textbox", { name: "Additional details (optional)", exact: true }).fill("Please include the consultation findings.");
  await pickupRadio.check();
  eligibleVisits = [newerAppointment, schedule];
  submitConflict = true;
  const queriesBeforeConflict = visitQueries;
  await submit.click();
  await expect.poll(() => submissions.length).toBe(3);
  await expect.poll(() => visitQueries).toBeGreaterThan(queriesBeforeConflict);
  await expect(appointmentRadio).toHaveAttribute("value", newerAppointment.id);
  await expect(appointmentRadio).not.toBeChecked();
  await expect(scheduleRadio).not.toBeChecked();
  await expect(page.getByLabel("Purpose", { exact: true })).toHaveValue("Employment medical requirement");
  await expect(page.getByRole("textbox", { name: "Additional details (optional)", exact: true })).toHaveValue("Please include the consultation findings.");
  await expect(pickupRadio).toBeChecked();
  await expect(submit).toBeDisabled();
  await appointmentRadio.check();
  await expect(nativeSelect(requestType)).toHaveValue(certificate.priceRule.id);
  await submit.click();
  await expect.poll(() => submissions.length).toBe(4);
  assert.equal(submissions[3].appointmentId, newerAppointment.id);
  assert.equal(submissions[3].purpose, "Employment medical requirement");
  assert.equal(submissions[3].details, "Please include the consultation findings.");
  assert.equal(submissions[3].deliveryMethod, "HOSPITAL_PICKUP");

  // Price lookup can also discover that a visit was superseded; it reloads the choices.
  await expect(nativeSelect(requestType)).toHaveValue(certificate.priceRule.id);
  await scheduleRadio.check();
  await expect(nativeSelect(requestType)).toHaveValue(abstract.priceRule.id);
  await page.getByLabel("Purpose", { exact: true }).fill("Hospital records copy");
  await page.getByRole("textbox", { name: "Additional details (optional)", exact: true }).fill("Keep these details while updating the visit.");
  eligibleVisits = [schedule];
  const queriesBeforePriceConflict = visitQueries;
  await appointmentRadio.check();
  await expect.poll(() => visitQueries).toBeGreaterThan(queriesBeforePriceConflict);
  await expect(appointmentRadio).toHaveCount(0);
  await expect(scheduleRadio).toBeChecked();
  await expect(nativeSelect(requestType)).toHaveValue(abstract.priceRule.id);
  await expect(page.getByLabel("Purpose", { exact: true })).toHaveValue("Hospital records copy");
  await expect(page.getByRole("textbox", { name: "Additional details (optional)", exact: true })).toHaveValue("Keep these details while updating the visit.");

  noDocumentTypes = true;
  await page.reload();
  await expect(scheduleRadio).toBeChecked();
  await expect(requestType).toBeDisabled();
  await expect(submit).toBeDisabled();
  noDocumentTypes = false;
  eligibleVisits = [schedule];
  await page.reload();
  await expect(appointmentRadio).toHaveCount(0);
  await expect(scheduleRadio).toBeChecked();
  await expect(nativeSelect(requestType)).toHaveValue(abstract.priceRule.id);

  eligibleVisits = [];
  await page.reload();
  await expect(page.getByRole("heading", { name: "No completed visits yet", exact: true })).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await expect(submit).toHaveCount(0);
  await expect(page.getByRole("button", { name: "View Medical certificate request details", exact: true }).first()).toBeVisible();
  await page.screenshot({ path: path.join(screenshotDirectory, "medical-request-empty-desktop.png"), fullPage: true });

  visitsFailure = true;
  await page.reload();
  await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeVisible();
  await expect(submit).toHaveCount(0);
  visitsFailure = false;
  eligibleVisits = [appointment, schedule];
  holdVisits = true;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect.poll(() => Boolean(releaseVisits)).toBe(true);
  await expect(page.getByRole("status")).toBeVisible();
  releaseVisits();
  await expect(appointmentRadio).toHaveCount(1);
  await expect(scheduleRadio).toHaveCount(1);
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpectedRequests, []);
  process.stdout.write(`Medical request browser checks passed: visit-first selection, latest visit choices, doctor-specific prices and payloads, online/hospital document choice, delivery in request tracking and details, removal of release-date fields, historical tracking, no-visit state, retry/loading states, stale price protection, eligibility conflict recovery without losing drafts, empty document types, doctor titles, desktop and mobile. Screenshots: ${screenshotDirectory}\n`);
} finally {
  await browser.close();
  await server.close();
}
