// Run from the repository root: node tests/browser/staff-schedules.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";
import { selectDropdown } from "../helpers/searchableSelect.js";
import { roleNavigation } from "../../client/src/components/navigation/dashboardNavigation.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-staff-schedules-"));
const entry = `
  import React from 'react';import {createRoot} from 'react-dom/client';
  import {MemoryRouter} from 'react-router-dom';
  import {StaffSchedulesPage} from '/src/pages/opd-staff/StaffSchedulesPage.jsx';
  import {api} from '/src/services/api.js';import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(
    <MemoryRouter><main className="mx-auto min-w-0 max-w-7xl p-4 sm:p-6"><StaffSchedulesPage/></main></MemoryRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{
    name: "isolated-staff-schedules", enforce: "pre",
    resolveId(id) { if (id === "/staff-schedules-fixture.jsx") return "/__staff-schedules-fixture.jsx"; },
    load(id) {
      if (id === "/__staff-schedules-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect,useRef} from 'react';
        export function useRealtimeRefresh(callback){const current=useRef(callback);current.current=callback;
          useEffect(()=>{const refresh=()=>current.current();window.addEventListener('schedules-fixture-refresh',refresh);
            return()=>window.removeEventListener('schedules-fixture-refresh',refresh);},[]);}`;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/staff/schedules") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/staff-schedules-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, temporaryDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

