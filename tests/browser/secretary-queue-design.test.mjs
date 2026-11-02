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
  let rows = [];
  let pastReadGate = null;
  let releasePastRead;
  let refusePriority = true;
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname === "/api/doctor/appointments") {
      const date = url.searchParams.get("date");
      reads.push(date);
      if (date === "2026-10-29" && pastReadGate) await pastReadGate;
      return route.fulfill({ json: { appointments: date === today ? rows : date === "2026-10-29" ? pastRows : [] } });
    }
    const queueStatus = url.pathname.match(/^\/api\/doctor\/queues\/(queue-[a-z]+)\/status$/u);
    if (queueStatus && request.method() === "PATCH") {
      const input = request.postDataJSON();
      writes.push({ action: "queue-status", id: queueStatus[1], ...input });
      const record = rows.find((item) => item.queue?.id === queueStatus[1]);
      assert.ok(record, "A queue write must target a loaded fixture.");
      assert.equal(record.queue.lane, "SCHEDULE");
      if (input.status === "CALLED" && rows.some((item) => item.queue?.status === "SERVING")) return route.fulfill({ status: 409, json: { message: "Finish the current consultation first." } });
      record.queue.status = input.status;
      if (input.status === "SERVING") record.status = "IN_CONSULTATION";
      return route.fulfill({ json: { queue: record.queue } });
    }
    const notification = url.pathname.match(/^\/api\/doctor\/queues\/(queue-[a-z]+)\/notify$/u);
    if (notification && request.method() === "POST") {
      const input = request.postDataJSON();
      writes.push({ action: "notification", id: notification[1], ...input });
      return route.fulfill({ json: { queue: rows.find((item) => item.queue.id === notification[1]).queue } });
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
  await expect(dateField).toHaveCount(1);
  await expect(dateField).toHaveValue(today);
  await expect(page.getByRole("link", { name: "Register walk-in", exact: true })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Register walk-in", exact: true })).toHaveAttribute("href", "/secretary/walk-ins");
  await expect(page.getByText("Queue board", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/^Updated /u)).toHaveCount(0);
  await page.screenshot({ path: path.join(temporaryDirectory, "secretary-queue-empty-desktop.png"), fullPage: true });

  rows = fixtures;
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("queue-fixture-refresh")));
  const row = (name) => page.getByRole("article").filter({ has: page.getByRole("heading", { name, exact: true }) });
  const waitingRow = row(waiting.patient.name);
  const servingRow = row(serving.patient.name);
  await expect(waitingRow).toBeVisible();
  await expect(page.getByRole("heading", { name: serving.patient.name, exact: true })).toHaveCount(1);
  await expect(page.getByText(serving.patient.name, { exact: true })).toHaveCount(1);
  await expect(page.getByText(appointment.patient.name, { exact: true })).toHaveCount(0);
  assert.deepEqual(await page.getByRole("article").getByRole("heading").allTextContents(), [serving.patient.name, waiting.patient.name, called.patient.name, regular.patient.name, finished.patient.name, skipped.patient.name], "Schedule rows follow the global server positions, then terminal queue numbers.");
  await expect(waitingRow.getByText("Next up", { exact: true })).toHaveCount(0);
  await expect(servingRow.getByRole("button", { name: "Complete", exact: true })).toHaveCount(0);
  await expect(servingRow.getByText("The doctor will save the diagnosis and finish this visit.", { exact: true })).toBeVisible();
  await expect(row(called.patient.name).getByRole("button", { name: "Serve now", exact: true })).toBeVisible();
  await expect(waitingRow.getByRole("button", { name: "Notify patient", exact: true })).toBeHidden();
  await waitingRow.locator("summary").click();
  await waitingRow.getByRole("button", { name: "Notify patient", exact: true }).click();
  assert.deepEqual(writes.at(-1), { action: "notification", id: "queue-waiting", noticeType: "TURN" });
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
  await expect(row(skipped.patient.name).getByRole("button", { name: "Call patient", exact: true })).toBeVisible();
  await row(skipped.patient.name).locator("summary").click();
  await waitingRow.getByRole("button", { name: "Call patient", exact: true }).click();
  await expect(page.getByText("Finish the current consultation first.", { exact: true })).toBeVisible();
  await expect(waitingRow.getByRole("button", { name: "Call patient", exact: true })).toBeVisible();

  // Once the current consultation finishes elsewhere, the same Call action proceeds to Serve now.
  rows = fixtures.filter((item) => ![serving.id, appointment.id, called.id].includes(item.id));
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("queue-fixture-refresh")));
  await expect(waitingRow.getByText("Next up", { exact: true })).toBeVisible();
  await waitingRow.getByRole("button", { name: "Call patient", exact: true }).click();
  await expect(waitingRow.getByRole("button", { name: "Serve now", exact: true })).toBeVisible();
  await expect(waitingRow.getByRole("button", { name: "Call patient", exact: true })).toHaveCount(0);
  await waitingRow.getByRole("button", { name: "Serve now", exact: true }).click();
  await expect(waitingRow.getByRole("button", { name: "Complete", exact: true })).toHaveCount(0);
  await expect(waitingRow.getByText("The doctor will save the diagnosis and finish this visit.", { exact: true })).toBeVisible();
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
    await regularRow.locator("summary").click();
    await expect(regularRow.getByRole("button", { name: "Notify patient", exact: true })).toBeVisible();
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true, "Expanded secondary controls must not overflow.");
    await page.screenshot({ path: path.join(temporaryDirectory, `secretary-queue-${width}.png`), fullPage: true });
    await regularRow.locator("summary").click();
  }

  pastReadGate = new Promise((resolve) => { releasePastRead = resolve; });
  const writesBeforeHistory = writes.length;
  await dateField.fill("2026-10-29");
  await expect(page.getByText("Loading queue...", { exact: true })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  releasePastRead();
  await expect(row(pastVisit.patient.name)).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(pastRows.length);
  await expect(page.getByText("Past queue · View only", { exact: true })).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(0);
  await expect(page.locator("summary")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Register walk-in", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Review priority claims", exact: true })).toHaveCount(0);
  await expect(dateField).toBeEnabled();
  for (const status of ["PAUSED", "CLOSED"]) {
    session.status = status;
    await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("queue-fixture-refresh")));
    await expect(page.getByText(status, { exact: true })).toBeVisible();
    await expect(page.getByRole("button")).toHaveCount(0);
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
  await expect(waitingRow.getByText("The doctor will save the diagnosis and finish this visit.", { exact: true })).toBeVisible();
  await expect(regularRow.getByRole("button", { name: "Call patient", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Register walk-in", exact: true })).toBeVisible();
  await page.clock.setSystemTime(new Date("2026-10-31T00:00:01+08:00"));
  await page.clock.fastForward(30_001);
  await expect(page.getByText("Past queue · View only", { exact: true })).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(0);
  await expect(page.locator("summary")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Register walk-in", exact: true })).toHaveCount(0);
  await expect(dateField).toHaveValue(today);
  assert.equal(writes.length, writesBeforeHistory, "Crossing hospital midnight must leave the former day's records read-only.");
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  process.stdout.write(`Secretary queue UI passed: schedule-only global order, one serving row, call/serve and priority guards, session controls, read-only past dates across all queue states, midnight rollover, stale-date loading and 390/320px layouts. Screenshots: ${temporaryDirectory}\n`);
} finally {
  await browser?.close();
  await server.close();
}
