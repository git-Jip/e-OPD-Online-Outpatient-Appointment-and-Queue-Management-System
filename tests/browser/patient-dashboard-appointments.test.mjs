// Run from the repository root: node tests/browser/patient-dashboard-appointments.test.mjs
import assert from "node:assert/strict";
import console from "node:console";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, webkit, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter} from 'react-router-dom';
  import {PatientDashboard} from '/src/pages/patient/PatientDashboard.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<MemoryRouter><main className="mx-auto max-w-7xl p-4 sm:p-6"><PatientDashboard/></main></MemoryRouter>);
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
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

let browser;
try {
  await server.listen();
  const useWebkit = process.env.EOPD_LAYOUT_BROWSER === "webkit";
  browser = await (useWebkit ? webkit : chromium).launch({ headless: true, ...(useWebkit ? {} : { channel: "chrome" }) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const visit = (id, bookingPath, status = "CONFIRMED", date = "2026-10-23", startTime = "10:00") => ({
    id, bookingPath, status, appointmentDate: date, startTime, endTime: "10:30",
    doctor: { name: `Doctor ${id}`, specialization: "General Medicine", roomNumber: "102" },
  });
  const clinic = visit("clinic", "SCHEDULE", "IN_CONSULTATION", "2026-10-22", null);
  let appointments = [clinic];
  const clinicQueue = {
    id: "clinic-queue", queueNumber: 6, currentlyServingNumber: 6, peopleAhead: 0,
    status: "SERVING", doctor: clinic.doctor, bookingPath: "SCHEDULE",
    appointment: { id: clinic.id, bookingPath: "SCHEDULE" }, currentlyServingBookingPath: "SCHEDULE",
  };
  let queues = [clinicQueue];
  await page.route("**/api/patient/appointments", route => route.fulfill({ json: { appointments } }));
  await page.route("**/api/patient/queue", route => route.fulfill({ json: { queues } }));
  const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Appointment", exact: true }) }).last();
  const queue = page.locator("section").filter({ has: page.getByText("Live queue", { exact: true }) }).last();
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

  // A future appointment must not remove the live queue panel or its empty state.
  appointments = [{ ...visit("future", "APPOINTMENT", "CONFIRMED", "2098-04-14", "09:00"), endTime: "09:30" }];
  queues = [];
  await open();
  await expect(card.getByText("Doctor future", { exact: true })).toBeVisible();
  await expect(card).toContainText("9:00 AM – 9:30 AM");
  await expect(queue.getByText("Live queue", { exact: true })).toBeVisible();
  await expect(queue.getByRole("heading", { name: "Queue status", exact: true })).toBeVisible();
  await expect(queue.getByText("You are not in a live queue", { exact: true })).toBeVisible();
  const queuePosition = await queue.boundingBox();
  const appointmentPosition = await card.boundingBox();
  assert.ok(Math.abs(queuePosition.y - appointmentPosition.y) <= 1, "Desktop queue and future appointment panels should share a row.");
  assert.ok(queuePosition.x + queuePosition.width <= appointmentPosition.x, "The empty queue panel should sit beside the future appointment.");
  const screenshots = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-appointment-visit-"));
  await page.screenshot({ path: path.join(screenshots, "future-appointment-empty-queue-desktop.png"), fullPage: true, animations: "disabled" });
  queues = [clinicQueue];

  // Keep every existing active by-appointment status eligible.
  for (const status of ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"]) {
    appointments = [clinic, visit(status, "APPOINTMENT", status, "2026-10-22")];
    await open();
    await expect(card.getByText(`Doctor ${status}`, { exact: true })).toBeVisible();
    const progress = card.getByRole("list", { name: "Appointment progress" });
    const expectedStep = status === "IN_CONSULTATION" ? "Consultation" : "Booked";
    await expect(progress.getByRole("listitem")).toHaveCount(3);
    await expect(progress.locator('[aria-current="step"]')).toHaveText(expectedStep);
    await expect(card.getByText("Requested", { exact: true })).toHaveCount(0);
    await expect(card.getByText(/^confirmed$/i)).toHaveCount(0);
    if (status === "CONFIRMED") await expect(card.getByText("Step 1 of 3", { exact: true })).toBeVisible();
  }

  // Reserved visits use arrival/call state rather than patient-visible numbers.
  const reserved = visit("reserved", "APPOINTMENT", "CONFIRMED");
  const reservedQueue = {
    id: "reserved-queue", queueNumber: 981, currentlyServingNumber: 981, peopleAhead: 3,
    status: "WAITING", doctor: reserved.doctor, bookingPath: "APPOINTMENT",
    appointment: { id: reserved.id, date: reserved.appointmentDate, startTime: "10:00", endTime: "10:30", bookingPath: "APPOINTMENT" },
    currentlyServingBookingPath: "APPOINTMENT",
  };
  appointments = [visit("older", "APPOINTMENT", "CONFIRMED", "2026-10-21"), reserved];
  queues = [reservedQueue];
  await open();
  await expect(card.getByText("Doctor reserved", { exact: true })).toBeVisible();
  await expect(card.getByText("Before your visit", { exact: true })).toBeVisible();
  await expect(queue.getByText("Live queue", { exact: true })).toBeVisible();
  await expect(queue.getByText("You are not in a live queue", { exact: true })).toBeVisible();
  await expect(queue).not.toContainText("981");
  await expect(card.locator('[aria-current="step"]')).toHaveText("Booked");
  await expect(card).toContainText("10:00 AM – 10:30 AM");
  for (const label of ["Your queue number", "People ahead", "Now serving", "Checked in", "Arrived"]) {
    await expect(page.getByText(label, { exact: true })).toHaveCount(0);
  }
  await expect(card).not.toContainText("981");

  queues = [{ ...reservedQueue, status: "CALLED" }];
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("clinic:refresh")));
  await expect(card.getByText("The doctor is ready", { exact: true })).toBeVisible();
  await expect(card.getByText("Please proceed to Room 102.", { exact: true })).toBeVisible();
  await expect(card.getByText("Your turn", { exact: true })).toBeVisible();
  await expect(card.locator('[aria-current="step"]')).toHaveText("Called");
  await expect(card.getByText("Waiting", { exact: true })).toHaveCount(0);
  await expect(queue.getByText("Live queue", { exact: true })).toBeVisible();
  await expect(queue.getByText("You are not in a live queue", { exact: true })).toBeVisible();
  await expect(queue).not.toContainText("981");
  await expect(card).not.toContainText("981");
  await page.screenshot({ path: path.join(screenshots, "called-desktop.png"), fullPage: true, animations: "disabled" });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(card.getByText("Please proceed to Room 102.", { exact: true })).toBeVisible();
    assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth) <= width + 1);
  }
  await page.screenshot({ path: path.join(screenshots, "called-mobile.png"), fullPage: true, animations: "disabled" });
  console.log(`SCREENSHOTS: ${screenshots}`);

  queues = [{ ...reservedQueue, status: "SERVING" }];
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("clinic:refresh")));
  await expect(card.getByText("Consultation in progress", { exact: true })).toBeVisible();
  await expect(card.locator('[aria-current="step"]')).toHaveText("Consultation");
  appointments = [{ ...reserved, doctor: { ...reserved.doctor, roomNumber: null } }];
  queues = [{ ...reservedQueue, status: "CALLED" }];
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("clinic:refresh")));
  await expect(card.getByText("Please speak with the clinic staff for directions.", { exact: true })).toBeVisible();

  // A clinic patient still has a number, but an appointment's internal serving number is not shown.
  appointments = [];
  queues = [{ ...clinicQueue, status: "WAITING", queueNumber: 6, currentlyServingNumber: 981, currentlyServingBookingPath: "APPOINTMENT" }];
  await open();
  await expect(queue.getByText("6", { exact: true })).toBeVisible();
  await expect(queue.getByText("Appointment", { exact: true })).toBeVisible();
  await expect(queue).not.toContainText("981");
  queues = [{ ...queues[0], currentlyServingBookingPath: null }];
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("clinic:refresh")));
  await expect(queue.getByText("Appointment", { exact: true })).toHaveCount(0);
  await expect(queue).not.toContainText("981");
  queues = [clinicQueue];
  await page.setViewportSize({ width: 1440, height: 1000 });

  // An active clinic with a long doctor name must not widen the inner grid
  // and hide queue details behind the card's overflow boundary on phones.
  const longDoctorName = "Alexandria Beatriz Montgomery Delos Santos, MD";
  queues = [{ ...clinicQueue, status: "WAITING", queueNumber: 3, peopleAhead: 1,
    doctor: { ...clinic.doctor, name: longDoctorName } }];
  appointments = [];
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await open();
    const doctorName = queue.getByText(longDoctorName, { exact: true });
    await expect(doctorName).toBeVisible();
    await page.screenshot({ path: path.join(screenshots, `active-clinic-mobile-${width}.png`), fullPage: true, animations: "disabled" });
    const bounds = await queue.boundingBox();
    for (const text of [
      queue.getByText("Check your place in line here while you wait for your turn.", { exact: true }),
      queue.getByText("Now serving", { exact: true }),
      queue.getByText("People ahead", { exact: true }),
      doctorName,
    ]) {
      const box = await text.boundingBox();
      assert.ok(box.x >= bounds.x && box.x + box.width <= bounds.x + bounds.width,
        `Queue content must stay inside its card at ${width}px: ${await text.textContent()}`);
      assert.ok(await text.evaluate(el => el.scrollWidth <= el.clientWidth + 1),
        `Queue text must wrap completely at ${width}px: ${await text.textContent()}`);
    }
    assert.ok(await queue.evaluate(el => el.scrollWidth <= el.clientWidth + 1),
      `The live queue must not hide horizontal overflow at ${width}px`);
    assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth) <= width + 1);
  }
  queues = [clinicQueue];
  await page.setViewportSize({ width: 1440, height: 1000 });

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
  console.log("PASS: reserved appointments show Booked/Called/Consultation without numbers; clinic queues retain numbering, ordering, refresh and empty states.");
} finally {
  await browser?.close();
  await server.close();
}