let browser;
try {
  assert.ok(roleNavigation.OPD_STAFF.some((item) => item.to === "/staff/schedules" && item.label === "Schedules"));
  assert.ok(!roleNavigation.PATIENT.some((item) => item.to === "/staff/schedules"));
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Manila" });
  const errors = [], unexpected = [], reads = [], writes = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const addDays = (count) => new Date(Date.parse(`${today}T00:00:00Z`) + count * 86400000).toISOString().slice(0, 10);
  const doctors = [
    { id: "10000000-0000-4000-8000-000000000001", name: "Dr. Mira Example", specialization: "Internal medicine", roomNumber: "101", isAcceptingAppointments: true,
      schedules: [
        { id: "weekly-mira", dayOfWeek: "MONDAY", startTime: "09:00", endTime: "12:00", bookingMethod: "BOTH", patientBookingOpensAt: "06:00", slotDurationMinutes: 30, effectiveFrom: "2026-01-01", effectiveUntil: "2028-12-31" },
        { id: "weekly-mira-queue", dayOfWeek: "WEDNESDAY", startTime: "08:00", endTime: "10:00", bookingMethod: "SCHEDULE", patientBookingOpensAt: "05:00", slotDurationMinutes: 30, effectiveFrom: "2026-01-01", effectiveUntil: null },
        { id: "weekly-mira-appointment", dayOfWeek: "FRIDAY", startTime: "13:00", endTime: "15:00", bookingMethod: "APPOINTMENT", patientBookingOpensAt: "06:00", slotDurationMinutes: 20, effectiveFrom: "2026-01-01", effectiveUntil: null },
      ],
      windows: [{ startTime: "09:00", endTime: "10:00", bookingMethod: "SCHEDULE" }, { startTime: "11:00", endTime: "12:00", bookingMethod: "SCHEDULE" }, { startTime: "14:00", endTime: "16:00", bookingMethod: "APPOINTMENT" }],
      exceptions: [{ id: "partial", type: "UNAVAILABLE", startTime: "10:00", endTime: "11:00", reason: "Staff meeting" }] },
    { id: "10000000-0000-4000-8000-000000000002", name: "Dr. Paolo Sample", specialization: "Pediatrics", roomNumber: "102", isAcceptingAppointments: true, schedules: [], windows: [],
      exceptions: [{ id: "closed", type: "UNAVAILABLE", startTime: null, endTime: null, reason: "Doctor away" }] },
    { id: "10000000-0000-4000-8000-000000000003", name: "Dr. Celia Example", specialization: "Internal medicine", roomNumber: "103", isAcceptingAppointments: false, schedules: [],
      windows: [{ startTime: "17:00", endTime: "18:00", bookingMethod: "BOTH" }],
      exceptions: [{ id: "extra", type: "AVAILABLE_OVERRIDE", startTime: "17:00", endTime: "18:00", reason: "Special evening clinic" }] },
    { id: "10000000-0000-4000-8000-000000000004", name: "Dr. Dani Example", specialization: "Family medicine", roomNumber: null, isAcceptingAppointments: true, schedules: [], windows: [], exceptions: [] },
    { id: "10000000-0000-4000-8000-000000000005", name: "Dr. Eloisa Example", specialization: "Family medicine", roomNumber: "105", isAcceptingAppointments: true, schedules: [], windows: [], exceptions: [] },
  ];
  let failNextRead = false, emptyNextRead = false, firstOpening = "09:00";
  let heldDate = "", heldStarted, notifyHeld, releaseHeld, heldResponse;
  await page.route("**/api/**", async (route) => {
    const request = route.request(), url = new URL(request.url()), method = request.method();
    if (method !== "GET") {
      writes.push(`${method} ${url.pathname}`);
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Schedules must be read-only" }) });
    }
    if (url.pathname !== "/api/staff/schedules") {
      unexpected.push(`${method} ${url.pathname}`);
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Unexpected fixture request" }) });
    }
    const query = Object.fromEntries(url.searchParams); reads.push(query);
    if (query.date === heldDate) { notifyHeld(); await heldResponse; }
    if (failNextRead) {
      failNextRead = false;
      return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Schedules are temporarily unavailable." }) });
    }
    const result = globalThis.structuredClone(doctors);
    result[0].windows[0].startTime = firstOpening;
    if (query.date !== today) result[0].windows = [{ startTime: "13:20", endTime: "15:20", bookingMethod: "APPOINTMENT" }];
    const response = { date: query.date, doctors: emptyNextRead ? [] : result };
    emptyNextRead = false;
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(response) });
  });

  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(`${origin}/staff/schedules`);
  const date = page.getByLabel("Date", { exact: true });
  const doctorFilter = page.getByRole("combobox", { name: "Doctor", exact: true });
  const specializationFilter = page.getByRole("combobox", { name: "Specialization", exact: true });
  const table = page.getByRole("table");
  const scheduleButton = (name) => page.getByRole("button", { name: `View schedule for ${name}`, exact: true });
  const row = (name) => table.getByRole("row").filter({ has: scheduleButton(name) });
  const dialog = (name) => page.getByRole("dialog", { name, exact: true });
  const weeklySchedule = () => dialog(doctors[0].name).getByRole("region", { name: "Weekly by schedule hours", exact: true });
  const weeklyAppointment = () => dialog(doctors[0].name).getByRole("region", { name: "Weekly by appointment hours", exact: true });
  const closeDialog = async () => page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  const autoRefresh = () => page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("schedules-fixture-refresh")));
  await expect(page.getByRole("heading", { name: "Schedules", exact: true })).toBeVisible();
  await expect(date).toHaveValue(today);
  await expect(scheduleButton(doctors[0].name)).toBeVisible();
  assert.equal(reads.at(-1).date, today);
  await expect(table.getByRole("columnheader")).toHaveText(["Doctor", "Specialization", "Room"]);
  await expect(table.getByRole("row")).toHaveCount(6);
  await expect(page.getByRole("button", { name: "Refresh", exact: true })).toHaveCount(0);
  await expect(page.getByText("Weekly clinic hours", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Staff meeting", { exact: true })).toHaveCount(0);
  await scheduleButton(doctors[0].name).focus();
  await page.keyboard.press("Enter");
  await expect(dialog(doctors[0].name)).toBeVisible();
  await expect(dialog(doctors[0].name)).toContainText("By schedule");
  await expect(dialog(doctors[0].name)).toContainText("By appointment");
  await expect(dialog(doctors[0].name)).toContainText("9:00 AM");
  await expect(dialog(doctors[0].name)).toContainText("11:00 AM");
  await expect(dialog(doctors[0].name)).toContainText("Staff meeting");
  await expect(dialog(doctors[0].name).getByRole("region", { name: "Weekly clinic hours", exact: true })).toBeVisible();
  await expect(weeklySchedule().getByRole("heading", { name: "By schedule", level: 4, exact: true })).toBeVisible();
  await expect(weeklyAppointment().getByRole("heading", { name: "By appointment", level: 4, exact: true })).toBeVisible();
  for (const column of [weeklySchedule(), weeklyAppointment()]) {
    await expect(column.getByText("Monday", { exact: true })).toBeVisible();
    await expect(column).toContainText("9:00 AM");
    await expect(column).toContainText("2028");
    await expect(column).not.toContainText("By schedule and by appointment");
  }
  await expect(weeklySchedule().getByText("Wednesday", { exact: true })).toBeVisible();
  await expect(weeklySchedule().getByText("Friday", { exact: true })).toHaveCount(0);
  await expect(weeklyAppointment().getByText("Friday", { exact: true })).toBeVisible();
  await expect(weeklyAppointment().getByText("Wednesday", { exact: true })).toHaveCount(0);
  await expect(weeklySchedule()).toContainText("Online queue registration opens at 6:00 AM");
  await expect(weeklySchedule()).not.toContainText("minute appointments");
  await expect(weeklyAppointment()).toContainText("30-minute appointments");
  await expect(weeklyAppointment()).toContainText("20-minute appointments");
  await expect(weeklyAppointment()).not.toContainText("Online queue registration");
  const desktopSchedule = await weeklySchedule().boundingBox();
  const desktopAppointment = await weeklyAppointment().boundingBox();
  assert.ok(desktopSchedule && desktopAppointment && desktopAppointment.x >= desktopSchedule.x + desktopSchedule.width && Math.abs(desktopSchedule.y - desktopAppointment.y) <= 1,
    "Weekly by-schedule hours stay on the left and by-appointment hours on the right.");
  await expect(dialog(doctors[0].name)).toContainText("2028");
  await expect(page.getByRole("button", { name: /create|add|edit|delete|remove|save|cancel|book|register/i })).toHaveCount(0);
  await page.screenshot({ path: path.join(temporaryDirectory, "staff-schedules-dialog-desktop.png"), fullPage: true });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(scheduleButton(doctors[0].name)).toBeFocused();
  await row(doctors[1].name).getByRole("cell").nth(1).click();
  await expect(dialog(doctors[1].name)).toContainText("No clinic hours on this date.");
  await expect(dialog(doctors[1].name)).toContainText("Doctor away");
  await closeDialog();
  await row(doctors[2].name).getByRole("cell").nth(2).click();
  await expect(dialog(doctors[2].name)).toContainText("5:00 PM");
  await expect(dialog(doctors[2].name)).toContainText("Special evening clinic");
  await expect(dialog(doctors[2].name)).toContainText("Not accepting online appointments");
  await closeDialog();
  await row(doctors[4].name).click({ position: { x: 5, y: 5 } });
  await expect(dialog(doctors[4].name)).toBeVisible();
  await closeDialog();
  await page.screenshot({ path: path.join(temporaryDirectory, "staff-schedules-desktop.png"), fullPage: true });

  // Both directory filters are local; specialization narrows doctor choices.
  const readsBeforeFilter = reads.length;
  await selectDropdown(doctorFilter, doctors[2].id);
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(scheduleButton(doctors[2].name)).toBeVisible();
  await selectDropdown(specializationFilter, "Pediatrics");
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(scheduleButton(doctors[1].name)).toBeVisible();
  await expect(doctorFilter).toHaveValue("All doctors");
  await doctorFilter.click();
  await expect(page.getByRole("option", { name: doctors[1].name, exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: doctors[2].name, exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await selectDropdown(specializationFilter, "");
  await expect(table.getByRole("row")).toHaveCount(6);
  assert.equal(reads.length, readsBeforeFilter);

  // Automatic updates reconcile selected filters when doctor specialties change.
  await selectDropdown(specializationFilter, "Pediatrics");
  await selectDropdown(doctorFilter, doctors[1].id);
  await scheduleButton(doctors[1].name).click();
  doctors[1].specialization = "Family medicine";
  await autoRefresh();
  await expect(specializationFilter).toHaveValue("All specializations");
  await expect(doctorFilter).toHaveValue("All doctors");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(table.getByRole("row")).toHaveCount(6);
  await selectDropdown(specializationFilter, "Family medicine");
  await selectDropdown(doctorFilter, doctors[1].id);
  await scheduleButton(doctors[1].name).click();
  doctors[1].specialization = "Internal medicine";
  await autoRefresh();
  await expect(specializationFilter).toHaveValue("Family medicine");
  await expect(doctorFilter).toHaveValue("All doctors");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(table.getByRole("row")).toHaveCount(3);
  doctors[1].specialization = "Pediatrics";
  await autoRefresh();
  await selectDropdown(specializationFilter, "");
  await expect(table.getByRole("row")).toHaveCount(6);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Changing a date closes details and loads that day's full clinic hours.
  await scheduleButton(doctors[0].name).click();
  await date.fill(addDays(1));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(scheduleButton(doctors[0].name)).toBeVisible();
  await scheduleButton(doctors[0].name).click();
  await expect(dialog(doctors[0].name)).toContainText("1:20 PM");
  assert.equal(reads.at(-1).date, addDays(1));
  await closeDialog();
  await date.fill(today);
  await expect(scheduleButton(doctors[0].name)).toBeVisible();
  await scheduleButton(doctors[0].name).click();
  firstOpening = "08:00";
  await autoRefresh();
  await expect(dialog(doctors[0].name)).toContainText("8:00 AM");

  // Failed automatic updates clear old data and recover on the next update.
  failNextRead = true;
  await autoRefresh();
  await expect(page.getByText("Schedules are temporarily unavailable.", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(scheduleButton(doctors[0].name)).toHaveCount(0);
  await expect(page.getByText("Schedules are unavailable. Waiting for an automatic update.", { exact: true })).toBeVisible();
  await autoRefresh();
  await expect(scheduleButton(doctors[0].name)).toBeVisible();

  // An earlier response cannot replace the latest date's data.
  heldDate = addDays(2);
  heldStarted = new Promise((resolve) => { notifyHeld = resolve; });
  heldResponse = new Promise((resolve) => { releaseHeld = resolve; });
  await date.fill(heldDate);
  await heldStarted;
  await date.fill(today);
  await expect(scheduleButton(doctors[0].name)).toBeVisible();
  const lateResponse = page.waitForResponse((response) => new URL(response.url()).searchParams.get("date") === heldDate);
  releaseHeld();
  await (await lateResponse).finished();
  await page.evaluate(() => new Promise((resolve) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve))));
  await expect(date).toHaveValue(today);
  await scheduleButton(doctors[0].name).click();
  await expect(dialog(doctors[0].name)).toContainText("8:00 AM");
  await expect(dialog(doctors[0].name)).not.toContainText("1:20 PM");
  await closeDialog();

  const readsBeforeBlank = reads.length;
  await date.fill("");
  await expect(page.getByText("Choose a date to view schedules.", { exact: true })).toBeVisible();
  await expect(scheduleButton(doctors[0].name)).toHaveCount(0);
  assert.equal(reads.length, readsBeforeBlank, "A blank date must not request undated schedules.");
  await date.fill(today);
  await expect(scheduleButton(doctors[0].name)).toBeVisible();
  emptyNextRead = true;
  await autoRefresh();
  await expect(page.getByText("No doctors to display.", { exact: true })).toBeVisible();
  await autoRefresh();
  await expect(scheduleButton(doctors[0].name)).toBeVisible();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(scheduleButton(doctors[0].name)).toBeVisible();
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true, `${width}px schedule list must not overflow.`);
    await scheduleButton(doctors[0].name).click();
    await expect(weeklySchedule().getByText("Monday", { exact: true })).toBeVisible();
    await expect(weeklyAppointment().getByText("Monday", { exact: true })).toBeVisible();
    const mobileSchedule = await weeklySchedule().boundingBox();
    const mobileAppointment = await weeklyAppointment().boundingBox();
    assert.ok(mobileSchedule && mobileAppointment && mobileAppointment.y >= mobileSchedule.y + mobileSchedule.height,
      `${width}px weekly hours stack by-schedule before by-appointment.`);
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true, `${width}px schedule dialog must not overflow.`);
    await page.screenshot({ path: path.join(temporaryDirectory, `staff-schedules-dialog-${width}.png`), fullPage: true });
    await closeDialog();
    await page.screenshot({ path: path.join(temporaryDirectory, `staff-schedules-${width}.png`), fullPage: true });
  }
  assert.deepEqual(errors, []); assert.deepEqual(unexpected, []); assert.deepEqual(writes, []);
  process.stdout.write(`Staff schedules passed: whole-row selection, specialization/doctor/date filters and update reconciliation, keyboard-opened details and focus return, daily/weekly hours and exceptions, automatic updates and recovery, stale-response isolation, read-only requests and 390/320px list/dialog layouts. Screenshots: ${temporaryDirectory}\n`);
} finally {
  await browser?.close();
  await server.close();
}
