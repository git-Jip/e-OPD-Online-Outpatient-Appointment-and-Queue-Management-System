// Run from the repository root: node tests/browser/doctor-appointments-pagination.test.mjs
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
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const entry = `
  import React from 'react'; import {createRoot} from 'react-dom/client';
  import {MemoryRouter} from 'react-router-dom';
  import {DoctorAppointmentsPage} from '/src/pages/doctor/DoctorAppointmentsPage.jsx';
  import {SecretaryAppointmentsPage} from '/src/pages/doctor-secretary/SecretaryAppointmentsPage.jsx';
  import {api} from '/src/services/api.js'; import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<MemoryRouter><main className="p-4">{
    location.pathname === '/secretary/appointments' ? <SecretaryAppointmentsPage/> : <DoctorAppointmentsPage/>
  }</main></MemoryRouter>);
`;
const server = await createServer({
  configFile: false,
  root: path.join(root, "client"),
  logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/doctor-appointments-pagination-browser"),
  plugins: [{
    name: "isolated-doctor-appointments-pagination",
    enforce: "pre",
    resolveId(id) { if (id === "/appointment-fixture.jsx") return "/__appointment-fixture.jsx"; },
    load(id) {
      if (id === "/__appointment-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect} from 'react';
        export function useRealtimeRefresh(callback){useEffect(()=>{window.addEventListener('clinic:refresh',callback);return()=>window.removeEventListener('clinic:refresh',callback)},[callback])}
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!["/doctor/appointments", "/secretary/appointments"].includes(req.url)) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/appointment-fixture.jsx"></script></body></html>'));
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
  const reads = [];
  const cancellations = [];
  let failCancellation = false;
  page.on("pageerror", error => errors.push(error.message));
  const today = "2026-11-13";
  const dateOffset = offset => {
    const date = new Date(`${today}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  };
  const tomorrow = dateOffset(1);
  const laterDate = dateOffset(20);
  const scheduleOnlyDate = dateOffset(2);
  const cancelledDate = dateOffset(3);
  const emptyDate = dateOffset(4);
  const pastDate = dateOffset(-1);
  await page.clock.install({ time: new Date(`${today}T09:00:00+08:00`) });
  const visit = (id, name, appointmentDate, index, status = "CONFIRMED", bookingPath = "APPOINTMENT") => ({
    id, bookingPath, status, appointmentDate,
    startTime: "10:00", endTime: "10:30", source: "ONLINE",
    createdAt: new Date(Date.parse(`${today}T08:00:00+08:00`) + index * 1000).toISOString(),
    patient: { name, contactNumber: "09178264111", email: null },
    reasonForVisit: "Routine checkup", diagnosis: status === "COMPLETED" ? "Resolved consultation" : "", queue: null,
  });
  const bookingHours = [14, 10, 12, 8, 13, 9, 15, 11, 16, 12, 17, 13, 18];
  const future = bookingHours.map((hour, index) => {
    const time = String(hour).padStart(2, "0");
    return {
      ...visit(
        `future-${index}`, `Upcoming patient ${String(index).padStart(2, "0")}`,
        index % 2 === 0 ? tomorrow : laterDate, index,
      ),
      startTime: `${time}:00`,
      endTime: `${time}:30`,
    };
  });
  let visibleFuture = [...future];
  const history = Array.from({ length: 11 }, (_, index) => visit(
    `history-${index}`, `History patient ${String(index).padStart(2, "0")}`, pastDate, index, "COMPLETED",
  ));
  let otherRecords = [
    visit("today", "Today's booked patient", today, 50),
    {
      ...visit("today-earlier", "Earlier patient today", today, 49),
      startTime: "09:30",
      endTime: "10:00",
    },
    visit("past-active", "Past active booking", pastDate, 51),
    visit("future-schedule", "Clinic-only patient", scheduleOnlyDate, 52, "CONFIRMED", "SCHEDULE"),
    visit("future-cancelled", "Cancelled future booking", cancelledDate, 53, "CANCELLED"),
    visit("today-completed", "Completed appointment today", today, 55, "COMPLETED"),
  ];
  const closed = new Set(["COMPLETED", "CANCELLED", "REJECTED", "NO_SHOW", "EXPIRED"]);
  await page.route("**/api/doctor/appointments**", async route => {
    assert.equal(route.request().method(), "GET", "Viewing and filtering must not issue writes.");
    const params = new URL(route.request().url()).searchParams;
    reads.push(Object.fromEntries(params));
    let appointments = [...visibleFuture, ...history, ...otherRecords];
    if (params.get("view") === "TODAY") appointments = appointments.filter(row => row.appointmentDate === today);
    if (params.get("view") === "HISTORY") appointments = appointments.filter(row => row.appointmentDate < today);
    if (params.get("scope") === "ACTIVE") appointments = appointments.filter(row => !closed.has(row.status));
    if (params.get("scope") === "CLOSED") appointments = appointments.filter(row => closed.has(row.status));
    if (params.get("date")) appointments = appointments.filter(row => row.appointmentDate === params.get("date"));
    if (params.get("status")) appointments = appointments.filter(row => row.status === params.get("status"));
    appointments.sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id));
    await route.fulfill({ json: { appointments, summary: { total: appointments.length } } });
  });
  await page.route("**/api/doctor/appointment-cancellations", async route => {
    assert.equal(route.request().method(), "POST");
    const input = route.request().postDataJSON();
    cancellations.push(input);
    if (failCancellation) {
      return route.fulfill({ status: 409, json: { message: "Could not cancel appointments. Please try again." } });
    }
    const matches = appointment => appointment.appointmentDate === input.appointmentDate && appointment.bookingPath === input.bookingPath;
    const cancellable = new Set(["PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE"]);
    const eligible = appointment => matches(appointment) && cancellable.has(appointment.status);
    const cancelledAppointments = [...visibleFuture, ...otherRecords].filter(eligible).length;
    const cancel = appointment => eligible(appointment)
      ? { ...appointment, status: "CANCELLED", cancellationReason: input.reason }
      : appointment;
    visibleFuture = visibleFuture.map(cancel);
    otherRecords = otherRecords.map(cancel);
    await route.fulfill({ json: { cancelledAppointments, message: `${cancelledAppointments} appointments were cancelled.` } });
  });
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  const open = route => page.goto(base + route);
  const next = page.getByRole("button", { name: "Next page of appointments", exact: true });
  const previous = page.getByRole("button", { name: "Previous page of appointments", exact: true });
  const dateFilter = page.getByRole("button", { name: "Appointment date", exact: true });
  const showAll = page.getByRole("button", { name: "Show All", exact: true });
  const cancelAll = page.getByRole("button", { name: "Cancel appointments", exact: true });
  const cancelIndividual = page.getByRole("button", { name: "Cancel appointment", exact: true });
  const cancellationDialog = page.getByRole("alertdialog", { name: "Cancel appointments?", exact: true });
  const confirmCancellation = cancellationDialog.getByRole("button", { name: "Cancel appointments", exact: true });
  const cancellationReason = cancellationDialog.getByLabel(/Cancellation reason/u);
  const calendar = page.getByRole("dialog", { name: "Choose appointment date", exact: true });
  const day = (date) => calendar.locator(`button[data-date="${date}"]`);
  const nextMonth = calendar.getByRole("button", { name: "Next month", exact: true });
  const previousMonth = calendar.getByRole("button", { name: "Previous month", exact: true });
  const name = index => `Upcoming patient ${String(index).padStart(2, "0")}`;

  await open("/doctor/appointments");
  await expect(page.getByText("Today's booked patient", { exact: true })).toBeVisible();
  const statusFilter = page.getByRole("combobox", { name: "Status", exact: true });
  await expect(statusFilter).toHaveCount(0);
  await expect(page.getByText("Completed appointment today", { exact: true })).toHaveCount(0);
  assert.deepEqual(reads.at(-1), { view: "TODAY", scope: "ACTIVE" });
  await page.getByRole("navigation", { name: "Appointment views" })
    .getByRole("button", { name: "Other date", exact: true }).click();
  await expect(dateFilter).toHaveText("Select appointment date");
  await expect(statusFilter).toHaveCount(0);
  await expect(page.getByText("Showing all dates", { exact: true })).toBeVisible();
  await expect.poll(() => reads.at(-1)?.scope).toBe("ACTIVE");
  await expect.poll(() => reads.at(-1)?.date).toBe(undefined);
  assert.equal(reads.at(-1).status, undefined);
  await expect(page.getByText("13 booked appointments", { exact: true })).toBeVisible();
  await expect(page.locator("article")).toHaveCount(10);
  const firstCard = page.locator("article").first();
  await expect(firstCard.getByRole("heading", { name: name(12), exact: true })).toBeVisible();
  for (const label of ["Booked appointment", "Visit date", "Booked time", "Checkup concern"]) {
    await expect(firstCard.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(page.locator("article").last()).toContainText(name(3));
  for (const excluded of ["Today's booked patient", "Past active booking", "Clinic-only patient", "Cancelled future booking"]) {
    await expect(page.getByText(excluded, { exact: true })).toHaveCount(0);
  }
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(page.getByText("Page 2 of 2", { exact: true })).toBeVisible();
  await expect(page.locator("article")).toHaveCount(3);
  await expect(page.locator("article").first()).toContainText(name(2));
  await expect(page.locator("article").last()).toContainText(name(0));
  await expect(next).toBeDisabled();
  await previous.click();
  await expect(page.locator("article").first()).toContainText(name(12));

  await next.click();
  await dateFilter.click();
  await expect(calendar.getByText("November 2026", { exact: true })).toBeVisible();
  for (const date of [pastDate, today, scheduleOnlyDate, cancelledDate, emptyDate]) {
    await expect(day(date)).toBeDisabled();
  }
  await expect(day(tomorrow)).toBeEnabled();
  await expect(previousMonth).toBeEnabled();
  await previousMonth.click();
  await expect(calendar.getByText("October 2026", { exact: true })).toBeVisible();
  await expect(day("2026-10-31")).toBeDisabled();
  await nextMonth.click();
  await nextMonth.click();
  await expect(calendar.getByText("December 2026", { exact: true })).toBeVisible();
  await expect(nextMonth).toBeEnabled();
  await nextMonth.click();
  await expect(calendar.getByText("January 2027", { exact: true })).toBeVisible();
  await expect(day("2027-01-01")).toBeDisabled();
  await previousMonth.click();
  await day(laterDate).click();
  await expect(calendar).toHaveCount(0);
  await expect(dateFilter).toBeFocused();
  await expect(dateFilter).toHaveText("December 3, 2026");
  await expect(page.locator("article")).toHaveCount(6);
  await expect(page.locator("article").first()).toContainText(name(11));
  await expect(page.getByText(name(12), { exact: true })).toHaveCount(0);
  assert.equal(reads.at(-1).date, undefined);
  await dateFilter.click();
  await expect(day(laterDate)).toHaveAttribute("aria-pressed", "true");
  await previousMonth.click();
  await day(tomorrow).click();
  await expect(page.locator("article")).toHaveCount(7);
  await showAll.click();
  await expect(dateFilter).toHaveText("Select appointment date");
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await expect(page.locator("article").first()).toContainText(name(12));
  await expect.poll(() => reads.at(-1)?.date).toBe(undefined);

  await next.click();
  visibleFuture = future.slice(0, 6);
  await page.evaluate(() => window.dispatchEvent(new window.Event("clinic:refresh")));
  await expect(page.locator("article")).toHaveCount(6);
  await expect(page.locator("article").first()).toContainText(name(5));
  await expect(next).toHaveCount(0);
  await expect(previous).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(dateFilter).toBeVisible();
  await expect(firstCard.getByText("Booked time", { exact: true })).toBeVisible();
  assert.ok(await page.evaluate(() => window.document.documentElement.scrollWidth <= window.innerWidth));
  await page.setViewportSize({ width: 1440, height: 1000 });

  visibleFuture = [...future];
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(statusFilter).toHaveCount(0);
  await expect(page.getByText("History patient 10", { exact: true })).toBeVisible();
  await expect(page.getByText("Completed appointment today", { exact: true })).toBeVisible();
  await expect(page.getByText("Cancelled future booking", { exact: true })).toBeVisible();
  await expect(page.getByText("Past active booking", { exact: true })).toHaveCount(0);
  assert.deepEqual(reads.at(-1), { scope: "CLOSED" });
  await expect(page.getByText("History patient 00", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Next page of history records", exact: true }).click();
  await expect(page.getByText("Page 2 of 2", { exact: true })).toBeVisible();
  await expect(page.getByText("History patient 00", { exact: true })).toBeVisible();
  await expect(page.getByText("History patient 10", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Previous page of history records", exact: true }).click();
  await expect(page.getByText("History patient 10", { exact: true })).toBeVisible();

  await open("/secretary/appointments");
  await expect(page.getByRole("button", { name: "Today's appointments", exact: true })).toHaveAttribute("aria-pressed", "true");
  const cardHeadings = page.locator("article").getByRole("heading");
  await expect(cardHeadings).toHaveText(["Earlier patient today", "Today's booked patient"]);
  await expect(dateFilter).toHaveCount(0);
  await expect(statusFilter).toHaveCount(0);
  await page.getByRole("button", { name: "Other date", exact: true }).click();
  await expect(cardHeadings).toHaveText([2, 4, 0, 6, 8, 10, 12, 3, 5, 1].map(name));
  await expect(page.getByText("Today's booked patient", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Clinic-only patient", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await next.click();
  await expect(cardHeadings).toHaveText([7, 9, 11].map(name));
  await previous.click();
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "Other date appointments must fit a 390px screen.");
  await expect(next).toBeVisible();
  await dateFilter.click();
  await expect(day(tomorrow)).toBeEnabled();
  await expect(day(scheduleOnlyDate)).toBeDisabled();
  await expect(calendar.getByText("Only dates with booked appointments can be selected.")).toBeInViewport();
  const calendarBox = await calendar.boundingBox();
  assert.ok(calendarBox && calendarBox.x >= 0 && calendarBox.x + calendarBox.width <= 390, "The calendar fits a 390px screen.");
  await nextMonth.click();
  await expect(day(laterDate)).toBeEnabled();
  visibleFuture = future.filter((appointment) => appointment.appointmentDate === tomorrow);
  await page.evaluate(() => window.dispatchEvent(new window.Event("clinic:refresh")));
  await expect(day(laterDate)).toBeDisabled();
  await expect(calendar.getByText("No booked appointments this month.")).toBeVisible();
  await nextMonth.click();
  const newBookingDate = "2027-01-07";
  await expect(day(newBookingDate)).toBeDisabled();
  visibleFuture = [...visibleFuture, visit("new-booking", "January booking", newBookingDate, 54)];
  await page.evaluate(() => window.dispatchEvent(new window.Event("clinic:refresh")));
  await expect(day(newBookingDate)).toBeEnabled();
  await day(newBookingDate).click();
  await expect(cardHeadings).toHaveText(["January booking"]);
  await showAll.click();
  await expect(cardHeadings).toHaveCount(8);
  await dateFilter.click();
  await calendar.press("Escape");
  await expect(calendar).toHaveCount(0);
  await expect(dateFilter).toBeFocused();
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.getByText("Completed appointment today", { exact: true })).toBeVisible();
  await expect(page.getByLabel("History date", { exact: true })).toBeVisible();
  await expect(statusFilter).toHaveCount(0);
  await expect(cancelAll).toHaveCount(0);
  assert.deepEqual(cancellations, [], "Viewing and filtering appointments must not cancel any bookings.");

  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const role of ["doctor", "secretary"]) {
    visibleFuture = [...future];
    await open(`/${role}/appointments`);
    await expect(page.getByText("Today's booked patient", { exact: true })).toBeVisible();
    await expect(cancelAll).toHaveCount(1);
    await expect(cancelIndividual).toHaveCount(0);

    await page.getByRole("button", { name: "Other date", exact: true }).click();
    await expect(cardHeadings.first()).toBeVisible();
    await expect(cancelAll).toHaveCount(0);
    await expect(cancelIndividual).toHaveCount(0);
    await dateFilter.click();
    await day(tomorrow).click();
    await expect(cardHeadings).toHaveCount(7);
    await expect(cancelAll).toHaveCount(1);
    await expect(cancelIndividual).toHaveCount(0);
    if (role === "secretary") {
      const dateBox = await dateFilter.boundingBox();
      const cancelBox = await cancelAll.boundingBox();
      assert.ok(dateBox && cancelBox && Math.abs(dateBox.y - cancelBox.y) < 12,
        "The cancellation control should align with the selected date on desktop.");
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(cancelAll).toBeVisible();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        "The selected-date toolbar with cancellation must fit a 390px screen.");
      await page.setViewportSize({ width: 1440, height: 1000 });
    }

    const previousCancellationCount = cancellations.length;
    await cancelAll.click();
    await expect(confirmCancellation).toBeDisabled();
    await cancellationReason.fill("   ");
    await expect(confirmCancellation).toBeDisabled();
    await cancellationDialog.getByRole("button", { name: "Keep appointments", exact: true }).click();
    await expect(cancellationDialog).toHaveCount(0);
    await expect(cardHeadings).toHaveCount(7);
    assert.equal(cancellations.length, previousCancellationCount);

    await cancelAll.click();
    await cancellationReason.fill("  Clinic equipment maintenance.  ");
    await expect(confirmCancellation).toBeEnabled();
    if (role === "doctor") {
      failCancellation = true;
      await confirmCancellation.click();
      await expect(cancellationDialog.getByRole("alert")).toContainText("Please try again.");
      await expect(cancellationReason).toHaveValue("  Clinic equipment maintenance.  ");
      await expect(cardHeadings).toHaveCount(7);
      failCancellation = false;
    }
    const expectedCancellationCount = cancellations.length;
    const previousReadCount = reads.length;
    await confirmCancellation.click();
    await expect(cancellationDialog).toHaveCount(0);
    assert.deepEqual(cancellations.slice(expectedCancellationCount), [{
      appointmentDate: tomorrow,
      bookingPath: "APPOINTMENT",
      reason: "Clinic equipment maintenance.",
    }]);
    await expect.poll(() => reads.length).toBeGreaterThan(previousReadCount);
    await expect(page.getByText(name(12), { exact: true })).toHaveCount(0);
    if (await showAll.isVisible()) await showAll.click();
    await expect(cardHeadings).toHaveCount(6);
    await expect(page.getByText(name(11), { exact: true })).toBeVisible();
    await expect(cancelAll).toHaveCount(0);
  }

  await page.getByRole("button", { name: "Today's appointments", exact: true }).click();
  await expect(cardHeadings).toHaveCount(2);
  await cancelAll.click();
  await cancellationReason.fill("Doctor is unavailable today.");
  await confirmCancellation.click();
  await expect(cancellationDialog).toHaveCount(0);
  assert.deepEqual(cancellations.at(-1), {
    appointmentDate: today,
    bookingPath: "APPOINTMENT",
    reason: "Doctor is unavailable today.",
  });
  await expect(cardHeadings).toHaveCount(0);
  await expect(cancelAll).toHaveCount(0);
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.getByText("Completed appointment today", { exact: true })).toBeVisible();
  assert.deepEqual(errors, []);
  console.log("PASS: Doctor and secretary calendars, selected-date cancellation with a required reason, sorting, pagination, history, and mobile layout.");
} finally {
  await browser.close();
  await server.close();
}
