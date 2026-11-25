// Run from the repository root: node tests/browser/staff-visit-monitor.test.mjs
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
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-staff-visits-"));
const entry = `
  import React from 'react';import {createRoot} from 'react-dom/client';
  import {MemoryRouter} from 'react-router-dom';
  import {StaffAppointmentsPage} from '/src/pages/opd-staff/StaffAppointmentsPage.jsx';
  import {api} from '/src/services/api.js';import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(
    <MemoryRouter><main className="mx-auto min-w-0 max-w-7xl p-4 sm:p-6"><StaffAppointmentsPage/></main></MemoryRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{
    name: "isolated-staff-visit-monitor", enforce: "pre",
    resolveId(id) { if (id === "/staff-visit-monitor-fixture.jsx") return "/__staff-visit-monitor-fixture.jsx"; },
    load(id) {
      if (id === "/__staff-visit-monitor-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect,useRef} from 'react';
        export function useRealtimeRefresh(callback){const current=useRef(callback);current.current=callback;
          useEffect(()=>{const refresh=()=>current.current();window.addEventListener('visit-monitor-fixture-refresh',refresh);
            return()=>window.removeEventListener('visit-monitor-fixture-refresh',refresh);},[]);}`;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/staff/appointments") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/staff-visit-monitor-fixture.jsx"></script></body></html>'));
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
  const errors = [], unexpected = [], reads = [], queueReads = [], writes = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const addDays = (date, count) => new Date(Date.parse(`${date}T00:00:00Z`) + count * 86400000).toISOString().slice(0, 10);
  const futureDate = addDays(today, 5);
  const pastDate = addDays(today, -3);
  const doctors = [
    { id: "10000000-0000-4000-8000-000000000001", name: "Dr. Mira Example", specialization: "Internal medicine", roomNumber: "101" },
    { id: "10000000-0000-4000-8000-000000000002", name: "Dr. Paolo Sample", specialization: "Pediatrics", roomNumber: "102" },
    { id: "10000000-0000-4000-8000-000000000003", name: "Dr. Celia Example", specialization: "Internal medicine", roomNumber: "103" },
  ];
  const appointment = (index, changes = {}) => ({
    id: `visit-${index}`, appointmentDate: today, startTime: "09:00", endTime: "09:30",
    status: "CONFIRMED", bookingPath: "APPOINTMENT", source: "ONLINE",
    reasonForVisit: `Booked concern ${index}`, diagnosis: null, cancellationReason: null,
    patient: { id: `patient-${index}`, name: `Booked Patient ${String(index).padStart(2, "0")}`, contactNumber: `0917123${String(index).padStart(4, "0")}` },
    doctor: doctors[index % 2], queue: null, ...changes,
  });
  const activeAppointments = Array.from({ length: 12 }, (_, index) => appointment(index + 1, {
    status: ["PENDING", "CONFIRMED", "IN_CONSULTATION"][index % 3],
    // Existing queue metadata must never become a booked appointment's displayed queue number.
    queue: { id: `booked-queue-${index}`, queueNumber: 900 + index, status: index % 3 === 2 ? "SERVING" : "WAITING" },
  }));
  activeAppointments.push(appointment(50, { bookingPath: "SCHEDULE", patient: { id: "schedule-only", name: "Schedule Only Patient", contactNumber: "09170000050" } }));
  activeAppointments[0].priority = { category: "SENIOR_CITIZEN", status: "APPROVED" };
  activeAppointments.push(appointment(60, { appointmentDate: futureDate }));
  activeAppointments.push(...Array.from({ length: 10 }, (_, index) => appointment(index + 61, { appointmentDate: addDays(today, 10) })));
  const closedStatuses = ["COMPLETED", "CANCELLED", "REJECTED", "NO_SHOW", "EXPIRED"];
  const historyAppointments = Array.from({ length: 12 }, (_, index) => appointment(index + 101, {
    status: closedStatuses[index % closedStatuses.length], bookingPath: index % 2 ? "SCHEDULE" : "APPOINTMENT",
    patient: { id: `history-${index}`, name: `History Patient ${String(index + 1).padStart(2, "0")}`, contactNumber: `0917999${String(index).padStart(4, "0")}` },
    reasonForVisit: `Historical concern ${index}`, diagnosis: index % 5 === 0 ? `Recorded diagnosis ${index}` : null,
    cancellationReason: index % 5 === 1 ? "Patient requested cancellation" : null,
  }));
  historyAppointments.push(appointment(130, { appointmentDate: pastDate, status: "COMPLETED", bookingPath: "SCHEDULE" }));
  const queueEntry = (index, name, queueNumber, status, changes = {}) => ({
    id: `entry-${index}`, queueNumber, status, boardPosition: index,
    patient: { id: `queue-patient-${index}`, name, contactNumber: `0917111${String(index).padStart(4, "0")}` },
    priority: null, appointment: appointment(index + 200, { bookingPath: "SCHEDULE", reasonForVisit: `Queue concern ${index}`, source: "WALK_IN" }), ...changes,
  });
  const sessions = [
    { id: "session-mira", queueDate: today, status: "OPEN", doctor: doctors[0], entries: [
      queueEntry(1, "Serving Patient", 90, "SERVING"),
      queueEntry(2, "First Waiting Patient", 41, "WAITING"),
      queueEntry(3, "Second Waiting Patient", 7, "WAITING"),
      queueEntry(4, "Approved Priority Patient", 26, "WAITING", { priority: { category: "SENIOR_CITIZEN", status: "APPROVED" } }),
      queueEntry(5, "Skipped Patient", 11, "SKIPPED", { priority: { category: "PERSON_WITH_DISABILITY", status: "PENDING" } }),
      queueEntry(6, "Finished Queue Patient", 3, "COMPLETED"),
      queueEntry(7, "Cancelled Queue Patient", 4, "CANCELLED"),
      queueEntry(8, "Booked Queue Intruder", 999, "WAITING", { appointment: appointment(999) }),
    ] },
    { id: "session-paolo", queueDate: today, status: "PAUSED", doctor: doctors[1], entries: [
      queueEntry(9, "Called Patient", 8, "CALLED"), queueEntry(10, "Paolo Waiting Patient", 1, "WAITING"),
    ] },
  ];

  let holdNextRead = false, releaseRead, notifyHeld, failVisitDates = false;
  let heldStarted, readHold;
  const prepareHeldRead = () => {
    heldStarted = new Promise((resolve) => { notifyHeld = resolve; });
    readHold = new Promise((resolve) => { releaseRead = resolve; });
    holdNextRead = true;
  };
  const routeApi = async (route) => {
    const request = route.request(), url = new URL(request.url()), method = request.method();
    const reply = (body) => route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    if (method !== "GET") {
      writes.push(`${method} ${url.pathname}`);
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "The monitor must be read-only" }) });
    }
    if (url.pathname === "/api/staff/doctors") return reply({ doctors });
    if (url.pathname === "/api/staff/visit-monitor/dates") {
      if (failVisitDates) return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Visit date lookup unavailable" }) });
      const query = Object.fromEntries(url.searchParams);
      assert.equal(query.date, undefined); assert.equal(query.cursor, undefined);
      if (query.view === "QUEUE") return reply({ dates: [...new Set(sessions.filter(session =>
        (!query.doctorId || session.doctor.id === query.doctorId) &&
        (!query.specialization || session.doctor.specialization === query.specialization) &&
        [...session.entries, ...(session.currentPatient ? [session.currentPatient] : [])].some(entry =>
          (entry.appointment.bookingPath === "SCHEDULE" && ["WAITING", "CALLED", "SERVING", "SKIPPED"].includes(entry.status) || ["CALLED", "SERVING"].includes(entry.status)) &&
          `${entry.patient.name} ${entry.patient.contactNumber}`.toLowerCase().includes((query.patient ?? "").toLowerCase())))
        .map(session => session.queueDate))] });
      const source = query.view === "HISTORY" ? historyAppointments : activeAppointments;
      return reply({ dates: [...new Set(source.filter(visit =>
        (query.view !== "APPOINTMENTS" || visit.bookingPath === "APPOINTMENT") &&
        (!query.bookingPath || visit.bookingPath === query.bookingPath) &&
        (!query.doctorId || visit.doctor.id === query.doctorId) &&
        (!query.specialization || visit.doctor.specialization === query.specialization) &&
        (!query.status || visit.status === query.status) && (!query.source || visit.source === query.source) &&
        `${visit.patient.name} ${visit.patient.contactNumber}`.toLowerCase().includes((query.patient ?? "").toLowerCase()))
        .map(visit => visit.appointmentDate))] });
    }
    if (url.pathname === "/api/staff/appointments") {
      const query = Object.fromEntries(url.searchParams); reads.push(query);
      assert.equal(query.limit, "10", "Staff appointments must request ten records per page.");
      if (holdNextRead) { holdNextRead = false; notifyHeld(); await readHold; }
      const source = query.view === "HISTORY" ? historyAppointments : activeAppointments;
      const filtered = source.filter((visit) =>
        (!query.bookingPath || visit.bookingPath === query.bookingPath) &&
        (!query.status || visit.status === query.status) &&
        (!query.doctorId || visit.doctor.id === query.doctorId) &&
        (!query.specialization || visit.doctor.specialization === query.specialization) &&
        (!query.source || visit.source === query.source) &&
        (!query.date || visit.appointmentDate === query.date) &&
        `${visit.patient.name} ${visit.patient.contactNumber}`.toLowerCase().includes((query.patient ?? "").toLowerCase()),
      );
      const offset = Number((query.cursor ?? "offset-0").split("-").at(-1));
      return reply({ appointments: filtered.slice(offset, offset + 10), nextCursor: filtered.length > offset + 10 ? `offset-${offset + 10}` : null });
    }
    if (url.pathname === "/api/staff/visit-monitor/queues") {
      const query = Object.fromEntries(url.searchParams); queueReads.push(query);
      if (holdNextRead) { holdNextRead = false; notifyHeld(); await readHold; }
      assert.equal(query.patient, undefined, "Queue ordering must be computed before patient search.");
      return reply({ sessions: sessions.filter((session) =>
        (!query.doctorId || session.doctor.id === query.doctorId) &&
        (!query.specialization || session.doctor.specialization === query.specialization) &&
        (!query.date || session.queueDate === query.date),
      ) });
    }
    unexpected.push(`${method} ${url.pathname}`);
    return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Unexpected fixture request" }) });
  };
  await page.route("**/api/**", routeApi);

  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(`${origin}/staff/appointments`);
  const table = () => page.getByRole("table");
  const row = (name) => table().getByRole("row").filter({ hasText: name });
  const search = page.getByRole("searchbox", { name: "Search patients", exact: true });
  const doctorFilter = page.getByRole("combobox", { name: "Doctor", exact: true });
  const visitDate = page.getByRole("button", { name: "Visit date", exact: true });
  const choose = async (control, text, value) => {
    if (await control.evaluate((element) => element.tagName === "SELECT")) await control.selectOption(value);
    else {
      if (await control.getAttribute("readonly") !== null) await control.click();
      else await control.fill(text);
      await page.locator(`[role="option"][data-value="${value}"]`).click();
    }
  };
  const chooseDoctor = (text, value) => choose(doctorFilter, text, value);
  const closeDialog = async () => page.getByRole("dialog").getByRole("button", { name: /^Close/iu }).click();
  const selectVisitDate = async (date, target = page) => {
    await target.getByRole("button", { name: "Visit date", exact: true }).click();
    const calendar = target.getByRole("dialog", { name: "Choose visit date", exact: true });
    for (let count = 0; count < 24; count++) {
      const month = (await calendar.locator("[data-date]").first().getAttribute("data-date")).slice(0, 7);
      if (month === date.slice(0, 7)) break;
      await calendar.getByRole("button", { name: month < date.slice(0, 7) ? "Next month" : "Previous month", exact: true }).click();
    }
    await expect(calendar.locator(`[data-date="${date}"]`)).toBeEnabled();
    await calendar.locator(`[data-date="${date}"]`).click();
    await expect(calendar).toHaveCount(0);
  };

  await expect(page.getByRole("heading", { name: "Visits & Queue", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Appointments", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Clinic queue", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "History", exact: true })).toBeVisible();
  await expect(page.getByText("Live updates", { exact: true })).toHaveCount(0);
  await expect(search).toHaveAttribute("placeholder", "Search name");
  await expect(row("Booked Patient 01")).toBeVisible();
  assert.equal(reads.at(-1).view, "ACTIVE"); assert.equal(reads.at(-1).bookingPath, "APPOINTMENT");
  assert.equal(reads.at(-1).date, undefined, "Appointments must open across all dates.");
  await expect(visitDate).toHaveAttribute("data-value", "");
  await expect(table().getByRole("row")).toHaveCount(11);
  await expect(table()).not.toContainText(/Schedule Only Patient|Queue 90[0-9]|900|901|902/u);
  await expect(table().getByRole("columnheader", { name: /queue/iu })).toHaveCount(0);
  await page.screenshot({ path: path.join(temporaryDirectory, "staff-visits-appointments-desktop.png"), fullPage: true });
  await row("Booked Patient 01").getByRole("button").first().focus(); await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("Booked concern 1");
  await expect(page.getByRole("dialog")).toContainText("SENIOR CITIZEN · APPROVED");
  await expect(page.getByRole("dialog").locator("input,textarea,select")).toHaveCount(0);
  await expect(page.getByRole("dialog").getByRole("button", { name: /Approve|Reject|Cancel|Save|Call|Serve|Diagnosis/iu })).toHaveCount(0);

  // Open details track incoming updates and stay closed after the record leaves the view.
  activeAppointments[0].status = "IN_CONSULTATION";
  activeAppointments[0].diagnosis = "Updated consultation finding";
  await page.evaluate(() => window.dispatchEvent(new window.Event("visit-monitor-fixture-refresh")));
  await expect(page.getByRole("dialog")).toContainText("In consultation");
  await expect(page.getByRole("dialog")).toContainText("Updated consultation finding");
  const [removedVisit] = activeAppointments.splice(0, 1);
  await page.evaluate(() => window.dispatchEvent(new window.Event("visit-monitor-fixture-refresh")));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  activeAppointments.unshift(removedVisit);
  await page.evaluate(() => window.dispatchEvent(new window.Event("visit-monitor-fixture-refresh")));
  await expect(row("Booked Patient 01")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Cursor paging is preserved for the appointment worklist and resets on filters.
  const pageNames = () => table().locator("tbody tr td:nth-child(2) button span:first-child").allTextContents();
  const visiblePatients = await pageNames();
  await expect(page.getByRole("button", { name: /Previous page/iu })).toBeDisabled();
  await page.getByRole("button", { name: /Next page/iu }).click();
  await expect(row("Booked Patient 12")).toBeVisible(); assert.equal(reads.at(-1).cursor, "offset-10");
  await expect(table().getByRole("row")).toHaveCount(11);
  await expect(row("Booked Patient 60")).toBeVisible();
  visiblePatients.push(...await pageNames());
  await page.getByRole("button", { name: /Next page/iu }).click();
  await expect(row("Booked Patient 70")).toBeVisible();
  await expect(table().getByRole("row")).toHaveCount(4);
  await expect(page.getByText("Page 3", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Next page/iu })).toBeDisabled();
  assert.equal(reads.at(-1).cursor, "offset-20");
  visiblePatients.push(...await pageNames());
  assert.deepEqual(visiblePatients, activeAppointments.filter(visit => visit.bookingPath === "APPOINTMENT").map(visit => visit.patient.name), "Every appointment across dates must appear once over the three pages.");
  await page.getByRole("button", { name: /Previous page/iu }).click();
  await expect(row("Booked Patient 12")).toBeVisible();
  await page.getByRole("button", { name: /Previous page/iu }).click();
  await expect(row("Booked Patient 01")).toBeVisible();
  await page.getByRole("button", { name: /Next page/iu }).click();
  await expect(row("Booked Patient 12")).toBeVisible();
  await search.fill("Booked Patient 03");
  await expect(table().getByRole("row")).toHaveCount(2); await expect(row("Booked Patient 03")).toBeVisible();
  await expect.poll(() => reads.at(-1).patient).toBe("Booked Patient 03");
  assert.equal(reads.at(-1).cursor, undefined);
  await search.fill(""); await expect(row("Booked Patient 01")).toBeVisible();
  await chooseDoctor("Mira", doctors[0].id); await expect(row("Booked Patient 02")).toBeVisible();
  await expect(row("Booked Patient 01")).toHaveCount(0); assert.equal(reads.at(-1).doctorId, doctors[0].id);
  await chooseDoctor("All doctors", ""); await expect(row("Booked Patient 01")).toBeVisible();
  await page.getByRole("button", { name: "More filters", exact: true }).click();
  const sourceFilter = page.getByRole("combobox", { name: "Booked through", exact: true });
  await choose(sourceFilter, "Walk-in", "WALK_IN");
  await expect(page.getByText("No booked appointments found", { exact: true })).toBeVisible();
  assert.equal(reads.at(-1).source, "WALK_IN"); assert.equal(reads.at(-1).bookingPath, "APPOINTMENT");
  await choose(sourceFilter, "All sources", ""); await expect(row("Booked Patient 01")).toBeVisible();
  await expect(page.locator('input[type="date"]')).toHaveCount(0);
  await visitDate.click();
  const calendar = page.getByRole("dialog", { name: "Choose visit date", exact: true });
  await expect(calendar.locator(`[data-date="${today}"]`)).toBeEnabled();
  const disabledDate = calendar.locator("[data-date]:disabled").first();
  await disabledDate.click({ force: true });
  await expect(calendar).toBeVisible();
  await expect(visitDate).toHaveAttribute("data-value", "");
  await calendar.getByRole("button", { name: "Next month", exact: true }).click();
  await calendar.getByRole("button", { name: "Next month", exact: true }).click();
  assert.equal(await calendar.locator("[data-date]:enabled").count(), 0, "Empty months remain browsable with every date disabled.");
  await calendar.press("Escape");
  await expect(visitDate).toBeFocused();
  await selectVisitDate(futureDate);
  await expect(row("Booked Patient 60")).toBeVisible();
  assert.equal(reads.at(-1).date, futureDate);
  assert.equal(reads.at(-1).cursor, undefined);
  await page.getByRole("button", { name: "Clear date", exact: true }).click();
  await expect(row("Booked Patient 01")).toBeVisible();
  await expect(visitDate).toHaveAttribute("data-value", "");
  assert.equal(reads.at(-1).date, undefined);
  assert.equal(reads.at(-1).cursor, undefined);
  await selectVisitDate(today); await expect(row("Booked Patient 01")).toBeVisible();
  prepareHeldRead();
  await search.fill("Booked Patient 03"); await heldStarted;
  await visitDate.click();
  assert.equal(await calendar.locator("[data-date]:enabled").count(), 0, "A changed filter cannot reuse dates from the previous result while loading.");
  await expect(calendar.getByText("Checking visit dates...", { exact: true })).toBeVisible();
  await calendar.press("Escape"); releaseRead();
  await expect(row("Booked Patient 03")).toBeVisible();
  await visitDate.click();
  await expect(calendar.locator(`[data-date="${today}"]`)).toBeEnabled();
  if (futureDate.startsWith(today.slice(0, 7))) await expect(calendar.locator(`[data-date="${futureDate}"]`)).toBeDisabled();
  await calendar.press("Escape"); await search.fill(""); await expect(row("Booked Patient 01")).toBeVisible();

  // A background refresh keeps the last successful appointment rows visible.
  prepareHeldRead();
  await page.evaluate(() => window.dispatchEvent(new window.Event("visit-monitor-fixture-refresh")));
  await heldStarted; await expect(row("Booked Patient 01")).toBeVisible();
  releaseRead(); await expect(row("Booked Patient 01")).toBeVisible();

  await page.getByRole("button", { name: "Clinic queue", exact: true }).click();
  const clinicTable = page.getByRole("table", { name: "Clinic queues. Select a doctor to view the queue." });
  await expect(clinicTable).toBeVisible();
  await expect(clinicTable.getByRole("columnheader")).toHaveText(["Doctor", "Now serving", "Next waiting", "Clinic status"]);
  await expect(clinicTable.getByRole("row")).toHaveCount(4);
  await expect(row(doctors[0].name)).toContainText("Serving Patient");
  await expect(row(doctors[0].name)).toContainText("First Waiting Patient");
  await expect(row(doctors[1].name)).toContainText("Called Patient");
  await expect(row(doctors[1].name)).toContainText("PAUSED");
  await expect(row(doctors[2].name)).toContainText("No queue yet");
  await search.fill("Approved Priority Patient");
  await expect(clinicTable.getByRole("row")).toHaveCount(2);
  await expect(row(doctors[0].name)).toContainText("Serving Patient");
  await expect(row(doctors[0].name)).toContainText("First Waiting Patient");
  await page.getByRole("button", { name: `View clinic queue for ${doctors[0].name}`, exact: true }).click();
  await expect(page.getByRole("region", { name: "Current patient", exact: true })).toContainText("Serving Patient");
  await expect(row("Approved Priority Patient")).toContainText("26");
  await search.fill("");
  const selectedTable = page.getByRole("table", { name: "By-schedule clinic queue in serving order. Select a patient to view details." });
  await expect(selectedTable.getByRole("columnheader")).toHaveText(["Queue no.", "Patient / contact", "Priority", "Status"]);
  await expect(selectedTable.getByRole("row")).toHaveCount(6);

  // A booked consultation may be serving while the by-schedule line waits.
  sessions[0].currentPatient = queueEntry(88, "Current Booked Patient", null, "SERVING", { appointment: appointment(888) });
  await page.evaluate(() => window.dispatchEvent(new window.Event("visit-monitor-fixture-refresh")));
  const currentPanel = page.getByRole("region", { name: "Current patient", exact: true });
  await expect(currentPanel).toContainText("Current Booked Patient");
  await expect(currentPanel).toContainText("By appointment");
  await expect(currentPanel).not.toContainText(/Queue [0-9—]/u);
  await expect(selectedTable).not.toContainText("Current Booked Patient");
  await currentPanel.getByRole("button").click();
  await expect(page.getByRole("dialog")).toContainText("Booked concern 888");
  await expect(page.getByRole("dialog")).not.toContainText("Queue number");
  await closeDialog();
  delete sessions[0].currentPatient;
  await page.evaluate(() => window.dispatchEvent(new window.Event("visit-monitor-fixture-refresh")));
  await expect(currentPanel).toContainText("Serving Patient");
  assert.deepEqual(await selectedTable.locator("tbody tr td:first-child").allTextContents(), ["90", "41", "7", "26", "11"]);
  await expect(selectedTable).not.toContainText(/Finished Queue Patient|Cancelled Queue Patient|Booked Queue Intruder/u);
  await expect(row("Approved Priority Patient")).toContainText("Approved");
  await expect(row("Skipped Patient")).toContainText("Pending verification");
  await page.screenshot({ path: path.join(temporaryDirectory, "staff-visits-queue-desktop.png"), fullPage: true });
  await row("Approved Priority Patient").getByRole("button").click();
  await expect(page.getByRole("dialog")).toContainText("Queue concern 4");
  await expect(page.getByRole("dialog").locator("input,textarea,select")).toHaveCount(0);
  const updatedEntry = sessions[0].entries[3];
  updatedEntry.status = "COMPLETED";
  updatedEntry.appointment.status = "COMPLETED";
  updatedEntry.appointment.diagnosis = "Newly recorded queue diagnosis";
  await page.evaluate(() => window.dispatchEvent(new window.Event("visit-monitor-fixture-refresh")));
  await expect(page.getByRole("dialog")).toContainText("COMPLETED");
  await expect(page.getByRole("dialog")).toContainText("Newly recorded queue diagnosis");
  await expect(row("Approved Priority Patient")).toHaveCount(0);
  updatedEntry.status = "WAITING";
  updatedEntry.appointment.status = "CONFIRMED";
  updatedEntry.appointment.diagnosis = null;
  await page.evaluate(() => window.dispatchEvent(new window.Event("visit-monitor-fixture-refresh")));
  await expect(page.getByRole("dialog")).toContainText("WAITING");
  await closeDialog();
  prepareHeldRead();
  await page.evaluate(() => window.dispatchEvent(new window.Event("visit-monitor-fixture-refresh")));
  await heldStarted; await expect(row("Approved Priority Patient")).toBeVisible(); releaseRead();
  await expect(selectedTable.getByRole("row")).toHaveCount(6);

  // Specialization and patient filters compose without changing the serving order.
  const specializationFilter = page.getByRole("combobox", { name: "Specialization", exact: true });
  await chooseDoctor("All doctors", "");
  await choose(specializationFilter, "Pediatrics", "Pediatrics");
  await expect(row(doctors[1].name)).toBeVisible(); await expect(row(doctors[0].name)).toHaveCount(0);
  await choose(specializationFilter, "All specializations", "");
  await expect(row(doctors[2].name)).toBeVisible();
  await page.getByRole("button", { name: `View clinic queue for ${doctors[2].name}`, exact: true }).click();
  await expect(page.getByRole("heading", { name: "No queue yet", exact: true })).toBeVisible();
  await chooseDoctor("All doctors", "");

  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(row("History Patient 01")).toBeVisible();
  assert.equal(reads.at(-1).view, "HISTORY"); assert.equal(reads.at(-1).bookingPath, undefined);
  await selectVisitDate(pastDate);
  await expect(row("Booked Patient 130")).toBeVisible();
  await page.getByRole("button", { name: "Clear date", exact: true }).click();
  await expect(row("History Patient 01")).toBeVisible();
  assert.equal(reads.at(-1).date, undefined);
  for (const label of ["COMPLETED", "CANCELLED", "REJECTED", "NO SHOW", "EXPIRED"]) await expect(table()).toContainText(label);
  await row("History Patient 01").getByRole("button").click();
  await expect(page.getByRole("dialog")).toContainText("Recorded diagnosis 0");
  await expect(page.getByRole("dialog").locator("input,textarea,select")).toHaveCount(0); await closeDialog();
  await page.getByRole("button", { name: /Next page/iu }).click(); await expect(row("History Patient 12")).toBeVisible();
  const statusFilter = page.getByRole("combobox", { name: "Status", exact: true });
  await choose(statusFilter, "Cancelled", "CANCELLED");
  await expect(row("History Patient 02")).toBeVisible(); await expect(table()).not.toContainText("History Patient 01");
  assert.equal(reads.at(-1).status, "CANCELLED"); assert.equal(reads.at(-1).cursor, undefined);
  await row("History Patient 02").getByRole("button").click();
  await expect(page.getByRole("dialog")).toContainText("Patient requested cancellation"); await closeDialog();
  const visitTypeFilter = page.getByRole("combobox", { name: "Visit type", exact: true });
  await choose(visitTypeFilter, "By schedule", "SCHEDULE");
  await expect(row("History Patient 02")).toBeVisible(); await expect(row("History Patient 07")).toHaveCount(0);
  assert.equal(reads.at(-1).bookingPath, "SCHEDULE");

  await page.screenshot({ path: path.join(temporaryDirectory, "staff-visits-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 320, height: 844 });
  await expect(page.getByRole("button", { name: "History", exact: true })).toBeVisible();
  assert.equal(await page.evaluate(() => window.document.documentElement.scrollWidth <= window.innerWidth), true, "History must fit a 320px viewport.");
  await page.getByRole("button", { name: "Clinic queue", exact: true }).click();
  await chooseDoctor("Mira", doctors[0].id);
  await expect(row("Serving Patient")).toBeVisible();
  assert.equal(await page.evaluate(() => window.document.documentElement.scrollWidth <= window.innerWidth), true, "Clinic queue must scroll locally at 320px.");
  await row("Serving Patient").getByRole("button").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  assert.equal(await page.evaluate(() => window.document.documentElement.scrollWidth <= window.innerWidth), true, "Visit details must fit 320px.");
  await closeDialog();
  await visitDate.click();
  await expect(calendar.locator(`[data-date="${today}"]`)).toBeEnabled();
  assert.equal(await page.evaluate(() => window.document.documentElement.scrollWidth <= window.innerWidth), true, "The visit calendar must fit a 320px viewport.");
  await page.screenshot({ path: path.join(temporaryDirectory, "staff-visit-calendar-mobile.png"), fullPage: true });
  await calendar.press("Escape");
  await page.screenshot({ path: path.join(temporaryDirectory, "staff-visits-mobile.png"), fullPage: true });

  // A failed initial lookup leaves dates disabled and can be retried safely.
  failVisitDates = true;
  const retryPage = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Manila" });
  await retryPage.route("**/api/**", routeApi);
  await retryPage.goto(`${origin}/staff/appointments`);
  await expect(retryPage.getByRole("alert")).toContainText("Visit date lookup unavailable");
  await retryPage.getByRole("button", { name: "Visit date", exact: true }).click();
  const retryCalendar = retryPage.getByRole("dialog", { name: "Choose visit date", exact: true });
  assert.equal(await retryCalendar.locator("[data-date]:enabled").count(), 0);
  await expect(retryCalendar.getByText("Visit dates unavailable. Use Try again to reload.", { exact: true })).toBeVisible();
  failVisitDates = false;
  await retryPage.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(retryPage.getByRole("table")).toContainText("Booked Patient 01");
  await retryPage.getByRole("button", { name: "Visit date", exact: true }).click();
  await expect(retryCalendar.locator(`[data-date="${today}"]`)).toBeEnabled();
  await retryPage.close();

  // All-date appointments stay unfiltered at midnight; the daily queue follows the hospital day.
  const midnightPage = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Manila" });
  midnightPage.on("pageerror", (error) => errors.push(error.message));
  await midnightPage.route("**/api/**", routeApi);
  await midnightPage.clock.install({ time: new Date(`${today}T15:59:45Z`) });
  await midnightPage.goto(`${origin}/staff/appointments`);
  const midnightDate = midnightPage.getByRole("button", { name: "Visit date", exact: true });
  await expect(midnightDate).toHaveAttribute("data-value", "");
  await midnightPage.clock.runFor(31000);
  await expect(midnightDate).toHaveAttribute("data-value", "");
  assert.equal(reads.at(-1).date, undefined, "Unfiltered appointments must not acquire a date at midnight.");
  await midnightPage.getByRole("button", { name: "Clinic queue", exact: true }).click();
  await expect(midnightDate).toHaveAttribute("data-value", addDays(today, 1));
  await expect.poll(() => queueReads.at(-1).date).toBe(addDays(today, 1));
  await midnightPage.clock.setSystemTime(new Date(`${addDays(today, 1)}T15:59:45Z`));
  await midnightPage.clock.runFor(31000);
  await expect(midnightDate).toHaveAttribute("data-value", addDays(today, 2));
  await expect.poll(() => queueReads.at(-1).date).toBe(addDays(today, 2));
  await midnightPage.getByRole("button", { name: "Appointments", exact: true }).click();
  await expect(midnightDate).toHaveAttribute("data-value", "");
  await expect(midnightPage.getByRole("table")).toContainText("Booked Patient 01");
  assert.equal(reads.at(-1).date, undefined, "Returning from the daily queue must restore all-date appointments.");
  assert.equal(reads.at(-1).cursor, undefined);
  const chosenDate = addDays(today, 5);
  await selectVisitDate(chosenDate, midnightPage);
  await expect.poll(() => reads.at(-1).date).toBe(chosenDate);
  await midnightPage.clock.setSystemTime(new Date(`${addDays(today, 2)}T15:59:45Z`));
  await midnightPage.clock.runFor(31000);
  await expect(midnightDate).toHaveAttribute("data-value", chosenDate);
  await expect.poll(() => reads.at(-1).date).toBe(chosenDate);
  await midnightPage.getByRole("button", { name: "History", exact: true }).click();
  await expect(midnightDate).toHaveAttribute("data-value", "");
  await midnightPage.clock.setSystemTime(new Date(`${addDays(today, 3)}T15:59:45Z`));
  await midnightPage.clock.runFor(31000);
  await expect(midnightDate).toHaveAttribute("data-value", "");
  assert.equal(reads.at(-1).date, undefined, "Unfiltered history must not acquire a date at midnight.");
  await midnightPage.close();
  assert.deepEqual(errors, []); assert.deepEqual(unexpected, []); assert.deepEqual(writes, []);
  assert.ok(queueReads.length > 0);
  process.stdout.write(`Staff visit monitor passed: all-date booked visits, ten-row pagination across three pages, full queue order, clinic summaries, read-only details, closed history, filters, background refresh, hospital midnight, chosen-date preservation and 320px layout. Screenshots: ${temporaryDirectory}\n`);
} finally {
  await browser?.close();
  await server.close();
}
