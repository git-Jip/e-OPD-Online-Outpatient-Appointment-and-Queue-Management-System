// Run from the repository root: node tests/browser/doctor-polishing.test.mjs
/* global window, document */
import assert from "node:assert/strict";
import console from "node:console";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const entry = `
  import React from 'react'; import {createRoot} from 'react-dom/client';
  import {MemoryRouter} from 'react-router-dom';
  import {DoctorAppointmentsPage} from '/src/pages/doctor/DoctorAppointmentsPage.jsx';
  import {DoctorQueuePage} from '/src/pages/doctor/DoctorQueuePage.jsx';
  import {api} from '/src/services/api.js';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<MemoryRouter><main className="p-4">{
    location.pathname.endsWith('/queue') ? <DoctorQueuePage/> :
    <DoctorAppointmentsPage showSecretaryViews={location.pathname.startsWith('/secretary')}/>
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
        if (!["/doctor/appointments", "/doctor/queue", "/secretary/appointments"].includes(req.url)) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/doctor-fixture.jsx"></script></body></html>'));
      });
    },
  }, react()],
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
  const visit = (id, name, bookingPath, status, queueStatus, number) => ({
    id, bookingPath, status, appointmentDate: today, startTime: "08:00", endTime: "08:30", source: "WALK_IN",
    patient: { name, contactNumber: "09178264111", email: null }, reasonForVisit: "Routine checkup", diagnosis: "",
    queue: queueStatus ? { id: `queue-${id}`, status: queueStatus, queueNumber: number, boardPosition: number, lane: bookingPath, session: { id: "session", status: "OPEN" } } : null,
  });
  const records = [
    visit("schedule-serving", "Sofia Mendoza", "SCHEDULE", "IN_CONSULTATION", "SERVING", 1),
    visit("schedule-waiting", "Gabriel Villanueva", "SCHEDULE", "IN_QUEUE", "WAITING", 2),
    visit("booked", "Lucas Castillo", "APPOINTMENT", "IN_QUEUE", "WAITING", 3),
    visit("schedule-finished", "Amelia Navarro", "SCHEDULE", "COMPLETED", "COMPLETED", 4),
  ];
  const history = [
    visit("history-schedule", "Nathan Bautista", "SCHEDULE", "COMPLETED", "COMPLETED", 5),
    visit("history-booked", "Isabella Ramos", "APPOINTMENT", "COMPLETED", "COMPLETED", 6),
  ];
  let failDiagnosis = false;
  let failCancellation = false;
  await page.route("**/api/offline/histories**", route => route.fulfill({ json: { histories: [] } }));
  await page.route("**/api/doctor/appointments**", async route => {
    const request = route.request();
    if (request.method() === "PATCH") {
      const data = request.postDataJSON(); writes.push(data);
      if (failDiagnosis) return route.fulfill({ status: 409, json: { message: "Patient is no longer being served." } });
      const id = new URL(request.url()).pathname.split("/").at(-2);
      const record = records.find(record => record.id === id);
      record.diagnosis = data.diagnosis;
      return route.fulfill({ json: { appointment: record } });
    }
    const params = new URL(request.url()).searchParams;
    let appointments = params.get("view") === "HISTORY" ? history : records;
    if (params.get("scope") === "ACTIVE") appointments = appointments.filter(record => record.status !== "COMPLETED");
    if (params.get("status")) appointments = appointments.filter(record => record.status === params.get("status"));
    return route.fulfill({ json: { appointments, summary: { total: appointments.length } } });
  });
  await page.route("**/api/doctor/appointment-cancellations", async route => {
    const data = route.request().postDataJSON(); writes.push(data);
    if (failCancellation) return route.fulfill({ status: 409, json: { message: "Queue changed. Try again." } });
    let cancelledAppointments = 0;
    for (const record of records) if (record.bookingPath === data.bookingPath && record.status === "IN_QUEUE") {
      record.status = "CANCELLED"; record.queue.status = "CANCELLED"; cancelledAppointments += 1;
    }
    return route.fulfill({ json: { cancelledAppointments } });
  });
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  const assets = await fs.readdir(path.join(root, "client/dist/assets"));
  const css = await fs.readFile(path.join(root, "client/dist/assets", assets.find(name => name.startsWith("index-") && name.endsWith(".css"))), "utf8");
  const open = async route => { await page.goto(base + route); await page.addStyleTag({ content: css }); };
  await open("/doctor/appointments");
  await expect(page.getByText("Lucas Castillo", { exact: true })).toBeVisible();
  await expect(page.getByText("Sofia Mendoza", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Gabriel Villanueva", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Other date", exact: true }).click();
  await expect(page.getByText("Sofia Mendoza", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.getByText("Isabella Ramos", { exact: true })).toBeVisible();
  await expect(page.getByText("Nathan Bautista", { exact: true })).toHaveCount(0);

  await open("/doctor/queue");
  const row = name => page.locator("article").filter({ has: page.getByRole("heading", { name, exact: true }) });
  const servingRow = row("Sofia Mendoza");
  await expect(servingRow.getByRole("button", { name: "Record diagnosis" })).toBeVisible();
  await expect(row("Gabriel Villanueva").getByRole("button", { name: /diagnosis/ })).toHaveCount(0);
  await expect(row("Amelia Navarro").getByRole("button", { name: /diagnosis/ })).toHaveCount(0);
  await expect(page.getByText("Lucas Castillo", { exact: true })).toHaveCount(0);
  await servingRow.getByRole("button", { name: "Record diagnosis" }).click();
  await servingRow.getByRole("textbox", { name: "Diagnosis", exact: true }).fill("Allergic rhinitis");
  await page.evaluate(() => window.dispatchEvent(new window.Event("clinic:refresh")));
  await expect(servingRow.getByRole("textbox", { name: "Diagnosis", exact: true })).toHaveValue("Allergic rhinitis");
  await servingRow.getByRole("button", { name: "Save diagnosis" }).click();
  await expect(servingRow.getByText("Diagnosis: Allergic rhinitis", { exact: true })).toBeVisible();
  assert.equal(writes.at(-1).diagnosis, "Allergic rhinitis");
  await servingRow.getByRole("button", { name: "Edit diagnosis" }).click();
  await expect(servingRow.getByRole("textbox", { name: "Diagnosis", exact: true })).toHaveValue("Allergic rhinitis");
  failDiagnosis = true;
  await servingRow.getByRole("button", { name: "Save diagnosis" }).click();
  await expect(page.getByRole("alert")).toContainText("Patient is no longer being served.");
  await expect(servingRow.getByRole("textbox", { name: "Diagnosis", exact: true })).toHaveValue("Allergic rhinitis");
  await servingRow.getByRole("button", { name: "Cancel", exact: true }).click();
  failDiagnosis = false;

  await page.getByRole("button", { name: "Cancel remaining queue", exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("by-schedule");
  await dialog.getByRole("button", { name: "Keep queue" }).click();
  assert.equal(writes.length, 2);
  await page.getByRole("button", { name: "Cancel remaining queue", exact: true }).click();
  failCancellation = true;
  await dialog.getByRole("button", { name: "Cancel remaining patients" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Queue changed");
  failCancellation = false;
  await dialog.getByRole("button", { name: "Cancel remaining patients" }).click();
  await expect(dialog).toHaveCount(0);
  assert.deepEqual(writes.at(-1), { appointmentDate: today, bookingPath: "SCHEDULE", reason: "Doctor cancelled the remaining by-schedule queue." });
  assert.equal(records[0].status, "IN_CONSULTATION");
  assert.equal(records[1].status, "CANCELLED");
  assert.equal(records[2].status, "IN_QUEUE");
  assert.equal(records[3].status, "COMPLETED");
  await expect(page.getByRole("button", { name: "Cancel remaining queue", exact: true })).toBeDisabled();

  const output = path.join(root, "test-results/doctor-polishing");
  await fs.mkdir(output, { recursive: true });
  await page.screenshot({ path: path.join(output, "desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await servingRow.getByRole("button", { name: "Edit diagnosis" }).click();
  await expect(servingRow.getByRole("textbox", { name: "Diagnosis", exact: true })).toBeVisible();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(output, "mobile.png"), fullPage: true });
  records[0].status = "COMPLETED"; records[0].queue.status = "COMPLETED";
  await page.evaluate(() => window.dispatchEvent(new window.Event("clinic:refresh")));
  await expect(servingRow.getByRole("textbox", { name: "Diagnosis", exact: true })).toHaveCount(0);
  await expect(servingRow.getByRole("button", { name: /diagnosis/ })).toHaveCount(0);

  records[2].status = "IN_CONSULTATION"; records[2].queue.status = "SERVING";
  await open("/doctor/appointments");
  const bookedRow = page.locator("article").filter({ has: page.getByText("Lucas Castillo", { exact: true }) });
  await bookedRow.getByRole("button", { name: "Record diagnosis", exact: true }).click();
  await bookedRow.getByRole("textbox", { name: "Diagnosis", exact: true }).fill("Acute viral syndrome");
  await bookedRow.getByRole("button", { name: "Save diagnosis", exact: true }).click();
  await expect(bookedRow.getByText("Diagnosis: Acute viral syndrome", { exact: true })).toBeVisible();

  // The same shared appointments component must preserve the secretary's view.
  await open("/secretary/appointments");
  await expect(page.getByText("Lucas Castillo", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Record diagnosis|Edit diagnosis/ })).toHaveCount(0);
  assert.deepEqual(errors, []);
  console.log("Doctor appointment split, queue diagnosis, cancellation, realtime refresh, and mobile checks passed.");
} finally { await browser.close(); await server.close(); }
