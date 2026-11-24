// Run from the repository root: node tests/browser/staff-dashboard.test.mjs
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
  import {StaffDashboard} from '/src/pages/opd-staff/StaffDashboard.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(
    <MemoryRouter><main className="mx-auto max-w-7xl p-4 sm:p-6"><StaffDashboard/></main></MemoryRouter>
  );
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/staff-dashboard-browser"),
  plugins: [{
    name: "isolated-staff-dashboard", enforce: "pre",
    resolveId(id) { if (id === "/staff-dashboard-fixture.jsx") return "/__staff-dashboard-fixture.jsx"; },
    load(id) {
      if (id === "/__staff-dashboard-fixture.jsx") return entry;
      const normalized = id.replaceAll("\\", "/");
      if (normalized.endsWith("/contexts/AuthContext.jsx")) return `export function useAuth(){return {user:{firstName:'Felix',displayName:'Felix Example',role:'OPD_STAFF'}}}`;
      if (normalized.endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect} from 'react';
        export function useRealtimeRefresh(callback){useEffect(()=>{window.addEventListener('clinic:refresh',callback);return()=>window.removeEventListener('clinic:refresh',callback)},[callback])}
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/staff/dashboard") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/staff-dashboard-fixture.jsx"></script></body></html>'));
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Singapore" });
  await page.clock.install({ time: new Date("2026-10-29T09:00:00+08:00") });
  await page.clock.pauseAt(new Date("2026-10-29T09:00:01+08:00"));
  const today = "2026-10-29";
  const tomorrow = "2026-10-30";
  const errors = [];
  const reads = [];
  const writes = [];
  page.on("pageerror", error => errors.push(error.message));
  const visit = (id, name, status, startTime, date = today, source = "ONLINE") => ({
    id, appointmentDate: date, startTime, endTime: `${startTime.slice(0, 2)}:${startTime.endsWith(":30") ? "45" : "30"}`,
    source, status, reasonForVisit: "Follow-up consultation", diagnosis: null,
    cancellationReason: null, rejectionReason: null,
    patient: { id: `patient-${id}`, name, contactNumber: "09171234567" },
    doctor: { id: "doctor-one", name: "Dr. Aron Santos", specialization: "General Medicine", roomNumber: "203" },
    queue: status === "CHECKED_IN" ? { id: `queue-${id}`, queueNumber: 901, status: "WAITING" } : null,
    priority: null,
  });
  const intakeVisits = [
    visit("visit-one", "Ana Reyes", "CONFIRMED", "08:30"),
    visit("visit-two", "Bruno Lim", "CHECKED_IN", "09:00", today, "WALK_IN"),
    visit("visit-three", "Celine Santos", "PENDING", "09:30"),
    visit("visit-four", "Diego Cruz", "CONFIRMED", "10:00"),
    visit("visit-five", "Elise Ramos", "CONFIRMED", "10:30"),
    visit("visit-six", "Fara Garcia", "CONFIRMED", "11:00"),
    visit("visit-seven", "Gina Ong", "CONFIRMED", "11:30"),
    visit("visit-eight", "Hana Co", "CONFIRMED", "12:00"),
  ];
  const counts = { PENDING: 2, CONFIRMED: 30, CHECKED_IN: 3, IN_QUEUE: 40, IN_CONSULTATION: 10, COMPLETED: 35, CANCELLED: 8, REJECTED: 3, NO_SHOW: 4, EXPIRED: 5 };
  const appointmentPage = (date, statusCounts, worklist) => ({
    appointments: [visit("page-only", "Page-only cancelled visit", "CANCELLED", "08:00", date)],
    nextCursor: "truncated-appointment-page",
    summary: { total: Object.values(statusCounts).reduce((sum, count) => sum + count, 0), counts: statusCounts, worklist },
  });
  const todayPage = appointmentPage(today, counts, [intakeVisits[5], intakeVisits[2], intakeVisits[0], intakeVisits[7], intakeVisits[3], intakeVisits[6], intakeVisits[1], intakeVisits[4]]);
  const tomorrowVisits = Array.from({ length: 5 }, (_, index) => visit(`tomorrow-${index}`, index === 0 ? "Tomorrow booked patient" : `Tomorrow patient ${index}`, index === 0 ? "PENDING" : "CONFIRMED", `${String(index + 8).padStart(2, "0")}:00`, tomorrow));
  const tomorrowPage = appointmentPage(tomorrow, { PENDING: 1, CONFIRMED: 4, IN_QUEUE: 2, COMPLETED: 1, CANCELLED: 1 }, tomorrowVisits);
  const report = (id, type, format, status, createdAt) => ({
    id, type, format, status, createdAt, generatedAt: status === "READY" ? createdAt : null,
    filters: { dateFrom: null, dateTo: null }, fileName: status === "READY" ? `${id}.${format.toLowerCase()}` : null,
    errorMessage: status === "FAILED" ? "Example generation failure" : null,
  });
  const reportRows = [
    report("report-newest", "PATIENT_VISITS", "PDF", "GENERATING", "2026-10-29T00:55:00.000Z"),
    report("report-ready", "APPOINTMENTS", "CSV", "READY", "2026-10-28T04:00:00.000Z"),
    report("report-failed", "PAYMENTS", "PDF", "FAILED", "2026-10-27T04:00:00.000Z"),
    report("report-oldest", "DOCTOR_SCHEDULES", "CSV", "READY", "2026-10-26T04:00:00.000Z"),
  ];
  const baseline = { appointmentPages: { [today]: todayPage, [tomorrow]: tomorrowPage }, patients: { totalPatients: 407 },
    reports: { reports: [reportRows[2], reportRows[0], reportRows[3], reportRows[1]], nextCursor: "older-reports", summary: { readyCount: 24 } } };
  let state = baseline;
  const failures = new Map();
  const plans = [];
  const deferAppointment = (date, id) => {
    let release;
    const plan = { date, id, claimed: false, promise: new Promise(resolve => { release = resolve; }), release: () => release() };
    plans.push(plan);
    return plan;
  };
  const sources = ["visits", "reports", "patients"];
  const sourceKey = url => ({ "/api/staff/appointments": "visits", "/api/staff/reports": "reports", "/api/staff/patients": "patients" })[url.pathname] ?? null;
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== "GET") {
      writes.push({ method: request.method(), path: url.pathname });
      return route.fulfill({ status: 405, json: { message: "Dashboard must not change records." } });
    }
    const source = sourceKey(url);
    assert.ok(source, "Staff dashboard must use authorized summary endpoints, without writes or downloads.");
    assert.equal(url.searchParams.get("summary"), "true");
    assert.equal(url.searchParams.get("limit"), source === "visits" ? "1" : source === "reports" ? "3" : null);
    assert.deepEqual([...url.searchParams.keys()].sort(), source === "visits" ? ["date", "limit", "summary"] : source === "reports" ? ["limit", "summary"] : ["summary"]);
    const date = source === "visits" ? url.searchParams.get("date") : null;
    if (source === "visits") assert.match(date, /^\d{4}-\d{2}-\d{2}$/, "The date query must never become blank or invalid.");
    reads.push({ source, date });
    const status = failures.get(source) ?? 200;
    const json = status === 200 ? source === "visits" ? state.appointmentPages[date] : source === "patients" ? state.patients : state.reports : { message: "Isolated dashboard source unavailable." };
    assert.ok(json, `Fixture must define the requested clinic date ${date}.`);
    const plan = source === "visits" ? plans.find(candidate => !candidate.claimed && candidate.date === date) : null;
    if (plan) { plan.claimed = true; await plan.promise; }
    return route.fulfill({ status, json, ...(plan ? { headers: { "x-fixture-plan": plan.id } } : {}) });
  });
  const nextResponses = date => Promise.all(sources.map(source =>
    page.waitForResponse(response => sourceKey(new URL(response.url())) === source && (source !== "visits" || new URL(response.url()).searchParams.get("date") === date)).then(response => response.finished()),
  ));
  const update = async (date = today) => {
    const responses = nextResponses(date);
    await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("clinic:refresh")));
    await responses;
  };
  const releasedResponse = plan => page.waitForResponse(response => response.headers()["x-fixture-plan"] === plan.id).then(response => response.finished());
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/staff/dashboard`);
  const clinicDate = page.getByLabel("Clinic date", { exact: true });
  const overview = page.locator('dl[aria-label="OPD activity overview"]');
  const metric = label => overview.locator("dt").filter({ hasText: new RegExp(`^${label}$`) }).locator("xpath=following-sibling::dd[1]");
  const intake = page.getByRole("region", { name: "Appointment intake", exact: true });
  const reports = page.getByRole("region", { name: "Your reports", exact: true });
  const services = page.getByRole("region", { name: "Patient services", exact: true });
  const changeDate = async date => {
    const responses = nextResponses(date);
    await clinicDate.fill(date);
    await responses;
  };
  await expect(page.getByRole("heading", { level: 1, name: /Felix/ })).toBeVisible();
  await expect(clinicDate).toHaveValue(today);
  const expectedMetrics = { Visits: "120", "In queue": "40", "Total patients in OPD": "407", "Reports ready": "24" };
  for (const [label, value] of Object.entries(expectedMetrics)) await expect(metric(label)).toHaveText(value);
  await expect(overview).toContainText("All dates, your reports");
  await expect(overview.getByText("Completed visits", { exact: true })).toHaveCount(0);
  await expect(intake.getByRole("listitem")).toHaveCount(5);
  assert.deepEqual(await intake.getByRole("heading", { level: 3 }).allTextContents(), intakeVisits.slice(0, 5).map(appointment => appointment.patient.name));
  await expect(intake).toContainText("8:30 AM – 8:45 AM");
  await expect(intake).toContainText("Dr. Aron Santos · Room 203");
  await expect(intake.getByText("Waiting", { exact: true })).toBeVisible();
  await expect(intake.getByText("Pending", { exact: true })).toBeVisible();
  await expect(intake.getByText("Online", { exact: true }).first()).toBeVisible();
  await expect(intake.getByText("Walk-in", { exact: true })).toBeVisible();
  await expect(intake.getByText("Page-only cancelled visit", { exact: true })).toHaveCount(0);
  await expect(intake.getByText("901", { exact: true })).toHaveCount(0);
  await expect(intake.getByText(/confirmed|by appointment|by schedule|queue number/i)).toHaveCount(0);
  await expect(reports).toContainText("Your report history across all dates.");
  await expect(reports.getByRole("listitem")).toHaveCount(3);
  for (const status of ["Preparing", "Ready", "Failed"]) await expect(reports.getByText(status, { exact: true })).toBeVisible();
  assert.deepEqual(await reports.locator("time").evaluateAll(elements => elements.map(element => element.getAttribute("datetime"))), reportRows.slice(0, 3).map(row => row.createdAt));
  await expect(reports.getByText("Doctor schedules", { exact: true })).toHaveCount(0);
  for (const [label, href] of [["Register walk-in", "/staff/walk-ins"], ["Open appointments", "/staff/appointments"], ["Open reports", "/staff/reports"], ["Patient directory", "/staff/patients"], ["Payments", "/staff/payments"]]) await expect(page.getByRole("link", { name: label, exact: true })).toHaveAttribute("href", href);
  await expect(page.getByRole("button", { name: /Refresh|Approve|Reject|Download|Generate|Check in|Call|Cancel/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Today", exact: true })).toHaveCount(0);
  await expect(page.getByText(/^Updated\s|system ready|files ready to download|awaiting.*approval|requests awaiting.*review/i)).toHaveCount(0);
  const screenshots = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-staff-dashboard-"));
  const sections = [intake, reports, services];
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth) <= width + 1, `Staff dashboard must fit ${width}px without horizontal scrolling.`);
    const boxes = await Promise.all(sections.map(section => section.boundingBox()));
    assert.ok(boxes.every(Boolean), "All operational sections must have a layout box.");
    for (let index = 0; index < boxes.length; index++) {
      const box = boxes[index];
      for (const other of boxes.slice(index + 1)) assert.ok(box.x + box.width <= other.x + 1 || other.x + other.width <= box.x + 1 || box.y + box.height <= other.y + 1 || other.y + other.height <= box.y + 1, `Staff sections must not overlap at ${width}px.`);
      if (width < 768 && index < boxes.length - 1) assert.ok(box.y + box.height <= boxes[index + 1].y + 1, "Mobile sections must read intake, reports, then patient services.");
    }
    await page.screenshot({ path: path.join(screenshots, `dashboard-${width}.png`), fullPage: true, animations: "disabled" });
  }
  console.log(`SCREENSHOTS: ${screenshots}`);
  await page.setViewportSize({ width: 1440, height: 1000 });

  for (const source of sources) {
    failures.clear();
    failures.set(source, source === "reports" ? 403 : 503);
    await update();
    for (const [label, value] of Object.entries(expectedMetrics)) {
      const affected = source === "patients" ? label === "Total patients in OPD"
        : source === "reports" ? label === "Reports ready" : ["Visits", "In queue"].includes(label);
      await expect(metric(label)).toHaveText(affected ? "—" : value);
    }
    if (source !== "patients") await expect(source === "visits" ? intake.getByText("Visit information unavailable", { exact: true }) : reports.getByText("Report information unavailable", { exact: true })).toBeVisible();
    await expect(source === "visits" ? reports.getByText("Ready", { exact: true }) : intake.getByRole("heading", { name: "Ana Reyes", exact: true })).toBeVisible();
    await expect(source === "visits" ? intake.getByText("No visits awaiting intake", { exact: true }) : reports.getByText("No reports generated", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("alert")).toContainText(/unavailable/i);
    await page.screenshot({ path: path.join(screenshots, `${source}-unavailable.png`), fullPage: true, animations: "disabled" });
  }
  failures.clear();
  state = { appointmentPages: { [today]: { appointments: [], nextCursor: null, summary: { total: 0, counts: {}, worklist: [] } } }, reports: { reports: [], nextCursor: null, summary: { readyCount: 0 } }, patients: { totalPatients: 0 } };
  await update();
  for (const label of Object.keys(expectedMetrics)) await expect(metric(label)).toHaveText("0");
  await expect(intake.getByText("No visits awaiting intake", { exact: true })).toBeVisible();
  await expect(reports.getByText("No reports generated", { exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.screenshot({ path: path.join(screenshots, "empty-dashboard.png"), fullPage: true, animations: "disabled" });

  state = baseline;
  await update();
  await expect(metric("Visits")).toHaveText("120");
  await changeDate(tomorrow);
  await expect(metric("Visits")).toHaveText("8");
  await expect(metric("In queue")).toHaveText("2");
  await expect(metric("Total patients in OPD")).toHaveText("407");
  await expect(metric("Reports ready")).toHaveText("24");
  await expect(intake.getByRole("heading", { name: "Tomorrow booked patient", exact: true })).toBeVisible();
  await expect(intake.getByRole("heading", { name: "Ana Reyes", exact: true })).toHaveCount(0);
  const todayResponses = nextResponses(today);
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await todayResponses;
  await expect(clinicDate).toHaveValue(today);
  await expect(metric("Visits")).toHaveText("120");
  await changeDate(tomorrow);
  const cleared = nextResponses(today);
  await clinicDate.fill("");
  await cleared;
  await expect(clinicDate).toHaveValue(today);
  await expect(metric("Visits")).toHaveText("120");
  await expect(page.getByRole("button", { name: "Today", exact: true })).toHaveCount(0);

  // A delayed previous-date refresh cannot replace a newer date's settled result.
  const staleA = deferAppointment(today, "old-a-before-b");
  const staleAResponse = releasedResponse(staleA);
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("clinic:refresh")));
  await expect.poll(() => staleA.claimed).toBe(true);
  await changeDate(tomorrow);
  await expect(metric("Visits")).toHaveText("8");
  staleA.release();
  await staleAResponse;
  await page.waitForTimeout(50);
  await expect(metric("Visits")).toHaveText("8");
  await expect(clinicDate).toHaveValue(tomorrow);

  // Returning A→B→A requires an effect epoch, rather than comparing date text alone.
  await changeDate(today);
  await expect(metric("Visits")).toHaveText("120");
  const oldEpoch = deferAppointment(today, "old-a-epoch");
  const oldEpochResponse = releasedResponse(oldEpoch);
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("clinic:refresh")));
  await expect.poll(() => oldEpoch.claimed).toBe(true);
  await changeDate(tomorrow);
  await expect(metric("Visits")).toHaveText("8");
  const freshWorklist = [{ ...intakeVisits[0], patient: { ...intakeVisits[0].patient, name: "Latest today record" } }, ...intakeVisits.slice(1)];
  state = { ...baseline, appointmentPages: { ...baseline.appointmentPages, [today]: appointmentPage(today, { ...counts, CONFIRMED: 31 }, freshWorklist) } };
  await changeDate(today);
  await expect(metric("Visits")).toHaveText("121");
  await expect(intake.getByRole("heading", { name: "Latest today record", exact: true })).toBeVisible();
  oldEpoch.release();
  await oldEpochResponse;
  await page.waitForTimeout(50);
  await expect(metric("Visits")).toHaveText("121");
  await expect(intake.getByRole("heading", { name: "Latest today record", exact: true })).toBeVisible();

  state = { ...state, appointmentPages: { ...state.appointmentPages, [today]: appointmentPage(today, { ...counts, CONFIRMED: 33 }, freshWorklist) } };
  const coalescing = deferAppointment(today, "coalesced-current-date");
  const coalescedResponse = releasedResponse(coalescing);
  const beforeCoalescing = reads.length;
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("clinic:refresh")));
  await expect.poll(() => reads.length).toBe(beforeCoalescing + sources.length);
  await page.evaluate(() => {
    globalThis.dispatchEvent(new globalThis.Event("clinic:refresh"));
    globalThis.dispatchEvent(new globalThis.Event("clinic:refresh"));
    globalThis.document.dispatchEvent(new globalThis.Event("visibilitychange"));
  });
  coalescing.release();
  await coalescedResponse;
  await expect(metric("Visits")).toHaveText("123");
  assert.equal(reads.length, beforeCoalescing + sources.length);

  state = { ...state, appointmentPages: { ...state.appointmentPages, [today]: appointmentPage(today, { ...counts, CONFIRMED: 34 }, freshWorklist) } };
  await page.evaluate(() => Object.defineProperty(globalThis.document, "visibilityState", { configurable: true, get: () => "hidden" }));
  const beforeHidden = reads.length;
  await page.clock.fastForward(15_000);
  assert.equal(reads.length, beforeHidden);
  await expect(metric("Visits")).toHaveText("123");
  const visible = nextResponses(today);
  await page.evaluate(() => {
    Object.defineProperty(globalThis.document, "visibilityState", { configurable: true, get: () => "visible" });
    globalThis.document.dispatchEvent(new globalThis.Event("visibilitychange"));
  });
  await visible;
  await expect(metric("Visits")).toHaveText("124");
  assert.equal(reads.length, beforeHidden + sources.length);
  state = { ...state, appointmentPages: { ...state.appointmentPages, [today]: appointmentPage(today, { ...counts, CONFIRMED: 35 }, freshWorklist) } };
  await page.clock.fastForward(15_000);
  await expect.poll(() => reads.length).toBe(beforeHidden + 2 * sources.length);
  await expect(metric("Visits")).toHaveText("125");
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
  console.log("PASS: staff dashboard uses full selected-date summaries, scoped report history, independent failures, stale-date protection and coalesced visible polling at1440/390/320px without writes.");
} finally {
  await browser?.close();
  await server.close();
}
