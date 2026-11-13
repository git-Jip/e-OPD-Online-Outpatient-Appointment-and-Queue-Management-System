// Run from the repository root: node tests/browser/doctor-dashboard.test.mjs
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
  import {DoctorDashboard} from '/src/pages/doctor/DoctorDashboard.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(
    <MemoryRouter><main className="mx-auto max-w-7xl p-4 sm:p-6"><DoctorDashboard/></main></MemoryRouter>
  );
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/doctor-dashboard-browser"),
  plugins: [{
    name: "isolated-doctor-dashboard", enforce: "pre",
    resolveId(id) { if (id === "/doctor-dashboard-fixture.jsx") return "/__doctor-dashboard-fixture.jsx"; },
    load(id) {
      if (id === "/__doctor-dashboard-fixture.jsx") return entry;
      const normalized = id.replaceAll("\\", "/");
      if (normalized.endsWith("/contexts/AuthContext.jsx")) return `export function useAuth(){return {user:{firstName:'Aron',displayName:'Aron Example'}}}`;
      if (normalized.endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect} from 'react';
        export function useRealtimeRefresh(callback){useEffect(()=>{window.addEventListener('clinic:refresh',callback);return()=>window.removeEventListener('clinic:refresh',callback)},[callback])}
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/doctor/dashboard") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/doctor-dashboard-fixture.jsx"></script></body></html>'));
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
  const visit = (id, name, bookingPath, status, queueStatus = null, queueNumber = null, boardPosition = null, appointmentDate = today) => ({
    id, appointmentDate, bookingPath, status, startTime: "09:00", endTime: "09:30",
    source: bookingPath === "SCHEDULE" ? "WALK_IN" : "ONLINE", reasonForVisit: "Follow-up consultation", diagnosis: "",
    patient: { id: `patient-${id}`, name, contactNumber: "09171234567", email: null },
    queue: queueStatus ? { id: `queue-${id}`, status: queueStatus, queueNumber, boardPosition, lane: bookingPath,
      session: { id: "session", status: "OPEN", currentlyServingNumber: 89 } } : null,
  });
  const serving = visit("serving", "Adrian Cruz", "APPOINTMENT", "IN_CONSULTATION", "SERVING", 89, 1);
  const next = [
    visit("next-first", "Bianca Lim", "APPOINTMENT", "IN_QUEUE", "WAITING", 90, 2),
    visit("next-second", "Carlo Santos", "SCHEDULE", "IN_QUEUE", "WAITING", 2, 3),
    visit("next-third", "Diana Reyes", "APPOINTMENT", "IN_QUEUE", "WAITING", 1, 4),
    visit("next-fourth", "Elena Ramos", "SCHEDULE", "IN_QUEUE", "WAITING", 3, 5),
  ];
  const baselineVisits = [
    next[2], next[3], serving, next[1], next[0],
    visit("booked", "Fabian Diaz", "APPOINTMENT", "CONFIRMED"),
    visit("legacy-arrival", "Gina Torres", "APPOINTMENT", "CHECKED_IN"),
    visit("legacy-pending", "Hector Mendoza", "APPOINTMENT", "PENDING"),
    visit("finished-one", "Iris Flores", "SCHEDULE", "COMPLETED", "COMPLETED", 4, null),
    visit("finished-two", "Jonas Garcia", "APPOINTMENT", "COMPLETED", "COMPLETED", 5, null),
    ...["CANCELLED", "REJECTED", "NO_SHOW", "EXPIRED"].map(status => visit(`excluded-${status}`, `Excluded ${status}`, "APPOINTMENT", status)),
    visit("other-date", "Karla Bautista", "SCHEDULE", "IN_CONSULTATION", "SERVING", 1, 0, "2026-10-28"),
    visit("old-completed", "Old completed", "APPOINTMENT", "COMPLETED", null, null, null, "2026-10-28"),
  ];
  const document = (id, name, status, day) => ({
    id, requestType: "MEDICAL_CERTIFICATE", status, purpose: "Employment", details: "", preferredDate: "",
    priceRule: null, patient: { id: `patient-${id}`, name }, appointment: null,
    document: status === "READY_FOR_RELEASE" ? { fileName: `${id}.pdf`, mimeType: "application/pdf" } : null,
    payment: null, createdAt: `2026-10-${day}T01:00:00.000Z`, updatedAt: `2026-10-${day}T01:00:00.000Z`,
  });
  const baselineDocuments = [
    document("fourth", "Paolo Aquino", "READY_FOR_RELEASE", "28"),
    document("pending", "Quinn Mercado", "PENDING", "20"),
    document("third", "Olivia Tan", "IN_REVIEW", "28"),
    document("released", "Rosa Dela Cruz", "RELEASED", "21"),
    document("first", "Mara Villanueva", "IN_REVIEW", "25"),
    document("rejected", "Simon Navarro", "REJECTED", "22"),
    document("second", "Noel Castillo", "READY_FOR_RELEASE", "26"),
    document("cancelled", "Tessa Santiago", "CANCELLED", "23"),
  ];
  let appointments = baselineVisits;
  let documents = baselineDocuments;
  let failAppointments = false;
  let failDocuments = false;
  let gate = null;
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== "GET") {
      writes.push({ method: request.method(), path: url.pathname });
      return route.fulfill({ status: 405, json: { message: "Dashboard must not change records." } });
    }
    assert.ok(["/api/doctor/appointments", "/api/doctor/medical-requests"].includes(url.pathname), "Dashboard must use only its two existing data sources.");
    reads.push(url.pathname);
    const pending = gate;
    if (pending) await pending.promise;
    if (url.pathname === "/api/doctor/appointments") {
      assert.equal(url.searchParams.get("view"), "TODAY");
      assert.ok(!url.searchParams.has("date") || url.searchParams.get("date") === today);
      assert.equal(url.searchParams.has("status"), false);
      assert.equal(url.searchParams.has("scope"), false);
      return failAppointments
        ? route.fulfill({ status: 503, json: { message: "Visit data is temporarily unavailable." } })
        : route.fulfill({ json: { appointments, summary: { total: appointments.length } } });
    }
    assert.equal(url.searchParams.has("status"), false);
    return failDocuments
      ? route.fulfill({ status: 503, json: { message: "Document data is temporarily unavailable." } })
      : route.fulfill({ json: { requests: documents, summary: { total: documents.length } } });
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/doctor/dashboard`);
  const metrics = page.locator('dl[aria-label="Clinic overview"]');
  const metric = label => metrics.locator("dt").filter({ hasText: new RegExp(`^${label}$`) }).locator("xpath=following-sibling::dd[1]");
  const patients = page.getByRole("region", { name: "Today’s patients", exact: true });
  const medicalDocuments = page.getByRole("region", { name: "Certificates & Requests", exact: true });
  const nextResponses = () => Promise.all(["/api/doctor/appointments", "/api/doctor/medical-requests"].map(pathname =>
    page.waitForResponse(response => new URL(response.url()).pathname === pathname && response.request().method() === "GET")
      .then(response => response.finished()),
  ));
  const refreshData = async () => {
    const responses = nextResponses();
    await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("clinic:refresh")));
    await responses;
  };
  await expect(page.getByRole("heading", { level: 1, name: /Aron Example, MD$/ })).toBeVisible();
  await expect(metrics).toBeVisible();
  await expect(metric("Visits today")).toHaveText("10");
  await expect(metric("Waiting patients")).toHaveText("4");
  await expect(metric("Completed today")).toHaveText("2");
  await expect(metric("Documents in progress")).toHaveText("5");
  await expect(page.getByRole("button", { name: /refresh/i })).toHaveCount(0);
  await expect(patients.getByText("Adrian Cruz", { exact: true })).toBeVisible();
  await expect(patients.getByText("Karla Bautista", { exact: true })).toHaveCount(0);
  await expect(patients.getByRole("link", { name: "Open consultation", exact: true })).toHaveAttribute("href", "/doctor/appointments");
  for (const [index, person] of next.entries()) {
    if (index === 3) {
      await expect(patients.getByText(person.patient.name, { exact: true })).toHaveCount(0);
    } else {
      await expect(patients.getByText(person.patient.name, { exact: true })).toBeVisible();
      await expect(patients.getByRole("link").filter({ hasText: person.patient.name })).toHaveAttribute("href", person.bookingPath === "APPOINTMENT" ? "/doctor/appointments" : "/doctor/queue");
    }
  }
  const patientText = await patients.innerText();
  assert.ok(patientText.indexOf("Bianca Lim") < patientText.indexOf("Carlo Santos") && patientText.indexOf("Carlo Santos") < patientText.indexOf("Diana Reyes"), "Up next must follow board position instead of ticket number or API order.");
  for (const name of ["Olivia Tan", "Paolo Aquino", "Noel Castillo"]) await expect(medicalDocuments.getByText(name, { exact: true })).toBeVisible();
  for (const name of ["Quinn Mercado", "Mara Villanueva", "Rosa Dela Cruz", "Simon Navarro", "Tessa Santiago"]) await expect(medicalDocuments.getByText(name, { exact: true })).toHaveCount(0);
  const documentText = await medicalDocuments.innerText();
  assert.ok(documentText.indexOf("Olivia Tan") < documentText.indexOf("Paolo Aquino") && documentText.indexOf("Paolo Aquino") < documentText.indexOf("Noel Castillo"), "Documents show the newest created requests first with descending id ties, while the clinical board keeps its service order.");
  await expect(medicalDocuments.getByText("Document prepared", { exact: true })).toHaveCount(2);
  await expect(medicalDocuments.getByRole("link", { name: "View certificates & requests", exact: true })).toHaveAttribute("href", "/doctor/medical-requests");
  await expect(page.getByRole("link", { name: /^Manage schedules\b/ })).toHaveAttribute("href", "/doctor/schedules");
  await expect(page.getByRole("link", { name: /^Patient records\b/ })).toHaveAttribute("href", "/doctor/patients");
  await expect(page.getByRole("link", { name: "View appointments", exact: true })).toHaveAttribute("href", "/doctor/appointments");
  await expect(page.getByRole("button", { name: /Call patient|Serve now|Complete|Cancel appointment|Approve|Upload|Release document|Record diagnosis/i })).toHaveCount(0);
  const screenshots = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-doctor-dashboard-"));
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth) <= width + 1, `Dashboard must fit ${width}px without horizontal scrolling.`);
    await page.screenshot({ path: path.join(screenshots, `dashboard-${width}.png`), fullPage: true, animations: "disabled" });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Real-time changes switch to a called patient and keep the appointment lane link.
  appointments = [visit("called", "Victor Robles", "APPOINTMENT", "IN_QUEUE", "CALLED", 91, 1), next[1]];
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("clinic:refresh")));
  await expect(patients.getByText("Victor Robles", { exact: true })).toBeVisible();
  await expect(patients.getByRole("link", { name: "View patient", exact: true })).toHaveAttribute("href", "/doctor/appointments");
  await expect(metric("Visits today")).toHaveText("2");
  await expect(metric("Waiting patients")).toHaveText("1");

  // Automatic updates coalesce in flight, and schedule consultations open Queue.
  appointments = [visit("schedule-current", "Wendy Perez", "SCHEDULE", "IN_CONSULTATION", "SERVING", 6, 1)];
  let release;
  gate = { promise: new Promise(resolve => { release = resolve; }) };
  const beforeCoalescing = reads.length;
  const coalescedResponses = nextResponses();
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("clinic:refresh")));
  await expect.poll(() => reads.length).toBe(beforeCoalescing + 2);
  await page.evaluate(() => {
    globalThis.dispatchEvent(new globalThis.Event("clinic:refresh"));
    globalThis.dispatchEvent(new globalThis.Event("clinic:refresh"));
    globalThis.document.dispatchEvent(new globalThis.Event("visibilitychange"));
  });
  release();
  gate = null;
  await coalescedResponses;
  await expect(patients.getByText("Wendy Perez", { exact: true })).toBeVisible();
  assert.equal(reads.length, beforeCoalescing + 2, "Overlapping automatic updates should share the in-flight read pair.");
  await expect(patients.getByRole("link", { name: "Open consultation", exact: true })).toHaveAttribute("href", "/doctor/queue");

  // Partial source failures must not turn unavailable data into a false zero.
  failAppointments = true;
  await refreshData();
  await expect(metric("Visits today")).toHaveText("—");
  await expect(metric("Waiting patients")).toHaveText("—");
  await expect(metric("Completed today")).toHaveText("—");
  await expect(metric("Documents in progress")).toHaveText("5");
  await expect(patients.getByText("Patient list unavailable", { exact: true })).toBeVisible();
  await expect(medicalDocuments.getByText("Olivia Tan", { exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("retry automatically");
  await expect(page.getByText(/Refresh the dashboard|Please refresh/)).toHaveCount(0);
  failAppointments = false;
  failDocuments = true;
  await refreshData();
  await expect(metric("Visits today")).toHaveText("1");
  await expect(metric("Waiting patients")).toHaveText("0");
  await expect(metric("Completed today")).toHaveText("0");
  await expect(metric("Documents in progress")).toHaveText("—");
  await expect(patients.getByText("Wendy Perez", { exact: true })).toBeVisible();
  await expect(medicalDocuments.getByText("Medical requests unavailable", { exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.screenshot({ path: path.join(screenshots, "documents-unavailable.png"), fullPage: true, animations: "disabled" });

  appointments = [];
  documents = [];
  failDocuments = false;
  await refreshData();
  for (const label of ["Visits today", "Waiting patients", "Completed today", "Documents in progress"]) await expect(metric(label)).toHaveText("0");
  await expect(patients.getByText("No consultation in progress", { exact: true })).toBeVisible();
  await expect(patients.getByText("No patients waiting", { exact: true })).toBeVisible();
  await expect(medicalDocuments.getByText("No documents in progress", { exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.screenshot({ path: path.join(screenshots, "empty-dashboard.png"), fullPage: true, animations: "disabled" });

  // Ended sessions cannot offer waiting/called patients, but an ongoing visit remains visible.
  appointments = [
    visit("closed-waiting", "Closed waiting", "SCHEDULE", "IN_QUEUE", "WAITING", 1, 1),
    visit("closed-called", "Closed called", "APPOINTMENT", "IN_QUEUE", "CALLED", 2, 2),
    visit("closed-serving", "Closed consultation", "APPOINTMENT", "IN_CONSULTATION", "SERVING", 3, 3),
  ].map(appointment => ({ ...appointment, queue: { ...appointment.queue, session: { ...appointment.queue.session, status: "CLOSED" } } }));
  await refreshData();
  await expect(metric("Waiting patients")).toHaveText("0");
  await expect(patients.getByText("Closed consultation", { exact: true })).toBeVisible();
  await expect(patients.getByText("Closed waiting", { exact: true })).toHaveCount(0);
  await expect(patients.getByText("Closed called", { exact: true })).toHaveCount(0);
  await expect(patients.getByText("No patients waiting", { exact: true })).toBeVisible();

  // Visible-tab polling refreshes; hidden tabs do not repeatedly fetch.
  appointments = [visit("visible-return", "Yara Santiago", "APPOINTMENT", "IN_CONSULTATION", "SERVING", 12, 1)];
  await page.evaluate(() => Object.defineProperty(globalThis.document, "visibilityState", { configurable: true, get: () => "hidden" }));
  const beforeHidden = reads.length;
  await page.clock.fastForward(30_000);
  assert.equal(reads.length, beforeHidden);
  await expect(patients.getByText("Yara Santiago", { exact: true })).toHaveCount(0);
  const visibilityResponses = nextResponses();
  await page.evaluate(() => {
    Object.defineProperty(globalThis.document, "visibilityState", { configurable: true, get: () => "visible" });
    globalThis.document.dispatchEvent(new globalThis.Event("visibilitychange"));
  });
  await visibilityResponses;
  await expect(patients.getByText("Yara Santiago", { exact: true })).toBeVisible();
  assert.equal(reads.length, beforeHidden + 2, "Returning to a visible tab should update the dashboard immediately.");
  await page.clock.fastForward(30_000);
  await expect.poll(() => reads.length).toBe(beforeHidden + 4);
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
  console.log(`SCREENSHOTS: ${screenshots}`);
  console.log("PASS: doctor dashboard shows accurate clinic/document data, queue order, lane links, independent failures, refresh, empty states and 1440/390/320px layouts without writes.");
} finally {
  await browser?.close();
  await server.close();
}
