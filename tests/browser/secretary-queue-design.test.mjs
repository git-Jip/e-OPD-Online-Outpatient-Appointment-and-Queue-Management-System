// Run from the repository root: node tests/browser/secretary-queue-design.test.mjs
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
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-secretary-queue-"));
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter} from 'react-router-dom';
  import {SecretaryQueuePage} from '/src/pages/doctor-secretary/SecretaryQueuePage.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(
    <MemoryRouter><main className="mx-auto max-w-7xl p-4 sm:p-6"><SecretaryQueuePage/></main></MemoryRouter>
  );
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{
    name: "isolated-secretary-queue", enforce: "pre",
    resolveId(id) { if (id === "/secretary-queue-fixture.jsx") return "/__secretary-queue-fixture.jsx"; },
    load(id) {
      if (id === "/__secretary-queue-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect,useRef} from 'react';
        export function useRealtimeRefresh(callback){
          const current=useRef(callback);current.current=callback;
          useEffect(()=>{const refresh=()=>current.current();window.addEventListener('queue-fixture-refresh',refresh);
            return()=>window.removeEventListener('queue-fixture-refresh',refresh);},[]);
        }
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/secretary/queue") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/secretary-queue-fixture.jsx"></script></body></html>'));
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
  await page.clock.install({ time: new Date("2026-10-30T09:00:00+08:00") });
  const errors = [];
  const unexpected = [];
  const reads = [];
  const writes = [];
  let refuseNotification = false;
  const requestedSms = new Set();
  page.on("pageerror", (error) => errors.push(error.message));
  const today = "2026-10-30";
  const session = { id: "session-example", status: "OPEN" };
  const visit = (id, name, status, number, boardPosition, lane = "SCHEDULE") => ({
    id, bookingPath: lane, source: "WALK_IN", status: status === "SERVING" ? "IN_CONSULTATION" : status === "COMPLETED" ? "COMPLETED" : "IN_QUEUE",
    appointmentDate: today, startTime: "09:00", endTime: "09:30", reasonForVisit: "Routine checkup", diagnosis: "",
    patient: { id: `patient-${id}`, name, contactNumber: "09171234567", email: `${id}@eopd.test` },
    queue: { id: `queue-${id}`, queueNumber: number, status, boardPosition, lane, session, priority: null },
  });
  const serving = visit("serving", "Amelia Current Santos", "SERVING", 99, 1);
  const appointment = visit("booked", "Hidden Appointment Patient", "WAITING", 4, 2, "APPOINTMENT");
  const waiting = visit("waiting", "Benito Next Reyes", "WAITING", 70, 3);
  waiting.queue.priority = { id: "priority-waiting", category: "PERSON_WITH_DISABILITY", status: "PENDING" };
  const called = visit("called", "Celine Called Cruz", "CALLED", 2, 4);
  called.source = "ONLINE";
  called.queue.calledAt = `${today}T09:00:00+08:00`;
  const regular = visit("regular", "Diego Regular Ramos", "WAITING", 1, 5);
  const skipped = visit("skipped", "Elena Skipped Flores", "SKIPPED", 88, null);
  skipped.queue.priority = { id: "priority-skipped", category: "SENIOR_CITIZEN", status: "PENDING" };
  const finished = visit("finished", "Felipe Finished Lim", "COMPLETED", 3, null);
  const fixtures = [skipped, regular, waiting, appointment, finished, called, serving];
  const pastVisit = visit("past", "Paula Previous Aguilar", "WAITING", 50, 1);
  pastVisit.appointmentDate = "2026-10-29";
  pastVisit.queue.priority = { id: "priority-past", category: "PREGNANT", status: "PENDING" };
  const pastRows = [pastVisit, ...["CALLED", "SERVING", "SKIPPED", "COMPLETED"].map((status, index) => ({
    ...visit(`past-${status.toLowerCase()}`, `Past ${status.toLowerCase()} patient`, status, index + 51, null),
    appointmentDate: "2026-10-29", diagnosis: "Previously recorded diagnosis",
  })), { ...visit("past-unqueued", "Past unassigned patient", "WAITING", 0, null), appointmentDate: "2026-10-29", status: "CHECKED_IN", queue: null }];
  const latestHistoryDate = "2026-10-29";
  const olderHistoryDate = "2026-10-26";
  let historyRows = [{ ...finished, appointmentDate: latestHistoryDate, createdAt: `${today}T01:00:00.000Z` }, ...Array.from({ length: 24 }, (_, index) => {
    const status = ["COMPLETED", "CANCELLED", "NO_SHOW", "EXPIRED", "REJECTED"][index % 5];
    return {
      ...visit(`history-${index}`, `History Patient ${String.fromCharCode(65 + index)}`, status, index + 101, null),
      status, appointmentDate: index < 12 ? latestHistoryDate : olderHistoryDate,
      createdAt: new Date(Date.parse(`${today}T00:00:00.000Z`) - index * 1000).toISOString(),
    };
  })];
  const historyReads = [];
  const patientReads = [];
  let rows = [];
  let hasTodaySession = false;
  let pastReadGate = null;
  let releasePastRead;
  let queueStatusGate = null;
  let releaseQueueStatus;
  let refusePriority = true;
  let refuseClinicCancellation = true;
  let clinicDateCancelled = false;
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const patientVisit = url.pathname.match(/^\/api\/doctor\/appointments\/([^/]+)\/patient$/u);
    if (request.method() === "GET" && patientVisit) {
      patientReads.push(patientVisit[1]);
      const visit = historyRows.find((record) => record.id === patientVisit[1]);
      assert.ok(visit);
      return route.fulfill({ json: { patient: { ...visit.patient, latestAppointment: visit } } });
    }
    if (request.method() === "GET" && url.pathname === "/api/doctor/appointments") {
      if (url.searchParams.get("view") === "QUEUE_HISTORY_DAY") {
        const params = Object.fromEntries(url.searchParams);
        historyReads.push(params);
        assert.equal(params.pageSize, "10");
        const searchTokens = (params.search ?? "").toLowerCase().split(/\s+/u).filter(Boolean);
        const eligible = historyRows.filter((record) => record.bookingPath === "SCHEDULE" &&
          ["COMPLETED", "CANCELLED", "NO_SHOW", "EXPIRED", "REJECTED"].includes(record.status) &&
          record.appointmentDate <= today);
        const dates = [...new Set(eligible.map((record) => record.appointmentDate))].sort().reverse();
        const visitDate = params.date ?? dates[0] ?? null;
        const filtered = eligible.filter((record) => record.appointmentDate === visitDate &&
          searchTokens.every((token) => record.patient.name.toLowerCase().includes(token)))
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id));
        const pageNumber = Number(params.page ?? 1);
        const pageSize = Number(params.pageSize);
        return route.fulfill({ json: {
          visitDate,
          previousVisitDate: dates.find((date) => date < visitDate) ?? null,
          nextVisitDate: dates.findLast((date) => date > visitDate) ?? null,
          appointments: filtered.slice((pageNumber - 1) * pageSize, pageNumber * pageSize),
          summary: { total: filtered.length },
          pageInfo: { page: pageNumber, pageSize, total: filtered.length, pageCount: Math.max(1, Math.ceil(filtered.length / pageSize)) },
        } });
      }
      const date = url.searchParams.get("date");
      reads.push(date);
      if (date === "2026-10-29" && pastReadGate) await pastReadGate;
      return route.fulfill({ json: {
        appointments: date === today ? rows : date === "2026-10-29" ? pastRows : [],
        ...(date === today && { queueSession: hasTodaySession ? session : null, clinicDateCancelled }),
      } });
    }
    if (request.method() === "POST" && url.pathname === "/api/doctor/unavailability") {
      const input = request.postDataJSON();
      writes.push({ action: "clinic-cancellation", ...input });
      if (refuseClinicCancellation) {
        refuseClinicCancellation = false;
        return route.fulfill({ status: 409, json: { message: "Refresh the clinic and try again." } });
      }
      clinicDateCancelled = true;
      return route.fulfill({ status: 201, json: { cancelledAppointments: 2 } });
    }
    const queueStatus = url.pathname.match(/^\/api\/doctor\/queues\/(queue-[a-z]+)\/status$/u);
    if (queueStatus && request.method() === "PATCH") {
      const input = request.postDataJSON();
      writes.push({ action: "queue-status", id: queueStatus[1], ...input });
      if (queueStatusGate) await queueStatusGate;
      const record = rows.find((item) => item.queue?.id === queueStatus[1]);
      assert.ok(record, "A queue write must target a loaded fixture.");
      assert.equal(record.queue.lane, "SCHEDULE");
      if (input.status === "CALLED" && rows.some((item) => item.queue?.status === "SERVING")) return route.fulfill({ status: 409, json: { message: "Finish the current consultation first." } });
      record.queue.status = input.status;
      if (input.status === "SKIPPED") record.status = "NO_SHOW";
      if (input.status === "SERVING") record.status = "IN_CONSULTATION";
      if (input.status === "COMPLETED") record.status = "COMPLETED";
      return route.fulfill({ json: { queue: record.queue } });
    }
    const notification = url.pathname.match(/^\/api\/doctor\/queues\/(queue-[a-z]+)\/notify$/u);
    if (notification && request.method() === "POST") {
      const input = request.postDataJSON();
      writes.push({ action: "notification", id: notification[1], ...input });
      if (refuseNotification) return route.fulfill({ status: 422, json: { message: "SMS could not be sent. Check the patient contact number." } });
      const queue = rows.find((item) => item.queue.id === notification[1]).queue;
      const alreadyRequested = requestedSms.has(queue.id);
      requestedSms.add(queue.id);
      return route.fulfill({ json: { message: `SMS ${alreadyRequested ? "already " : ""}queued for queue #${queue.queueNumber}.`,
        queue: { ...queue, smsStatus: "PENDING", smsAlreadyRequested: alreadyRequested } } });
    }
    const priority = url.pathname.match(/^\/api\/doctor\/priority-requests\/(priority-[a-z]+)\/verify$/u);
    if (priority && request.method() === "PATCH") {
      const input = request.postDataJSON();
      writes.push({ action: "priority-verify", id: priority[1], ...input });
      if (refusePriority) { refusePriority = false; return route.fulfill({ status: 409, json: { message: "This claim is no longer reviewable." } }); }
      const record = rows.find((item) => item.queue.priority?.id === priority[1]);
      record.queue.priority.status = input.status;
      return route.fulfill({ json: { request: record.queue.priority } });
    }
    if (request.method() === "POST" && url.pathname === "/api/doctor/priority-requests") {
      const input = request.postDataJSON();
      writes.push({ action: "priority-create", ...input });
      const record = rows.find((item) => item.queue.id === input.queueEntryId);
      record.queue.priority = { id: `priority-${record.id}`, category: input.category, status: "PENDING" };
      return route.fulfill({ json: { request: record.queue.priority } });
    }
    if (request.method() === "PATCH" && url.pathname === "/api/doctor/queue-sessions/session-example/status") {
      const input = request.postDataJSON();
      writes.push({ action: "session-status", ...input });
      session.status = input.status;
      return route.fulfill({ json: { session } });
    }
    unexpected.push(`${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 500, json: { message: "Unexpected fixture request." } });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(`${origin}/secretary/queue`);
  await expect(page.getByRole("heading", { name: "Clinic queue", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No patients in this queue", exact: true })).toBeVisible();
  const dateField = page.getByLabel("Queue date", { exact: true });
  const callNext = page.getByRole("button", { name: "Call next patient", exact: true });
  await expect(dateField).toHaveCount(1);
  await expect(dateField).toHaveValue(today);
  await expect(callNext).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Register walk-in", exact: true })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Register walk-in", exact: true })).toHaveAttribute("href", "/secretary/walk-ins");
  await expect(page.getByText("Queue board", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/^Updated /u)).toHaveCount(0);
  await page.screenshot({ path: path.join(temporaryDirectory, "secretary-queue-empty-desktop.png"), fullPage: true });

  const pause = page.getByRole("button", { name: "Pause", exact: true });
  const resume = page.getByRole("button", { name: "Resume", exact: true });
  await expect(pause).toHaveCount(0);
  hasTodaySession = true;
  await page.reload();
  await pause.click();
  await expect(resume).toBeVisible();
  await expect(pause).toHaveCount(0);
  await page.reload();
  await expect(resume).toBeVisible();
  await resume.click();
  await expect(pause).toBeVisible();
  await expect(page.getByRole("heading", { name: "No patients in this queue", exact: true })).toBeVisible();

  rows = fixtures;
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("queue-fixture-refresh")));
  const row = (name) => page.getByRole("article").filter({ has: page.getByRole("heading", { name, exact: true }) });
  const waitingRow = row(waiting.patient.name);
  const servingRow = row(serving.patient.name);
  await expect(waitingRow).toBeVisible();
  await expect(page.getByRole("heading", { name: serving.patient.name, exact: true })).toHaveCount(1);
  await expect(page.getByText(serving.patient.name, { exact: true })).toHaveCount(1);
  await expect(page.getByText(appointment.patient.name, { exact: true })).toHaveCount(0);
  assert.deepEqual(await page.getByRole("article").getByRole("heading").allTextContents(), [serving.patient.name, waiting.patient.name, called.patient.name, regular.patient.name, skipped.patient.name], "Active schedule rows follow server positions while skipped visits keep their recall action.");
  await expect(page.getByText(finished.patient.name, { exact: true })).toHaveCount(0);
  await expect(waitingRow.getByText("Next up", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("article").getByText("WAITING", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("article").getByText(/^(?:Person with disability|Senior citizen|Pregnant) · (?:Pending|Priority|Not approved)$/iu)).toHaveCount(0);
  await expect(page.getByRole("article").getByText("09:00 - 09:30", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("article").getByText(/^Position \d+$/u)).toHaveCount(0);
  await expect(servingRow.getByText("Now serving", { exact: true })).toBeVisible();
  await expect(row(called.patient.name).getByText("CALLED", { exact: true })).toBeVisible();
  await expect(callNext).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Next patient is in Appointments", exact: true })).toHaveAttribute("href", "/secretary/appointments");
  await expect(waitingRow.locator("summary")).toHaveAttribute("aria-label", `Actions for ${waiting.patient.name}`);
  await expect(waitingRow.locator("summary")).toHaveText("");
  await expect(waitingRow.locator("summary svg")).toBeVisible();
  await expect(waitingRow.locator("summary")).toBeVisible();
  await expect(waitingRow.getByRole("button", { name: "No show", exact: true })).toBeHidden();
  await expect(waitingRow.getByRole("button", { name: "Cancel visit", exact: true })).toBeHidden();
  await expect(row(skipped.patient.name).getByRole("button", { name: "Recall patient", exact: true })).toBeHidden();
  await expect(servingRow.getByRole("button", { name: "Complete", exact: true })).toHaveCount(0);
  await expect(servingRow.getByRole("button", { name: "Finish", exact: true })).toBeVisible();
  await expect(row(called.patient.name).getByRole("button", { name: "Serve now", exact: true })).toBeVisible();
  await expect(waitingRow.getByRole("button", { name: "Notify patient", exact: true })).toBeHidden();
  await waitingRow.locator("summary").click();
  await expect(waitingRow.getByRole("button", { name: "Call patient", exact: true })).toHaveCount(0);
  await expect(waitingRow.getByRole("button", { name: "No show", exact: true })).toBeVisible();
  await expect(waitingRow.getByRole("button", { name: "Cancel visit", exact: true })).toHaveCount(0);
  const writesBeforeNotification = writes.length;
  await waitingRow.getByRole("button", { name: "Notify patient", exact: true })
    .evaluate((button) => { button.click(); button.click(); });
  await expect(page.getByText(`SMS queued for queue #${waiting.queue.queueNumber}.`, { exact: true })).toBeVisible();
  await expect(waitingRow.locator("details")).not.toHaveAttribute("open", "");
  assert.deepEqual(writes.slice(writesBeforeNotification), [{ action: "notification", id: "queue-waiting", noticeType: "TURN" }]);
  refuseNotification = true;
  await waitingRow.locator("summary").click();
  await waitingRow.getByRole("button", { name: "Notify patient", exact: true }).click();
  await expect(page.getByText("SMS could not be sent. Check the patient contact number.", { exact: true })).toBeVisible();
  await expect(page.getByText(`SMS queued for queue #${waiting.queue.queueNumber}.`, { exact: true })).toHaveCount(0);
  refuseNotification = false;
  await waitingRow.getByRole("button", { name: "Notify patient", exact: true }).click();
  await expect(page.getByText(`SMS already queued for queue #${waiting.queue.queueNumber}.`, { exact: true })).toBeVisible();
  await waitingRow.locator("summary").click();
  const note = waitingRow.getByPlaceholder("ID or record checked");
  await expect(waitingRow.getByRole("button", { name: "Reject", exact: true })).toBeDisabled();
  await note.fill("Physical ID checked");
  await expect(waitingRow.getByRole("button", { name: "Reject", exact: true })).toBeEnabled();
  await waitingRow.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText("This claim is no longer reviewable.", { exact: true })).toBeVisible();
  await expect(note).toHaveValue("Physical ID checked");
  await waitingRow.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(waitingRow.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  assert.deepEqual(writes.at(-1), { action: "priority-verify", id: "priority-waiting", status: "APPROVED", verificationNote: "Physical ID checked" });
  await row(skipped.patient.name).locator("summary").click();
  await expect(row(skipped.patient.name).getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await expect(row(skipped.patient.name).getByRole("button", { name: "Recall patient", exact: true })).toBeVisible();
  await expect(row(skipped.patient.name).getByRole("button", { name: "Recall patient", exact: true })).toBeDisabled();
  await row(skipped.patient.name).locator("summary").click();

  // One call control follows the global next patient while every row keeps a quiet exception action.
  rows = fixtures.filter((item) => item.id !== appointment.id);
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("queue-fixture-refresh")));
  await expect(waitingRow.getByText("Next up", { exact: true })).toBeVisible();
  await expect(callNext).toHaveCount(1);
  await expect(callNext).toBeDisabled();
  await expect(page.getByRole("link", { name: "Next patient is in Appointments", exact: true })).toHaveCount(0);

  const availableRows = fixtures.filter((item) => ![serving.id, appointment.id, called.id].includes(item.id));
  const hiddenCalled = { ...appointment, queue: { ...appointment.queue, status: "CALLED" } };
  rows = [...availableRows, hiddenCalled];
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("queue-fixture-refresh")));
  await expect(servingRow).toHaveCount(0);
  await expect(row(called.patient.name)).toHaveCount(0);
  await expect(callNext).toBeDisabled();

  rows = availableRows;
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("queue-fixture-refresh")));
  await expect(callNext).toBeEnabled();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeVisible();
  await expect(callNext).toBeDisabled();
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(callNext).toBeEnabled();
  session.status = "CLOSED";
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("queue-fixture-refresh")));
  await expect(page.getByText("CLOSED", { exact: true })).toBeVisible();
  await expect(callNext).toBeDisabled();
  session.status = "OPEN";
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("queue-fixture-refresh")));
  await expect(callNext).toBeEnabled();

  rows = [skipped, finished];
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("queue-fixture-refresh")));
  await expect(waitingRow).toHaveCount(0);
  await expect(callNext).toHaveCount(0);
  await row(skipped.patient.name).locator("summary").click();
  await expect(row(skipped.patient.name).getByRole("button", { name: "Recall patient", exact: true })).toBeEnabled();
  await row(skipped.patient.name).locator("summary").click();

  rows = availableRows;
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("queue-fixture-refresh")));
  await expect(callNext).toBeEnabled();
  await waitingRow.locator("summary").click();
  // Another workstation starts a consultation after this browser's last refresh.
  rows = [...availableRows, serving];
  await callNext.click();
  await expect(page.getByText("Finish the current consultation first.", { exact: true })).toBeVisible();
  await expect(waitingRow.getByRole("button", { name: "No show", exact: true })).toBeVisible();
  await waitingRow.locator("summary").click();
  await expect(waitingRow.getByRole("button", { name: "No show", exact: true })).toBeHidden();
  await expect(waitingRow.getByRole("button", { name: "Cancel visit", exact: true })).toBeHidden();

  // A successful primary call becomes Serve now and cannot be submitted twice while pending.
  rows = availableRows;
  queueStatusGate = new Promise((resolve) => { releaseQueueStatus = resolve; });
  const callsBeforePending = writes.filter((item) => item.action === "queue-status").length;
  const pendingCallButton = await callNext.elementHandle();
  await expect(waitingRow.getByText("Next up", { exact: true })).toBeVisible();
  await callNext.evaluate((button) => { button.click(); button.click(); });
  await expect.poll(() => writes.filter((item) => item.action === "queue-status").length).toBe(callsBeforePending + 1);
  await expect.poll(() => pendingCallButton.isDisabled()).toBe(true);
  await row(regular.patient.name).locator("summary").click();
  await expect(row(regular.patient.name).getByRole("button", { name: "Call patient", exact: true })).toHaveCount(0);
  await row(regular.patient.name).locator("summary").click();
  await row(skipped.patient.name).locator("summary").click();
  await expect(row(skipped.patient.name).getByRole("button", { name: "Recall patient", exact: true })).toBeDisabled();
  await row(skipped.patient.name).locator("summary").click();
  assert.equal(writes.filter((item) => item.action === "queue-status").length, callsBeforePending + 1, "Repeated call clicks must issue one write while the first call is pending.");
  releaseQueueStatus();
  queueStatusGate = null;
  await expect(waitingRow.getByRole("button", { name: "Serve now", exact: true })).toBeVisible();
  await expect(waitingRow.getByRole("button", { name: "Call patient", exact: true })).toHaveCount(0);
  await expect(callNext).toBeDisabled();
  assert.deepEqual(writes.filter((item) => item.action === "queue-status").at(-1), { action: "queue-status", id: "queue-waiting", status: "CALLED" });
  await waitingRow.getByRole("button", { name: "Serve now", exact: true }).click();
  await expect(waitingRow.getByRole("button", { name: "Complete", exact: true })).toHaveCount(0);
  await expect(waitingRow.getByRole("button", { name: "Finish", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: waiting.patient.name, exact: true })).toHaveCount(1);
  await expect(page.getByText(waiting.patient.name, { exact: true })).toHaveCount(1);
  assert.deepEqual(writes.filter((item) => item.action === "queue-status").map((item) => item.status), ["CALLED", "CALLED", "SERVING"]);

  const regularRow = row(regular.patient.name);
  await regularRow.locator("summary").click();
  await regularRow.getByRole("button", { name: "Add priority", exact: true }).click();
  assert.deepEqual(writes.at(-1), { action: "priority-create", queueEntryId: "queue-regular", category: "SENIOR_CITIZEN" });
  await expect(regularRow.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
  await regularRow.locator("summary").click();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await page.screenshot({ path: path.join(temporaryDirectory, "secretary-queue-desktop.png"), fullPage: true });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(dateField).toBeVisible();
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true, `${width}px queue layout must not overflow.`);
    await expect(regularRow.locator("summary svg")).toBeVisible();
    await regularRow.locator("summary").click();
    await expect(regularRow.getByRole("button", { name: "Notify patient", exact: true })).toBeVisible();
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true, "Expanded secondary controls must not overflow.");
    await page.screenshot({ path: path.join(temporaryDirectory, `secretary-queue-${width}.png`), fullPage: true });
    await regularRow.locator("summary").click();
  }

  // Queue history opens on the newest visit date and pages within the selected day.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.clock.pauseAt(new Date(`${today}T09:30:00+08:00`));
  const writesBeforeQueueHistory = writes.length;
  const queueTab = page.getByRole("tab", { name: "Queue", exact: true });
  const historyTab = page.getByRole("tab", { name: "History", exact: true });
  await expect(queueTab).toHaveAttribute("aria-selected", "true");
  await queueTab.focus();
  await queueTab.press("Home");
  await expect(waitingRow).toBeVisible();
  await queueTab.press("ArrowRight");
  await expect(historyTab).toBeFocused();
  await expect(historyTab).toHaveAttribute("aria-selected", "true");
  const historyPanel = page.getByRole("tabpanel", { name: "History", exact: true });
  await expect(historyPanel).toBeVisible();
  await expect(page.getByText("Loading queue history...", { exact: true })).toBeVisible();
  await page.clock.runFor(300);
  const historyTable = historyPanel.getByRole("table", { name: "Past clinic queue visits", exact: true });
  const patientSearch = historyPanel.getByRole("searchbox", { name: "Patient", exact: true });
  const historyDate = historyPanel.getByLabel("Visit date", { exact: true });
  const previousDay = historyPanel.getByRole("button", { name: "Previous visit day", exact: true });
  const nextDay = historyPanel.getByRole("button", { name: "Next visit day", exact: true });
  const nextHistory = historyPanel.getByRole("button", { name: "Next page of queue history", exact: true });
  const previousHistory = historyPanel.getByRole("button", { name: "Previous page of queue history", exact: true });
  await expect(historyTable).toBeVisible();
  await historyTab.press("End");
  await expect(historyTable).toBeVisible();
  await expect(historyTable.getByRole("row")).toHaveCount(11);
  await expect(historyTable.getByRole("columnheader")).toHaveText(["Queue no.", "Patient", "Status"]);
  await expect(historyTable.getByRole("rowheader").filter({ hasText: finished.patient.name })).toBeVisible();
  await historyTable.getByRole("button", { name: finished.patient.name, exact: true }).click();
  const patientDialog = page.getByRole("dialog", { name: finished.patient.name, exact: true });
  await expect(patientDialog.getByRole("heading", { name: "Personal details", exact: true })).toBeVisible();
  assert.deepEqual(patientReads, [finished.id]);
  await patientDialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(historyTable.getByText("History Patient M", { exact: true })).toHaveCount(0);
  await expect(historyPanel.getByRole("heading", { name: "October 29, 2026", exact: true })).toBeVisible();
  await expect(historyDate).toHaveValue(latestHistoryDate);
  await expect(historyDate).toHaveAttribute("max", today);
  await expect(historyPanel.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await expect(previousHistory).toBeDisabled();
  await expect(nextHistory).toBeEnabled();
  await expect(previousDay).toBeEnabled();
  await expect(nextDay).toBeDisabled();
  await expect(historyPanel.locator("summary")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(?:Call|Recall|Notify|No show|Cancel|Add priority|Approve|Reject|Serve|Record|Pause|Resume)/u })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Register walk-in", exact: true })).toHaveCount(0);
  await expect(page.getByRole("article")).toHaveCount(0);
  assert.deepEqual(historyReads[0], { view: "QUEUE_HISTORY_DAY", page: "1", pageSize: "10" });
  await page.screenshot({ path: path.join(temporaryDirectory, "secretary-queue-history-desktop.png"), fullPage: true });

  await nextHistory.click();
  await page.clock.runFor(300);
  await expect(historyPanel.getByText("Page 2 of 2", { exact: true })).toBeVisible();
  await expect(historyTable.getByRole("rowheader")).toHaveCount(3);
  await expect(historyTable.getByText("History Patient M", { exact: true })).toHaveCount(0);
  await expect(previousHistory).toBeEnabled();
  const readsBeforeSearch = historyReads.length;
  await patientSearch.fill("History");
  await patientSearch.fill("History Patient");
  await expect(historyTable).toHaveCount(0);
  await page.clock.runFor(200);
  assert.equal(historyReads.length, readsBeforeSearch, "Typing must wait briefly before requesting a filtered page.");
  await page.clock.runFor(100);
  await expect(historyPanel.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  assert.equal(historyReads.length, readsBeforeSearch + 1, "Rapid search edits must issue one request for the final name.");
  assert.deepEqual(historyReads.at(-1), { view: "QUEUE_HISTORY_DAY", page: "1", pageSize: "10", date: latestHistoryDate, search: "History Patient" });
  await expect(historyTable.getByRole("rowheader")).toHaveCount(10);
  await expect(historyTable.getByRole("rowheader").filter({ hasText: finished.patient.name })).toHaveCount(0);

  await nextHistory.click();
  await page.clock.runFor(300);
  await expect(historyPanel.getByText("Page 2 of 2", { exact: true })).toBeVisible();
  await previousDay.click();
  await page.clock.runFor(300);
  await expect(historyDate).toHaveValue(olderHistoryDate);
  await expect(historyPanel.getByRole("heading", { name: "October 26, 2026", exact: true })).toBeVisible();
  await expect(historyPanel.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  assert.deepEqual(historyReads.at(-1), { view: "QUEUE_HISTORY_DAY", page: "1", pageSize: "10", date: olderHistoryDate, search: "History Patient" });
  await expect(previousDay).toBeDisabled();
  await expect(nextDay).toBeEnabled();
  await expect(historyTable.getByRole("rowheader").first()).toContainText("History Patient M");
  await nextHistory.click();
  await page.clock.runFor(300);
  await expect(historyPanel.getByText("Page 2 of 2", { exact: true })).toBeVisible();
  await expect(historyTable.getByRole("rowheader")).toHaveCount(2);
  await expect(nextHistory).toBeDisabled();

  await page.setViewportSize({ width: 320, height: 844 });
  await expect(patientSearch).toBeVisible();
  await expect(historyDate).toBeVisible();
  assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true, "320px queue history must keep horizontal scrolling inside its table.");
  await page.screenshot({ path: path.join(temporaryDirectory, "secretary-queue-history-320.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await patientSearch.fill("No matching person");
  await page.clock.runFor(300);
  await expect(historyPanel.getByRole("heading", { name: "No matching queue visits", exact: true })).toBeVisible();
  await historyPanel.getByRole("button", { name: "Clear search", exact: true }).click();
  await page.clock.runFor(300);
  await expect(patientSearch).toHaveValue("");
  await expect(historyDate).toHaveValue(olderHistoryDate);
  await expect(historyPanel.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await historyDate.fill("2026-10-28");
  await page.clock.runFor(300);
  await expect(historyPanel.getByRole("heading", { name: "No queue visits on this date", exact: true })).toBeVisible();
  await expect(historyTable).toHaveCount(0);
  await nextDay.click();
  await page.clock.runFor(300);
  await expect(historyDate).toHaveValue(latestHistoryDate);
  await expect(historyPanel.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await nextHistory.click();
  await page.clock.runFor(300);
  await expect(historyPanel.getByText("Page 2 of 2", { exact: true })).toBeVisible();
  historyRows = historyRows.filter((record, index) => index < 8 || record.appointmentDate !== latestHistoryDate);
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("queue-fixture-refresh")));
  await expect(historyPanel.getByText("Loading queue history...", { exact: true })).toBeVisible();
  await page.clock.runFor(300);
  await expect(historyPanel.getByText("Page 1 of 1", { exact: true })).toBeVisible();
  await expect(historyTable.getByRole("rowheader")).toHaveCount(8);
  await expect(nextHistory).toBeDisabled();
  await expect(previousHistory).toBeDisabled();
  assert.deepEqual(historyReads.at(-1), { view: "QUEUE_HISTORY_DAY", page: "1", pageSize: "10", date: latestHistoryDate }, "Refresh must return to the remaining page of the selected day.");
  assert.equal(writes.length, writesBeforeQueueHistory, "History searching, paging, and refreshing must not issue any clinical writes.");

  await historyTab.focus();
  await historyTab.press("Home");
  await expect(queueTab).toBeFocused();
  await expect(queueTab).toHaveAttribute("aria-selected", "true");
  await expect(waitingRow).toBeVisible();
  await queueTab.press("End");
  await expect(historyTab).toBeFocused();
  await expect(historyTab).toHaveAttribute("aria-selected", "true");
  await page.clock.runFor(300);
  await expect(historyPanel.getByText("Page 1 of 1", { exact: true })).toBeVisible();
  await historyTab.press("ArrowLeft");
  await expect(queueTab).toBeFocused();
  await expect(queueTab).toHaveAttribute("aria-selected", "true");
  await expect(waitingRow).toBeVisible();

  pastReadGate = new Promise((resolve) => { releasePastRead = resolve; });
  const writesBeforeHistory = writes.length;
  await dateField.fill("2026-10-29");
  await expect(page.getByText("Loading queue...", { exact: true })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  assert.equal(await callNext.evaluateAll((buttons) => buttons.every((button) => button.disabled)), true, "A date change must not leave an enabled call action for stale records.");
  releasePastRead();
  await expect(row(pastVisit.patient.name)).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(pastRows.length - 1);
  await expect(page.getByText("Past queue · View only", { exact: true })).toBeVisible();
  await expect(page.getByRole("button").and(page.locator(':not([aria-haspopup="dialog"])'))).toHaveCount(0);
  await expect(page.locator("summary")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Register walk-in", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Review priority claims", exact: true })).toHaveCount(0);
  await expect(dateField).toBeEnabled();
  for (const status of ["PAUSED", "CLOSED"]) {
    session.status = status;
    await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("queue-fixture-refresh")));
    await expect(page.getByText(status, { exact: true })).toBeVisible();
    await expect(page.getByRole("button").and(page.locator(':not([aria-haspopup="dialog"])'))).toHaveCount(0);
  }
  assert.equal(writes.length, writesBeforeHistory, "Past queue browsing must not issue queue, priority, notification, session or assignment writes.");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: path.join(temporaryDirectory, "secretary-queue-past-read-only.png"), fullPage: true });
  await dateField.fill("2026-11-01");
  await expect(page.getByRole("heading", { name: "No patients in this queue", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Register walk-in", exact: true })).toHaveCount(1);
  assert.equal(reads.at(-1), "2026-11-01");

  session.status = "OPEN";
  await dateField.fill(today);
  await expect(waitingRow.getByRole("button", { name: "Complete", exact: true })).toHaveCount(0);
  await expect(waitingRow.getByRole("button", { name: "Finish", exact: true })).toBeVisible();
  await expect(regularRow.getByRole("button", { name: "Call patient", exact: true })).toBeHidden();
  await expect(callNext).toHaveCount(1);
  await expect(callNext).toBeDisabled();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Register walk-in", exact: true })).toBeVisible();
  await page.clock.setSystemTime(new Date("2026-10-31T00:00:01+08:00"));
  await page.clock.fastForward(30_001);
  await expect(page.getByText("Past queue · View only", { exact: true })).toBeVisible();
  await expect(page.getByRole("button").and(page.locator(':not([aria-haspopup="dialog"])'))).toHaveCount(0);
  await expect(page.locator("summary")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Register walk-in", exact: true })).toHaveCount(0);
  await expect(dateField).toHaveValue(today);
  assert.equal(writes.length, writesBeforeHistory, "Crossing hospital midnight must leave the former day's records read-only.");
  await page.clock.setSystemTime(new Date(`${today}T10:00:00+08:00`));
  await page.clock.fastForward(30_001);
  await waitingRow.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(waitingRow).toHaveCount(0);
  assert.deepEqual(writes.at(-1), { action: "queue-status", id: "queue-waiting", status: "COMPLETED" });
  await regularRow.locator("summary").click();
  await regularRow.getByRole("button", { name: "No show", exact: true }).click();
  await expect(page.getByText(`Queue number ${regular.queue.queueNumber} marked as no show.`, { exact: true })).toBeVisible();
  assert.deepEqual(writes.at(-1), { action: "queue-status", id: "queue-regular", status: "SKIPPED" });
  await expect(regularRow.getByRole("button", { name: "Recall patient", exact: true })).toBeEnabled();

  rows = [called, regular];
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("queue-fixture-refresh")));
  const calledRow = row(called.patient.name);
  await calledRow.locator("summary").click();
  await calledRow.getByRole("button", { name: "No show", exact: true }).click();
  const absenceDialog = page.getByRole("alertdialog", { name: "Confirm no-show?" });
  const beforeConfirmation = writes.length;
  await expect(absenceDialog).toContainText(called.patient.name);
  await expect(absenceDialog.getByRole("button", { name: "Keep in queue" })).toBeFocused();
  await absenceDialog.getByRole("button", { name: "Keep in queue" }).click();
  assert.equal(writes.length, beforeConfirmation);
  await calledRow.getByRole("button", { name: "No show", exact: true }).click();
  await absenceDialog.getByRole("button", { name: "Confirm no-show", exact: true }).click();
  await expect(absenceDialog).toHaveCount(0);
  assert.deepEqual(writes.at(-1), { action: "queue-status", id: "queue-called", status: "SKIPPED", confirmAbsence: true });
  await expect(calledRow.getByRole("button", { name: "Recall patient", exact: true })).toBeEnabled();

  rows = [serving, skipped, appointment, regular];
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("queue-fixture-refresh")));
  await expect(servingRow).toBeVisible();
  const cancelClinic = page.getByRole("button", { name: "Cancel clinic day", exact: true });
  await expect(page.getByText("OPEN", { exact: true })).toHaveCount(0);
  assert.equal(await pause.evaluate(button => button.nextElementSibling?.textContent), "Cancel clinic day");
  const writesBeforeCancellation = writes.length;
  await cancelClinic.click();
  const cancelDialog = page.getByRole("alertdialog", { name: "Cancel clinic day?" });
  const cancellationReason = cancelDialog.getByRole("textbox", { name: "Cancellation reason" });
  const confirmCancellation = cancelDialog.getByRole("button", { name: "Cancel clinic day" });
  await expect(cancelDialog).toContainText("October 30, 2026");
  await expect(cancelDialog.getByRole("button", { name: "Keep clinic open" })).toBeFocused();
  await expect(confirmCancellation).toBeDisabled();
  await cancellationReason.fill("  ");
  await expect(confirmCancellation).toBeDisabled();
  await cancelDialog.getByRole("button", { name: "Keep clinic open" }).click();
  assert.equal(writes.length, writesBeforeCancellation);
  await cancelClinic.click();
  await expect(cancellationReason).toHaveValue("");
  await cancellationReason.fill("  The doctor is unavailable.  ");
  await confirmCancellation.click();
  await expect(cancelDialog.getByRole("alert")).toHaveText("Refresh the clinic and try again.");
  await expect(cancellationReason).toHaveValue("  The doctor is unavailable.  ");
  await confirmCancellation.click();
  await expect(cancelDialog).toHaveCount(0);
  assert.deepEqual(writes.at(-1), { action: "clinic-cancellation", exceptionDate: today, reason: "The doctor is unavailable." });
  await expect(page.getByText("Clinic cancelled", { exact: true })).toBeVisible();
  await expect(pause).toHaveCount(0);
  await expect(cancelClinic).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Register walk-in" })).toHaveCount(0);
  await expect(regularRow).toHaveCount(0);
  await expect(servingRow.getByRole("button", { name: "Finish" })).toBeEnabled();
  await servingRow.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByRole("heading", { name: "Clinic closed for this date" })).toBeVisible();
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  process.stdout.write(`Secretary queue UI passed: live call/serve and priority controls, read-only daily history with per-day pagination and debounced search, keyboard tabs, page clamping, past-date/midnight guards, and 390/320px layouts. Screenshots: ${temporaryDirectory}\n`);
} finally {
  await browser?.close();
  await server.close();
}
