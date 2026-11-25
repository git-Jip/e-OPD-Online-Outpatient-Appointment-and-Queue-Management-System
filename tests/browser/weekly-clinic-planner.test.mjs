// Run after the client build: node tests/browser/weekly-clinic-planner.test.mjs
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
  import {DoctorSchedulePage} from '/src/pages/doctor/DoctorSchedulePage.jsx';
  import {SecretarySchedulePage} from '/src/pages/doctor-secretary/SecretarySchedulePage.jsx';
  import {api} from '/src/services/api.js';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<MemoryRouter><main className="mx-auto max-w-6xl p-4">{
    location.pathname.startsWith('/secretary') ? <SecretarySchedulePage/> : <DoctorSchedulePage/>
  }</main></MemoryRouter>);
`;
const server = await createServer({
  configFile: false,
  root: path.join(root, "client"),
  logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/weekly-clinic-planner-browser"),
  plugins: [{
    name: "isolated-weekly-clinic-planner",
    enforce: "pre",
    resolveId(id) { if (id === "/weekly-planner-fixture.jsx") return "/__weekly-planner-fixture.jsx"; },
    load(id) {
      if (id === "/__weekly-planner-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect} from 'react';
        export function useRealtimeRefresh(callback){useEffect(()=>{window.addEventListener('clinic:refresh',callback);return()=>window.removeEventListener('clinic:refresh',callback)},[callback])}
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!["/doctor/schedules", "/secretary/schedules"].includes(req.url)) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/weekly-planner-fixture.jsx"></script></body></html>'));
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
  const browserErrors = [];
  const writes = [];
  const days = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  let records = [];
  let failNextBatch = false;
  let failNextRead = true;
  let failNextUnavailabilityRead = false;
  let failNextReopen = true;
  const unavailability = [];
  let replacementToken = "a".repeat(64);
  let staleNextReplacement = false;
  page.on("pageerror", error => browserErrors.push(error.message));
  await page.route("**/api/doctor/profile", route => route.fulfill({ json: { profile: { role: "DOCTOR", firstName: "Jane", lastName: "Cruz" } } }));
  await page.route("**/api/doctor/unavailability", route => {
    if (failNextUnavailabilityRead) {
      failNextUnavailabilityRead = false;
      return route.fulfill({ status: 503, json: { message: "Clinic dates are temporarily unavailable." } });
    }
    return route.fulfill({ json: { unavailability } });
  });
  await page.route("**/api/doctor/unavailability/*", route => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    writes.push({ path: new URL(route.request().url()).pathname, method: route.request().method() });
    if (failNextReopen) {
      failNextReopen = false;
      return route.fulfill({ status: 503, json: { message: "Clinic date could not be reopened." } });
    }
    const index = unavailability.findIndex(item => item.id === id);
    if (index >= 0) unavailability.splice(index, 1);
    return route.fulfill({ json: { message: "Unavailable period removed." } });
  });
  await page.route("**/api/doctor/appointment-cancellations", route => {
    const data = route.request().postDataJSON();
    writes.push({ path: new URL(route.request().url()).pathname, method: "POST", data });
    unavailability.push({ id: "cancelled-clinic-date", exceptionDate: data.appointmentDate, startTime: null, endTime: null, reason: data.reason });
    return route.fulfill({ json: { message: "Clinic date cancelled.", cancelledAppointments: 1 } });
  });
  await page.route("**/api/doctor/schedules**", async route => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (request.method() === "GET") {
      if (failNextRead) {
        failNextRead = false;
        return route.fulfill({ status: 503, json: { message: "Clinic hours are temporarily unavailable." } });
      }
      return route.fulfill({ json: { schedules: records } });
    }
    const data = request.postDataJSON();
    writes.push({ path: pathname, method: request.method(), data });
    if (pathname.endsWith("/batch")) {
      if (failNextBatch) {
        failNextBatch = false;
        return route.fulfill({ status: 409, json: { message: "Tuesday already has overlapping clinic hours. No schedules were saved." } });
      }
      const affected = records.filter(record => data.schedules.some(draft =>
        draft.dayOfWeek === record.dayOfWeek &&
        draft.effectiveFrom <= (record.effectiveUntil || "9999-12-31") &&
        (draft.effectiveUntil || "9999-12-31") >= record.effectiveFrom,
      ));
      if (affected.length && staleNextReplacement && data.replacementToken === replacementToken) {
        staleNextReplacement = false;
        affected[0].endTime = "18:00";
        replacementToken = "b".repeat(64);
      }
      if (affected.length && data.replacementToken !== replacementToken) {
        return route.fulfill({ status: 409, json: {
          message: "These days already have clinic hours. Review the replacement before continuing.",
          details: { code: "SCHEDULE_REPLACEMENT_REQUIRED", replacementToken, schedules: affected },
        } });
      }
      const affectedIds = new Set(affected.map(record => record.id));
      records = records.filter(record => !affectedIds.has(record.id));
      const created = data.schedules.map((schedule, index) => ({ ...schedule, id: `schedule-${writes.length}-${index}` }));
      records.push(...created);
      return route.fulfill({ status: 201, json: { schedules: created } });
    }
    const id = pathname.split("/").at(-1);
    const index = records.findIndex(record => record.id === id);
    assert.notEqual(index, -1);
    if (request.method() === "PUT") {
      records[index] = { ...data, id };
      return route.fulfill({ json: { schedule: records[index] } });
    }
    const [removed] = records.splice(index, 1);
    return route.fulfill({ json: { schedule: removed } });
  });

  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  const assets = await fs.readdir(path.join(root, "client/dist/assets"));
  const css = await fs.readFile(path.join(root, "client/dist/assets", assets.find(name => name.startsWith("index-") && name.endsWith(".css"))), "utf8");
  const open = async route => { await page.goto(base + route); await page.addStyleTag({ content: css }); };
  const output = path.join(root, "test-results/weekly-clinic-planner");
  await fs.mkdir(output, { recursive: true });
  const openAdd = async () => {
    await page.getByRole("button", { name: "Add schedule", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Add schedule", exact: true });
    await expect(dialog).toBeVisible();
    const clinicDays = dialog.getByRole("group", { name: "Clinic days" });
    await expect(clinicDays.locator('button[aria-pressed="false"]')).toHaveCount(days.length);
    await expect(dialog.getByText("No days selected", { exact: true })).toBeVisible();
    return dialog;
  };

  await open("/secretary/schedules");
  await expect(page.getByRole("alert")).toContainText("Clinic hours could not be loaded. Try again to see the weekly schedule.");
  await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Monday", exact: true })).toHaveCount(0);
  await expect(page.getByText("Closed", { exact: true })).toHaveCount(0);
  await page.screenshot({ path: path.join(output, "weekly-planner-load-error.png"), fullPage: true });
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Weekly clinic planner", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add window", exact: true })).toHaveCount(0);
  for (const day of days) await expect(page.getByRole("heading", { name: day[0] + day.slice(1).toLowerCase(), exact: true })).toBeVisible();

  let dialog = await openAdd();
  await expect(dialog.getByRole("button", { name: "Both", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save schedule", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Select at least one clinic day.");
  await expect(dialog.getByRole("alert")).toBeFocused();
  assert.equal(writes.length, 0, "Saving without a selected day must not send a request.");
  await dialog.getByRole("button", { name: "Full week", exact: true }).click();
  for (const day of days) await expect(dialog.getByRole("button", { name: day[0] + day.slice(1).toLowerCase(), exact: true })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: /^By appointment/ }).click();
  await expect(dialog.getByLabel(/^Registration opens/)).toHaveCount(0);
  await expect(dialog.getByRole("combobox", { name: "Appointment duration", exact: true })).toBeVisible();
  await dialog.getByLabel("Start time", { exact: true }).fill("09:00");
  await dialog.getByLabel("End time", { exact: true }).fill("12:00");
  await page.screenshot({ path: path.join(output, "weekly-planner-dialog-desktop.png"), fullPage: true });
  await dialog.getByRole("button", { name: "Save schedule", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  assert.equal(writes.length, 1);
  assert.ok(writes[0].path.endsWith("/schedules/batch"));
  assert.equal(writes[0].data.schedules.length, 7);
  assert.deepEqual(new Set(writes[0].data.schedules.map(schedule => schedule.dayOfWeek)), new Set(days));
  for (const schedule of writes[0].data.schedules) {
    assert.equal(schedule.bookingMethod, "APPOINTMENT");
    assert.equal(schedule.startTime, "09:00");
    assert.equal(schedule.endTime, "12:00");
    assert.equal(schedule.slotDurationMinutes, 30);
  }
  await page.screenshot({ path: path.join(output, "weekly-planner-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(output, "weekly-planner-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });

  records = [];
  await open("/doctor/schedules");
  dialog = await openAdd();
  await dialog.getByRole("button", { name: "Weekdays", exact: true }).click();
  await dialog.getByRole("button", { name: /^By schedule/ }).click();
  await expect(dialog.getByRole("combobox", { name: "Appointment duration", exact: true })).toHaveCount(0);
  await expect(dialog.getByLabel(/^Registration opens/)).toBeVisible();
  await dialog.getByLabel("Start time", { exact: true }).fill("08:00");
  await dialog.getByLabel("End time", { exact: true }).fill("12:00");
  await dialog.getByRole("button", { name: /Add another session/ }).click();
  await expect(dialog.getByLabel("Start time", { exact: true })).toHaveCount(2);
  await dialog.getByLabel("Start time", { exact: true }).nth(1).fill("11:00");
  await dialog.getByLabel("End time", { exact: true }).nth(1).fill("17:00");
  const beforeOverlap = writes.length;
  await dialog.getByRole("button", { name: "Save schedule", exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toBeFocused();
  await expect(dialog.getByRole("alert")).toContainText("Clinic sessions cannot overlap");
  assert.equal(writes.length, beforeOverlap, "Overlapping clinic sessions must not be sent.");
  await dialog.getByLabel("Start time", { exact: true }).nth(1).fill("13:00");
  await dialog.getByRole("button", { name: "Save schedule", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  assert.equal(writes.at(-1).data.schedules.length, 10);
  assert.ok(writes.at(-1).data.schedules.every(schedule => schedule.bookingMethod === "SCHEDULE" && !["SATURDAY", "SUNDAY"].includes(schedule.dayOfWeek)));

  records = [];
  await open("/secretary/schedules");
  dialog = await openAdd();
  await dialog.getByRole("button", { name: "Full week", exact: true }).click();
  failNextBatch = true;
  await dialog.getByRole("button", { name: "Save schedule", exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Tuesday already has overlapping clinic hours. No schedules were saved.", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("alert")).toBeFocused();
  assert.equal(records.length, 0);
  await expect(dialog.getByRole("button", { name: "Monday", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(output, "weekly-planner-dialog-mobile.png"), fullPage: true });

  await dialog.getByRole("button", { name: "Save schedule", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "Save schedule", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add schedule", exact: true })).toBeFocused();

  const oldHours = {
    dayOfWeek: "MONDAY", startTime: "13:00", endTime: "15:00", bookingMethod: "SCHEDULE",
    patientBookingOpensAt: "06:00", slotDurationMinutes: 30, maxPatients: 1,
    effectiveFrom: today, effectiveUntil: "", isActive: true,
  };
  records = [
    { ...oldHours, id: "old-monday" },
    { ...oldHours, id: "old-wednesday", dayOfWeek: "WEDNESDAY", startTime: "08:00", endTime: "23:59" },
    { ...oldHours, id: "untouched-sunday", dayOfWeek: "SUNDAY" },
  ];
  replacementToken = "a".repeat(64);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open("/secretary/schedules");
  dialog = await openAdd();
  await dialog.getByRole("button", { name: "Weekdays", exact: true }).click();
  await dialog.getByLabel("Start time", { exact: true }).fill("08:00");
  await dialog.getByLabel("End time", { exact: true }).fill("12:00");
  const beforeReplacement = records.map(record => ({ ...record }));
  const beforePreviewWrites = writes.length;
  await dialog.getByRole("button", { name: "Save schedule", exact: true }).click();
  let confirmation = page.getByRole("dialog", { name: "Replace existing clinic hours?", exact: true });
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toContainText("Monday");
  await expect(confirmation).toContainText("Wednesday");
  await expect(confirmation).toContainText("11:59 PM");
  assert.equal(writes.length, beforePreviewWrites + 1, "Opening the replacement preview sends one unconfirmed request.");
  assert.equal(writes.at(-1).data.replacementToken, undefined);
  assert.deepEqual(records, beforeReplacement, "The preview must not change existing clinic hours.");
  await confirmation.getByRole("button", { name: "Keep editing", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Add schedule", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Start time", { exact: true })).toHaveValue("08:00");
  await expect(dialog.getByLabel("End time", { exact: true })).toHaveValue("12:00");
  for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) {
    await expect(dialog.getByRole("button", { name: day, exact: true })).toHaveAttribute("aria-pressed", "true");
  }
  assert.deepEqual(records, beforeReplacement, "Keeping the draft must not replace saved hours.");
  await dialog.getByRole("button", { name: "Save schedule", exact: true }).click();
  confirmation = page.getByRole("dialog", { name: "Replace existing clinic hours?", exact: true });
  await expect(confirmation).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(output, "weekly-planner-replacement-mobile.png"), fullPage: true });
  await confirmation.getByRole("button", { name: "Close", exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  dialog = page.getByRole("dialog", { name: "Add schedule", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("End time", { exact: true })).toHaveValue("12:00");
  assert.deepEqual(records, beforeReplacement, "Closing confirmation must not replace saved hours.");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();

  await page.setViewportSize({ width: 1440, height: 1000 });
  dialog = await openAdd();
  await dialog.getByRole("button", { name: "Weekdays", exact: true }).click();
  await dialog.getByRole("button", { name: "Save schedule", exact: true }).click();
  confirmation = page.getByRole("dialog", { name: "Replace existing clinic hours?", exact: true });
  await expect(confirmation).toBeVisible();
  staleNextReplacement = true;
  await confirmation.getByRole("button", { name: "Replace and save", exact: true }).click();
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toContainText("6:00 PM");
  assert.equal(writes.at(-1).data.replacementToken, "a".repeat(64));
  assert.ok(records.some(record => record.id === "old-monday"), "A changed schedule must remain until the refreshed preview is confirmed.");
  const afterStaleWrites = writes.length;
  await page.waitForTimeout(150);
  assert.equal(writes.length, afterStaleWrites, "A stale replacement must not be automatically retried.");
  await page.screenshot({ path: path.join(output, "weekly-planner-replacement-desktop.png"), fullPage: true });
  await confirmation.getByRole("button", { name: "Replace and save", exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  assert.equal(writes.at(-1).data.replacementToken, "b".repeat(64));
  assert.ok(!records.some(record => record.id === "old-monday" || record.id === "old-wednesday"));
  assert.ok(records.some(record => record.id === "untouched-sunday"), "Unselected days must retain their clinic hours.");
  assert.equal(records.filter(record => record.id !== "untouched-sunday").length, 5);

  records = [{
    id: "legacy-schedule", dayOfWeek: "MONDAY", startTime: "08:00", endTime: "12:00",
    bookingMethod: "BOTH", patientBookingOpensAt: "06:00", slotDurationMinutes: 30,
    maxPatients: 1, effectiveFrom: today, effectiveUntil: "", isActive: true,
  }];
  await page.setViewportSize({ width: 390, height: 844 });
  await open("/secretary/schedules");
  const mondaySchedule = page.getByRole("button", { name: /^Manage Monday 8:00 AM/ });
  const scheduleActions = page.getByRole("dialog", { name: "Manage schedule", exact: true });
  await expect(page.getByText("Manage", { exact: true })).toHaveCount(0);
  await mondaySchedule.focus();
  await page.keyboard.press("Enter");
  await expect(scheduleActions).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(scheduleActions).toHaveCount(0);
  await expect(mondaySchedule).toBeFocused();

  await page.setViewportSize({ width: 1440, height: 1000 });
  await mondaySchedule.getByText("8:00 AM–12:00 PM", { exact: true }).click();
  await scheduleActions.getByRole("button", { name: /^Edit schedule/ }).click();
  dialog = page.getByRole("dialog", { name: "Edit schedule", exact: true });
  await expect(dialog.getByRole("button", { name: "Monday", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("button", { name: /^By appointment/ })).toHaveAttribute("aria-pressed", "false");
  await expect(dialog.getByRole("button", { name: /^By schedule/ })).toHaveAttribute("aria-pressed", "false");
  await expect(dialog.getByRole("button", { name: "Both", exact: true })).toHaveCount(0);
  const beforeLegacySave = writes.length;
  await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Choose By appointment or By schedule");
  assert.equal(writes.length, beforeLegacySave, "A legacy mixed schedule needs an explicit consultation type before saving.");
  await dialog.getByRole("button", { name: /^By schedule/ }).click();
  await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  assert.equal(writes.at(-1).method, "PUT");
  assert.equal(writes.at(-1).data.bookingMethod, "SCHEDULE");
  assert.equal(records[0].id, "legacy-schedule");

  const addDays = (dateText, amount) => {
    const date = new Date(`${dateText}T12:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + amount);
    return date.toISOString().slice(0, 10);
  };
  const clinicDate = addDays(today, (1 - new Date(`${today}T12:00:00.000Z`).getUTCDay() + 7) % 7);
  const closedDate = addDays(clinicDate, 7);
  const finalDate = addDays(clinicDate, 28);
  records[0].effectiveUntil = finalDate;
  unavailability.push({ id: "existing-closure", exceptionDate: closedDate, startTime: null, endTime: null });
  await page.evaluate(() => window.dispatchEvent(new window.Event("clinic:refresh")));
  await mondaySchedule.click();
  failNextUnavailabilityRead = true;
  await scheduleActions.getByRole("button", { name: /^Cancel a clinic date/ }).click();
  dialog = page.getByRole("dialog", { name: "Cancel a clinic date", exact: true });
  await expect(dialog).toContainText("both By schedule and By appointment");
  await expect(dialog).toContainText("Remaining patients will be notified.");
  await expect(dialog).toContainText("Consultations already in progress can finish.");
  const clinicDateTrigger = dialog.getByRole("button", { name: "Clinic date", exact: true });
  const cancelClinicDate = dialog.getByRole("button", { name: "Cancel clinic date", exact: true });
  const cancellationReason = dialog.getByRole("textbox", { name: "Cancellation reason" });
  await expect(dialog.getByRole("alert")).toContainText("Clinic dates are temporarily unavailable.");
  await expect(clinicDateTrigger).toBeDisabled();
  await expect(cancelClinicDate).toBeDisabled();
  await dialog.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(clinicDateTrigger).toBeEnabled();
  await clinicDateTrigger.click();
  const cancellationCalendar = dialog.getByRole("dialog", { name: "Choose clinic date", exact: true });
  await expect(cancellationCalendar).toBeVisible();
  const assertClinicDates = async () => {
    const buttons = await cancellationCalendar.locator("button[data-date]").evaluateAll(elements => elements.map(element => ({ date: element.dataset.date, disabled: element.disabled })));
    assert.ok(buttons.length >= 28);
    for (const button of buttons) {
      const matches = button.date >= today && button.date <= finalDate &&
        new Date(`${button.date}T12:00:00.000Z`).getUTCDay() === 1 && button.date !== closedDate;
      assert.equal(button.disabled, !matches, `Clinic date ${button.date} must follow the selected weekday, coverage and cancellations.`);
    }
  };
  await assertClinicDates();
  await cancellationCalendar.getByRole("button", { name: "Next month", exact: true }).click();
  await assertClinicDates();
  await cancellationCalendar.getByRole("button", { name: "Next month", exact: true }).click();
  await assertClinicDates();
  await expect(cancellationCalendar.locator("button[data-date]:enabled")).toHaveCount(0);
  await cancellationCalendar.press("Escape");
  await expect(cancellationCalendar).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(clinicDateTrigger).toBeFocused();

  await page.setViewportSize({ width: 320, height: 844 });
  await clinicDateTrigger.click();
  await expect(cancellationCalendar).toBeVisible();
  const calendarBox = await cancellationCalendar.boundingBox();
  assert.ok(calendarBox.x >= 0 && calendarBox.x + calendarBox.width <= 320, "The clinic calendar must fit the mobile viewport.");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.screenshot({ path: path.join(output, "clinic-cancellation-calendar-320.png"), fullPage: true });
  await cancellationCalendar.locator(`button[data-date="${clinicDate}"]`).click();
  await expect(cancellationCalendar).toHaveCount(0);
  await expect(cancelClinicDate).toBeDisabled();
  await cancellationReason.fill("   ");
  await expect(cancelClinicDate).toBeDisabled();
  await cancellationReason.fill("  The clinic is closed for maintenance.  ");
  await expect(cancelClinicDate).toBeEnabled();
  await page.setViewportSize({ width: 1440, height: 1000 });
  const writesBeforeCancellation = writes.length;
  await cancelClinicDate.evaluate(button => {
    button.form.requestSubmit();
    button.form.requestSubmit();
  });
  await expect(dialog).toHaveCount(0);
  assert.equal(writes.length, writesBeforeCancellation + 1, "Repeated cancellation submits must issue one request.");
  assert.ok(writes.at(-1).path.endsWith("/appointment-cancellations"));
  assert.deepEqual(writes.at(-1).data, { scheduleId: "legacy-schedule", appointmentDate: clinicDate, reason: "The clinic is closed for maintenance." });

  await mondaySchedule.click();
  await scheduleActions.getByRole("button", { name: /^Cancel a clinic date/ }).click();
  await expect(dialog).toBeVisible();
  await expect(cancellationReason).toHaveValue("");
  await expect(clinicDateTrigger).toBeEnabled();
  await expect(cancelClinicDate).toBeDisabled();
  await clinicDateTrigger.click();
  await expect(cancellationCalendar.locator(`button[data-date="${clinicDate}"]`)).toBeDisabled();
  await cancellationCalendar.press("Escape");
  await dialog.getByRole("button", { name: "Keep clinic date", exact: true }).click();

  const closures = page.getByRole("region", { name: "Closed clinic dates", exact: true });
  await expect(closures).toContainText("The clinic is closed for maintenance.");
  const reopen = closures.getByRole("button", { name: /^Reopen clinic date/ }).first();
  const beforeReopen = writes.length;
  await reopen.click();
  const reopenDialog = page.getByRole("alertdialog", { name: "Reopen clinic date?", exact: true });
  await expect(reopenDialog).toContainText("Previously cancelled visits remain cancelled.");
  await reopenDialog.getByRole("button", { name: "Keep date closed", exact: true }).click();
  assert.equal(writes.length, beforeReopen, "Dismissing reopening must preserve the closure.");
  await reopen.click();
  await reopenDialog.getByRole("button", { name: "Reopen clinic date", exact: true }).click();
  await expect(reopenDialog.getByRole("alert")).toContainText("Clinic date could not be reopened.");
  await reopenDialog.getByRole("button", { name: "Reopen clinic date", exact: true }).click();
  await expect(reopenDialog).toHaveCount(0);
  await expect(closures).not.toContainText("The clinic is closed for maintenance.");
  assert.equal(writes.at(-1).method, "DELETE");

  await mondaySchedule.click();
  await scheduleActions.getByRole("button", { name: /^Remove schedule/ }).click();
  dialog = page.getByRole("alertdialog", { name: "Remove this recurring schedule?", exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Remove schedule", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  assert.equal(writes.at(-1).method, "DELETE");
  assert.ok(writes.at(-1).path.endsWith("/schedules/legacy-schedule"));
  assert.equal(records.length, 0);

  const todayDay = days[(new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7];
  records.push({ id: "today-schedule", dayOfWeek: todayDay, startTime: "08:00", endTime: "23:59",
    bookingMethod: "SCHEDULE", patientBookingOpensAt: "06:00", slotDurationMinutes: 30,
    maxPatients: 1, effectiveFrom: today, effectiveUntil: "", isActive: true });
  unavailability.push({ id: "today-closure", exceptionDate: today, startTime: null, endTime: null, reason: "Today's clinic is cancelled." });
  await page.evaluate(() => window.dispatchEvent(new window.Event("clinic:refresh")));
  const todaySection = page.getByRole("region", { name: `${todayDay[0] + todayDay.slice(1).toLowerCase()} schedules`, exact: true });
  await expect(todaySection).toContainText("Cancelled today");
  await expect(todaySection.getByRole("button", { name: /^Manage/ })).not.toHaveAccessibleName(/ Open$/);
  await closures.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(output, "closed-clinic-dates.png"), fullPage: true });
  await closures.getByRole("listitem").filter({ hasText: "Today's clinic is cancelled." }).getByRole("button", { name: /^Reopen clinic date/ }).click();
  await reopenDialog.getByRole("button", { name: "Reopen clinic date", exact: true }).click();
  await expect(todaySection.getByRole("button", { name: /^Manage/ })).toHaveAccessibleName(/ Open$/);

  assert.deepEqual(browserErrors, []);
  assert.ok(records.every(schedule => schedule.bookingMethod !== "BOTH"));
  assert.ok(writes.filter(write => write.path.endsWith("/batch")).every(write => write.data.schedules.every(schedule => schedule.bookingMethod !== "BOTH")));
  console.log("Weekly clinic planner loading recovery, full-week, split-session, replacement confirmation, stale preview, legacy edit, cancellation, confirmed reopening, today's status, removal, keyboard, and mobile checks passed.");
} finally {
  await browser.close();
  await server.close();
}
