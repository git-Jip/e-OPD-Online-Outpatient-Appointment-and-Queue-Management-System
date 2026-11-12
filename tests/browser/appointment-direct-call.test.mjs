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
  import {MemoryRouter} from 'react-router-dom';
  import {DoctorAppointmentsPage} from '/src/pages/doctor/DoctorAppointmentsPage.jsx';
  import {SecretaryAppointmentsPage} from '/src/pages/doctor-secretary/SecretaryAppointmentsPage.jsx';
  import {StaffAppointmentsPage} from '/src/pages/opd-staff/StaffAppointmentsPage.jsx';
  import {api} from '/src/services/api.js'; import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<MemoryRouter><main className="mx-auto max-w-7xl p-4 sm:p-6">{
    location.pathname.startsWith('/secretary') ? <SecretaryAppointmentsPage/> :
    location.pathname.startsWith('/staff') ? <StaffAppointmentsPage/> : <DoctorAppointmentsPage/>
  }</main></MemoryRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/appointment-call-browser"),
  plugins: [{ name: "appointment-call-fixture", enforce: "pre",
    resolveId(id) { if (id === "/fixture.jsx") return "/__appointment-call.jsx"; },
    load(id) {
      if (id === "/__appointment-call.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect} from 'react'; export function useRealtimeRefresh(callback){
          useEffect(()=>{window.addEventListener('clinic:refresh',callback);return()=>window.removeEventListener('clinic:refresh',callback)},[callback]);
        }`;
    },
    configureServer(instance) { instance.middlewares.use(async (req, res, next) => {
      if (!["/secretary/appointments", "/doctor/appointments", "/staff/appointments"].includes(req.url)) return next();
      res.setHeader("Content-Type", "text/html");
      res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/fixture.jsx"></script></body></html>'));
    }); },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Manila" });
  await page.clock.install({ time: new Date("2026-10-29T09:00:00+08:00") });
  const today = "2026-10-29";
  const doctor = { id: "doctor", name: "Dr. Reyes", specialization: "General Medicine", roomNumber: "104" };
  const visit = (id, startTime, status = "CONFIRMED", queueStatus = null, bookingPath = "APPOINTMENT", date = today) => ({
    id, startTime, endTime: `${startTime.slice(0, 2)}:30`, appointmentDate: date, status, bookingPath,
    source: bookingPath === "APPOINTMENT" ? "WALK_IN" : "ONLINE", reasonForVisit: "Routine visit", diagnosis: "",
    patient: { id: `patient-${id}`, name: `Patient ${id}`, contactNumber: "09171234567", email: null }, doctor,
    queue: queueStatus ? { id: `queue-${id}`, status: queueStatus, queueNumber: 981, lane: bookingPath, boardPosition: 1 } : null,
  });
  const records = [visit("booked", "09:00"), visit("delayed", "08:50"), visit("early", "10:00"), visit("future", "09:00", "CONFIRMED", null, "APPOINTMENT", "2026-10-30")];
  records[0].createdAt = `${today}T00:00:00Z`;
  records[1].endTime = "09:20";
  records[1].createdAt = `${today}T00:30:00Z`;
  records[2].createdAt = `${today}T00:30:00Z`;
  const legacy = visit("legacy", "08:30", "IN_QUEUE", "WAITING");
  const clinic = visit("clinic", "09:00", "IN_QUEUE", "WAITING", "SCHEDULE");
  clinic.queue.queueNumber = 77;
  const writes = [];
  const errors = [];
  const staffQueries = [];
  let failCall = false;
  let failServe = false;
  let holdServe = false;
  let releaseServe;
  let failDiagnosis = false;
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const segments = url.pathname.split("/");
    if (request.method() !== "GET") {
      writes.push({ path: url.pathname, method: request.method(), body: request.postData() ? request.postDataJSON() : null });
      if (url.pathname.endsWith("/call")) {
        if (failCall) return route.fulfill({ status: 409, json: { message: "Finish the current patient before calling another patient." } });
        const row = [...records, legacy].find(row => row.id === segments.at(-2));
        row.status = "IN_QUEUE";
        row.queue = { id: `queue-${row.id}`, status: "CALLED", queueNumber: 981, lane: "APPOINTMENT", boardPosition: 1, calledAt: `${today}T01:00:00Z`, serviceStartedAt: null };
        return route.fulfill({ json: { appointment: row, message: "Patient called." } });
      }
      if (url.pathname.endsWith("/diagnosis")) {
        if (failDiagnosis) return route.fulfill({ status: 409, json: { message: "Patient is no longer being served." } });
        const row = [...records, legacy].find(row => row.id === segments.at(-2));
        const data = request.postDataJSON();
        if (data.diagnosis !== undefined) row.diagnosis = data.diagnosis;
        if (data.finishConsultation) {
          row.status = "COMPLETED";
          row.queue.status = "COMPLETED";
        }
        return route.fulfill({ json: { appointment: row } });
      }
      if (url.pathname.endsWith("/no-show")) {
        const row = records.find(row => row.id === segments.at(-2));
        row.status = "NO_SHOW";
        if (row.queue) row.queue.status = "SKIPPED";
        return route.fulfill({ json: { appointment: row } });
      }
      if (url.pathname.endsWith("/status")) {
        if (failServe) return route.fulfill({ status: 409, json: { message: "The clinic must be open before starting a consultation." } });
        if (holdServe) await new Promise(resolve => { releaseServe = resolve; });
        const row = [...records, legacy].find(row => row.queue?.id === segments.at(-2));
        row.queue.status = request.postDataJSON().status;
        if (row.queue.status === "SERVING") {
          row.queue.serviceStartedAt = `${today}T01:05:00Z`;
          row.status = "IN_CONSULTATION";
        } else if (row.queue.status === "COMPLETED") {
          row.status = "COMPLETED";
        }
        return route.fulfill({ json: { queue: row.queue } });
      }
      return route.fulfill({ status: 405, json: { message: "Unexpected write." } });
    }
    if (url.pathname === "/api/staff/doctors") return route.fulfill({ json: { doctors: [doctor] } });
    if (url.pathname === "/api/staff/appointments") {
      staffQueries.push(Object.fromEntries(url.searchParams));
      const completed = { ...visit("staff-history", "08:00", "COMPLETED", null, "APPOINTMENT", "2026-10-28"), diagnosis: "Recorded consultation diagnosis" };
      const closed = ["COMPLETED", "CANCELLED", "NO_SHOW", "REJECTED", "EXPIRED"];
      let rows = [...records, legacy, clinic, visit("staff-registration", "09:00", "CONFIRMED", null, "SCHEDULE"), completed,
        ...closed.slice(1).map(status => visit(`staff-${status.toLowerCase()}`, "09:00", status, null, "SCHEDULE", "2026-10-28"))];
      if (url.searchParams.get("view") === "ACTIVE") rows = rows.filter(row => !closed.includes(row.status));
      if (url.searchParams.get("view") === "HISTORY") rows = rows.filter(row => closed.includes(row.status));
      for (const key of ["status", "bookingPath", "source", "appointmentDate"]) {
        const value = url.searchParams.get(key === "appointmentDate" ? "date" : key);
        if (value) rows = rows.filter(row => row[key] === value);
      }
      const patient = url.searchParams.get("patient");
      if (patient) rows = rows.filter(row => row.patient.name.toLowerCase().includes(patient.toLowerCase()));
      return route.fulfill({ json: { appointments: rows, nextCursor: null } });
    }
    let appointments = [...records, legacy, clinic];
    if (url.searchParams.get("view") === "TODAY") appointments = appointments.filter(row => row.appointmentDate === today);
    const closed = ["COMPLETED", "CANCELLED", "REJECTED", "NO_SHOW", "EXPIRED"];
    if (url.searchParams.get("view") === "HISTORY" || url.searchParams.get("scope") === "CLOSED") appointments = appointments.filter(row => closed.includes(row.status));
    else if (url.pathname.startsWith("/api/doctor/appointments")) appointments = appointments.filter(row => !closed.includes(row.status));
    return route.fulfill({ json: { appointments, summary: { total: appointments.length }, nextCursor: null } });
  });
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  const open = route => page.goto(base + route);
  const card = name => page.locator("article").filter({ has: page.getByText(`Patient ${name}`, { exact: true }) });
  const output = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-appointment-call-"));
  await open("/secretary/appointments");
  await expect(card("booked").getByRole("button", { name: "Call patient", exact: true })).toBeVisible();
  await expect(card("delayed").getByRole("button", { name: "Call patient", exact: true })).toBeVisible();
  await expect(card("early").getByRole("button", { name: "Call patient", exact: true })).toBeVisible();
  const appointmentCards = page.locator("article");
  await expect(appointmentCards.nth(0)).toContainText("Patient delayed");
  await expect(appointmentCards.nth(1)).toContainText("Patient booked");
  await expect(appointmentCards.nth(2)).toContainText("Patient early");
  await expect(page.getByText(/Call patient from/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Check in|Mark as waiting|Issue queue/ })).toHaveCount(0);
  await expect(page.getByText(/Queue #|Queue number|981|IN QUEUE|CHECKED IN/)).toHaveCount(0);
  await expect(page.getByText("Patient clinic", { exact: true })).toHaveCount(0);
  failCall = true;
  await card("early").getByRole("button", { name: "Call patient", exact: true }).click();
  await expect(page.getByText("Finish the current patient before calling another patient.", { exact: true })).toBeVisible();
  await expect(card("early").getByRole("button", { name: "Call patient", exact: true })).toBeVisible();
  assert.equal(writes.at(-1).path, "/api/doctor/appointments/early/call");
  failCall = false;
  await card("booked").getByRole("button", { name: "Call patient", exact: true }).click();
  const board = page.locator("section").filter({ has: page.getByRole("heading", { name: "Patients ready for consultation", exact: true }) }).last();
  const bookedRow = board.locator(".grid").filter({ has: page.getByRole("heading", { name: "Patient booked", exact: true }) }).first();
  await expect(bookedRow.getByText("Called", { exact: true })).toBeVisible();
  await expect(bookedRow.getByRole("button", { name: "Serve now", exact: true })).toBeVisible();
  await expect(bookedRow.getByRole("button", { name: "Call patient", exact: true })).toHaveCount(0);
  await expect(bookedRow).toContainText("Booked time: 09:00–09:30");
  await expect(page.getByText("Patient called.", { exact: true })).toBeVisible();
  assert.ok(writes.every(write => write.path.endsWith("/call")), "A booked visit must call directly, without a separate admission request.");
  assert.equal(records[0].status, "IN_QUEUE");
  assert.equal(records[0].queue.serviceStartedAt, null, "Calling must not start the consultation.");
  await expect(page.getByRole("button", { name: "Complete", exact: true })).toHaveCount(0);
  await expect(page.getByText(/Queue #|Queue number|981/)).toHaveCount(0);
  await page.screenshot({ path: path.join(output, "secretary-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(output, "secretary-mobile.png"), fullPage: true });
  await page.getByRole("button", { name: "Other date", exact: true }).click();
  await expect(card("future")).toBeVisible();
  await expect(card("future").getByRole("button", { name: "Call patient", exact: true })).toHaveCount(0);
  await expect(card("future")).toContainText("Call patient on the appointment date");
  await expect(page.getByText(/Queue #|Queue number|981/)).toHaveCount(0);
  await open("/doctor/appointments");
  await expect(page.locator("article").first()).toContainText("Patient early");
  await expect(card("booked").getByText("Called", { exact: true })).toBeVisible();
  await expect(card("booked").getByRole("button", { name: /diagnosis/i })).toHaveCount(0);
  await expect(card("booked").getByRole("button", { name: "No show", exact: true })).toBeVisible();
  await expect(card("early").getByRole("button", { name: "No show", exact: true })).toHaveCount(0);
  await expect(card("booked")).toContainText("after the secretary starts the consultation");
  await expect(page.getByRole("button", { name: /^(Call patient|Serve now)$/ })).toHaveCount(0);
  await open("/secretary/appointments");
  await page.setViewportSize({ width: 1440, height: 1000 });
  failServe = true;
  await bookedRow.getByRole("button", { name: "Serve now", exact: true }).click();
  await expect(page.getByText("The clinic must be open before starting a consultation.", { exact: true })).toBeVisible();
  await expect(bookedRow.getByText("Called", { exact: true })).toBeVisible();
  assert.equal(records[0].queue.status, "CALLED");
  assert.equal(records[0].queue.serviceStartedAt, null);
  failServe = false;
  holdServe = true;
  await bookedRow.getByRole("button", { name: "Serve now", exact: true }).click();
  await expect(bookedRow.getByRole("button", { name: "Starting...", exact: true })).toBeDisabled();
  await expect(bookedRow.getByRole("button", { name: "Skip", exact: true })).toBeDisabled();
  releaseServe();
  holdServe = false;
  await expect(bookedRow.getByText("In consultation", { exact: true })).toBeVisible();
  await expect(bookedRow.getByRole("button", { name: "Finish", exact: true })).toBeVisible();
  await expect(bookedRow.getByRole("button", { name: "Record diagnosis", exact: true })).toHaveCount(0);
  await expect(bookedRow.getByRole("button", { name: /^(Call patient|Serve now|Complete)$/ })).toHaveCount(0);
  assert.deepEqual(writes.at(-1), { path: "/api/doctor/queues/queue-booked/status", method: "PATCH", body: { status: "SERVING" } });
  await expect(page.getByText(/Queue #|Queue number|981/)).toHaveCount(0);
  await page.screenshot({ path: path.join(output, "secretary-serving.png"), fullPage: true });
  await open("/doctor/appointments");
  await expect(card("booked").getByText("In consultation", { exact: true })).toBeVisible();
  await expect(card("booked").getByRole("button", { name: "Record diagnosis", exact: true })).toBeVisible();
  await expect(card("legacy").getByRole("button", { name: /diagnosis/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Call patient", exact: true })).toHaveCount(0);
  await expect(page.getByText(/Queue #|Queue number|981/)).toHaveCount(0);
  await open("/staff/appointments");
  const writesBeforeStaffViewing = writes.length;
  const staffRow = name => page.locator("tbody tr").filter({ has: page.getByRole("button", { name: `View visit for Patient ${name}`, exact: true }) });
  await expect(page.getByRole("heading", { name: "Visits & Queue", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Booked appointments", exact: true })).toBeVisible();
  await expect(staffRow("booked")).toContainText("In consultation");
  await expect(staffRow("legacy")).toContainText("Booked");
  await expect(page.getByText("Patient clinic", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Patient staff-registration", { exact: true })).toHaveCount(0);
  assert.equal(staffQueries.at(-1).view, "ACTIVE");
  assert.equal(staffQueries.at(-1).bookingPath, "APPOINTMENT");
  await expect(page.getByText(/981/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Cancel|Register patient|Mark as waiting|Check in|Call patient|Serve now/ })).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Search patients", exact: true }).fill("Patient delayed");
  await page.clock.runFor(300);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(staffRow("delayed")).toBeVisible();
  await expect.poll(() => staffQueries.at(-1)?.patient).toBe("Patient delayed");
  await page.getByRole("searchbox", { name: "Search patients", exact: true }).fill("");
  await page.clock.runFor(300);
  await page.getByLabel("Visit date", { exact: true }).fill("2026-10-30");
  await expect(staffRow("future")).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(staffRow("staff-history")).toBeVisible();
  for (const status of ["cancelled", "no_show", "rejected", "expired"]) await expect(staffRow(`staff-${status}`)).toBeVisible();
  assert.equal(staffQueries.at(-1).view, "HISTORY");
  assert.equal(staffQueries.at(-1).status, undefined);
  assert.equal(staffQueries.at(-1).bookingPath, undefined);
  assert.equal(staffQueries.at(-1).date, undefined);
  await staffRow("staff-history").getByRole("button").click();
  const visitDetails = page.getByRole("dialog", { name: "Visit details", exact: true });
  await expect(visitDetails.getByText("Recorded consultation diagnosis", { exact: true })).toBeVisible();
  await expect(visitDetails.getByRole("button")).toHaveCount(1);
  await visitDetails.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Appointments", exact: true }).click();
  await expect(staffRow("booked")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new window.Event("clinic:refresh")));
  await expect(staffRow("booked")).toContainText("In consultation");
  await expect(page.getByRole("button", { name: /Cancel|Register patient|Mark as waiting|Check in|Call patient|Serve now/ })).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 800 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(output, "staff-appointments-read-only-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  assert.equal(writes.length, writesBeforeStaffViewing, "Staff viewing and filtering must not issue writes");
  await open("/doctor/appointments");
  await expect(card("booked").getByRole("button", { name: "Finish", exact: true })).toBeDisabled();
  await expect(card("booked").getByRole("button", { name: "No show", exact: true })).toHaveCount(0);
  await card("booked").getByRole("button", { name: "Record diagnosis", exact: true }).click();
  const diagnosis = card("booked").getByRole("textbox", { name: "Diagnosis", exact: true });
  await diagnosis.fill("Initial diagnosis");
  failDiagnosis = true;
  await card("booked").getByRole("button", { name: "Save diagnosis", exact: true }).click();
  await expect(page.getByText("Patient is no longer being served.", { exact: true })).toBeVisible();
  await expect(diagnosis).toHaveValue("Initial diagnosis");
  assert.equal(records[0].status, "IN_CONSULTATION");
  failDiagnosis = false;
  const saveDiagnosis = card("booked").getByRole("button", { name: "Save diagnosis", exact: true });
  await saveDiagnosis.click();
  const editDiagnosis = card("booked").getByRole("button", { name: "Edit diagnosis", exact: true });
  await expect(editDiagnosis).toBeVisible();
  assert.deepEqual(writes.at(-1), { path: "/api/doctor/appointments/booked/diagnosis", method: "PATCH", body: { diagnosis: "Initial diagnosis" } });
  assert.equal(records[0].status, "IN_CONSULTATION");
  await editDiagnosis.click();
  await expect(diagnosis).toHaveValue("Initial diagnosis");
  await diagnosis.fill("Updated diagnosis");
  await saveDiagnosis.click();
  await expect(card("booked")).toContainText("Updated diagnosis");
  await card("booked").getByRole("button", { name: "Finish", exact: true }).click();
  await expect(card("booked")).toHaveCount(0);
  assert.deepEqual(writes.at(-1), { path: "/api/doctor/appointments/booked/diagnosis", method: "PATCH", body: { finishConsultation: true } });
  assert.equal(records[0].status, "COMPLETED");
  assert.equal(records[0].queue.status, "COMPLETED");

  const noShow = card("delayed").getByRole("button", { name: "No show", exact: true });
  const noShowDialog = page.getByRole("alertdialog", { name: "Mark patient as no-show?" });
  await noShow.click();
  await noShowDialog.getByRole("button", { name: "Keep appointment", exact: true }).click();
  assert.equal(records[1].status, "CONFIRMED");
  await noShow.click();
  await noShowDialog.getByRole("button", { name: "Mark no show", exact: true }).click();
  await expect(card("delayed")).toHaveCount(0);
  assert.equal(records[1].status, "NO_SHOW");
  assert.deepEqual(writes.at(-1), { path: "/api/doctor/appointments/delayed/no-show", method: "PATCH", body: null });

  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.getByText("Patient booked", { exact: true })).toBeVisible();
  await expect(page.getByText("Updated diagnosis", { exact: true })).toBeVisible();
  const missedVisit = page.getByText("Patient delayed", { exact: true }).locator("..");
  await expect(missedVisit.getByText("NO SHOW", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /diagnosis/i })).toHaveCount(0);
  const historyFilter = page.getByRole("combobox", { name: "Status", exact: true });
  await expect(historyFilter).toHaveValue("All status");
  await historyFilter.click();
  const historyOptions = page.getByRole("listbox").getByRole("option");
  await expect(historyOptions).toHaveText(["All status", "COMPLETED", "CANCELLED", "NO SHOW"]);
  // A previously called visit resumes with Serve now, without calling twice.
  legacy.queue.status = "CALLED";
  await open("/secretary/appointments");
  const legacyRow = page.locator(".grid").filter({ has: page.getByRole("heading", { name: "Patient legacy", exact: true }) }).last();
  await expect(legacyRow.getByRole("button", { name: "Call patient", exact: true })).toHaveCount(0);
  await legacyRow.getByRole("button", { name: "Serve now", exact: true }).click();
  await expect(legacyRow.getByText("In consultation", { exact: true })).toBeVisible();
  assert.deepEqual(writes.at(-1), { path: "/api/doctor/queues/queue-legacy/status", method: "PATCH", body: { status: "SERVING" } });
  await legacyRow.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(legacyRow).toHaveCount(0);
  assert.deepEqual(writes.at(-1), { path: "/api/doctor/queues/queue-legacy/status", method: "PATCH", body: { status: "COMPLETED" } });
  assert.deepEqual(errors, []);
  console.log(`PASS: secretary calls then starts consultation, legacy called visits resume, doctor finishes with diagnosis, failed starts and diagnosis saves remain retryable, history and SCHEDULE numbering remain correct. Screenshots: ${output}`);
} finally {
  await browser?.close();
  await server.close();
}
