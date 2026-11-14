// Run from the repository root: node tests/browser/doctor-polishing.test.mjs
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
  import {DoctorQueuePage} from '/src/pages/doctor/DoctorQueuePage.jsx';
  import {SecretaryAppointmentsPage} from '/src/pages/doctor-secretary/SecretaryAppointmentsPage.jsx';
  import {SecretaryQueuePage} from '/src/pages/doctor-secretary/SecretaryQueuePage.jsx';
  import {api} from '/src/services/api.js'; import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<MemoryRouter><main className="p-4">{
    location.pathname === '/secretary/queue' ? <SecretaryQueuePage/> :
    location.pathname === '/secretary/appointments' ? <SecretaryAppointmentsPage/> :
    location.pathname.endsWith('/queue') ? <DoctorQueuePage/> :
    <DoctorAppointmentsPage/>
  }</main></MemoryRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/doctor-polishing-browser"),
  plugins: [{
    name: "isolated-doctor-polishing", enforce: "pre",
    resolveId(id) { if (id === "/doctor-fixture.jsx") return "/__doctor-fixture.jsx"; },
    load(id) {
      if (id === "/__doctor-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect} from 'react';
        export function useRealtimeRefresh(callback){useEffect(()=>{window.addEventListener('clinic:refresh',callback);return()=>window.removeEventListener('clinic:refresh',callback)},[callback])}
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!["/doctor/appointments", "/doctor/queue", "/secretary/appointments", "/secretary/queue"].includes(req.url)) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/doctor-fixture.jsx"></script></body></html>'));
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  const writes = [];
  page.on("pageerror", error => errors.push(error.message));
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  await page.clock.install({ time: new Date(`${today}T09:00:00+08:00`) });
  const visit = (id, name, bookingPath, status, queueStatus, number) => ({
    id, bookingPath, status, appointmentDate: today, startTime: "08:00", endTime: "08:30", source: "WALK_IN",
    createdAt: new Date(Date.parse(`${today}T08:00:00+08:00`) - (number ?? 0) * 1000).toISOString(),
    patient: { name, contactNumber: "09178264111", email: null }, reasonForVisit: "Routine checkup", diagnosis: "",
    queue: queueStatus ? { id: `queue-${id}`, status: queueStatus, queueNumber: number, boardPosition: number, lane: bookingPath, session: { id: "session", status: "OPEN" } } : null,
  });
  const records = [
    visit("schedule-serving", "Sofia Mendoza", "SCHEDULE", "IN_CONSULTATION", "SERVING", 1),
    visit("schedule-waiting", "Gabriel Villanueva", "SCHEDULE", "IN_QUEUE", "WAITING", 2),
    visit("booked", "Lucas Castillo", "APPOINTMENT", "IN_QUEUE", "WAITING", 3),
    visit("schedule-finished", "Amelia Navarro", "SCHEDULE", "COMPLETED", "COMPLETED", 4),
    visit("confirmed", "Mateo Santiago", "APPOINTMENT", "CONFIRMED", null),
    visit("schedule-unassigned", "Beatrice Alexandra De Los Santos", "SCHEDULE", "CONFIRMED", null),
  ];
  const history = [
    visit("history-schedule", "Nathan Bautista", "SCHEDULE", "COMPLETED", "COMPLETED", 5),
    visit("history-booked", "Isabella Ramos", "APPOINTMENT", "COMPLETED", "COMPLETED", 6),
  ];
  const priority = (id, category, status) => ({ id: `priority-${id}`, category, status, canReview: false, document: null });
  history[1].diagnosis = "Acute bronchitis";
  history[1].priority = priority("history-booked", "PERSON_WITH_DISABILITY", "APPROVED");
  history[1].priority.document = { fileName: "historical-pwd-id.pdf", mimeType: "application/pdf", fileSize: 123 };
  const previousDay = new Date(`${today}T00:00:00Z`);
  previousDay.setUTCDate(previousDay.getUTCDate() - 1);
  const pastDate = previousDay.toISOString().slice(0, 10);
  const pastNames = ["Paula Dela Cruz", "Benito Aguilar", "Clarissa Flores", "Daniel Salazar", "Estela Romero", "Felipe Lim", "Gloria Medina", "Hector Tan", "Iris Valdez", "Javier Ong"];
  for (const [index, name] of pastNames.entries()) {
    const record = visit(`history-past-${index}`, name, "APPOINTMENT", "COMPLETED", "COMPLETED", 11 + index);
    record.appointmentDate = pastDate;
    record.createdAt = new Date(Date.parse(`${pastDate}T08:00:00+08:00`) - index * 1000).toISOString();
    history.push(record);
  }
  history[2].priority = priority("history-past-0", "SENIOR_CITIZEN", "REJECTED");
  history[3].priority = priority("history-past-1", "PREGNANT", "PENDING");
  history[4].priority = null;
  history.at(-1).priority = priority("history-last-page", "PERSON_WITH_DISABILITY", "APPROVED");
  const otherOutcomes = [
    visit("history-cancelled", "Rafael Gomez", "APPOINTMENT", "CANCELLED", null, 7),
    visit("history-rejected", "Alyssa Cruz", "APPOINTMENT", "REJECTED", null, 8),
    visit("history-no-show", "Marco Reyes", "APPOINTMENT", "NO_SHOW", null, 9),
    visit("history-expired", "Lena Santos", "APPOINTMENT", "EXPIRED", null, 10),
  ];
  otherOutcomes[0].cancellationReason = "Clinic unavailable";
  otherOutcomes[0].priority = priority("cancelled", "PERSON_WITH_DISABILITY", "APPROVED");
  otherOutcomes[1].priority = priority("rejected", "SENIOR_CITIZEN", "REJECTED");
  otherOutcomes[2].priority = priority("no-show", "PREGNANT", "PENDING");
  otherOutcomes[2].appointmentDate = pastDate;
  otherOutcomes[3].priority = null;
  let failDiagnosis = false;
  let failCancellation = false;
  let showEmptyToday = false;
  let queueMode = false;
  let showEmptyQueue = true;
  let failQueueRead = true;
  const pastQueue = { ...visit("past-serving", "Paula Previous Aguilar", "SCHEDULE", "IN_CONSULTATION", "SERVING", 50), appointmentDate: pastDate, diagnosis: "Previously recorded diagnosis" };
  const followingDay = new Date(`${today}T00:00:00Z`);
  followingDay.setUTCDate(followingDay.getUTCDate() + 1);
  const futureDate = followingDay.toISOString().slice(0, 10);
  const futureQueue = { ...visit("future-unassigned", "Felix Future Santos", "SCHEDULE", "CONFIRMED", null), appointmentDate: futureDate };
  const appointmentReads = [];
  await page.route("**/api/doctor/appointments**", async route => {
    const request = route.request();
    if (request.method() === "PATCH") {
      const data = request.postDataJSON(); writes.push(data);
      if (failDiagnosis) return route.fulfill({ status: 409, json: { message: "Patient is no longer being served." } });
      const id = new URL(request.url()).pathname.split("/").at(-2);
      const record = records.find(record => record.id === id);
      if (data.diagnosis !== undefined) record.diagnosis = data.diagnosis;
      if (data.finishConsultation) {
        record.status = "COMPLETED";
        record.queue.status = "COMPLETED";
      }
      return route.fulfill({ json: { appointment: record } });
    }
    const params = new URL(request.url()).searchParams;
    appointmentReads.push(Object.fromEntries(params));
    if (queueMode && failQueueRead) return route.fulfill({ status: 503, json: { message: "Queue unavailable." } });
    let appointments = params.get("view") === "HISTORY"
      ? [...history, ...records.filter(record => record.status === "COMPLETED")]
      : params.get("view") === "TODAY" || params.get("view") === "REQUESTS" || params.get("scope") === "ACTIVE"
        ? records
        : [...records, ...history, ...otherOutcomes];
    if (queueMode) appointments = showEmptyQueue ? [] : [...records].reverse().concat(pastQueue, futureQueue);
    if (showEmptyToday && params.get("view") === "TODAY") appointments = [];
    if (params.get("date")) appointments = appointments.filter(record => record.appointmentDate === params.get("date"));
    if (params.get("scope") === "ACTIVE") appointments = appointments.filter(record => record.status !== "COMPLETED");
    if (params.get("scope") === "CLOSED") appointments = appointments.filter(record => ["COMPLETED", "CANCELLED", "REJECTED", "NO_SHOW", "EXPIRED"].includes(record.status));
    if (params.get("status")) appointments = appointments.filter(record => record.status === params.get("status"));
    if (params.get("view") === "HISTORY") appointments.sort((left, right) => right.appointmentDate.localeCompare(left.appointmentDate) || right.startTime.localeCompare(left.startTime));
    return route.fulfill({ json: { appointments, summary: { total: appointments.length } } });
  });
  const patientReads = [];
  let failPatientRead = false;
  await page.route("**/api/doctor/appointments/*/patient", async (route) => {
    const appointmentId = new URL(route.request().url()).pathname.split("/").at(-2);
    patientReads.push(appointmentId);
    if (failPatientRead) {
      failPatientRead = false;
      return route.fulfill({ status: 503, json: { message: "Patient information is temporarily unavailable." } });
    }
    const visit = [...records, ...history, pastQueue].find((record) => record.id === appointmentId);
    assert.ok(visit);
    return route.fulfill({ json: { patient: {
      ...visit.patient,
      dateOfBirth: "1990-01-01",
      addressLine: "Fixture patient address",
      latestAppointment: visit,
      visitHistory: [],
    } } });
  });
  async function expectPatientDetails(name, appointmentId, { retry = false } = {}) {
    const trigger = page.getByRole("button", { name, exact: true });
    await trigger.focus();
    await trigger.press("Enter");
    const dialog = page.getByRole("dialog", { name, exact: true });
    if (retry) {
      await expect(dialog.getByRole("alert")).toContainText("temporarily unavailable");
      await dialog.getByRole("button", { name: "Try again", exact: true }).click();
    }
    await expect(dialog.getByText("Fixture patient address", { exact: true })).toBeVisible();
    await expect(dialog.getByText("No completed consultation history recorded yet.")).toBeVisible();
    assert.equal(patientReads.at(-1), appointmentId);
    await dialog.getByRole("button", { name: "Close", exact: true }).press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
  await page.route("**/api/doctor/appointment-cancellations", async route => {
    const data = route.request().postDataJSON(); writes.push(data);
    if (failCancellation) return route.fulfill({ status: 409, json: { message: "Queue changed. Try again." } });
    let cancelledAppointments = 0;
    for (const record of records) if (record.bookingPath === data.bookingPath && record.appointmentDate === data.appointmentDate && ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE"].includes(record.status)) {
      record.status = "CANCELLED";
      if (record.queue) record.queue.status = "CANCELLED";
      cancelledAppointments += 1;
    }
    return route.fulfill({ json: { cancelledAppointments } });
  });
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  const open = route => page.goto(base + route);
  const output = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-doctor-polishing-"));
  await open("/doctor/appointments");
  await expect(page.getByText("Lucas Castillo", { exact: true })).toBeVisible();
  const confirmedCard = page.locator("article").filter({ has: page.getByText("Mateo Santiago", { exact: true }) });
  await expect(confirmedCard).toBeVisible();
  await expectPatientDetails("Mateo Santiago", "confirmed");
  await expect(confirmedCard.getByText(/^confirmed$/i)).toHaveCount(0);
  await expect(confirmedCard.getByRole("button", { name: "Cancel appointment", exact: true })).toHaveCount(0);
  await expect(page.locator("article").filter({ has: page.getByText("Lucas Castillo", { exact: true }) }).getByText("Waiting", { exact: true })).toHaveCount(0);
  await expect(page.locator("article").filter({ has: page.getByText("Lucas Castillo", { exact: true }) }).getByRole("button", { name: /diagnosis/i })).toHaveCount(0);
  await expect(page.getByText("Sofia Mendoza", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Gabriel Villanueva", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Other date", exact: true }).click();
  await expect(page.getByText("Sofia Mendoza", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.getByText("Isabella Ramos", { exact: true })).toBeVisible();
  await expect(page.getByText("Nathan Bautista", { exact: true })).toHaveCount(0);

  await open("/secretary/appointments");
  await expectPatientDetails("Lucas Castillo", "booked");
  await expect(page.getByRole("button", { name: "Today's appointments", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Status", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Requests", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Serve now|Complete)$/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Other date", exact: true })).toBeVisible();
  await expect(page.getByLabel("History date", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Lucas Castillo", { exact: true })).toBeVisible();
  await expect(confirmedCard).toBeVisible();
  await expect(confirmedCard.getByText("Booked appointment", { exact: true })).toBeVisible();
  await expect(confirmedCard.getByText(/^confirmed$/i)).toHaveCount(0);
  await expect(confirmedCard.getByRole("button", { name: "Cancel appointment", exact: true })).toHaveCount(0);
  await expect(page.getByText("Sofia Mendoza", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Gabriel Villanueva", { exact: true })).toHaveCount(0);
  showEmptyToday = true;
  await page.evaluate(() => window.dispatchEvent(new window.Event("clinic:refresh")));
  await expect(page.getByText(/^No booked appointments for today/)).toBeVisible();
  await page.screenshot({ path: path.join(output, "secretary-today-empty.png"), fullPage: true });
  showEmptyToday = false;
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Completed visits", exact: true })).toBeVisible();
  assert.ok(appointmentReads.some(query => query.scope === "CLOSED" && !query.view && !query.status), "Secretary History must request only closed appointments.");
  await expect(page.getByLabel("History date", { exact: true })).toHaveValue("");
  await expect(page.getByText("Isabella Ramos", { exact: true })).toBeVisible();
  await expect(page.getByText("Acute bronchitis", { exact: true })).toBeVisible();
  const completedHistory = page.getByRole("heading", { name: "Completed visits", exact: true }).locator("xpath=ancestor::section[1]");
  const historyRow = name => page.getByText(name, { exact: true }).locator("..");
  const expectHistoricalPriority = async (name, category, status) => {
    await expect(historyRow(name).getByText(category, { exact: true })).toBeVisible();
    await expect(historyRow(name).getByText(status, { exact: true })).toBeVisible();
  };
  await expect(completedHistory.getByText("Priority", { exact: true }).first()).toBeVisible();
  await expectHistoricalPriority("Isabella Ramos", "Person with disability", "Approved");
  await expect(historyRow("Isabella Ramos")).toContainText(today);
  await expectHistoricalPriority("Paula Dela Cruz", "Senior citizen", "Not approved");
  await expectHistoricalPriority("Benito Aguilar", "Pregnant", "Not verified");
  await expect(historyRow("Benito Aguilar")).toContainText(pastDate);
  await expect(historyRow("Clarissa Flores").getByText("No priority request", { exact: true })).toBeVisible();
  await expect(completedHistory.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await completedHistory.getByRole("button", { name: "Next page of history records", exact: true }).click();
  await expect(completedHistory.getByText("Page 2 of 2", { exact: true })).toBeVisible();
  await expectHistoricalPriority("Javier Ong", "Person with disability", "Approved");
  await expect(page.getByText("Isabella Ramos", { exact: true })).toHaveCount(0);
  await expect(completedHistory.getByText("Priority", { exact: true }).first()).toBeVisible();
  await completedHistory.getByRole("button", { name: "Previous page of history records", exact: true }).click();
  await expectHistoricalPriority("Isabella Ramos", "Person with disability", "Approved");
  await expect(page.getByText("Nathan Bautista", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Lucas Castillo", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Rafael Gomez", { exact: true })).not.toBeVisible();
  await page.getByText("Other outcomes", { exact: true }).click();
  for (const name of ["Rafael Gomez", "Alyssa Cruz", "Marco Reyes", "Lena Santos"]) {
    await expect(page.getByText(name, { exact: true })).toBeVisible();
  }
  await expectHistoricalPriority("Rafael Gomez", "Person with disability", "Approved");
  await expectHistoricalPriority("Alyssa Cruz", "Senior citizen", "Not approved");
  await expectHistoricalPriority("Marco Reyes", "Pregnant", "Not verified");
  await expect(historyRow("Lena Santos").getByText("No priority request", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /verify|approve|reject|review|view submitted ID|diagnosis|cancel appointment|call patient|serve now|^complete$/i })).toHaveCount(0);
  await page.screenshot({ path: path.join(output, "secretary-history.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await expectHistoricalPriority("Isabella Ramos", "Person with disability", "Approved");
  await expectHistoricalPriority("Benito Aguilar", "Pregnant", "Not verified");
  await expectHistoricalPriority("Marco Reyes", "Pregnant", "Not verified");
  await expect(page.getByRole("button", { name: /verify|approve|reject|review|view submitted ID|diagnosis|cancel appointment|call patient|serve now|^complete$/i })).toHaveCount(0);
  await page.screenshot({ path: path.join(output, "secretary-history-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.getByText("Sofia Mendoza", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Status", { exact: true })).toHaveCount(0);
  await page.getByLabel("History date", { exact: true }).fill("2000-01-01");
  await expect(page.getByText("Isabella Ramos", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Clear date", exact: true }).click();
  await expect(page.getByText("Isabella Ramos", { exact: true })).toBeVisible();

  await open("/secretary/queue");
  await expect(page.getByRole("heading", { name: "Sofia Mendoza", exact: true })).toBeVisible();
  await expectPatientDetails("Sofia Mendoza", "schedule-serving");
  await expect(page.getByRole("heading", { name: "Gabriel Villanueva", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Lucas Castillo", exact: true })).toHaveCount(0);

  queueMode = true;
  await open("/doctor/queue");
  await expect(page.getByRole("heading", { name: "Unable to load the queue", exact: true })).toBeVisible();
  failQueueRead = false;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Clinic queue", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No patients in this queue", exact: true })).toBeVisible();
  await expect(page.getByLabel("Queue date", { exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Refresh", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "View booked appointments", exact: true })).toHaveCount(0);
  await expect(page.getByText(/^Updated |^Queue board$|^Active line$|^Awaiting check-in$/i)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel remaining queue", exact: true })).toHaveCount(0);
  await page.screenshot({ path: path.join(output, "doctor-queue-empty.png"), fullPage: true });
  showEmptyQueue = false;
  await page.evaluate(() => window.dispatchEvent(new window.Event("clinic:refresh")));
  const row = name => page.locator("article").filter({ has: page.getByRole("heading", { name, exact: true }) });
  const servingRow = row("Sofia Mendoza");
  await expect(servingRow.getByRole("button", { name: "Record diagnosis" })).toBeVisible();
  failPatientRead = true;
  await expectPatientDetails("Sofia Mendoza", "schedule-serving", { retry: true });
  await expect(row("Gabriel Villanueva").getByRole("button", { name: /diagnosis/ })).toHaveCount(0);
  await expect(row("Amelia Navarro").getByRole("button", { name: /diagnosis/ })).toHaveCount(0);
  await expect(page.getByText("Lucas Castillo", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Sofia Mendoza", { exact: true })).toHaveCount(1);
  await expect(page.getByText("Now serving", { exact: true })).toHaveCount(1);
  await expect(page.locator("article h3")).toHaveText(["Beatrice Alexandra De Los Santos", "Sofia Mendoza", "Gabriel Villanueva", "Amelia Navarro"]);
  await expect(row("Gabriel Villanueva").getByText("Next up", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Call patient|Serve now|^Complete$|Pause|Resume/ })).toHaveCount(0);
  await page.screenshot({ path: path.join(output, "doctor-queue-active.png"), fullPage: true });
  await servingRow.getByRole("button", { name: "Record diagnosis" }).click();
  await servingRow.getByRole("textbox", { name: "Diagnosis", exact: true }).fill("Allergic rhinitis");
  await page.evaluate(() => window.dispatchEvent(new window.Event("clinic:refresh")));
  await expect(servingRow.getByRole("textbox", { name: "Diagnosis", exact: true })).toHaveValue("Allergic rhinitis");
  failDiagnosis = true;
  await servingRow.getByRole("button", { name: "Save diagnosis and finish" }).click();
  await expect(page.getByRole("alert")).toContainText("Patient is no longer being served.");
  await expect(servingRow.getByRole("textbox", { name: "Diagnosis", exact: true })).toHaveValue("Allergic rhinitis");
  await servingRow.getByRole("button", { name: "Cancel", exact: true }).click();
  failDiagnosis = false;

  await page.getByRole("button", { name: "Cancel remaining queue", exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("by-schedule");
  const cancellationReason = dialog.getByRole("textbox", { name: "Cancellation reason" });
  const confirmCancellation = dialog.getByRole("button", { name: "Cancel remaining patients" });
  const writesBeforeCancellation = writes.length;
  await expect(confirmCancellation).toBeDisabled();
  await cancellationReason.fill("   ");
  await expect(confirmCancellation).toBeDisabled();
  await dialog.getByRole("button", { name: "Keep queue" }).click();
  assert.equal(writes.length, writesBeforeCancellation);
  await page.getByRole("button", { name: "Cancel remaining queue", exact: true }).click();
  await expect(cancellationReason).toHaveValue("");
  await cancellationReason.fill("  The clinic must close early.  ");
  failCancellation = true;
  await confirmCancellation.click();
  await expect(dialog.getByRole("alert")).toContainText("Queue changed");
  await expect(cancellationReason).toHaveValue("  The clinic must close early.  ");
  failCancellation = false;
  await confirmCancellation.click();
  await expect(dialog).toHaveCount(0);
  assert.deepEqual(writes.at(-1), { appointmentDate: today, bookingPath: "SCHEDULE", reason: "The clinic must close early." });
  assert.equal(records[0].status, "IN_CONSULTATION");
  assert.equal(records[1].status, "CANCELLED");
  assert.equal(records[2].status, "IN_QUEUE");
  assert.equal(records[3].status, "COMPLETED");
  assert.equal(records[4].status, "CONFIRMED");
  await expect(page.getByRole("button", { name: "Cancel remaining queue", exact: true })).toHaveCount(0);

  await page.screenshot({ path: path.join(output, "desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await servingRow.getByRole("button", { name: "Record diagnosis" }).click();
  await expect(servingRow.getByRole("textbox", { name: "Diagnosis", exact: true })).toBeVisible();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(output, "mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 320, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(output, "doctor-queue-320.png"), fullPage: true });
  await servingRow.getByRole("textbox", { name: "Diagnosis", exact: true }).fill("Allergic rhinitis");
  await servingRow.getByRole("button", { name: "Save diagnosis and finish" }).click();
  await expect(servingRow.getByText("Diagnosis: Allergic rhinitis", { exact: true })).toBeVisible();
  assert.deepEqual(writes.at(-1), { diagnosis: "Allergic rhinitis", finishConsultation: true });
  assert.equal(records[0].status, "COMPLETED");
  await expect(servingRow.getByRole("textbox", { name: "Diagnosis", exact: true })).toHaveCount(0);
  await expect(servingRow.getByRole("button", { name: /diagnosis/ })).toHaveCount(0);

  const writesBeforeHistory = writes.length;
  await page.getByLabel("Queue date", { exact: true }).fill(pastDate);
  await expect(row("Paula Previous Aguilar")).toBeVisible();
  await expect(row("Paula Previous Aguilar")).toContainText("Previously recorded diagnosis");
  await expect(page.getByText("Past queue · View only", { exact: true })).toBeVisible();
  await expect(page.getByRole("button")).toHaveText(["Paula Previous Aguilar"]);
  await expectPatientDetails("Paula Previous Aguilar", "past-serving");
  await expect(page.getByLabel("Queue date", { exact: true })).toBeEnabled();
  assert.equal(writes.length, writesBeforeHistory, "Past queue browsing cannot write diagnosis or cancel visits.");
  await page.getByLabel("Queue date", { exact: true }).fill(futureDate);
  await expect(row("Felix Future Santos")).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel remaining queue", exact: true })).toBeEnabled();
  await page.getByLabel("Queue date", { exact: true }).fill(today);
  await expect(servingRow).toBeVisible();
  queueMode = false;

  records[2].status = "IN_CONSULTATION"; records[2].queue.status = "SERVING";
  await open("/doctor/appointments");
  const bookedRow = page.locator("article").filter({ has: page.getByText("Lucas Castillo", { exact: true }) });
  await bookedRow.getByRole("button", { name: "Record diagnosis", exact: true }).click();
  await bookedRow.getByRole("textbox", { name: "Diagnosis", exact: true }).fill("Acute viral syndrome");
  await bookedRow.getByRole("button", { name: "Save diagnosis", exact: true }).click();
  await expect(bookedRow).toContainText("Diagnosis: Acute viral syndrome");
  assert.deepEqual(writes.at(-1), { diagnosis: "Acute viral syndrome" });
  await bookedRow.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(bookedRow).toHaveCount(0);
  assert.deepEqual(writes.at(-1), { finishConsultation: true });

  const followUp = visit("booked-no-diagnosis", "Maria Flores", "APPOINTMENT", "IN_CONSULTATION", "SERVING", 7);
  followUp.diagnosis = null;
  records.push(followUp);
  await page.evaluate(() => window.dispatchEvent(new window.Event("clinic:refresh")));
  const followUpRow = page.locator("article").filter({ hasText: "Maria Flores" });
  await expect(followUpRow.getByRole("button", { name: "Record diagnosis", exact: true })).toBeVisible();
  await followUpRow.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(followUpRow).toHaveCount(0);
  assert.deepEqual(writes.at(-1), { finishConsultation: true });
  assert.equal(followUp.diagnosis, null);
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.getByText("Lucas Castillo", { exact: true })).toBeVisible();
  await expect(page.getByText("Acute viral syndrome", { exact: true })).toBeVisible();
  await expect(page.getByText("Maria Flores", { exact: true })).toBeVisible();

  // The same shared appointments component must preserve the secretary's view.
  await open("/secretary/appointments");
  await expect(page.getByText("Lucas Castillo", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Serve now|Complete)$/ })).toHaveCount(0);
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.getByText("Lucas Castillo", { exact: true })).toBeVisible();
  await expect(page.getByText("Acute viral syndrome", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Record diagnosis|Edit diagnosis/ })).toHaveCount(0);
  assert.deepEqual(errors, []);
  console.log(`Doctor appointment split, read-only history priority and pagination, queue diagnosis, cancellation, realtime refresh, and mobile checks passed. Screenshots: ${output}`);
} finally { await browser.close(); await server.close(); }
