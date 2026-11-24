/* global window */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-staff-walkin-"));
const entry = `
  import React from 'react';import {createRoot} from 'react-dom/client';import {MemoryRouter} from 'react-router-dom';
  import {StaffWalkInPage} from '/src/pages/opd-staff/StaffWalkInPage.jsx';import {SecretaryWalkInPage} from '/src/pages/doctor-secretary/SecretaryWalkInPage.jsx';import {api} from '/src/services/api.js';import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  const Page=location.pathname.startsWith('/secretary/')?SecretaryWalkInPage:StaffWalkInPage;
  createRoot(document.getElementById('root')).render(<MemoryRouter><main className="mx-auto max-w-7xl p-4 sm:p-6"><Page/></main></MemoryRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{ name: "staff-walkin-fixture", enforce: "pre",
    resolveId(id) { if (id === "/walkin-fixture.jsx") return "/__walkin-fixture.jsx"; },
    load(id) {
      if (id === "/__walkin-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(){}";
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!["/staff/walk-ins", "/secretary/walk-ins"].includes(req.url)) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/walkin-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()], resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, temporaryDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "America/Los_Angeles" });
  // The browser is still on October 31 while the hospital has entered Sunday.
  await page.clock.install({ time: new Date("2026-11-01T00:01:00+08:00") });
  const errors = [], writes = [], unexpected = [], availabilityRequests = [], doctorQueries = [], monthlyRequests = [], invitationWrites = [], secretaryWrites = [];
  let allDoctorsUnavailable = false, delayNextDoctorList = null, delayNextMonth = null, registrationDate;
  page.on("pageerror", error => errors.push(error.message));
  const patient = { id: "patient-existing", name: "Ana Rivera Example", contactNumber: "09171230001", dateOfBirth: "2000-01-02", isInvitationEligible: true, hasEmailInvitation: false };
  const invitedPatient = { ...patient, id: "patient-invited", name: "Dalia Invited Example",
    email: "dalia@example.test", hasEmailInvitation: true, canResendInvitation: true };
  let duplicatePatient = patient;
  const doctorId = "11111111-1111-4111-8111-111111111111";
  const secondDoctorId = "22222222-2222-4222-8222-222222222222";
  const thirdDoctorId = "33333333-3333-4333-8333-333333333333";
  const staffConcerns = [
    { id: "44444444-4444-4444-8444-444444444444", label: "Follow-up visit", updatedAt: "2026-10-30T00:00:00.000Z" },
    { id: "55555555-5555-4555-8555-555555555555", label: "Medication review", updatedAt: "2026-10-30T00:00:00.000Z" },
  ];
  let secretaryConcerns = [
    { id: "66666666-6666-4666-8666-666666666666", label: "Headache", updatedAt: "2026-10-30T00:00:00.000Z" },
  ];
  let failSecretaryConcerns = false;
  const choose = async (label, value) => {
    const input = page.getByRole("combobox", { name: label, exact: true });
    await input.click();
    await page.locator(`[role="option"][data-value="${value}"]`).click();
  };
  const chooseAppointmentDate = async (date) => {
    await page.getByRole("button", { name: "Visit date", exact: true }).click();
    const calendar = page.getByRole("dialog", { name: "Choose appointment date", exact: true });
    for (let index = 0; index < 12 && !(await calendar.locator(`[data-date="${date}"]`).count()); index += 1) {
      await calendar.getByRole("button", { name: "Next month", exact: true }).click();
    }
    await expect(calendar.locator(`[data-date="${date}"]`)).toBeEnabled();
    await calendar.locator(`[data-date="${date}"]`).click();
    await expect(calendar).toHaveCount(0);
  };
  const nextDate = (date, offset) => {
    const result = new Date(`${date}T12:00:00Z`);
    result.setUTCDate(result.getUTCDate() + offset);
    return result.toISOString().slice(0, 10);
  };
  const delayDoctors = () => {
    let release, started;
    const wait = new Promise(resolve => { release = resolve; });
    const begun = new Promise(resolve => { started = resolve; });
    delayNextDoctorList = { wait, started };
    return { release, begun };
  };
  const assertPreservedPatient = async () => {
    await expect(page.getByRole("textbox", { name: "First name", exact: true })).toHaveValue("Dana");
    await expect(page.getByLabel("Middle name (optional)", { exact: true })).toHaveValue("Rivera");
    await expect(page.getByLabel("Patient email (optional)", { exact: true })).toHaveValue("dana@example.test");
  };
  const assertScheduleControls = async () => {
    await expect(page.getByLabel("Start time", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("End time", { exact: true })).toHaveCount(0);
    await expect(page.locator('input[name="startTime"], input[name="endTime"]')).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Available appointment time", exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Visit date", { exact: true })).toHaveAttribute("readonly", "");
    await expect(page.getByLabel("Visit date", { exact: true })).toHaveValue(/^Today · /u);
    await expect(page.locator('input[type="date"][name="appointmentDate"]')).toHaveCount(0);
  };
  const assertSchedulePayload = input => {
    assert.equal(input.bookingPath, "SCHEDULE");
    assert.equal(input.doctorId, secondDoctorId, "Queue registration must use the chosen second doctor.");
    assert.equal(Object.hasOwn(input, "startTime"), false, "Schedule visits must omit appointment start times.");
    assert.equal(Object.hasOwn(input, "endTime"), false, "Schedule visits must omit appointment end times.");
  };
  const assertNaturalPanels = async () => {
    for (const name of ["Patient information", "Visit details"]) {
      const heights = await page.getByRole("region", { name, exact: true }).evaluate(element => {
        const originalStyle = element.getAttribute("style");
        const actual = element.getBoundingClientRect().height;
        element.style.alignSelf = "start";
        const natural = element.getBoundingClientRect().height;
        if (originalStyle === null) element.removeAttribute("style");
        else element.setAttribute("style", originalStyle);
        return { actual, natural };
      });
      assert.ok(Math.abs(heights.actual - heights.natural) < 1, `${name} must keep its natural height rather than stretch to its sibling.`);
    }
  };
  const fillNewPatient = async (firstName, middleName) => {
    for (const [name, value] of [["firstName", firstName], ["middleName", middleName], ["lastName", "Example"], ["contactNumber", "09171230003"], ["dateOfBirth", "2000-01-02"], ["addressLine", "123 Test Street"]]) await page.locator(`input[name="${name}"]`).fill(value);
  };
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/doctor/managed-concerns") {
      return failSecretaryConcerns
        ? route.fulfill({ status: 503, json: { message: "Concern list unavailable." } })
        : route.fulfill({ json: { concerns: secretaryConcerns } });
    }
    if (/^\/api\/staff\/doctors\/[^/]+\/concerns$/.test(url.pathname)) {
      return route.fulfill({ json: { concerns: url.pathname.includes(secondDoctorId) ? staffConcerns : [] } });
    }
    if (url.pathname === "/api/doctor/profile") return route.fulfill({ json: { profile: {
      assignedDoctor: { id: doctorId, name: "Dr. Mira Example", specialization: "Internal medicine", roomNumber: "101" },
    } } });
    if (url.pathname === "/api/doctor/walk-in-patients") return route.fulfill({ json: { patients: [patient] } });
    if (url.pathname === "/api/doctor/walk-ins" && route.request().method() === "POST") {
      const input = route.request().postDataJSON(); secretaryWrites.push(input);
      return route.fulfill({ json: { bookingPath: input.bookingPath, patientId: patient.id } });
    }
    if (url.pathname === "/api/staff/doctors") {
      const query = Object.fromEntries(url.searchParams);
      doctorQueries.push(query);
      const doctors = [
        { id: doctorId, name: "Dr. Mira Example", specialization: "Internal medicine" },
        { id: secondDoctorId, name: "Dr. Luis Example", specialization: "Family medicine" },
        { id: thirdDoctorId, name: "Dr. Nina Example", specialization: "Pediatrics" },
      ].map(item => ({ ...item, acceptsAppointments: item.id !== doctorId, walkInAvailability: {
        available: !allDoctorsUnavailable && item.id !== doctorId,
        reason: item.id === doctorId
          ? query.bookingPath === "APPOINTMENT" ? "This doctor does not offer by-appointment visits." : "No clinic today"
          : allDoctorsUnavailable ? "No appointment hours are set on this date. Choose another date." : null,
        windows: allDoctorsUnavailable || item.id === doctorId ? [] : [{ startTime: "08:00", endTime: "16:00" }],
        appointmentTimes: allDoctorsUnavailable || item.id === doctorId || query.bookingPath !== "APPOINTMENT" ? [] : [{ startTime: "14:00", endTime: "14:30" }],
      } }));
      const pendingDelay = delayNextDoctorList;
      delayNextDoctorList = null;
      if (pendingDelay) {
        pendingDelay.started(query);
        await pendingDelay.wait;
      }
      return route.fulfill({ json: { doctors } });
    }
    if (url.pathname === "/api/staff/patients") return route.fulfill({ json: {
      patients: [url.searchParams.get("search")?.toLowerCase().includes("invited") ? invitedPatient : patient],
    } });
    if (url.pathname === `/api/staff/patients/${invitedPatient.id}/invitation/resend` && route.request().method() === "POST") {
      invitationWrites.push(url.pathname);
      return route.fulfill({ json: { message: "Invitation sent. Ask the patient to check their email." } });
    }
    if (url.pathname.endsWith("/pending-record-claims")) return route.fulfill({ json: { claims: [] } });
    if (url.pathname.endsWith("/monthly-availability")) {
      monthlyRequests.push(url.pathname);
      const month = url.searchParams.get("month");
      const daysInMonth = new Date(`${month}-01T12:00:00Z`);
      daysInMonth.setUTCMonth(daysInMonth.getUTCMonth() + 1, 0);
      const days = Array.from({ length: daysInMonth.getUTCDate() }, (_, index) => {
        const date = `${month}-${String(index + 1).padStart(2, "0")}`;
        const secretaryCalendar = url.pathname.includes(doctorId);
        const available = !allDoctorsUnavailable && (secretaryCalendar
          ? [nextDate(registrationDate, 1), nextDate(registrationDate, 4)].includes(date) || date.endsWith("-05")
          : [registrationDate, nextDate(registrationDate, 1), nextDate(registrationDate, 4)].includes(date));
        return { date, methods: date === nextDate(registrationDate, 3) ? ["SCHEDULE"] : ["APPOINTMENT"], appointmentTimes: available ? [{ startTime: "14:00", endTime: "14:30" }] : [] };
      });
      const pendingDelay = delayNextMonth;
      delayNextMonth = null;
      if (pendingDelay) { pendingDelay.started(); await pendingDelay.wait; }
      return route.fulfill({ json: { month, days } });
    }
    if (url.pathname.endsWith("/availability")) {
      availabilityRequests.push(url.pathname);
      const scheduleOnly = url.pathname.includes(doctorId) && url.searchParams.get("date") === registrationDate;
      return route.fulfill({ json: { hasClinicSchedule: true, appointmentTimes: scheduleOnly ? [] : [{ startTime: "14:00", endTime: "14:30" }] } });
    }
    if (url.pathname === "/api/staff/walk-ins" && route.request().method() === "POST") {
      const input = route.request().postDataJSON(); writes.push(input);
      if (input.newPatient && !input.confirmedNewPerson) return route.fulfill({ status: 409, json: { message: "Possible duplicate", details: { code: "WALK_IN_DUPLICATE_CANDIDATES", candidates: [{ ...duplicatePatient, patientId: duplicatePatient.id, contactNumberSuffix: "0001" }] } } });
      return route.fulfill({ json: {
        bookingPath: input.bookingPath, patientId: patient.id, queueNumber: 18, invitationSent: input.invitePatient,
        accountConnectionEligible: true,
        ...(input.newPatient ? { registrationHandoff: { proof: "fictional-registration-proof", expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString() } } : {}),
      } });
    }
    unexpected.push(url.pathname); return route.fulfill({ status: 500, json: { message: "Unexpected fixture request" } });
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/staff/walk-ins`);
  await expect(page.getByRole("heading", { name: "Walk-in registration", exact: true })).toBeVisible();
  registrationDate = await page.locator('input[type="hidden"][name="appointmentDate"]').inputValue();
  assert.equal(registrationDate, "2026-11-01", "Schedule registration must start on the hospital date, regardless of browser timezone.");
  await expect(page.getByRole("button", { name: "Search", exact: true })).toHaveCount(0);
  await assertScheduleControls();
  const submit = page.getByRole("button", { name: "Register and issue queue number", exact: true });
  await expect(submit).toBeDisabled();
  const search = page.getByRole("combobox", { name: "Find a patient", exact: true });
  const doctor = page.getByRole("combobox", { name: "Doctor", exact: true });
  const specialization = page.getByRole("combobox", { name: "Specialization", exact: true });
  await expect(doctor).toBeEnabled();
  await expect(doctor).toHaveAttribute("data-value", "");
  await expect(search).toBeDisabled();
  await expect(page.getByRole("button", { name: "New patient", exact: true })).toBeDisabled();
  const clinicBox = await page.getByRole("region", { name: "Choose clinic", exact: true }).boundingBox();
  const patientBox = await page.getByRole("region", { name: "Patient information", exact: true }).boundingBox();
  assert.ok(clinicBox && patientBox && clinicBox.y + clinicBox.height <= patientBox.y, "Clinic selection must precede patient entry.");
  await doctor.click();
  const unavailableDoctor = page.getByRole("option", { name: /Dr\. Mira Example.*No clinic today/u });
  await expect(unavailableDoctor).toHaveAttribute("aria-disabled", "true");
  await unavailableDoctor.click({ force: true });
  await expect(doctor).toHaveAttribute("data-value", "");
  await expect(search).toBeDisabled();
  await doctor.press("Escape");
  await specialization.click();
  await expect(page.getByRole("option", { name: "Family medicine", exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: "Pediatrics", exact: true })).toBeVisible();
  await page.getByRole("option", { name: "Family medicine", exact: true }).click();
  await doctor.click();
  await expect(page.getByRole("option", { name: /Dr\. Mira Example/u })).toHaveCount(0);
  await page.getByRole("option", { name: /Dr\. Luis Example/u }).click();
  await expect(doctor).toHaveAttribute("data-value", secondDoctorId);
  await expect(search).toBeEnabled();
  const initialConcerns = page.getByRole("group", { name: "Checkup concern", exact: true });
  await initialConcerns.getByRole("checkbox", { name: "Follow-up visit", exact: true }).check();
  await initialConcerns.getByRole("checkbox", { name: "Other concern", exact: true }).check();
  await initialConcerns.getByRole("textbox", { name: "Describe your concern", exact: true }).fill("Previous doctor's concern");
  await specialization.click();
  await page.getByRole("option", { name: "Pediatrics", exact: true }).click();
  await doctor.click();
  await page.getByRole("option", { name: /Dr\. Nina Example/u }).click();
  await expect(initialConcerns.getByRole("checkbox")).toHaveCount(1);
  await expect(initialConcerns.getByRole("checkbox", { name: "Other concern", exact: true })).not.toBeChecked();
  await specialization.click();
  await page.getByRole("option", { name: "Family medicine", exact: true }).click();
  await doctor.click();
  await page.getByRole("option", { name: /Dr\. Luis Example/u }).click();
  await expect(initialConcerns.getByRole("checkbox", { name: "Follow-up visit", exact: true })).not.toBeChecked();
  await expect(initialConcerns.getByRole("checkbox", { name: "Other concern", exact: true })).not.toBeChecked();
  await expect(initialConcerns.getByRole("textbox")).toHaveCount(0);
  await search.fill("Ana"); await search.press("Enter"); assert.equal(writes.length, 0);
  await expect(page.getByRole("option", { name: /Ana Rivera Example/u })).toBeVisible();
  await search.press("ArrowDown"); await search.press("Enter");
  await expect(page.getByText("Selected patient", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Connect an online account", exact: true })).toBeVisible();
  // Entering an invitation email hides the alternative code flow immediately;
  // clearing it restores pairing only for an uninvited counter record.
  const invitationEmail = page.getByLabel("Patient email (optional)", { exact: true });
  await invitationEmail.fill("ana@example.test");
  await expect(page.getByRole("button", { name: "Issue five-minute code", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Connect an online account", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Resend invitation", exact: true })).toHaveCount(0);
  await invitationEmail.fill("");
  await expect(page.getByRole("heading", { name: "Connect an online account", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Change", exact: true }).click();
  await search.fill("Invited");
  await page.getByRole("option", { name: /Dalia Invited Example/u }).click();
  await expect(page.getByText("Selected patient", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Connect an online account", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Issue five-minute code", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Resend invitation", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Invitation sent. Ask the patient to check their email." })).toBeVisible();
  assert.deepEqual(invitationWrites, [`/api/staff/patients/${invitedPatient.id}/invitation/resend`]);
  await page.getByRole("button", { name: "Change", exact: true }).click();
  await search.fill("Ana");
  await page.getByRole("option", { name: /Ana Rivera Example/u }).click();
  await expect(page.getByRole("heading", { name: "Connect an online account", exact: true })).toBeVisible();
  assert.equal(writes.length, 0, "Selecting a patient must not register a visit.");
  await choose("Priority type", "PERSON_WITH_DISABILITY");
  await expect(page.getByText("Select a priority category only after checking the patient's ID or condition. Priority is granted when you register the visit.", { exact: true })).toBeVisible();
  await expect(page.getByText("Priority remains pending until the Secretary verifies the patient's supporting ID or condition.", { exact: true })).toHaveCount(0);
  await choose("Priority type", "");
  await choose("Visit type", "APPOINTMENT");
  const bookAppointment = page.getByRole("button", { name: "Book appointment", exact: true });
  await expect(bookAppointment).toBeDisabled();
  await expect(page.getByRole("combobox", { name: "Available appointment time", exact: true })).toBeEnabled();
  let releaseMonth, monthStarted;
  const monthWait = new Promise(resolve => { releaseMonth = resolve; });
  const monthBegun = new Promise(resolve => { monthStarted = resolve; });
  delayNextMonth = { wait: monthWait, started: monthStarted };
  await page.getByRole("button", { name: "Visit date", exact: true }).click();
  await monthBegun;
  const calendar = page.getByRole("dialog", { name: "Choose appointment date", exact: true });
  await expect(calendar.getByText("Checking appointment dates...", { exact: true })).toBeVisible();
  assert.equal(await calendar.locator("[data-date]:enabled").count(), 0, "Dates stay disabled until availability returns.");
  releaseMonth();
  await expect(calendar.locator(`[data-date="${registrationDate}"]`)).toBeEnabled();
  const disabledDate = await calendar.locator("[data-date]:disabled").first().getAttribute("data-date");
  await calendar.locator(`[data-date="${disabledDate}"]`).click({ force: true });
  await expect(calendar).toBeVisible();
  await expect(page.locator('input[type="hidden"][name="appointmentDate"]')).toHaveValue(registrationDate);
  await calendar.press("Escape");
  await expect(page.getByRole("button", { name: "Visit date", exact: true })).toBeFocused();
  await choose("Available appointment time", "14:00");
  await expect(bookAppointment).toBeEnabled();
  await choose("Visit type", "SCHEDULE");
  await assertScheduleControls();
  const concernFields = page.getByRole("group", { name: "Checkup concern", exact: true });
  for (const checkbox of await concernFields.getByRole("checkbox").all()) await expect(checkbox).not.toBeChecked();
  await concernFields.getByRole("checkbox", { name: "Follow-up visit", exact: true }).check();
  await concernFields.getByRole("checkbox", { name: "Medication review", exact: true }).check();
  await concernFields.getByRole("checkbox", { name: "Other concern", exact: true }).check();
  await concernFields.getByRole("textbox", { name: "Describe your concern", exact: true }).fill("Follow-up consultation");
  await choose("Priority type", "PERSON_WITH_DISABILITY");
  await submit.click();
  await expect(page.getByRole("status").filter({ hasText: "Patient registered successfully. Queue number: 18." })).toBeVisible();
  assert.equal(writes[0].reasonForVisit, "Follow-up visit; Medication review; Other concern: Follow-up consultation");
  assert.deepEqual(writes[0].concernSelections, staffConcerns.map(({ id, updatedAt }) => ({ id, updatedAt })));
  assert.equal(writes[0].otherConcern, "Follow-up consultation");
  for (const checkbox of await concernFields.getByRole("checkbox").all()) await expect(checkbox).not.toBeChecked();
  await expect(page.getByRole("region", { name: "Choose clinic", exact: true })).toBeVisible();
  await expect(page.getByText("Queue number issued", { exact: true })).toHaveCount(0);
  assert.equal(writes[0].existingPatientId, patient.id);
  assert.equal(writes[0].priorityCategory, "PERSON_WITH_DISABILITY");
  for (const field of ["verifyPriorityInPerson", "verifiedById", "status"]) assert.equal(writes[0][field], undefined);
  assert.equal(writes[0].invitePatient, false); assertSchedulePayload(writes[0]);
  await expect(page.getByRole("heading", { name: "Patient information", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Register another walk-in", exact: true })).toHaveCount(0);
  await expect(search).toHaveValue("");
  await choose("Doctor", secondDoctorId);
  await page.getByRole("button", { name: "New patient", exact: true }).click();
  for (const name of ["firstName", "lastName", "dateOfBirth", "addressLine"]) {
    const label = page.locator(`label:has(input[name="${name}"])`);
    await expect(label.locator("span.text-danger-600[aria-hidden='true']")).toHaveText("*");
  }
  const writesBeforeInvalidPatient = writes.length;
  await submit.click();
  for (const name of ["firstName", "lastName", "contactNumber", "dateOfBirth", "addressLine"]) {
    await expect(page.locator(`[name="${name}"]`)).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator(`#${name}-error`)).toBeVisible();
  }
  await expect(page.locator('[name="firstName"]')).toBeFocused();
  await expect(page.locator('[name="middleName"]')).not.toHaveAttribute("aria-invalid", "true");
  for (const [name, value] of [["firstName", "Dana2"], ["middleName", "Rivera٣"], ["lastName", "Example4"],
    ["contactNumber", "0917123000"], ["dateOfBirth", registrationDate], ["addressLine", "    "]]) {
    await page.locator(`[name="${name}"]`).fill(value);
  }
  await page.locator('[name="inviteEmail"]').fill("invalid-email");
  await submit.click();
  await expect(page.getByText("First name cannot contain numbers.", { exact: true })).toBeVisible();
  await expect(page.getByText("Middle name cannot contain numbers.", { exact: true })).toBeVisible();
  await expect(page.getByText("Last name cannot contain numbers.", { exact: true })).toBeVisible();
  await expect(page.getByText("Enter an 11-digit contact number.", { exact: true })).toBeVisible();
  await expect(page.getByText("Enter a birth date before today.", { exact: true })).toBeVisible();
  await expect(page.getByText("Address must contain at least 5 characters.", { exact: true })).toBeVisible();
  await expect(page.getByText("Enter a valid email address.", { exact: true })).toBeVisible();
  await expect(page.locator('[name="firstName"]')).toHaveValue("Dana2");
  await expect(page.locator('[name="contactNumber"]')).toHaveAttribute("maxlength", "11");
  await expect(page.locator('[name="contactNumber"]')).toHaveAttribute("inputmode", "numeric");
  assert.equal(writes.length, writesBeforeInvalidPatient, "Invalid patient details must never reach registration.");
  await page.setViewportSize({ width: 320, height: 844 });
  assert.ok(await page.evaluate(() => window.document.documentElement.scrollWidth <= window.innerWidth), "Field errors must fit a narrow mobile screen.");
  await page.screenshot({ path: path.join(temporaryDirectory, "walkin-validation-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fillNewPatient("Dana", "Rivera");
  await expect(page.getByLabel("Middle name (optional)", { exact: true })).not.toHaveAttribute("required", "");
  await page.locator('input[name="inviteEmail"]').fill("dana@example.test");
  await choose("Specialization", "");
  await choose("Doctor", thirdDoctorId);
  await assertPreservedPatient();
  await choose("Specialization", "Family medicine");
  await expect(doctor).toHaveAttribute("data-value", "");
  await expect(page.getByRole("textbox", { name: "First name", exact: true })).toBeDisabled();
  await expect(submit).toBeDisabled();
  await assertPreservedPatient();
  await choose("Doctor", secondDoctorId);
  await expect(page.getByRole("textbox", { name: "First name", exact: true })).toBeEnabled();
  await assertPreservedPatient();

  const firstName = page.getByRole("textbox", { name: "First name", exact: true });
  await expect(submit).toBeEnabled();
  await firstName.focus();
  const writesBeforeRefresh = writes.length;
  const sameQueryRefresh = delayDoctors();
  await page.evaluate(() => window.dispatchEvent(new window.Event("focus")));
  const refreshQuery = await sameQueryRefresh.begun;
  assert.equal(refreshQuery.bookingPath, "SCHEDULE");
  assert.equal(refreshQuery.date, await page.locator('input[type="hidden"][name="appointmentDate"]').inputValue());
  await expect(firstName).toBeEnabled();
  await expect(firstName).toBeFocused();
  await expect(submit).toBeDisabled();
  await firstName.press("End");
  await page.keyboard.type("h");
  await expect(firstName).toHaveValue("Danah");
  await expect(firstName).toBeFocused();
  await page.keyboard.press("Backspace");
  await expect(firstName).toHaveValue("Dana");
  sameQueryRefresh.release();
  await expect(submit).toBeEnabled();
  await expect(firstName).toBeFocused();
  await assertPreservedPatient();
  assert.equal(writes.length, writesBeforeRefresh, "Refreshing clinic availability while typing must not submit or duplicate a registration.");

  allDoctorsUnavailable = true;
  const pendingDoctors = delayDoctors();
  await choose("Visit type", "APPOINTMENT");
  await pendingDoctors.begun;
  await expect(firstName).toBeDisabled();
  await assertPreservedPatient();
  pendingDoctors.release();
  await expect(page.getByText("No appointment hours are set on this date. Choose another date.", { exact: true })).toBeVisible();
  await choose("Doctor", "");
  await expect(page.getByText("No appointment times are available on this date. Select a doctor and choose another date.", { exact: true })).toBeVisible();
  await expect(doctor).toHaveAttribute("data-value", "");
  await expect(firstName).toBeDisabled();
  await expect(page.getByRole("button", { name: "Visit date", exact: true })).toBeDisabled();
  await assertPreservedPatient();
  await choose("Specialization", "");
  await doctor.click();
  await expect(page.locator(`[role="option"][data-value="${doctorId}"]`)).toHaveAttribute("aria-disabled", "true");
  const appointmentDoctor = page.locator(`[role="option"][data-value="${secondDoctorId}"]`);
  await expect(appointmentDoctor).not.toHaveAttribute("aria-disabled", "true");
  await appointmentDoctor.click();
  await expect(doctor).toHaveAttribute("data-value", secondDoctorId);
  await expect(page.getByRole("combobox", { name: "Available appointment time", exact: true })).toBeDisabled();
  await expect(bookAppointment).toBeDisabled();
  await assertPreservedPatient();
  allDoctorsUnavailable = false;
  const appointmentDate = nextDate(registrationDate, 1);
  await chooseAppointmentDate(appointmentDate);
  const visitTypeBounds = await page.getByRole("combobox", { name: "Visit type", exact: true }).boundingBox();
  const visitDateBounds = await page.getByRole("button", { name: "Visit date", exact: true }).boundingBox();
  const appointmentTimeBounds = await page.getByRole("combobox", { name: "Available appointment time", exact: true }).boundingBox();
  assert.ok(visitTypeBounds && visitDateBounds && appointmentTimeBounds &&
    visitDateBounds.y >= visitTypeBounds.y + visitTypeBounds.height &&
    Math.abs(visitDateBounds.y - appointmentTimeBounds.y) <= 1 &&
    visitDateBounds.x + visitDateBounds.width <= appointmentTimeBounds.x,
  "The appointment date and time share the row below visit type, with the date first.");
  await page.getByRole("button", { name: "Visit date", exact: true }).click();
  const appointmentCalendar = page.getByRole("dialog", { name: "Choose appointment date", exact: true });
  await expect(appointmentCalendar.locator(`[data-date="${appointmentDate}"]`)).toBeEnabled();
  for (const month of ["2026-12", "2027-01"]) {
    await appointmentCalendar.getByRole("button", { name: "Next month", exact: true }).click();
    await expect(appointmentCalendar.locator(`[data-date="${month}-01"]`)).toBeVisible();
    await expect(appointmentCalendar.getByText("No appointment openings this month. Check the next month.", { exact: true })).toBeVisible();
    await expect(page.locator('input[type="hidden"][name="appointmentDate"]')).toHaveValue(appointmentDate);
  }
  for (const month of ["2026-12", "2026-11"]) {
    await appointmentCalendar.getByRole("button", { name: "Previous month", exact: true }).click();
    await expect(appointmentCalendar.locator(`[data-date="${month}-01"]`)).toBeVisible();
  }
  await expect(appointmentCalendar.locator(`[data-date="${appointmentDate}"]`)).toBeEnabled();
  await expect(page.locator('input[type="hidden"][name="appointmentDate"]')).toHaveValue(appointmentDate);
  for (const date of [nextDate(registrationDate, 2), nextDate(registrationDate, 3)]) {
    if (date.slice(0, 7) === appointmentDate.slice(0, 7)) {
      await expect(appointmentCalendar.locator(`[data-date="${date}"]`)).toBeDisabled();
    }
  }
  await page.screenshot({ path: path.join(temporaryDirectory, "walkin-calendar-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 320, height: 844 });
  const calendarBounds = await appointmentCalendar.boundingBox();
  assert.ok(calendarBounds && calendarBounds.x >= 0 && calendarBounds.x + calendarBounds.width <= 320, "The appointment calendar must fit the mobile viewport.");
  await page.screenshot({ path: path.join(temporaryDirectory, "walkin-calendar-mobile.png"), fullPage: true });
  await appointmentCalendar.press("Escape");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await choose("Doctor", secondDoctorId);
  await expect(firstName).toBeDisabled();
  await assertPreservedPatient();
  assert.equal(doctorQueries.at(-1).date, appointmentDate, "Changing the clinic date must refresh doctor eligibility.");
  await expect(bookAppointment).toBeDisabled();
  await expect(page.getByRole("combobox", { name: "Available appointment time", exact: false })).toBeEnabled();
  await choose(/^Available appointment time/u, "14:00");
  await expect(firstName).toBeEnabled();
  await assertPreservedPatient();
  await assertNaturalPanels();
  await page.screenshot({ path: path.join(temporaryDirectory, "walkin-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 320, height: 844 });
  assert.ok(await page.evaluate(() => window.document.documentElement.scrollWidth <= window.innerWidth), "New-patient fields and appointment controls must fit 320px.");
  await page.screenshot({ path: path.join(temporaryDirectory, "walkin-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await choose("Priority type", "PERSON_WITH_DISABILITY");
  await bookAppointment.click();
  await expect(page.getByRole("heading", { name: "This patient may already be registered", exact: true })).toBeVisible();
  await expect(firstName).toHaveValue("Dana");
  await expect(page.getByLabel("Middle name (optional)", { exact: true })).toHaveValue("Rivera");
  await expect(page.getByLabel("Patient email (optional)", { exact: true })).toHaveValue("dana@example.test");
  await page.getByRole("button", { name: /This is a different person/u }).click();
  await expect(page.getByRole("status").filter({ hasText: "Appointment booked successfully." })).toBeVisible();
  await expect(page.getByText("Appointment booked", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Patient account setup", exact: true })).toBeVisible();
  await expect(page.getByText("Dana Rivera Example", { exact: true })).toBeVisible();
  assert.equal(writes[2].confirmedNewPerson, true); assert.equal(writes[2].inviteEmail, "dana@example.test");
  assert.equal(writes[1].newPatient.middleName, "Rivera"); assert.equal(writes[2].newPatient.middleName, "Rivera");
  assert.equal(writes[2].doctorId, secondDoctorId); assert.equal(writes[2].invitePatient, true);
  assert.equal(writes[2].priorityCategory, "PERSON_WITH_DISABILITY");
  assert.equal(writes[2].appointmentDate, appointmentDate);
  assert.equal(writes[2].bookingPath, "APPOINTMENT"); assert.equal(writes[2].startTime, "14:00"); assert.equal(writes[2].endTime, "14:30");
  await expect(page.getByText("Ask the patient to open their email invitation and create a password. Their hospital record will be connected when account setup is finished.", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Give this patient their account code", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Issue five-minute code", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Patient left / end handoff", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Register another walk-in", exact: true }).click();
  await choose("Doctor", secondDoctorId);
  await fillNewPatient("Lina", "");
  await expect(page.getByLabel("Patient email (optional)", { exact: true })).toHaveValue("");
  await assertScheduleControls();
  await choose("Visit type", "APPOINTMENT");
  await expect(bookAppointment).toBeDisabled();
  await expect(page.getByRole("combobox", { name: "Available appointment time", exact: true })).toBeEnabled();
  await choose("Available appointment time", "14:00");
  await choose("Visit type", "SCHEDULE");
  await assertScheduleControls();
  await submit.click();
  await expect(page.getByRole("heading", { name: "This patient may already be registered", exact: true })).toBeVisible();
  await expect(page.getByLabel("Middle name (optional)", { exact: true })).toHaveValue("");
  await page.getByRole("button", { name: /This is a different person/u }).click();
  await expect(page.getByRole("status").filter({ hasText: "Patient registered successfully. Queue number: 18." })).toBeVisible();
  await expect(page.getByText("Queue number issued", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Patient information", exact: true })).toBeVisible();
  await expect(firstName).toHaveValue("");
  await expect(page.getByLabel("Middle name (optional)", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Patient email (optional)", { exact: true })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Issue five-minute code", exact: true })).toHaveCount(0);
  for (const input of writes.slice(3)) {
    assertSchedulePayload(input);
    assert.equal(input.newPatient.middleName, "", "Middle name must remain optional.");
    assert.equal(input.invitePatient, false);
    assert.equal(Object.hasOwn(input, "inviteEmail"), false);
  }
  assert.equal(writes[4].confirmedNewPerson, true);
  await expect(page.getByRole("button", { name: "Register another walk-in", exact: true })).toHaveCount(0);
  await choose("Doctor", secondDoctorId);
  await page.getByRole("button", { name: "Existing patient", exact: true }).click();
  await assertNaturalPanels();
  await page.setViewportSize({ width: 320, height: 844 });
  assert.ok(await page.evaluate(() => window.document.documentElement.scrollWidth <= window.innerWidth));
  await assertScheduleControls();
  await page.screenshot({ path: path.join(temporaryDirectory, "walkin-schedule-mobile.png"), fullPage: true });
  assert.equal(writes.length, 5);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await choose("Visit type", "APPOINTMENT");
  await choose("Available appointment time", "14:00");
  await search.fill("Ana");
  await expect(page.getByRole("option", { name: /Ana Rivera Example/u })).toBeVisible();
  await search.press("ArrowDown"); await search.press("Enter");
  await bookAppointment.click();
  await expect(page.getByRole("status").filter({ hasText: "Appointment booked successfully." })).toBeVisible();
  await expect(page.getByText("Appointment booked", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open appointments", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Choose clinic", exact: true })).toBeVisible();
  await expect(search).toHaveValue("");
  assert.equal(writes.length, 6);
  assert.equal(writes[5].bookingPath, "APPOINTMENT");
  assert.equal(writes[5].existingPatientId, patient.id);
  assert.equal(writes[5].invitePatient, false);

  // Advancing the hospital day must preserve an intentionally selected future
  // appointment; returning to Schedule selects today without losing the patient.
  await choose("Doctor", secondDoctorId);
  await page.getByRole("button", { name: "New patient", exact: true }).click();
  await fillNewPatient("Dana", "Rivera");
  await page.getByLabel("Patient email (optional)", { exact: true }).fill("dana@example.test");
  await choose("Visit type", "APPOINTMENT");
  const futureAppointmentDate = nextDate(registrationDate, 4);
  await chooseAppointmentDate(futureAppointmentDate);
  await choose("Available appointment time", "14:00");
  await page.clock.fastForward(24 * 60 * 60 * 1000);
  await page.evaluate(() => window.dispatchEvent(new window.Event("focus")));
  await expect(page.locator('input[type="hidden"][name="appointmentDate"]')).toHaveValue(futureAppointmentDate);
  await expect(page.getByRole("combobox", { name: "Available appointment time", exact: true })).toHaveAttribute("data-value", "14:00");
  await assertPreservedPatient();
  await choose("Visit type", "SCHEDULE");
  await expect(page.locator('input[type="hidden"][name="appointmentDate"]')).toHaveValue("2026-11-02");
  await assertScheduleControls();
  await assertPreservedPatient();
  await page.clock.fastForward(24 * 60 * 60 * 1000);
  await expect(page.locator('input[type="hidden"][name="appointmentDate"]')).toHaveValue("2026-11-03");
  await expect.poll(() => doctorQueries.at(-1).date).toBe("2026-11-03");
  await assertPreservedPatient();
  // A suspended tab may resume after its midnight timer was delayed.
  await page.clock.setSystemTime(new Date("2026-11-04T00:01:00+08:00"));
  await page.evaluate(() => window.dispatchEvent(new window.Event("focus")));
  await expect(page.locator('input[type="hidden"][name="appointmentDate"]')).toHaveValue("2026-11-04");
  await expect.poll(() => doctorQueries.at(-1).date).toBe("2026-11-04");
  await assertPreservedPatient();
  assert.equal(writes.length, 6, "Date changes and calendar navigation must not register another patient.");
  assert.ok(availabilityRequests.every(url => url.includes(secondDoctorId)), "Appointment availability must follow the selected second doctor.");
  assert.ok(monthlyRequests.length > 0 && monthlyRequests.every(url => url.includes(secondDoctorId)), "Calendar dates must come from the selected doctor's monthly availability.");
  assert.ok(doctorQueries.length > 1 && doctorQueries.every(query => /^\d{4}-\d{2}-\d{2}$/u.test(query.date) && ["SCHEDULE", "APPOINTMENT"].includes(query.bookingPath)), "Clinic eligibility must be requested for the selected date and visit type.");

  // An invitation for an existing counter record uses the same email/password
  // instructions as a new record, without an additional code handoff.
  await choose("Doctor", secondDoctorId);
  await page.getByRole("button", { name: "Existing patient", exact: true }).click();
  await search.fill("Ana");
  await expect(page.getByRole("option", { name: /Ana Rivera Example/u })).toBeVisible();
  await search.press("ArrowDown"); await search.press("Enter");
  await page.getByLabel("Patient email (optional)", { exact: true }).fill("ana@example.test");
  await submit.click();
  await expect(page.getByRole("heading", { name: "Patient account setup", exact: true })).toBeVisible();
  await expect(page.getByText("Ask the patient to open their email invitation and create a password. Their hospital record will be connected when account setup is finished.", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Give this patient their account code", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Issue five-minute code", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Patient left / end handoff", exact: true })).toHaveCount(0);
  assert.equal(writes.length, 7);
  assert.equal(writes[6].existingPatientId, patient.id);
  assert.equal(writes[6].invitePatient, true);
  assert.equal(writes[6].inviteEmail, "ana@example.test");
  // Choosing an invited duplicate must retain the resend action, not expose codes.
  duplicatePatient = invitedPatient;
  await page.getByRole("button", { name: "Register another walk-in", exact: true }).click();
  await choose("Doctor", secondDoctorId);
  await page.getByRole("button", { name: "New patient", exact: true }).click();
  await fillNewPatient("Dalia", "Invited");
  await submit.click();
  await page.getByRole("button", { name: "Use this existing patient", exact: true }).click();
  await expect(page.getByRole("button", { name: "Resend invitation", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Issue five-minute code", exact: true })).toHaveCount(0);
  // The secretary uses the assigned doctor's calendar even though doctorId in
  // the registration form is blank. Today's missing slots must not lock it.
  const secretaryMonthStart = monthlyRequests.length;
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/secretary/walk-ins`);
  await expect(page.getByRole("heading", { name: "Existing patient walk-in", exact: true })).toBeVisible();
  registrationDate = await page.locator('input[type="hidden"][name="appointmentDate"]').inputValue();
  assert.equal(registrationDate, "2026-11-04");
  await assertScheduleControls();
  await search.fill("Ana");
  await page.getByRole("option", { name: /Ana Rivera Example/u }).click();
  await expect(concernFields.getByRole("checkbox", { name: "Headache", exact: true })).toBeVisible();
  for (const checkbox of await concernFields.getByRole("checkbox").all()) await expect(checkbox).not.toBeChecked();
  await concernFields.getByRole("checkbox", { name: "Headache", exact: true }).check();
  await concernFields.getByRole("checkbox", { name: "Other concern", exact: true }).check();
  await concernFields.getByRole("textbox", { name: "Describe your concern", exact: true }).fill("Secretary calendar regression");
  await choose("Priority type", "PERSON_WITH_DISABILITY");
  await expect(page.getByText("Select a priority category only after checking the patient's ID or condition. Priority is granted when you register the visit.", { exact: true })).toBeVisible();
  await expect(page.getByText("Priority remains pending until the Secretary verifies the patient's supporting ID or condition.", { exact: true })).toHaveCount(0);
  await choose("Visit type", "APPOINTMENT");
  await expect(page.getByRole("combobox", { name: "Available appointment time", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Visit date", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Visit date", exact: true }).click();
  await expect(calendar.locator(`[data-date="${nextDate(registrationDate, 1)}"]`)).toBeEnabled();
  for (const offset of [-1, 0, 2, 3]) {
    await expect(calendar.locator(`[data-date="${nextDate(registrationDate, offset)}"]`)).toBeDisabled();
  }
  await calendar.getByRole("button", { name: "Next month", exact: true }).click();
  await expect(calendar.locator('[data-date="2026-12-05"]')).toBeEnabled();
  await expect(page.locator('input[type="hidden"][name="appointmentDate"]')).toHaveValue(registrationDate);
  await calendar.locator('[data-date="2026-12-05"]').click();
  await choose("Available appointment time", "14:00");
  await expect(bookAppointment).toBeEnabled();
  const secretaryDate = nextDate(registrationDate, 1);
  await page.getByRole("button", { name: "Visit date", exact: true }).click();
  await calendar.getByRole("button", { name: "Previous month", exact: true }).click();
  await expect(calendar.locator(`[data-date="${secretaryDate}"]`)).toBeEnabled();
  await calendar.locator(`[data-date="${secretaryDate}"]`).click();
  await expect(page.getByRole("combobox", { name: "Available appointment time", exact: true })).toHaveAttribute("data-value", "");
  await expect(bookAppointment).toBeDisabled();
  await expect(page.getByText(patient.name, { exact: true })).toBeVisible();
  await expect(concernFields.getByRole("textbox", { name: "Describe your concern", exact: true })).toHaveValue("Secretary calendar regression");
  await page.setViewportSize({ width: 320, height: 844 });
  await page.getByRole("button", { name: "Visit date", exact: true }).click();
  const secretaryCalendarBounds = await calendar.boundingBox();
  assert.ok(secretaryCalendarBounds && secretaryCalendarBounds.x >= 0 && secretaryCalendarBounds.x + secretaryCalendarBounds.width <= 320, "Secretary calendar must fit on mobile.");
  await calendar.press("Escape");
  await choose("Available appointment time", "14:00");
  await bookAppointment.click();
  await expect(page.getByRole("status").filter({ hasText: "Appointment booked successfully." })).toBeVisible();
  assert.equal(secretaryWrites.length, 1);
  assert.equal(secretaryWrites[0].appointmentDate, secretaryDate);
  assert.equal(secretaryWrites[0].existingPatientId, patient.id);
  assert.equal(secretaryWrites[0].bookingPath, "APPOINTMENT");
  assert.equal(secretaryWrites[0].startTime, "14:00");
  assert.equal(secretaryWrites[0].endTime, "14:30");
  assert.equal(secretaryWrites[0].priorityCategory, "PERSON_WITH_DISABILITY");
  assert.deepEqual(secretaryWrites[0].concernSelections, secretaryConcerns.map(({ id, updatedAt }) => ({ id, updatedAt })));
  assert.equal(secretaryWrites[0].reasonForVisit, "Headache; Other concern: Secretary calendar regression");
  for (const checkbox of await concernFields.getByRole("checkbox").all()) await expect(checkbox).not.toBeChecked();
  // No configured choices and a failed list request both retain Other concern.
  secretaryConcerns = [];
  await page.reload();
  await expect(concernFields.getByRole("checkbox")).toHaveCount(1);
  await expect(concernFields.getByRole("checkbox", { name: "Other concern", exact: true })).not.toBeChecked();
  failSecretaryConcerns = true;
  await page.reload();
  await expect(page.getByText("Concern choices could not load. You can describe your concern below.", { exact: true })).toBeVisible();
  await concernFields.getByRole("checkbox", { name: "Other concern", exact: true }).check();
  await concernFields.getByRole("textbox", { name: "Describe your concern", exact: true }).fill("Fallback concern");
  failSecretaryConcerns = false;
  await concernFields.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByText("Concern choices could not load. You can describe your concern below.", { exact: true })).toHaveCount(0);
  await expect(concernFields.getByRole("textbox", { name: "Describe your concern", exact: true })).toHaveValue("Fallback concern");
  for (const field of ["verifyPriorityInPerson", "verifiedById", "status"]) assert.equal(secretaryWrites[0][field], undefined);
  assert.ok(monthlyRequests.slice(secretaryMonthStart).length > 0 && monthlyRequests.slice(secretaryMonthStart).every(url => url.includes(doctorId)), "Secretary calendar must request only the assigned doctor's dates.");
  await assertScheduleControls();
  assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
  process.stdout.write(`Staff walk-in passed: hospital-date initialization despite browser timezone, automatic midnight and resumed-tab rollover, future appointment preservation, schedule-only Today display, clinic-first gating, no automatic doctor selection, unavailable doctors, specialization/doctor selection, appointment calendar loading and disabled dates, multiple-month/year navigation without changing selection, uninterrupted typing during same-query refresh with submission blocked, loading and unavailable-state input preservation, optional middle name and success display, direct selected-doctor queue registration, omitted schedule times after appointment toggles, required appointment slots, blank middle name, invitation, duplicate safeguards, natural panel heights and 320px calendar layout. Screenshots: ${temporaryDirectory}\n`);
} finally { await browser?.close(); await server.close(); }
