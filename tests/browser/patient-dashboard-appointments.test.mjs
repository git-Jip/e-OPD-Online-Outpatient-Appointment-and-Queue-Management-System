// Run from the repository root: node tests/browser/patient-dashboard-appointments.test.mjs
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
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter} from 'react-router-dom';
  import {PatientDashboard} from '/src/pages/patient/PatientDashboard.jsx';
  import {api} from '/src/services/api.js';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<MemoryRouter><PatientDashboard/></MemoryRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/patient-dashboard-browser"),
  plugins: [{
    name: "isolated-patient-dashboard", enforce: "pre",
    resolveId(id) { if (id === "/dashboard-fixture.jsx") return "/__dashboard-fixture.jsx"; },
    load(id) {
      if (id === "/__dashboard-fixture.jsx") return entry;
      const normalized = id.replaceAll("\\", "/");
      if (normalized.endsWith("/contexts/AuthContext.jsx")) return `export function useAuth(){return {user:{displayName:'Fictional Patient'}}}`;
      if (normalized.endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect} from 'react';
        export function useRealtimeRefresh(callback){useEffect(()=>{window.addEventListener('clinic:refresh',callback);return()=>window.removeEventListener('clinic:refresh',callback)},[callback])}
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/patient/dashboard") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/dashboard-fixture.jsx"></script></body></html>'));
      });
    },
  }, react()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const visit = (id, bookingPath, status = "CONFIRMED", date = "2026-10-23", startTime = "10:00") => ({
    id, bookingPath, status, appointmentDate: date, startTime, endTime: "10:30",
    doctor: { name: `Doctor ${id}`, specialization: "General Medicine", roomNumber: "102" },
  });
  const clinic = visit("clinic", "SCHEDULE", "IN_CONSULTATION", "2026-10-22", null);
  let appointments = [clinic];
  let queues = [{
    id: "clinic-queue", queueNumber: 6, currentlyServingNumber: 6, peopleAhead: 0,
    status: "SERVING", doctor: clinic.doctor,
  }];
  await page.route("**/api/patient/appointments", route => route.fulfill({ json: { appointments } }));
  await page.route("**/api/patient/queue", route => route.fulfill({ json: { queues } }));
  const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Appointment", exact: true }) }).last();
  const queue = page.locator("section").filter({ has: page.getByRole("heading", { name: "Your place in line", exact: true }) }).last();
  const open = () => page.goto(`http://127.0.0.1:${server.httpServer.address().port}/patient/dashboard`);

  // The reported case: a serving clinic visit belongs only in the live queue.
  await open();
  await expect(card.getByText("No upcoming appointment", { exact: true })).toBeVisible();
  await expect(card.getByText("Doctor clinic", { exact: true })).toHaveCount(0);
  await expect(queue.getByText("Doctor clinic", { exact: true })).toBeVisible();
  await expect(queue.getByText("6", { exact: true })).toHaveCount(2);
  await expect(queue.getByRole("link", { name: "View queue details" })).toHaveCount(0);
  await expect(queue.getByText(/^Updated\s/)).toHaveCount(0);
  await expect(queue.getByText("Live", { exact: true })).toBeVisible();

  // An earlier clinic visit must not displace a real appointment; sort by date and time.
  const nearest = visit("nearest", "APPOINTMENT", "PENDING");
  appointments = [
    visit("later-date", "APPOINTMENT", "CONFIRMED", "2026-10-24", "08:00"),
    visit("later-time", "APPOINTMENT", "CONFIRMED", "2026-10-23", "11:00"),
    clinic, nearest,
    visit("completed", "APPOINTMENT", "COMPLETED", "2026-10-21"),
  ];
  await open();
  await expect(card.getByText("Doctor nearest", { exact: true })).toBeVisible();
  await expect(card.getByText("Doctor clinic", { exact: true })).toHaveCount(0);
  await expect(card.getByText(/Same-day clinic queue/)).toHaveCount(0);
  await expect(card.getByRole("link", { name: "Manage appointment" })).toHaveAttribute("href", "/patient/appointments");
  await expect(queue.getByText("Doctor clinic", { exact: true })).toBeVisible();

  // Keep every existing active by-appointment status eligible.
  for (const status of ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"]) {
    appointments = [clinic, visit(status, "APPOINTMENT", status, "2026-10-22")];
    await open();
    await expect(card.getByText(`Doctor ${status}`, { exact: true })).toBeVisible();
  }

  // Closed visits and missing/unknown booking methods must not fill the card.
  appointments = [
    ...["PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"].map(status => visit(status, "SCHEDULE", status)),
    ...["COMPLETED", "CANCELLED", "REJECTED", "EXPIRED", "NO_SHOW"].map(status => visit(status, "APPOINTMENT", status)),
    visit("unknown", "UNKNOWN"), visit("missing", undefined),
  ];
  await open();
  await expect(card.getByText("No upcoming appointment", { exact: true })).toBeVisible();

  // Real-time refresh must apply the same restriction when a booking becomes a clinic visit.
  appointments = [nearest];
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("clinic:refresh")));
  await expect(card.getByText("Doctor nearest", { exact: true })).toBeVisible();
  appointments = [clinic];
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("clinic:refresh")));
  await expect(card.getByText("No upcoming appointment", { exact: true })).toBeVisible();
  await expect(queue.getByText("Doctor clinic", { exact: true })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(card.getByText("No upcoming appointment", { exact: true })).toBeVisible();
  appointments = [];
  queues = [];
  await open();
  await expect(card.getByText("No upcoming appointment", { exact: true })).toBeVisible();
  await expect(page.getByText("You are not in a live queue", { exact: true })).toBeVisible();
  assert.deepEqual(errors, []);
  console.log("PASS: next appointment excludes clinic visits, preserves live queues, active statuses, ordering, refresh, and empty states.");
} finally {
  await browser?.close();
  await server.close();
}
