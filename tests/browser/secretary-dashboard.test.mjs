// Run from the repository root: node tests/browser/secretary-dashboard.test.mjs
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
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter} from 'react-router-dom';
  import {SecretaryDashboard} from '/src/pages/doctor-secretary/SecretaryDashboard.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(
    <MemoryRouter><main className="mx-auto max-w-7xl p-4 sm:p-6"><SecretaryDashboard/></main></MemoryRouter>
  );
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/secretary-dashboard-browser"),
  plugins: [{
    name: "isolated-secretary-dashboard", enforce: "pre",
    resolveId(id) { if (id === "/secretary-dashboard-fixture.jsx") return "/__secretary-dashboard-fixture.jsx"; },
    load(id) {
      if (id === "/__secretary-dashboard-fixture.jsx") return entry;
      const normalized = id.replaceAll("\\", "/");
      if (normalized.endsWith("/contexts/AuthContext.jsx")) return `export function useAuth(){return {user:{firstName:'Emmanuel',displayName:'Emmanuel Example'}}}`;
      if (normalized.endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect} from 'react';
        export function useRealtimeRefresh(callback){useEffect(()=>{window.addEventListener('clinic:refresh',callback);return()=>window.removeEventListener('clinic:refresh',callback)},[callback])}
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/secretary/dashboard") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/secretary-dashboard-fixture.jsx"></script></body></html>'));
      });
    },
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
  const errors = [];
  const reads = [];
  const writes = [];
  page.on("pageerror", error => errors.push(error.message));
  const visit = (id, name, bookingPath, status, queueStatus = null, number = null, position = null, date = today, startTime = "09:00") => ({
    id, bookingPath, status, appointmentDate: date, startTime, endTime: `${startTime.slice(0, 2)}:30`,
    source: bookingPath === "SCHEDULE" ? "WALK_IN" : "ONLINE", reasonForVisit: "Follow-up consultation",
    patient: { id: `patient-${id}`, name, contactNumber: "09171234567", email: null },
    queue: queueStatus ? { id: `queue-${id}`, status: queueStatus, queueNumber: number, boardPosition: position, lane: bookingPath,
      session: { id: "session", status: "OPEN", currentlyServingNumber: 12 } } : null,
  });
  const current = visit("clinic-current", "Ana Reyes", "SCHEDULE", "IN_CONSULTATION", "SERVING", 12, 1);
  current.queue.session.status = "CLOSED";
  const waiting = [
    visit("clinic-first", "Bruno Lim", "SCHEDULE", "IN_QUEUE", "WAITING", 90, 3),
    visit("clinic-second", "Celine Santos", "SCHEDULE", "IN_QUEUE", "WAITING", 1, 4),
    visit("clinic-third", "Diego Cruz", "SCHEDULE", "IN_QUEUE", "WAITING", 2, 5),
    visit("clinic-fourth", "Elise Ramos", "SCHEDULE", "IN_QUEUE", "WAITING", 3, 6),
  ];
  waiting[0].source = "LEGACY_IMPORT";
  const bookedWaiting = visit("appointment-waiting", "Florence Tan", "APPOINTMENT", "IN_QUEUE", "WAITING", 981, 2, today, "11:00");
  bookedWaiting.source = "WALK_IN";
  const closedWaiting = visit("closed-waiting", "Closed clinic waiting", "SCHEDULE", "IN_QUEUE", "WAITING", 99, 0);
  const closedCalled = visit("closed-called", "Closed clinic called", "SCHEDULE", "IN_QUEUE", "CALLED", 98, 0);
  closedWaiting.queue.session.status = "CLOSED";
  closedCalled.queue.session.status = "CLOSED";
  const baselineToday = [
    waiting[2], closedWaiting, bookedWaiting, waiting[3], current, waiting[1], waiting[0], closedCalled,
    visit("booked-early", "Gabriel Ong", "APPOINTMENT", "CONFIRMED", null, null, null, today, "08:00"),
    visit("legacy-arrival", "Hazel Garcia", "APPOINTMENT", "CHECKED_IN", null, null, null, today, "10:00"),
    visit("legacy-pending", "Ian Co", "APPOINTMENT", "PENDING", null, null, null, today, "13:00"),
    visit("completed-booking", "Jade Navarro", "APPOINTMENT", "COMPLETED", "COMPLETED", 4, null),
    visit("completed-clinic", "Krista Flores", "SCHEDULE", "COMPLETED", "COMPLETED", 5, null),
    ...["CANCELLED", "REJECTED", "NO_SHOW", "EXPIRED"].map(status => visit(`excluded-${status}`, `Excluded ${status}`, "APPOINTMENT", status)),
    visit("other-date", "Old clinic patient", "SCHEDULE", "IN_CONSULTATION", "SERVING", 1, 0, "2026-10-28"),
    visit("old-completed", "Old completed booking", "APPOINTMENT", "COMPLETED", null, null, null, "2026-10-28"),
  ];
  const future = visit("future-one", "Lia Mendoza", "APPOINTMENT", "CONFIRMED", null, null, null, "2026-10-30");
  const baselineActive = [
    future, visit("future-two", "Marco Diaz", "APPOINTMENT", "PENDING", null, null, null, "2026-10-31"),
    bookedWaiting, visit("future-clinic", "Nina Torres", "SCHEDULE", "CONFIRMED", null, null, null, "2026-10-30"),
    visit("old-active", "Old booking", "APPOINTMENT", "CONFIRMED", null, null, null, "2026-10-28"),
    ...["COMPLETED", "CANCELLED", "REJECTED", "NO_SHOW", "EXPIRED"].map(status => visit(`future-${status}`, `Future ${status}`, "APPOINTMENT", status, null, null, null, "2026-11-01")),
  ];
  const claim = (id, status, canReview, queueDate = today) => ({ id, status, canReview, category: "SENIOR_CITIZEN", queue: { id: `queue-${id}`, queueDate } });
  const baselinePriority = [
    claim("first", "PENDING", true), claim("second", "PENDING", true),
    claim("not-reviewable", "PENDING", false), claim("old", "PENDING", true, "2026-10-28"),
    claim("approved", "APPROVED", true), { id: "missing-queue", status: "PENDING", canReview: true },
  ];
  const baselinePayments = [
    { id: "verify", status: "PENDING_VERIFICATION", isPosted: true },
    { id: "draft", status: "UNPAID", isPosted: false },
    { id: "posted", status: "UNPAID", isPosted: true },
    { id: "paid", status: "VERIFIED", isPosted: false },
    { id: "rejected", status: "REJECTED", isPosted: true },
  ];
  const emptyMedical = { requests: [], summary: { total: 0 } };
  const baseline = {
    active: baselineActive, today: baselineToday,
    medical: { requests: [
      ...["PENDING", "IN_REVIEW", "READY_FOR_RELEASE", "PENDING", "IN_REVIEW", "READY_FOR_RELEASE", "PENDING"].map((status, index) => ({ id: `medical-${index}`, status })),
      { id: "medical-released", status: "RELEASED" },
    ], summary: { total: 8 } },
    priority: baselinePriority, payments: baselinePayments, patients: { totalPatients: 205 },
  };
  let state = baseline;
  const failures = new Set();
  const sources = ["active", "today", "medical", "priority", "payments", "patients"];
  let gate = null;
  const sourceKey = url => {
    if (url.pathname === "/api/doctor/appointments") return url.searchParams.get("scope") === "ACTIVE" ? "active" : url.searchParams.get("view") === "TODAY" ? "today" : null;
    return ({ "/api/doctor/medical-requests": "medical", "/api/doctor/priority-requests": "priority", "/api/doctor/payments": "payments", "/api/doctor/patients": "patients" })[url.pathname] ?? null;
  };
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== "GET") {
      writes.push({ method: request.method(), path: url.pathname });
      return route.fulfill({ status: 405, json: { message: "Dashboard must not change records." } });
    }
    const source = sourceKey(url);
    assert.ok(sources.includes(source), "Secretary dashboard should use only its authorized data sources.");
    if (source === "patients") {
      assert.deepEqual(Object.fromEntries(url.searchParams), { records: "COMPLETED", summary: "true" });
    }
    if (source === "active") assert.equal(url.searchParams.has("view"), false);
    if (source === "today") assert.equal(url.searchParams.has("scope"), false);
    if (source === "priority") assert.equal(url.searchParams.get("status"), "PENDING");
    if (source === "medical") assert.equal(url.searchParams.has("status"), false);
    if (source === "priority") assert.equal(url.searchParams.get("date"), today);
    reads.push(source);
    const pending = gate;
    if (pending) await pending.promise;
    if (failures.has(source)) return route.fulfill({ status: 503, json: { message: "Isolated dashboard source is unavailable." } });
    const json = source === "active" || source === "today"
      ? { appointments: state[source], summary: { total: state[source].length } }
      : source === "medical" ? state.medical
        : source === "priority" ? { requests: state.priority } : source === "patients" ? state.patients : { payments: state.payments };
    return route.fulfill({ json });
  });
  const nextResponses = () => Promise.all(sources.map(source =>
    page.waitForResponse(response => response.request().method() === "GET" && sourceKey(new URL(response.url())) === source).then(response => response.finished()),
  ));
  const update = async () => {
    const responses = nextResponses();
    await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("clinic:refresh")));
    await responses;
  };
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/secretary/dashboard`);
  const overview = page.locator('dl[aria-label="Secretary clinic overview"]');
  const metric = label => overview.locator("dt").filter({ hasText: new RegExp(`^${label}$`) }).locator("xpath=following-sibling::dd[1]");
  const clinic = page.getByRole("region", { name: "Clinic queue", exact: true });
  const attention = page.getByRole("region", { name: "Needs attention", exact: true });
  const appointments = page.getByRole("region", { name: "Today’s appointments", exact: true });
  const taskCounts = {
    priority: attention.locator("#secretary-priority-count"),
    medical: attention.locator("#secretary-medical-count"),
    payments: attention.locator("#secretary-billing-count"),
  };
  const taskLinks = {
    priority: attention.getByRole("link", { name: "Priority reviews", exact: true }),
    medical: attention.getByRole("link", { name: "Certificates & Requests", exact: true }),
    payments: attention.getByRole("link", { name: "Billing and payments", exact: true }),
  };
  await expect(page.getByRole("heading", { level: 1, name: /Emmanuel/ })).toBeVisible();
  for (const [label, value] of [["Appointments today", "5"], ["Waiting in clinic", "4"], ["Total patients", "205"], ["Upcoming appointments", "2"]]) await expect(metric(label)).toHaveText(value);
  await expect(overview.getByText("Completed today", { exact: true })).toHaveCount(0);
  for (const [source, value] of [["priority", "2"], ["medical", "7"], ["payments", "2"]]) await expect(taskCounts[source]).toHaveText(value);
  await expect(taskLinks.priority).toHaveAttribute("href", "/secretary/priorities");
  await expect(taskLinks.medical).toHaveAttribute("href", "/secretary/medical-requests");
  await expect(taskLinks.payments).toHaveAttribute("href", "/secretary/payments");
  await expect(clinic.getByText("Ana Reyes", { exact: true })).toBeVisible();
  for (const person of waiting.slice(0, 3)) await expect(clinic.getByText(person.patient.name, { exact: true })).toBeVisible();
  for (const name of ["Elise Ramos", "Florence Tan", "Closed clinic waiting", "Closed clinic called", "Old clinic patient"]) await expect(clinic.getByText(name, { exact: true })).toHaveCount(0);
  const queueText = await clinic.innerText();
  assert.ok(queueText.indexOf("Bruno Lim") < queueText.indexOf("Celine Santos") && queueText.indexOf("Celine Santos") < queueText.indexOf("Diego Cruz"), "Clinic waiting order must follow board position rather than ticket number or source metadata.");
  for (const name of ["Florence Tan", "Gabriel Ong", "Hazel Garcia"]) await expect(appointments.getByText(name, { exact: true })).toBeVisible();
  for (const name of ["Ian Co", "Jade Navarro", "Ana Reyes"]) await expect(appointments.getByText(name, { exact: true })).toHaveCount(0);
  const appointmentText = await appointments.innerText();
  assert.ok(appointmentText.indexOf("Florence Tan") < appointmentText.indexOf("Gabriel Ong") && appointmentText.indexOf("Gabriel Ong") < appointmentText.indexOf("Hazel Garcia"), "Waiting appointments should precede unarrived reservations, then follow their start times.");
  await expect(appointments.getByRole("link", { name: "View appointments", exact: true })).toHaveAttribute("href", "/secretary/appointments");
  for (const [label, href] of [["Manage schedules", "/secretary/schedules"], ["Register walk-in", "/secretary/walk-ins"], ["Patient records", "/secretary/patients"]]) await expect(page.getByRole("link", { name: label, exact: true })).toHaveAttribute("href", href);
  await expect(page.getByRole("button", { name: /Refresh|Approve|Reject|Call patient|Serve now|Confirm/i })).toHaveCount(0);
  await expect(page.getByText(/^confirmed$/i)).toHaveCount(0);
  await expect(page.getByText(/^Updated\s/)).toHaveCount(0);
  const screenshots = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-secretary-dashboard-"));
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth) <= width + 1, `Secretary dashboard must fit ${width}px without horizontal scrolling.`);
    const sections = [clinic, attention, appointments, page.getByRole("region", { name: "Clinic tools", exact: true })];
    const boxes = await Promise.all(sections.map(section => section.boundingBox()));
    assert.ok(boxes.every(Boolean), "Every dashboard section must have a rendered layout box.");
    for (let index = 0; index < boxes.length; index++) {
      const box = boxes[index];
      for (const other of boxes.slice(index + 1)) {
        assert.ok(box.x + box.width <= other.x + 1 || other.x + other.width <= box.x + 1 || box.y + box.height <= other.y + 1 || other.y + other.height <= box.y + 1, `Dashboard sections must not overlap at ${width}px.`);
      }
      if (width < 768 && index < boxes.length - 1) {
        assert.ok(box.y + box.height <= boxes[index + 1].y + 1, "Mobile sections must read clinic queue, attention, appointments, then clinic tools.");
      }
    }
    await page.screenshot({ path: path.join(screenshots, `dashboard-${width}.png`), fullPage: true, animations: "disabled" });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Each failed source disables only the counts and panels that depend on it.
  const baselineMetrics = { "Appointments today": "5", "Waiting in clinic": "4", "Total patients": "205", "Upcoming appointments": "2" };
  for (const source of sources) {
    failures.clear();
    failures.add(source);
    await update();
    for (const [label, value] of Object.entries(baselineMetrics)) {
      const affected = source === "today" ? ["Appointments today", "Waiting in clinic"].includes(label)
        : source === "patients" ? label === "Total patients" : source === "active" && label === "Upcoming appointments";
      await expect(metric(label)).toHaveText(affected ? "—" : value);
    }
    for (const [task, value] of [["priority", "2"], ["medical", "7"], ["payments", "2"]]) {
      await expect(taskCounts[task]).toHaveText(source === task ? "—" : value);
      if (source === task) await expect(taskLinks[task]).toContainText(/unavailable/i);
    }
    if (source === "today") {
      await expect(clinic.getByText("Clinic queue unavailable", { exact: true })).toBeVisible();
      await expect(appointments.getByText("Appointments unavailable", { exact: true })).toBeVisible();
      await expect(clinic.getByText("No clinic consultation in progress", { exact: true })).toHaveCount(0);
      await expect(clinic.getByText("No patients waiting", { exact: true })).toHaveCount(0);
      await page.screenshot({ path: path.join(screenshots, "today-unavailable.png"), fullPage: true, animations: "disabled" });
    } else {
      await expect(clinic.getByText("Ana Reyes", { exact: true })).toBeVisible();
    }
    if (source === "payments") await page.screenshot({ path: path.join(screenshots, "billing-unavailable.png"), fullPage: true, animations: "disabled" });
  }

  failures.clear();
  state = { active: [], today: [], medical: emptyMedical, priority: [], payments: [], patients: { totalPatients: 0 } };
  await update();
  for (const label of Object.keys(baselineMetrics)) await expect(metric(label)).toHaveText("0");
  for (const counter of Object.values(taskCounts)) await expect(counter).toHaveText("0");
  await expect(clinic.getByText("No clinic consultation in progress", { exact: true })).toBeVisible();
  await expect(clinic.getByText("No patients waiting", { exact: true })).toBeVisible();
  await expect(appointments.getByText("No appointments left today", { exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.screenshot({ path: path.join(screenshots, "empty-dashboard.png"), fullPage: true, animations: "disabled" });

  // Automatic events share one in-flight update and apply a called clinic patient.
  state = { ...state, today: [
    visit("called-clinic", "Yara Perez", "SCHEDULE", "IN_QUEUE", "CALLED", 18, 1),
    visit("waiting-booking", "Waiting appointment", "APPOINTMENT", "IN_QUEUE", "WAITING", 983, 4, today, "10:00"),
    visit("called-booking", "Called appointment", "APPOINTMENT", "IN_QUEUE", "CALLED", 984, 3, today, "11:00"),
    visit("unarrived-booking", "Unarrived appointment", "APPOINTMENT", "CONFIRMED", null, null, null, today, "08:00"),
    visit("serving-booking", "Serving appointment", "APPOINTMENT", "IN_CONSULTATION", "SERVING", 985, 0, today, "12:00"),
  ] };
  let release;
  gate = { promise: new Promise(resolve => { release = resolve; }) };
  const beforeCoalescing = reads.length;
  const coalesced = nextResponses();
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("clinic:refresh")));
  await expect.poll(() => reads.length).toBe(beforeCoalescing + sources.length);
  await page.evaluate(() => {
    globalThis.dispatchEvent(new globalThis.Event("clinic:refresh"));
    globalThis.dispatchEvent(new globalThis.Event("clinic:refresh"));
    globalThis.document.dispatchEvent(new globalThis.Event("visibilitychange"));
  });
  release();
  gate = null;
  await coalesced;
  await expect(clinic.getByText("Yara Perez", { exact: true })).toBeVisible();
  await expect(metric("Waiting in clinic")).toHaveText("0");
  await expect(metric("Appointments today")).toHaveText("4");
  for (const name of ["Serving appointment", "Called appointment", "Waiting appointment"]) await expect(appointments.getByText(name, { exact: true })).toBeVisible();
  const liveAppointments = await appointments.innerText();
  assert.ok(liveAppointments.indexOf("Serving appointment") < liveAppointments.indexOf("Called appointment") && liveAppointments.indexOf("Called appointment") < liveAppointments.indexOf("Waiting appointment"), "Appointment preview must prioritize serving, called and waiting patients ahead of earlier unarrived reservations.");
  await expect(appointments.getByText("Unarrived appointment", { exact: true })).toHaveCount(0);
  for (const internalNumber of ["983", "984", "985"]) await expect(appointments.getByText(internalNumber, { exact: true })).toHaveCount(0);
  assert.equal(reads.length, beforeCoalescing + sources.length);

  // Hidden tabs do not poll; visibility return and the next visible interval refresh immediately.
  state = { ...state, active: [future], today: [visit("serving-appointment", "Zara Castillo", "APPOINTMENT", "IN_CONSULTATION", "SERVING", 982, 1)] };
  await page.evaluate(() => Object.defineProperty(globalThis.document, "visibilityState", { configurable: true, get: () => "hidden" }));
  const beforeHidden = reads.length;
  await page.clock.fastForward(30_000);
  assert.equal(reads.length, beforeHidden);
  await expect(appointments.getByText("Zara Castillo", { exact: true })).toHaveCount(0);
  const visibleResponses = nextResponses();
  await page.evaluate(() => {
    Object.defineProperty(globalThis.document, "visibilityState", { configurable: true, get: () => "visible" });
    globalThis.document.dispatchEvent(new globalThis.Event("visibilitychange"));
  });
  await visibleResponses;
  await expect(appointments.getByText("Zara Castillo", { exact: true })).toBeVisible();
  await expect(clinic.getByText("Zara Castillo", { exact: true })).toHaveCount(0);
  await expect(clinic.getByText("No clinic consultation in progress", { exact: true })).toBeVisible();
  await expect(metric("Appointments today")).toHaveText("1");
  await expect(metric("Upcoming appointments")).toHaveText("1");
  assert.equal(reads.length, beforeHidden + sources.length);
  state = { ...state, active: [future, baselineActive[1]] };
  await page.clock.fastForward(30_000);
  await expect.poll(() => reads.length).toBe(beforeHidden + 2 * sources.length);
  await expect(metric("Upcoming appointments")).toHaveText("2");
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
  console.log(`SCREENSHOTS: ${screenshots}`);
  console.log("PASS: secretary dashboard preserves lane-specific counts/order, actionable task predicates, independent failures, empty states and automatic updates at 1440/390/320px without writes.");
} finally {
  await browser?.close();
  await server.close();
}
