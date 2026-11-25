// Run from the repository root: node tests/browser/patient-doctor-search.test.mjs
import assert from "node:assert/strict";
import console from "node:console";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";
import { nativeSelect, selectDropdown } from "../helpers/searchableSelect.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter, Route, Routes} from 'react-router-dom';
  import {BookAppointmentPage} from '/src/pages/patient/BookAppointmentPage.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(
    <MemoryRouter initialEntries={['/patient/doctors']}>
      <main className="p-4 sm:p-6">
        <Routes><Route path="/patient/doctors/:doctorId?" element={<BookAppointmentPage directoryMode/>}/></Routes>
      </main>
    </MemoryRouter>
  );
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/patient-doctor-search-browser"),
  plugins: [{
    name: "isolated-patient-doctor-search", enforce: "pre",
    resolveId(id) { if (id === "/doctor-search-fixture.jsx") return "/__doctor-search-fixture.jsx"; },
    load(id) {
      if (id === "/__doctor-search-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) {
        return "export function useRealtimeRefresh(){}";
      }
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/patient/doctors") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/doctor-search-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { hmr: false, host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Manila" });
  const errors = [];
  const requests = [];
  page.on("pageerror", error => errors.push(error.message));
  const savedBio = `I care for children and their families.\n<img src=x onerror="globalThis.bioExecuted=true">\n${"A".repeat(180)}`;
  const today = "2098-04-14";
  await page.clock.install({ time: new Date(`${today}T08:00:00+08:00`) });
  const futureDate = new Date(`${today}T00:00:00.000Z`);
  futureDate.setUTCDate(futureDate.getUTCDate() + 7);
  const futureStart = futureDate.toISOString().slice(0, 10);
  const futureStartLabel = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(futureDate);
  const session = (startTime, endTime, bookingOpensAt, effectiveFrom = today) => ({ startTime, endTime, bookingOpensAt, slotDurationMinutes: 30, effectiveFrom, effectiveUntil: null });
  const doctors = [
    { id: "amelia", name: "Amelia Reyes", specialization: "PEDIATRICIAN", bio: savedBio, roomNumber: "101", methods: ["SCHEDULE", "APPOINTMENT"],
      acceptingToday: true, acceptingTodayUntil: "15:00", nextClinicDate: today, nextClinicMethods: ["SCHEDULE", "APPOINTMENT"],
      clinicDays: ["MONDAY", "THURSDAY"],
      clinicSchedule: [
        { dayOfWeek: "MONDAY", bookingOpensAt: "06:00", sessions: [session("08:00", "12:00", "06:00"), session("13:00", "15:00", "12:00")] },
        { dayOfWeek: "THURSDAY", bookingOpensAt: "07:00", sessions: [session("09:00", "11:00", "07:00")] },
      ],
      appointmentDays: ["TUESDAY", "THURSDAY"],
      appointmentSchedule: [
        { dayOfWeek: "TUESDAY", sessions: [session("10:00", "12:00", undefined, futureStart)] },
        { dayOfWeek: "THURSDAY", sessions: [session("14:00", "17:00", undefined)] },
      ],
    },
    { id: "gabriel", name: "Gabriel Santos", specialization: "INTERNAL MEDICINE", subSpecialization: "NEURO", bio: null, roomNumber: "202", methods: ["APPOINTMENT"],
      acceptingToday: false, nextClinicDate: "2098-04-18", nextClinicMethods: ["APPOINTMENT"],
      clinicDays: [], clinicSchedule: [], appointmentDays: ["FRIDAY"],
      appointmentSchedule: [{ dayOfWeek: "FRIDAY", sessions: [session("09:00", "12:00", undefined)] }],
    },
    { id: "lucia", name: "Lucia Navarro", specialization: "PEDIATRICIAN", roomNumber: "103", methods: [] },
    { id: "marco", name: "Marco Dela Cruz", specialization: "ENT", bio: " \n ", roomNumber: "104", methods: [] },
  ];
  let patientVisits = [
    { id: "other-doctor-today", doctorId: "gabriel", appointmentDate: today, status: "CONFIRMED", bookingPath: "APPOINTMENT" },
    { id: "cancelled-visit", doctorId: "gabriel", appointmentDate: "2098-04-16", status: "CANCELLED", bookingPath: "SCHEDULE" },
    { id: "rejected-visit", doctorId: "gabriel", appointmentDate: "2098-04-16", status: "REJECTED", bookingPath: "APPOINTMENT" },
    { id: "skipped-visit", doctorId: "gabriel", appointmentDate: "2098-04-17", status: "NO_SHOW", bookingPath: "SCHEDULE" },
  ];
  let visitCheckFails = false;
  let clinicAvailability = "OPEN";
  let releaseClinicAvailability;
  const bookingDays = [today, "2098-04-15", "2098-04-16", "2098-04-17"];
  const handleApiRoute = async route => {
    const request = route.request();
    const requestUrl = new URL(request.url());
    const requestPath = requestUrl.pathname;
    requests.push({ method: request.method(), path: requestPath });
    assert.equal(request.method(), "GET", "The browser regression must not modify records.");
    if (requestPath === "/api/doctors") return route.fulfill({ json: { doctors } });
    if (requestPath === "/api/patient/appointments") {
      return visitCheckFails
        ? route.fulfill({ status: 500, json: { message: "We could not check your visits. Please try again." } })
        : route.fulfill({ json: { appointments: patientVisits } });
    }
    if (requestPath === "/api/doctors/amelia/availability") {
      assert.equal(requestUrl.searchParams.get("date"), today, "Clinic availability must use today's hospital date.");
      if (clinicAvailability === "PENDING") await new Promise(resolve => { releaseClinicAvailability = resolve; });
      if (clinicAvailability === "FAILED") return route.fulfill({ status: 500, json: { message: "Clinic availability is temporarily unavailable." } });
      return route.fulfill({ json: clinicAvailability === "CLOSED"
        ? { hasClinicSchedule: false, bookingStatus: "CLINIC_CLOSED", slots: [] }
        : clinicAvailability === "NONE"
        ? { hasClinicSchedule: false, bookingStatus: "NO_SLOTS", slots: [] }
        : { hasClinicSchedule: true, bookingStatus: "OPEN", slots: [{ startTime: "08:00", endTime: "16:00" }] } });
    }
    if (/^\/api\/patient\/doctors\/[^/]+\/concerns$/.test(requestPath)) {
      return route.fulfill({ json: { concerns: [] } });
    }
    assert.equal(requestPath, "/api/doctors/amelia/monthly-availability");
    return route.fulfill({ json: { days: bookingDays.map(date => ({
      date, methods: ["APPOINTMENT"], appointmentSlots: [
        { startTime: "08:30", endTime: "09:00", available: true },
        { startTime: "09:00", endTime: "09:30", available: true },
      ],
    })) } });
  };
  await page.route("**/api/**", handleApiRoute);
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/patient/doctors`);
  const search = page.getByLabel("Search doctors", { exact: true });
  const field = page.getByRole("combobox", { name: "Field", exact: true });
  const cards = page.getByRole("list", { name: "Doctors", exact: true }).getByRole("listitem");
  await expect(cards).toHaveCount(4);
  await expect(page.getByText(savedBio, { exact: true })).toHaveCount(0);
  await expect(search).toHaveAttribute("placeholder", "Search doctors");
  await expect(nativeSelect(field)).toHaveValue("ALL");
  const desktopSearch = await search.boundingBox();
  const desktopField = await field.boundingBox();
  assert.ok(desktopSearch.x + desktopSearch.width <= desktopField.x, "Search should sit to the left of the field filter.");
  assert.ok(Math.abs(desktopSearch.y - desktopField.y) <= 4, "Desktop controls should share a row.");
  assert.equal(desktopSearch.height, 48, "Search should use the shared 48px control height.");
  assert.equal(desktopField.height, 48, "The field picker should match the search height.");

  // Search is case insensitive and trims outer whitespace for both names and specialties.
  await search.fill("  aMeLiA  ");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Amelia Reyes, MD");
  await search.fill("Dr.   Reyes   PEDIATRICIAN");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Amelia Reyes, MD");
  await search.fill("  pediatrician  ");
  await expect(cards).toHaveCount(2);
  await expect(page.getByText("Gabriel Santos, MD", { exact: true })).toHaveCount(0);
  await search.fill("neuro");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("INTERNAL MEDICINE · NEURO");
  await expect(nativeSelect(field).locator('option[value="NEURO"]')).toHaveCount(0);
  await search.fill("pediatrician");

  // A search and selected specialty apply together, including an honest empty result.
  await selectDropdown(field, "INTERNAL MEDICINE");
  await expect(cards).toHaveCount(0);
  await expect(page.getByText(/No doctors.*(match|found|listed)/)).toBeVisible();
  await search.fill("SaNtOs");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Gabriel Santos, MD");
  await search.fill("");
  await expect(cards).toHaveCount(1);
  await selectDropdown(field, "ALL");
  await expect(cards).toHaveCount(4);
  await search.fill("doctor with no match");
  await expect(cards).toHaveCount(0);
  await expect(page.getByText(/No doctors.*(match|found|listed)/)).toBeVisible();
  await search.fill("   ");
  await expect(cards).toHaveCount(4);
  await search.fill("");

  const output = path.join(root, ".tmp/patient-doctor-search");
  await fs.mkdir(output, { recursive: true });
  await search.blur();
  await page.screenshot({ path: path.join(output, "desktop.png"), fullPage: true, animations: "disabled" });
  await page.setViewportSize({ width: 320, height: 844 });
  const mobileSearch = await search.boundingBox();
  const mobileField = await field.boundingBox();
  assert.ok(mobileField.y >= mobileSearch.y + mobileSearch.height, "Mobile controls should stack.");
  assert.ok(Math.abs(mobileSearch.x - mobileField.x) <= 2, "Mobile controls should align at the left edge.");
  assert.ok(Math.abs(mobileSearch.width - mobileField.width) <= 2, "Mobile controls should both fill the row.");
  assert.equal(mobileSearch.height, 48);
  assert.equal(mobileField.height, 48);
  assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), "Directory must fit a 320px screen.");
  await page.screenshot({ path: path.join(output, "mobile.png"), fullPage: true, animations: "disabled" });

  // Filtering must preserve the directory's existing profile navigation.
  await search.fill("amelia");
  await cards.getByRole("button").click();
  const doctorName = page.getByRole("heading", { name: "Amelia Reyes, MD", exact: true });
  await expect(doctorName).toBeVisible();
  const doctorHeader = page.locator("header").filter({ has: doctorName });
  const biography = doctorHeader.getByText(savedBio, { exact: true });
  await expect(biography).toBeVisible();
  await expect(page.getByText(savedBio, { exact: true })).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "About the doctor", exact: true })).toHaveCount(0);
  await expect(doctorHeader.getByText(/^Accepts /)).toHaveCount(0);
  assert.equal(await biography.textContent(), savedBio, "The profile should display the doctor's saved text without interpreting markup.");
  const namePosition = await doctorName.boundingBox();
  const biographyPosition = await biography.boundingBox();
  assert.ok(biographyPosition.y >= namePosition.y + namePosition.height, "The saved biography should appear beneath the doctor's name in the profile header.");
  assert.equal(await biography.evaluate(element => globalThis.getComputedStyle(element).whiteSpace), "pre-line", "The saved biography's line breaks should remain visible.");
  assert.equal(await biography.locator("img").count(), 0);
  assert.equal(await page.evaluate(() => globalThis.bioExecuted), undefined);
  assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), "Long biography text must fit a 320px screen.");
  await page.screenshot({ path: path.join(output, "profile-mobile.png"), fullPage: true, animations: "disabled" });

  // Booking methods must show their own weekdays and clinic hours without mixing them.
  // Each weekday lists its own windows, and every window carries the booking type that uses it.
  const dayHours = day => page.getByRole("list", { name: `${day} clinic hours`, exact: true });
  const scheduleEntries = page.getByRole("listitem").filter({ hasText: "By schedule" });
  const appointmentEntries = page.getByRole("listitem").filter({ hasText: "By appointment" });
  await expect(scheduleEntries).toHaveCount(3);
  await expect(appointmentEntries).toHaveCount(2);
  await expect(dayHours("Monday").getByRole("listitem")).toHaveCount(2);
  await expect(dayHours("Monday")).toContainText(/8:00 AM.*12:00 PM/);
  await expect(dayHours("Monday")).toContainText(/1:00 PM.*3:00 PM/);
  await expect(dayHours("Monday")).toContainText("Registration opens at 6:00 AM");
  await expect(dayHours("Monday")).not.toContainText("By appointment");
  await expect(dayHours("Thursday").getByRole("listitem").nth(0)).toContainText(/9:00 AM.*11:00 AM/);
  await expect(dayHours("Thursday").getByRole("listitem").nth(0)).toContainText("By schedule");
  await expect(dayHours("Thursday").getByRole("listitem").nth(1)).toContainText(/2:00 PM.*5:00 PM/);
  await expect(dayHours("Thursday").getByRole("listitem").nth(1)).toContainText("By appointment");
  await expect(dayHours("Tuesday")).toContainText(/10:00 AM.*12:00 PM/);
  await expect(dayHours("Tuesday")).toContainText("By appointment");
  await expect(dayHours("Tuesday")).not.toContainText("By schedule");
  await expect(dayHours("Tuesday")).toContainText("30-minute visits");
  await expect(dayHours("Tuesday")).toContainText(futureStartLabel);
  await expect(scheduleEntries.filter({ hasText: /^(10:00 AM|2:00 PM)\s/ })).toHaveCount(0);
  await expect(appointmentEntries.filter({ hasText: /^(8:00 AM|9:00 AM|1:00 PM)\s/ })).toHaveCount(0);
  await expect(appointmentEntries.filter({ hasText: "Registration opens" })).toHaveCount(0);
  await expect(scheduleEntries.filter({ hasText: "30-minute visits" })).toHaveCount(0);
  assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), "Separated patient schedules must fit a 320px screen.");
  await page.screenshot({ path: path.join(output, "profile-schedules-mobile.png"), fullPage: true, animations: "disabled" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: path.join(output, "profile-schedules-desktop.png"), fullPage: true, animations: "disabled" });
  await page.getByRole("button", { name: "Back to doctors", exact: true }).click();
  await expect(search).toBeVisible();
  for (const name of ["gabriel", "lucia", "marco"]) {
    await search.fill(name);
    await cards.getByRole("button").click();
    await expect(page.getByRole("heading", { name: "About the doctor", exact: true })).toHaveCount(0);
    const profileHeader = page.locator("header").filter({ has: page.getByRole("heading", { name: /, MD$/ }) });
    await expect(profileHeader).toBeVisible();
    await expect(profileHeader.locator("p").filter({ hasText: /^\s*$/ })).toHaveCount(0);
    if (name === "gabriel") {
      await expect(page.getByRole("listitem").filter({ hasText: "By schedule" })).toHaveCount(0);
      await expect(page.getByRole("list", { name: "Friday clinic hours", exact: true })).toContainText("By appointment");
      await expect(page.getByRole("list", { name: "Friday clinic hours", exact: true })).toContainText(/9:00 AM.*12:00 PM/);
    }
    await page.getByRole("button", { name: "Back to doctors", exact: true }).click();
  }
  await search.fill("");
  await expect(cards).toHaveCount(4);
  assert.equal(requests.filter(request => request.path === "/api/doctors").length, 1, "Local filtering must reuse the loaded roster.");
  assert.equal(requests.filter(request => request.path === "/api/patient/appointments").length, 0,
    "Browsing doctor profiles must not fetch private visits until booking begins.");

  // A weekly clinic-list method alone does not mean the doctor has a clinic today.
  const joinClinic = page.getByRole("button", { name: "Join today's clinic list", exact: true });
  const bookAppointment = page.getByRole("button", { name: "Book an appointment", exact: true });
  clinicAvailability = "NONE";
  await search.fill("amelia");
  await cards.getByRole("button").click();
  await expect(page.getByText("No clinic schedule today.", { exact: true })).toBeVisible();
  await expect(joinClinic).toBeDisabled();
  await expect(bookAppointment).toBeEnabled();
  await page.getByRole("button", { name: "Back to doctors", exact: true }).click();

  clinicAvailability = "FAILED";
  await search.fill("amelia");
  await cards.getByRole("button").click();
  await expect(page.getByText("Unable to check today's clinic schedule. Refresh to try again.", { exact: true })).toBeVisible();
  await expect(joinClinic).toBeDisabled();
  await expect(bookAppointment).toBeEnabled();
  await page.getByRole("button", { name: "Back to doctors", exact: true }).click();

  clinicAvailability = "PENDING";
  await search.fill("amelia");
  await cards.getByRole("button").click();
  await expect.poll(() => typeof releaseClinicAvailability).toBe("function");
  await expect(joinClinic).toBeDisabled();
  await expect(bookAppointment).toBeEnabled();
  clinicAvailability = "NONE";
  releaseClinicAvailability();
  await expect(page.getByText("No clinic schedule today.", { exact: true })).toBeVisible();
  await expect(joinClinic).toBeDisabled();
  await page.getByRole("button", { name: "Back to doctors", exact: true }).click();
  assert.equal(requests.filter(request => request.path === "/api/patient/appointments").length, 0,
    "Unavailable clinic checks must not begin a patient booking.");

  // A closed clinic date must not be reported as missing weekly hours.
  clinicAvailability = "CLOSED";
  await search.fill("amelia");
  await cards.getByRole("button").click();
  await expect(page.getByText("Today's clinic has been cancelled. Please check the next clinic date.", { exact: true })).toBeVisible();
  await expect(joinClinic).toBeDisabled();
  await expect(page.getByText("No clinic schedule today.", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Back to doctors", exact: true }).click();

  // Reopening restores joining; another doctor's visit still enforces the daily limit.
  clinicAvailability = "OPEN";
  await search.fill("amelia");
  await cards.getByRole("button").click();
  await expect(joinClinic).toBeEnabled();
  await page.getByRole("button", { name: "Join today's clinic list", exact: true }).click();
  const dailyLimit = "You already have a visit on this date. You can book another day.";
  await expect(page.getByText(dailyLimit, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue to visit details", exact: true })).toBeDisabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  assert.equal(requests.filter(request => request.method === "POST").length, 0);
  await page.getByRole("button", { name: "Back to doctor", exact: true }).click();
  await page.getByRole("button", { name: "Book an appointment", exact: true }).click();
  const dateLabel = date => new Intl.DateTimeFormat("en-US", {
    weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00.000Z`));
  const selectBookingDate = async date => {
    const day = page.getByRole("button", { name: dateLabel(date), exact: true });
    await expect(day).toBeEnabled();
    await day.click();
  };
  await selectBookingDate(today);
  await expect(page.getByText(dailyLimit, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "8:30 AM", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Confirm schedule", exact: true })).toBeDisabled();
  await expect(page.getByText("Choose another day to see available times.", { exact: true })).toBeVisible();
  await expect(page.getByText("The doctor does not take appointment requests on this date.", { exact: true })).toHaveCount(0);
  assert.equal(requests.filter(request => request.method === "POST").length, 0);

  // Other dates remain bookable; cancelled and rejected visits release a day.
  await selectBookingDate("2098-04-15");
  await expect(page.getByText(dailyLimit, { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "8:30 AM", exact: true }).click();
  await expect(page.getByRole("button", { name: "Confirm schedule", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Confirm schedule", exact: true }).click();
  const details = page.getByRole("dialog", { name: "Appointment details", exact: true });
  await expect(details).toBeVisible();
  await details.getByRole("checkbox", { name: "Other concern", exact: true }).check();
  await details.getByLabel("Describe your concern", { exact: true }).fill("Follow-up consultation");
  await expect(details.getByRole("button", { name: "Book appointment", exact: true })).toBeEnabled();
  await details.getByRole("button", { name: "Close", exact: true }).click();
  await selectBookingDate("2098-04-16");
  await expect(page.getByRole("button", { name: "8:30 AM", exact: true })).toBeEnabled();
  await expect(page.getByText(dailyLimit, { exact: true })).toHaveCount(0);
  await selectBookingDate("2098-04-17");
  await expect(page.getByText(dailyLimit, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm schedule", exact: true })).toBeDisabled();

  // A completed appointment releases the day for another appointment only.
  await page.getByRole("button", { name: "Back to doctor", exact: true }).click();
  patientVisits = [
    { id: "completed-appointment", doctorId: "gabriel", appointmentDate: today, status: "COMPLETED", bookingPath: "APPOINTMENT" },
    { id: "completed-same-doctor", doctorId: "amelia", appointmentDate: today, status: "COMPLETED", bookingPath: "APPOINTMENT" },
  ];
  await page.getByRole("button", { name: "Book an appointment", exact: true }).click();
  await selectBookingDate(today);
  await expect(page.getByText(dailyLimit, { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "8:30 AM", exact: true }).click();
  await page.getByRole("button", { name: "Confirm schedule", exact: true }).click();
  await expect(details).toBeVisible();
  await details.getByRole("checkbox", { name: "Other concern", exact: true }).check();
  await details.getByLabel("Describe your concern", { exact: true }).fill("Another appointment after a completed visit");
  await expect(details.getByRole("button", { name: "Book appointment", exact: true })).toBeEnabled();
  await details.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Back to doctor", exact: true }).click();
  await page.getByRole("button", { name: "Join today's clinic list", exact: true }).click();
  await expect(page.getByText(dailyLimit, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue to visit details", exact: true })).toBeDisabled();

  await page.getByRole("button", { name: "Back to doctor", exact: true }).click();
  patientVisits = [{ id: "completed-clinic", doctorId: "gabriel", appointmentDate: today, status: "COMPLETED", bookingPath: "SCHEDULE" }];
  await page.getByRole("button", { name: "Book an appointment", exact: true }).click();
  await selectBookingDate(today);
  await expect(page.getByText(dailyLimit, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm schedule", exact: true })).toBeDisabled();

  await page.getByRole("button", { name: "Back to doctor", exact: true }).click();
  patientVisits = [
    { id: "completed-appointment", doctorId: "amelia", appointmentDate: today, status: "COMPLETED", bookingPath: "APPOINTMENT" },
    { id: "active-other-doctor", doctorId: "gabriel", appointmentDate: today, status: "CONFIRMED", bookingPath: "APPOINTMENT" },
  ];
  await page.getByRole("button", { name: "Book an appointment", exact: true }).click();
  await selectBookingDate(today);
  await expect(page.getByText(dailyLimit, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm schedule", exact: true })).toBeDisabled();

  // A failed visit check blocks joining even when the doctor's clinic is open.
  await page.getByRole("button", { name: "Back to doctor", exact: true }).click();
  patientVisits = [];
  visitCheckFails = true;
  await page.getByRole("button", { name: "Join today's clinic list", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("We could not check your visits. Please try again.");
  await expect(page.getByRole("button", { name: "Continue to visit details", exact: true })).toBeDisabled();
  assert.equal(requests.filter(request => request.method === "POST").length, 0);
  visitCheckFails = false;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByRole("button", { name: "Continue to visit details", exact: true })).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);

  // A patient outside the hospital timezone still checks the Manila clinic day.
  const overseasPage = await browser.newPage({ timezoneId: "America/Los_Angeles" });
  overseasPage.on("pageerror", error => errors.push(error.message));
  await overseasPage.clock.install({ time: new Date(`${today}T08:00:00+08:00`) });
  await overseasPage.route("**/api/**", handleApiRoute);
  await overseasPage.goto(`http://127.0.0.1:${server.httpServer.address().port}/patient/doctors`);
  await overseasPage.getByLabel("Search doctors", { exact: true }).fill("amelia");
  await overseasPage.getByRole("list", { name: "Doctors", exact: true }).getByRole("listitem").getByRole("button").click();
  await expect(overseasPage.getByRole("button", { name: "Join today's clinic list", exact: true })).toBeEnabled();
  await overseasPage.close();
  assert.deepEqual(errors, []);
  assert.equal(requests.filter(request => request.method === "POST").length, 0,
    "Blocked booking flows must not submit a visit.");
  console.log("PASS: doctor directory, biography, separate clinic methods, 320px layout, unavailable/pending/failed clinic gating and recovery, preserved appointment action, hospital-date availability, deferred visit fetch, cross-doctor daily limit, completed appointment rebooking, preserved clinic limit, mixed active/completed visits, next-day booking, cancelled/rejected release, No show limit, and failed-check retry.");
} finally {
  await browser?.close();
  await server.close();
}
