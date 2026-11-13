// Run from the repository root: node tests/browser/staff-patients-list.test.mjs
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
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-staff-patients-"));
const entry = `
  import React from 'react';import {createRoot} from 'react-dom/client';
  import {MemoryRouter} from 'react-router-dom';
  import {StaffPatientsPage} from '/src/pages/opd-staff/StaffPatientsPage.jsx';
  import {api} from '/src/services/api.js';import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(
    <MemoryRouter><main className="mx-auto max-w-7xl p-4 sm:p-6"><StaffPatientsPage/></main></MemoryRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{
    name: "isolated-staff-patients", enforce: "pre",
    resolveId(id) { if (id === "/staff-patients-fixture.jsx") return "/__staff-patients-fixture.jsx"; },
    load(id) {
      if (id === "/__staff-patients-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect,useRef} from 'react';
        export function useRealtimeRefresh(callback){const current=useRef(callback);current.current=callback;
          useEffect(()=>{const refresh=()=>current.current();window.addEventListener('directory-fixture-refresh',refresh);
            return()=>window.removeEventListener('directory-fixture-refresh',refresh);},[]);}`;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/staff/patients") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/staff-patients-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, temporaryDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Manila" });
  const errors = [], unexpected = [], reads = [], writes = [], claimReads = [], invitationWrites = [], invitationBodies = [];
  let releaseResend, notifyResend;
  const resendStarted = new Promise((resolve) => { notifyResend = resolve; });
  const resendHold = new Promise((resolve) => { releaseResend = resolve; });
  page.on("pageerror", (error) => errors.push(error.message));
  const doctors = [
    { id: "10000000-0000-4000-8000-000000000001", name: "Dr. Mira Example", specialization: "Internal medicine" },
    { id: "10000000-0000-4000-8000-000000000002", name: "Dr. Paolo Sample", specialization: "Pediatrics" },
  ];
  const doctor = (name) => doctors.find((item) => item.name === name);
  const visit = (id, name, diagnosis) => ({ id, appointmentDate: "2026-10-30", startTime: "09:00", endTime: "09:30", status: "COMPLETED", bookingPath: "APPOINTMENT", reasonForVisit: "Routine follow-up", diagnosis, doctor: doctor(name), queue: null });
  const fixture = (index, name) => ({
    id: `patient-${index}`, name: name ?? `Patient Example ${String(index).padStart(2, "0")}`,
    contactNumber: `0917123${String(index).padStart(4, "0")}`, email: `patient-${index}@eopd.test`,
    gender: "Female", dateOfBirth: "1990-01-02", appointmentCount: index,
    hasOnlineAccount: true, isInvitationEligible: false, isExistingHospitalPatient: false,
    hospitalPatientNumber: `TEST-${index}`, addressLine: "12 Sample Street", city: "Example City",
    latestAppointment: visit(`visit-${index}`, "Dr. Mira Example", `Diagnosis ${index}`),
    visitHistory: [visit(`visit-${index}`, "Dr. Mira Example", `Diagnosis ${index}`)], archive: null,
  });
  const counter = { ...fixture(1, "Ana Rivera Example"), appointmentCount: 0, email: null, hasOnlineAccount: false, hasEmailInvitation: false, isInvitationEligible: true, isExistingHospitalPatient: true, latestAppointment: null, visitHistory: [] };
  const online = { ...fixture(2, "Benito Santos Example"), appointmentCount: 7,
    latestAppointment: { ...visit("future-visit", doctors[1].name, null), appointmentDate: "2026-11-05", status: "CONFIRMED" },
    visitHistory: [{ ...visit("visit-a", "Dr. Mira Example", "Recorded finding A"), appointmentDate: "2026-10-29" }, visit("visit-b", "Dr. Paolo Sample", "Recorded finding B")] };
  const upcoming = { ...fixture(3), visitHistory: [], latestAppointment: { ...visit("upcoming", doctors[1].name, null), status: "CONFIRMED" } };
  const restriction = { id: "restriction-1", startsAt: "2026-11-13T08:00:00Z", endsAt: "2026-11-20T08:00:00Z" };
  const attendanceStrikes = [
    { appointmentId: "missed-first", appointmentDate: "2026-11-03", startTime: "09:00", bookingPath: "APPOINTMENT", doctorName: doctors[0].name, reason: "ARRIVAL_GRACE_EXPIRED", triggeredRestriction: true },
    { appointmentId: "missed-second", appointmentDate: "2026-11-10", startTime: "10:00", bookingPath: "SCHEDULE", doctorName: doctors[1].name, reason: "QUEUE_ABSENCE_CONFIRMED", triggeredRestriction: true },
    { appointmentId: "missed-third", appointmentDate: "2026-11-13", startTime: "15:00", bookingPath: "APPOINTMENT", doctorName: doctors[0].name, reason: "ARRIVAL_GRACE_EXPIRED", triggeredRestriction: true },
  ];
  const attendanceWrites = [];
  let attendanceReadFails = true;
  let attendance = { restriction, strikes: attendanceStrikes };
  const invitedCounter = { ...fixture(4, "Dalia Invited Example"), email: "dalia@example.test",
    hasOnlineAccount: false, hasEmailInvitation: true, canResendInvitation: true, isInvitationEligible: true,
    appointmentCount: 0, latestAppointment: null, visitHistory: [] };
  let activePatients = [counter, online, upcoming, invitedCounter, ...Array.from({ length: 8 }, (_, index) => {
    const patient = fixture(index + 5);
    return index < 2 ? { ...patient, visitHistory: [], latestAppointment: {
      ...patient.latestAppointment, status: index === 0 ? "CANCELLED" : "NO_SHOW",
    } } : patient;
  })];
  let archivedPatients = [{ ...fixture(99, "Celia Archive Example"), visitHistory: [], latestAppointment: null,
    archive: { archivedAt: "2026-10-30T01:00:00Z", archivedByName: "Staff Example", reason: "Archived at the counter" } }];
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.route("**/api/**", async (route) => {
    const request = route.request(), url = new URL(request.url()), method = request.method();
    const reply = (body) => route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    if (method === "GET" && url.pathname === "/api/staff/patients") {
      const query = Object.fromEntries(url.searchParams); reads.push(query);
      assert.equal(query.records, undefined, "Staff must include counter records and patients without completed visits.");
      assert.equal(query.pageSize, "10");
      const patients = (query.view === "ARCHIVED" ? archivedPatients : activePatients).filter((patient) => {
        const matchesDoctor = !query.doctorId || [patient.latestAppointment, ...patient.visitHistory].some((appointment) => appointment?.doctor?.id === query.doctorId);
        return matchesDoctor && `${patient.name} ${patient.email ?? ""} ${patient.contactNumber}`.toLowerCase().includes((query.search ?? "").toLowerCase());
      });
      const offset = Number((query.cursor ?? "offset-0").split("-").at(-1));
      return reply({ patients: patients.slice(offset, offset + 10), pageInfo: { nextCursor: patients.length > offset + 10 ? `offset-${offset + 10}` : null } });
    }
    if (method === "GET" && url.pathname === "/api/staff/doctors") return reply({ doctors });
    if (method === "GET" && /^\/api\/staff\/patients\/patient-\d+\/attendance$/u.test(url.pathname)) {
      if (url.pathname !== `/api/staff/patients/${online.id}/attendance`) return reply({ restriction: null, strikes: [] });
      if (attendanceReadFails) {
        attendanceReadFails = false;
        return route.fulfill({ status: 503, json: { message: "Attendance review is temporarily unavailable." } });
      }
      return reply(attendance);
    }
    if (method === "POST" && url.pathname.startsWith(`/api/staff/patients/${online.id}/attendance/`)) {
      attendanceWrites.push({ path: url.pathname, body: request.postDataJSON() });
      if (attendanceWrites.length === 1) return route.fulfill({ status: 503, json: { message: "Attendance update failed. Please try again." } });
      attendance = { restriction: null, strikes: [] };
      return reply(attendance);
    }
    if (method === "GET" && url.pathname.endsWith("/pending-record-claims")) {
      claimReads.push(url.pathname); return reply({ claims: [] });
    }
    if (method === "POST" && url.pathname === `/api/staff/patients/${invitedCounter.id}/invitation/resend`) {
      invitationWrites.push(url.pathname);
      invitationBodies.push(request.postDataJSON());
      if (invitationWrites.length === 1) {
        notifyResend();
        await resendHold;
        return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({
          message: "Email delivery is temporarily unavailable. Please try again.",
        }) });
      }
      if (invitationWrites.length === 3) return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({
        message: "The invitation could not be sent. Please try again later.", details: { code: "INVITATION_EMAIL_SAVED" },
      }) });
      return reply({ message: "Invitation sent. Ask the patient to check their email." });
    }
    if (method === "GET" && url.pathname === "/api/staff/record-links") {
      return reply({ items: [{ id: "flag-one", type: "POSSIBLE_DUPLICATE", requestedAt: "2026-10-30T01:00:00Z", patientName: counter.name, accountEmail: online.email, status: "PENDING", claim: null, duplicate: { existingPatient: counter, otherPatient: { ...online, accountEmail: online.email } } }], hasMore: false, nextCursor: null });
    }
    const mutation = url.pathname.match(/^\/api\/staff\/patients\/(patient-\d+)\/(archive|restore)$/u);
    if (method === "POST" && mutation) {
      const [, id, action] = mutation; writes.push({ id, action });
      if (action === "archive") {
        const patient = activePatients.find((item) => item.id === id); assert.ok(patient);
        activePatients = activePatients.filter((item) => item.id !== id);
        archivedPatients.unshift({ ...patient, archive: { archivedAt: "2026-10-31T01:00:00Z", archivedByName: "Staff Example", reason: "Archived by staff" } });
      } else {
        const patient = archivedPatients.find((item) => item.id === id); assert.ok(patient);
        archivedPatients = archivedPatients.filter((item) => item.id !== id);
        activePatients.unshift({ ...patient, archive: null });
      }
      return reply(action === "archive" ? { archive: { id: `archive-${id}` } } : { restored: true });
    }
    unexpected.push(`${method} ${url.pathname}`);
    return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Unexpected fixture request" }) });
  });
  await page.goto(`${origin}/staff/patients`);
  const table = page.getByRole("table", { name: "Patient records" });
  const record = (name) => page.getByRole("button", { name: `View record for ${name}`, exact: true });
  const search = page.getByRole("textbox", { name: "Search patients", exact: true });
  const doctorFilter = page.getByRole("combobox", { name: "Doctor", exact: true });
  const chooseDoctor = async (query, id) => {
    if (await doctorFilter.getAttribute("readonly") !== null) await doctorFilter.click();
    else await doctorFilter.fill(query);
    await page.locator(`[role="option"][data-value="${id}"]`).click();
  };
  const archive = page.getByRole("button", { name: "Archive", exact: true });
  const nextPage = page.getByRole("button", { name: "Next page of patient records" });
  const previousPage = page.getByRole("button", { name: "Previous page of patient records" });
  await expect(page.getByRole("heading", { name: "All OPD patients", exact: true })).toBeVisible();
  await expect(table.getByRole("columnheader")).toHaveText(["", "Patient", "Contact", "OPD visits", "Latest visit"]);
  await expect(table.getByRole("row")).toHaveCount(11);
  await expect(record(counter.name)).toBeVisible();
  await expect(table.getByRole("row").filter({ has: record(online.name) })).toContainText("7");
  for (const name of [counter.name, upcoming.name, "Patient Example 05", "Patient Example 06"]) {
    const latestCell = table.getByRole("row").filter({ has: record(name) }).getByRole("cell").last();
    await expect(latestCell.getByText("No visits yet", { exact: true })).toBeVisible();
    await expect(latestCell).not.toContainText(/CONFIRMED|CANCELLED|NO SHOW/u);
  }
  const latestCompletedCell = table.getByRole("row").filter({ has: record(online.name) }).getByRole("cell").last();
  await expect(latestCompletedCell).toContainText("Oct 30, 2026");
  await expect(latestCompletedCell).toContainText("COMPLETED");
  await expect(latestCompletedCell).not.toContainText("Nov 5, 2026");
  await expect(page.getByRole("button", { name: "Search", exact: true })).toHaveCount(0);
  await expect(search.locator("..").locator("svg")).toHaveCount(1);
  await expect(table.getByRole("button", { name: /^(?:Archive|Restore)\b/u })).toHaveCount(0);
  await expect(archive).toBeDisabled();
  await expect(doctorFilter).toHaveValue("All doctors");
  assert.equal(reads.at(-1).doctorId, undefined);

  // Doctor filtering includes an earlier visit and an uncompleted booking, resets paging/selection,
  // and composes with patient search and Archived without losing the all-patient default.
  await nextPage.click(); await expect(record("Patient Example 12")).toBeVisible();
  await page.getByRole("checkbox", { name: "Select Patient Example 12", exact: true }).check();
  await expect(archive).toBeEnabled();
  await chooseDoctor("Paolo", doctors[1].id);
  await expect(record(online.name)).toBeVisible(); await expect(record(upcoming.name)).toBeVisible();
  await expect(record(counter.name)).toHaveCount(0); await expect(table.getByRole("row")).toHaveCount(3);
  await expect(previousPage).toHaveCount(0); await expect(archive).toBeDisabled();
  assert.equal(reads.at(-1).doctorId, doctors[1].id); assert.equal(reads.at(-1).cursor, undefined);
  await search.fill(online.email); await expect(table.getByRole("row")).toHaveCount(2);
  await expect.poll(() => reads.at(-1).search).toBe(online.email);
  assert.equal(reads.at(-1).doctorId, doctors[1].id); assert.equal(reads.at(-1).search, online.email);
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(record(upcoming.name)).toBeVisible();
  await page.getByRole("button", { name: "Archived", exact: true }).click();
  await expect(record("Celia Archive Example")).toHaveCount(0);
  await expect(page.getByText(/^(?:No matching patients|No archived patient records)$/u)).toBeVisible();
  assert.equal(reads.at(-1).view, "ARCHIVED"); assert.equal(reads.at(-1).doctorId, doctors[1].id);
  await chooseDoctor("All doctors", ""); await expect(record("Celia Archive Example")).toBeVisible();
  await expect(table.getByRole("row").filter({ has: record("Celia Archive Example") }).getByRole("cell").last()).toContainText("Oct 30, 2026");
  await page.getByRole("button", { name: "Active", exact: true }).click();
  await expect(record(counter.name)).toBeVisible(); await expect(doctorFilter).toHaveValue("All doctors");

  // Plain counter records retain account pairing. Email invitations already
  // connect the record through password setup, so they must not offer codes.
  await record(counter.name).click();
  await expect(page.getByRole("heading", { name: "Personal details", exact: true })).toBeVisible();
  await expect(page.getByText("No OPD visit recorded yet.", { exact: true })).toBeVisible();
  const connection = page.getByRole("region", { name: `Account connection for ${counter.name}` });
  await expect(connection.getByRole("heading", { name: "Connect an online account" })).toBeVisible();
  const issueCode = connection.getByRole("button", { name: "Issue five-minute code", exact: true });
  await expect(issueCode).toBeDisabled();
  await connection.getByRole("checkbox", { name: /I checked this patient’s physical ID before issuing a code/u }).check();
  await expect(issueCode).toBeEnabled();
  await page.getByRole("button", { name: "Close patient record" }).click();
  await record(invitedCounter.name).click();
  await expect(page.getByRole("heading", { name: "Personal details", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: `Account connection for ${invitedCounter.name}` })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Issue five-minute code", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Connect an online account", exact: true })).toHaveCount(0);
  const resendInvitation = page.getByRole("button", { name: "Resend invitation", exact: true });
  await resendInvitation.click();
  await resendStarted;
  await expect(page.getByRole("button", { name: /Sending invitation/u })).toBeDisabled();
  releaseResend();
  await expect(page.getByRole("alert")).toContainText("Email delivery is temporarily unavailable. Please try again.");
  await expect(resendInvitation).toBeEnabled();
  await resendInvitation.click();
  await expect(page.getByRole("status")).toContainText("Invitation sent. Ask the patient to check their email.");
  await expect(page.getByRole("button", { name: "Issue five-minute code", exact: true })).toHaveCount(0);
  assert.deepEqual(invitationWrites, Array(2).fill(`/api/staff/patients/${invitedCounter.id}/invitation/resend`));
  await page.getByRole("button", { name: "Close patient record" }).click();
  invitedCounter.canResendInvitation = false;
  invitedCounter.canRestoreInvitationEmail = true;
  const beforeInvitationRefresh = reads.length;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect.poll(() => reads.length).toBeGreaterThan(beforeInvitationRefresh);
  await record(invitedCounter.name).click();
  const patientEmail = page.getByRole("textbox", { name: "Patient email", exact: true });
  await expect(patientEmail).toBeVisible();
  await expect(resendInvitation).toBeDisabled();
  await patientEmail.fill("invalid");
  await page.getByRole("checkbox", { name: "I checked the patient’s ID and confirmed this email with them.", exact: true }).check();
  await expect(resendInvitation).toBeDisabled();
  await patientEmail.fill("dalia@example.test");
  await expect(resendInvitation).toBeEnabled();
  await resendInvitation.click();
  await expect(page.getByRole("alert")).toContainText("The invitation could not be sent. Please try again later.");
  await expect(patientEmail).toHaveCount(0);
  await resendInvitation.click();
  await expect(page.getByRole("status")).toContainText("Invitation sent. Ask the patient to check their email.");
  assert.deepEqual(invitationBodies, [{}, {}, {
    email: "dalia@example.test", physicalIdChecked: true, emailConfirmed: true,
  }, {}]);
  await expect(page.getByRole("button", { name: "Issue five-minute code", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Close patient record" }).click();
  invitedCounter.canRestoreInvitationEmail = false;
  const beforeTerminalRefresh = reads.length;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect.poll(() => reads.length).toBeGreaterThan(beforeTerminalRefresh);
  await record(invitedCounter.name).click();
  await expect(page.getByText("This invitation is no longer available. The patient may already have an online account.", { exact: true })).toBeVisible();
  await expect(resendInvitation).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Issue five-minute code", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Close patient record" }).click();
  await record(online.name).focus(); await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Completed consultation history", exact: true })).toBeVisible();
  await expect(page.getByText("Dr. Mira Example | Internal medicine", { exact: true }).last()).toBeVisible();
  await expect(page.getByText("Dr. Paolo Sample | Pediatrics", { exact: true }).last()).toBeVisible();
  await expect(page.getByText("Recorded finding B", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Connect an online account", exact: true })).toHaveCount(0);
  const attendanceRegion = page.getByRole("region", { name: "Booking attendance" });
  await expect(attendanceRegion.getByRole("alert")).toHaveText("Attendance review is temporarily unavailable.");
  await attendanceRegion.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(attendanceRegion).toContainText("November 20, 2026");
  await expect(attendanceRegion).toContainText(/4:00 PM Manila time/iu);
  await expect(attendanceRegion.getByText(/Counted toward restriction/u)).toHaveCount(3);
  await expect(attendanceRegion).toContainText("By schedule");
  await page.setViewportSize({ width: 320, height: 844 });
  await attendanceRegion.scrollIntoViewIfNeeded();
  assert.equal(await page.evaluate(() => window.document.documentElement.scrollWidth <= window.innerWidth), true, "Attendance review must fit the 320px patient record.");
  await page.screenshot({ path: path.join(temporaryDirectory, "staff-attendance-mobile.png"), fullPage: false });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await attendanceRegion.getByRole("button", { name: "Correct no-show for November 3, 2026 at 9:00 AM" }).click();
  const correction = page.getByRole("dialog", { name: "Correct no-show", exact: true });
  const correct = correction.getByRole("button", { name: "Correct no-show", exact: true });
  await expect(correct).toBeDisabled();
  await correction.getByRole("textbox", { name: "Reason", exact: true }).fill("The patient checked in at the counter.");
  await correct.click();
  await expect(correction.getByRole("alert")).toHaveText("Attendance update failed. Please try again.");
  await expect(correction.getByRole("textbox", { name: "Reason", exact: true })).toHaveValue("The patient checked in at the counter.");
  await correct.click();
  await expect(correction).toHaveCount(0);
  await expect(attendanceRegion.getByRole("status")).toHaveText("Online booking restriction lifted.");
  const correctionRequest = { path: `/api/staff/patients/${online.id}/attendance/visits/missed-first/correct`, body: { reason: "The patient checked in at the counter." } };
  assert.deepEqual(attendanceWrites, [correctionRequest, correctionRequest]);
  await page.getByRole("button", { name: "Close patient record" }).click();
  attendance = { restriction, strikes: attendanceStrikes };
  await record(online.name).click();
  await attendanceRegion.getByRole("button", { name: "Lift restriction", exact: true }).click();
  const lift = page.getByRole("dialog", { name: "Lift restriction", exact: true });
  await lift.getByRole("textbox", { name: "Reason", exact: true }).fill("Staff approved an early return to online booking.");
  await lift.getByRole("button", { name: "Lift restriction", exact: true }).click();
  await expect(lift).toHaveCount(0);
  await expect(attendanceRegion.getByRole("status")).toHaveText("Online booking restriction lifted.");
  assert.deepEqual(attendanceWrites.at(-1), { path: `/api/staff/patients/${online.id}/attendance/restrictions/${restriction.id}/lift`, body: { reason: "Staff approved an early return to online booking." } });
  await page.getByRole("button", { name: "Close patient record" }).click();
  assert.deepEqual(claimReads, [`/api/staff/patients/${counter.id}/pending-record-claims`]);

  const beforeRefresh = reads.length;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect.poll(() => reads.length).toBeGreaterThan(beforeRefresh);
  await nextPage.click(); await expect(page.getByText("Page 2", { exact: true })).toBeVisible();
  await expect(record("Patient Example 12")).toBeVisible();
  await search.fill(online.email); await expect(record(online.name)).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(2);
  assert.equal(reads.at(-1).cursor, undefined, "Live search resets cursor pagination.");
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(record(counter.name)).toBeVisible(); await expect(previousPage).toBeDisabled();
  await page.getByRole("checkbox", { name: "Select all patients on this page", exact: true }).check();
  await expect(archive).toBeEnabled();
  await page.getByRole("checkbox", { name: "Select all patients on this page", exact: true }).uncheck();
  await page.getByRole("checkbox", { name: `Select ${counter.name}`, exact: true }).check();
  await archive.click();
  const archiveDialog = page.getByRole("dialog", { name: new RegExp(`archive ${counter.name}`, "iu") });
  await expect(archiveDialog).toBeVisible(); assert.equal(writes.length, 0);
  await archiveDialog.getByRole("button", { name: "Archive patient", exact: true }).click();
  await expect(archiveDialog).toHaveCount(0); await expect(record(counter.name)).toHaveCount(0);
  await page.getByRole("button", { name: "Archived", exact: true }).click();
  await expect(record(counter.name)).toBeVisible();
  await record(counter.name).click();
  await expect(page.getByRole("heading", { name: "Connect an online account", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Close patient record" }).click();
  await page.getByRole("checkbox", { name: `Select ${counter.name}`, exact: true }).check();
  await page.getByRole("button", { name: "Restore selected", exact: true }).click();
  const restoreDialog = page.getByRole("alertdialog", { name: new RegExp(`restore ${counter.name}`, "iu") });
  await restoreDialog.getByRole("button", { name: "Restore patient", exact: true }).click();
  await expect(restoreDialog).toHaveCount(0); await expect(record(counter.name)).toHaveCount(0);
  await page.getByRole("button", { name: "Active", exact: true }).click();
  await expect(record(counter.name)).toBeVisible();
  assert.deepEqual(writes, [{ id: counter.id, action: "archive" }, { id: counter.id, action: "restore" }]);

  await page.screenshot({ path: path.join(temporaryDirectory, "staff-patients-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 320, height: 844 });
  await expect(record(counter.name)).toBeVisible(); await expect(search).toBeVisible();
  const mobileSearchBounds = await search.boundingBox();
  assert.ok(mobileSearchBounds && mobileSearchBounds.width >= 200, "320px live search must retain usable typing space.");
  const mobileDoctorBounds = await doctorFilter.boundingBox();
  assert.ok(mobileDoctorBounds && mobileDoctorBounds.width >= 200, "320px Doctor filter must retain usable typing space.");
  assert.equal(await page.evaluate(() => window.document.documentElement.scrollWidth <= window.innerWidth), true, "320px directory must not overflow.");
  await page.getByRole("checkbox", { name: `Select ${counter.name}`, exact: true }).check();
  await expect(archive).toBeEnabled(); await expect(archive).toBeVisible();
  await page.screenshot({ path: path.join(temporaryDirectory, "staff-patients-mobile.png"), fullPage: true });
  await page.screenshot({ path: path.join(temporaryDirectory, "staff-patients-mobile-top.png"), fullPage: false });
  await page.getByRole("button", { name: "Record Links", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Record Links", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Possible duplicates", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: counter.name, exact: true }).click();
  const duplicateDialog = page.getByRole("dialog", { name: "Possible duplicate record", exact: true });
  await expect(duplicateDialog.getByText(counter.name, { exact: true })).toBeVisible();
  await expect(duplicateDialog.getByText(online.name, { exact: true })).toBeVisible();
  await expect(duplicateDialog.getByRole("button", { name: /Merge|Connect account/u })).toHaveCount(0);
  await duplicateDialog.getByRole("button", { name: "Close", exact: true }).click();
  assert.equal(await page.evaluate(() => window.document.documentElement.scrollWidth <= window.innerWidth), true, "Record Links must also fit 320px.");
  await page.getByRole("button", { name: "Patient directory", exact: true }).click();
  await expect(record(counter.name)).toBeVisible(); await expect(archive).toBeDisabled();
  assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
  process.stdout.write(`Staff patients passed: all records, Doctor filter, live search, paging, account connection eligibility, all-doctor history, archive/restore, Record Links and 320px layout. Screenshots: ${temporaryDirectory}\n`);
} finally {
  await browser?.close();
  await server.close();
}
