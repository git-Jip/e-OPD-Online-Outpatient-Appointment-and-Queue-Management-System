/* global window */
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
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-staff-walkin-"));
const entry = `
  import React from 'react';import {createRoot} from 'react-dom/client';import {MemoryRouter} from 'react-router-dom';
  import {StaffWalkInPage} from '/src/pages/opd-staff/StaffWalkInPage.jsx';import {api} from '/src/services/api.js';import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<MemoryRouter><main className="mx-auto max-w-7xl p-4 sm:p-6"><StaffWalkInPage/></main></MemoryRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{ name: "staff-walkin-fixture", enforce: "pre",
    resolveId(id) { if (id === "/walkin-fixture.jsx") return "/__walkin-fixture.jsx"; },
    load(id) {
      if (id === "/__walkin-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(){}";
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/staff/walk-ins") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/walkin-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()], resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, temporaryDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Singapore" });
  const errors = [], writes = [], unexpected = [];
  page.on("pageerror", error => errors.push(error.message));
  const patient = { id: "patient-existing", name: "Ana Rivera Example", contactNumber: "09171230001", dateOfBirth: "2000-01-02", isInvitationEligible: true };
  const doctorId = "11111111-1111-4111-8111-111111111111";
  const choose = async (label, value) => {
    const input = page.getByRole("combobox", { name: label, exact: true });
    await input.click();
    await page.locator(`[role="option"][data-value="${value}"]`).click();
  };
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/staff/doctors") return route.fulfill({ json: { doctors: [{ id: doctorId, name: "Dr. Mira Example", specialization: "Internal medicine" }] } });
    if (url.pathname === "/api/staff/patients") return route.fulfill({ json: { patients: [patient] } });
    if (url.pathname.endsWith("/pending-record-claims")) return route.fulfill({ json: { claims: [] } });
    if (url.pathname.endsWith("/availability")) return route.fulfill({ json: { hasClinicSchedule: true, appointmentTimes: [{ startTime: "14:00", endTime: "14:30" }] } });
    if (url.pathname === "/api/staff/walk-ins" && route.request().method() === "POST") {
      const input = route.request().postDataJSON(); writes.push(input);
      if (input.newPatient && !input.confirmedNewPerson) return route.fulfill({ status: 409, json: { message: "Possible duplicate", details: { code: "WALK_IN_DUPLICATE_CANDIDATES", candidates: [{ patientId: patient.id, name: patient.name, dateOfBirth: patient.dateOfBirth, contactNumberSuffix: "0001" }] } } });
      return route.fulfill({ json: { bookingPath: input.bookingPath, patientId: patient.id, queueNumber: 18, invitationSent: input.invitePatient } });
    }
    unexpected.push(url.pathname); return route.fulfill({ status: 500, json: { message: "Unexpected fixture request" } });
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/staff/walk-ins`);
  await expect(page.getByRole("heading", { name: "Walk-in registration", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Search", exact: true })).toHaveCount(0);
  const submit = page.getByRole("button", { name: "Register and issue queue number", exact: true });
  await expect(submit).toBeDisabled();
  const search = page.getByRole("combobox", { name: "Find a patient", exact: true });
  await search.fill("Ana"); await search.press("Enter"); assert.equal(writes.length, 0);
  await expect(page.getByRole("option", { name: /Ana Rivera Example/u })).toBeVisible();
  await search.press("ArrowDown"); await search.press("Enter");
  await expect(page.getByText("Selected patient", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Connect an online account", exact: true })).toBeVisible();
  assert.equal(writes.length, 0, "Selecting a patient must not register a visit.");
  await page.getByLabel("Checkup concern", { exact: true }).fill("Follow-up consultation");
  await submit.click(); await expect(page.getByText("Queue number issued", { exact: true })).toBeVisible();
  assert.equal(writes[0].existingPatientId, patient.id); assert.equal(writes[0].doctorId, doctorId);
  assert.equal(writes[0].invitePatient, false); assert.equal(writes[0].bookingPath, "SCHEDULE");
  await page.getByRole("button", { name: "Register another walk-in", exact: true }).click();
  await page.getByRole("button", { name: "New patient", exact: true }).click();
  for (const [label, value] of [["First name", "Dana"], ["Last name", "Example"], ["Contact number", "09171230003"], ["Date of birth", "2000-01-02"], ["Address", "123 Test Street"]]) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByLabel("Patient email (optional)", { exact: true }).fill("dana@example.test");
  await choose("Visit type", "APPOINTMENT");
  await expect(page.getByRole("combobox", { name: "Available appointment time", exact: false })).toBeEnabled();
  await choose(/^Available appointment time/u, "14:00");
  await page.getByRole("button", { name: "Book appointment", exact: true }).click();
  await expect(page.getByRole("heading", { name: "This patient may already be registered", exact: true })).toBeVisible();
  await expect(page.getByLabel("First name", { exact: true })).toHaveValue("Dana");
  await expect(page.getByLabel("Patient email (optional)", { exact: true })).toHaveValue("dana@example.test");
  await page.getByRole("button", { name: /This is a different person/u }).click();
  await expect(page.getByText("Appointment booked", { exact: true })).toBeVisible();
  assert.equal(writes[2].confirmedNewPerson, true); assert.equal(writes[2].inviteEmail, "dana@example.test");
  assert.equal(writes[2].bookingPath, "APPOINTMENT"); assert.equal(writes[2].startTime, "14:00"); assert.equal(writes[2].endTime, "14:30");
  await page.getByRole("button", { name: "Register another walk-in", exact: true }).click();
  await page.getByRole("button", { name: "Existing patient", exact: true }).click();
  await page.screenshot({ path: path.join(temporaryDirectory, "walkin-desktop.png"), fullPage: true });
  const patientPanel = await page.getByRole("region", { name: "Patient information", exact: true }).boundingBox();
  const visitPanel = await page.getByRole("region", { name: "Visit details", exact: true }).boundingBox();
  assert.ok(patientPanel.height < visitPanel.height, "Patient panel should not stretch into an empty column.");
  await page.setViewportSize({ width: 320, height: 844 });
  assert.ok(await page.evaluate(() => window.document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(temporaryDirectory, "walkin-mobile.png"), fullPage: true });
  assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
  process.stdout.write(`Staff walk-in passed: live selection, no accidental submit, new patient, invitation, duplicate safeguards, appointment slots and mobile layout. Screenshots: ${temporaryDirectory}\n`);
} finally { await browser?.close(); await server.close(); }
