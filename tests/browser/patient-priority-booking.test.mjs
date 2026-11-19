// Runs the real booking and secretary components with fictional, isolated HTTP fixtures.
// Run from the repository root: node tests/browser/patient-priority-booking.test.mjs
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import console from "node:console";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";
import { nativeSelect, selectDropdown } from "../helpers/searchableSelect.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const doctorId = "11111111-1111-4111-8111-111111111111";
const concernVersion = "2026-10-17T00:00:00.000Z";
const startingConcerns = [
  { id: "22222222-2222-4222-8222-222222222222", label: "Pain", updatedAt: concernVersion },
  { id: "33333333-3333-4333-8333-333333333333", label: "Routine follow-up", updatedAt: concernVersion },
];
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {BrowserRouter,Routes,Route} from 'react-router-dom';
  import {BookAppointmentPage} from '/src/pages/patient/BookAppointmentPage.jsx';
  import {SecretaryPriorityPage} from '/src/pages/doctor-secretary/SecretaryPriorityPage.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  window.qa={proofs:0};
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(
    <BrowserRouter><main className="mx-auto max-w-6xl p-4"><Routes>
      <Route path="/patient/doctors/:doctorId" element={<BookAppointmentPage directoryMode/>}/>
      <Route path="/patient/appointments" element={<p>Submitted appointment</p>}/>
      <Route path="/secretary/priorities" element={<SecretaryPriorityPage/>}/>
    </Routes></main></BrowserRouter>);
`;
const plugin = {
  name: "isolated-priority-fixture", enforce: "pre",
  resolveId(id) { if (id === "/priority-fixture.jsx") return "/__priority-fixture.jsx"; },
  load(id) {
    if (id === "/__priority-fixture.jsx") return entry;
    const normalized = id.replaceAll("\\", "/");
    if (normalized.endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(callback){window.qa.refresh=callback}";
    if (normalized.endsWith("/hooks/useReverifiedAction.js")) return "export function useReverifiedAction(action){return(...args)=>{window.qa.proofs++;return action(...args)}}";
  },
  configureServer(instance) {
    instance.middlewares.use(async (req, res, next) => {
      if (!req.url.startsWith("/patient/") && !req.url.startsWith("/secretary/")) return next();
      res.setHeader("Content-Type", "text/html");
      res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/priority-fixture.jsx"></script></body></html>'));
    });
  },
};
const server = await createServer({
  configFile: false,
  root: path.join(root, "client"),
  cacheDir: path.join(root, "node_modules/.cache/patient-priority-booking"),
  plugins: [plugin, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { hmr: false, host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
  logLevel: "error",
});
await server.listen();
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: "Asia/Singapore" });
const page = await context.newPage();
page.setDefaultTimeout(5000);
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
const posts = [];
const reviews = [];
const screenshotDirectory = process.env.EOPD_TEST_SCREENSHOT_DIR || await fs.mkdtemp(path.join(os.tmpdir(), "eopd-patient-concerns-"));
if (screenshotDirectory) await fs.mkdir(screenshotDirectory, { recursive: true });
let available = true;
const cancelledClinicDates = new Set();
let failBooking = false;
let failConcernLoad = false;
let staleConcern = false;
let bookingRestriction = null;
let restrictOnSubmit = false;
let concerns = [...startingConcerns];
let documentType = "application/pdf";
let documentDenied = false;
let documentCalls = 0;
let reviewed = false;
const pdf = Buffer.from("%PDF-1.4\nFictional test ID");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP6kAAAAASUVORK5CYII=", "base64");
const doctor = { id: doctorId, name: "Demo Doctor", specialization: "General OPD", methods: ["SCHEDULE", "APPOINTMENT"], roomNumber: "101", acceptingToday: true, clinicSchedule: [{ dayOfWeek: "SUNDAY", bookingOpensAt: "06:00" }] };
const otherDoctor = { ...doctor, id: "44444444-4444-4444-8444-444444444444", name: "Other Doctor" };
await context.route("**/api/**", async (route) => {
  const req = route.request();
  const url = new URL(req.url());
  let result;
  if (req.method() === "GET" && url.pathname === "/api/doctors") result = { doctors: [doctor, otherDoctor] };
  else if (req.method() === "GET" && /^\/api\/patient\/doctors\/[^/]+\/concerns$/.test(url.pathname)) {
    if (failConcernLoad) return route.fulfill({ status: 503, json: { message: "Concern list unavailable." } });
    result = { concerns };
  }
  else if (req.method() === "GET" && url.pathname === "/api/patient/appointments") result = { appointments: [], bookingRestriction };
  else if (url.pathname.includes("/monthly-availability")) result = { days: [{ date: "2026-10-19",
    methods: cancelledClinicDates.has("2026-10-19") ? [] : ["APPOINTMENT"],
    appointmentSlots: cancelledClinicDates.has("2026-10-19") ? [] : [{ startTime: "09:00", available, reason: available ? null : "TAKEN" }],
  }] };
  else if (url.pathname.includes("/availability")) result = cancelledClinicDates.has(url.searchParams.get("date"))
    ? { hasClinicSchedule: false, methods: [], slots: [], bookingStatus: "NO_SLOTS" }
    : { hasClinicSchedule: true, slots: [{ startTime: "09:00", endTime: "09:30" }], bookingStatus: "OPEN" };
  else if (req.method() === "POST" && url.pathname === "/api/patient/appointments") {
    const contentType = req.headers()["content-type"];
    const body = contentType.startsWith("multipart/") ? Object.fromEntries(await new globalThis.Response(req.postDataBuffer(), { headers: { "Content-Type": contentType } }).formData()) : req.postDataJSON();
    posts.push(body);
    if (restrictOnSubmit) {
      restrictOnSubmit = false;
      bookingRestriction = { id: "restriction", startsAt: "2026-10-18T04:00:00Z", endsAt: "2026-10-25T04:00:00Z" };
      return route.fulfill({ status: 409, json: { details: { code: "PATIENT_BOOKING_RESTRICTED", bookingRestriction } } });
    }
    if (staleConcern) {
      staleConcern = false;
      return route.fulfill({ status: 409, json: { message: "The concern choices changed. Review them before booking.", details: { code: "CONCERN_OPTIONS_CHANGED" } } });
    }
    if (failBooking) { await route.fulfill({ status: 409, json: { message: "The selected time was just taken." } }); return; }
    result = { appointment: { id: "fictional-appointment", queue: body.bookingPath === "SCHEDULE" ? { queueNumber: 12 } : null } };
  } else if (req.method() === "GET" && url.pathname === "/api/doctor/priority-requests") {
    result = { requests: reviewed ? [] : [{ id: "fictional-claim", patient: { name: "Demo Patient", contactNumber: "09990000000" }, category: "PREGNANT", status: "PENDING", canReview: true, queue: { queueNumber: 1, queueDate: "2026-10-18" }, document: { fileName: documentType === "application/pdf" ? "priority-id.pdf" : "priority-id.png" } }] };
  } else if (url.pathname.endsWith("/document")) {
    documentCalls++;
    await route.fulfill(documentDenied ? { status: 404, json: { message: "Priority ID not found." } } : { body: documentType === "application/pdf" ? pdf : png, contentType: documentType });
    return;
  } else if (req.method() === "PATCH" && url.pathname.endsWith("/verify")) {
    reviews.push(req.postDataJSON()); reviewed = true; result = { request: { status: reviews.at(-1).status } };
  } else throw new Error(`Unexpected fixture request: ${req.method()} ${url.pathname}`);
  await route.fulfill({ json: result });
});
await page.clock.install({ time: new Date("2026-10-18T04:00:00Z") });
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const dialog = page.getByRole("dialog", { name: "Appointment details" });
const reason = () => dialog.getByLabel("Describe your concern", { exact: true });
const concern = name => dialog.getByRole("checkbox", { name, exact: true });
async function fillOther(value) {
  await concern("Other concern").check();
  await reason().fill(value);
}
const upload = () => dialog.locator('input[type="file"]');
const submit = () => dialog.getByRole("button", { name: /Book appointment|Join today's queue/, exact: true });
let checks = 0;
async function check(name, action) { await action(); checks++; console.log(`PASS ${name}`); }
async function open(url) {
  await page.goto(origin + url, { waitUntil: "domcontentloaded", timeout: 30000 });
}
async function appointment() {
  await open(`/patient/doctors/${doctorId}`);
  await page.getByRole("button", { name: "Book an appointment", exact: true }).click();
  await page.getByRole("button", { name: /Oct.*19.*2026/ }).click();
  await page.getByRole("button", { name: "9:00 AM", exact: true }).click();
  await expect(page.getByRole("group", { name: "Patient concern", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Confirm schedule", exact: true }).click();
  await expect(dialog).toBeVisible();
}

try {
  await check("Confirm schedule opens a floating visit form without submitting", async () => {
    await appointment();
    await expect(dialog.getByRole("group", { name: "Patient concern", exact: true })).toBeVisible();
    await expect(concern("Pain")).not.toBeChecked();
    await expect(concern("Routine follow-up")).not.toBeChecked();
    await expect(concern("Other concern")).not.toBeChecked();
    await expect(reason()).toHaveCount(0);
    await submit().click();
    await expect(dialog.getByRole("alert")).toHaveText("Select a patient concern or choose Other concern.");
    await expect(dialog).toContainText("2026-10-19 at 9:00 AM");
    assert.equal(await page.evaluate(() => globalThis.document.body.style.overflow), "hidden");
    assert.equal(posts.length, 0);
    await concern("Pain").check();
    await concern("Routine follow-up").check();
    await fillOther("Fictional consultation");
    await selectDropdown(dialog.getByLabel("Priority category"), "SENIOR_CITIZEN");
    await expect(dialog.getByText("Supporting ID or maternal record (optional)")).toBeVisible();
    await expect(upload()).not.toHaveAttribute("required", "");
    assert.equal(await page.locator("#appointment-details-form").evaluate((form) => form.checkValidity()), true);
    assert.equal(posts.length, 0, "opening the form must not book a visit");
  });
  await check("closing and reopening preserves the concern, category and selected optional ID", async () => {
    await upload().setInputFiles({ name: "priority-id.pdf", mimeType: "application/pdf", buffer: pdf });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Confirm schedule", exact: true })).toBeFocused();
    await page.getByRole("button", { name: "Confirm schedule", exact: true }).click();
    await expect(reason()).toHaveValue("Fictional consultation");
    await expect(concern("Pain")).toBeChecked();
    await expect(concern("Routine follow-up")).toBeChecked();
    await expect(nativeSelect(dialog.getByLabel("Priority category"))).toHaveValue("SENIOR_CITIZEN");
    await expect(dialog.getByText("priority-id.pdf is ready to upload.", { exact: true })).toBeVisible();
    assert.equal(await page.locator("#appointment-details-form").evaluate((form) => form.checkValidity()), true);
  });
  await check("appointment details stay centered and bounded on desktop and mobile", async () => {
    for (const width of [1920, 640, 390, 320]) {
      await page.setViewportSize({ width, height: 640 });
      const bounds = await dialog.boundingBox();
      assert.ok(bounds.width <= Math.min(672, width - 32), `Dialog is too wide at ${width}px.`);
      assert.ok(Math.abs(bounds.x - (width - bounds.x - bounds.width)) <= 1, "Dialog is horizontally centered.");
      assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth));
      const box = await submit().boundingBox();
      assert.ok(box.y >= 0 && box.y + box.height <= 640);
      assert.ok(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth));
    }
    if (screenshotDirectory) await page.screenshot({ path: path.join(screenshotDirectory, "appointment-details-mobile.png") });
    await page.setViewportSize({ width: 1280, height: 900 });
    if (screenshotDirectory) await page.screenshot({ path: path.join(screenshotDirectory, "appointment-details-desktop.png") });
  });
  await check("HTTP failures stay in the dialog and preserve the ID for retry", async () => {
    failBooking = true;
    await submit().click();
    await expect(dialog.getByRole("alert")).toHaveText("The selected time was just taken.");
    await expect(reason()).toHaveValue("Fictional consultation");
    failBooking = false;
    await submit().click();
    await expect(page).toHaveURL(origin + "/patient/appointments");
    assert.equal(posts.at(-1).priorityId.name, "priority-id.pdf");
    assert.equal(posts.at(-1).bookingPath, "APPOINTMENT");
    assert.deepEqual(JSON.parse(posts.at(-1).concernSelections), startingConcerns.map(({ id, updatedAt }) => ({ id, updatedAt })));
    assert.equal(posts.at(-1).otherConcern, "Fictional consultation");
    assert.equal("reasonForVisit" in posts.at(-1), false);
  });
  await check("appointment priority can be requested without an ID", async () => {
    await appointment();
    await fillOther("Fictional appointment without uploaded ID");
    await selectDropdown(dialog.getByLabel("Priority category"), "SENIOR_CITIZEN");
    await submit().click();
    await expect(page).toHaveURL(origin + "/patient/appointments");
    assert.equal(posts.at(-1).bookingPath, "APPOINTMENT");
    assert.equal(posts.at(-1).priorityCategory, "SENIOR_CITIZEN");
    assert.equal("priorityId" in posts.at(-1), false);
  });
  await check("changing category clears the ID and invalid files require an explicit discard", async () => {
    await appointment();
    await fillOther("Fictional follow-up consultation");
    await selectDropdown(dialog.getByLabel("Priority category"), "PREGNANT");
    await upload().setInputFiles({ name: "priority-id.pdf", mimeType: "application/pdf", buffer: pdf });
    await selectDropdown(dialog.getByLabel("Priority category"), "PERSON_WITH_DISABILITY");
    await expect(upload()).toHaveValue("");
    await upload().setInputFiles({ name: "bad.txt", mimeType: "text/plain", buffer: Buffer.from("fake") });
    await expect(dialog.getByRole("alert")).toHaveText("Choose a PDF, JPG, or PNG priority ID up to 5 MB.");
    const count = posts.length;
    await submit().click();
    assert.equal(posts.length, count);
    await dialog.getByRole("button", { name: "Continue without a document" }).click();
    await submit().click();
    await expect(page).toHaveURL(origin + "/patient/appointments");
    assert.equal(posts.at(-1).priorityCategory, "PERSON_WITH_DISABILITY");
    assert.equal("priorityId" in posts.at(-1), false);
  });
  await check("availability updates disable a taken time without losing entered details", async () => {
    await appointment();
    await fillOther("Fictional concern stays entered");
    available = false;
    await page.evaluate(() => globalThis.qa.refresh());
    await expect(submit()).toBeDisabled();
    await expect(dialog.getByRole("alert")).toContainText("no longer available");
    await expect(reason()).toHaveValue("Fictional concern stays entered");
    available = true;
    await page.evaluate(() => globalThis.qa.refresh());
    await expect(submit()).toBeEnabled();
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
  });
  await check("cancelled clinic dates disable appointment days and same-day queue registration", async () => {
    const before = posts.length;
    await appointment();
    await fillOther("Entered details remain after a clinic cancellation.");
    cancelledClinicDates.add("2026-10-19");
    await page.evaluate(() => globalThis.qa.refresh());
    await expect(submit()).toBeDisabled();
    await expect(reason()).toHaveValue("Entered details remain after a clinic cancellation.");
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("button", { name: /Oct.*19.*2026/ })).toBeDisabled();
    await page.getByRole("button", { name: "Back to doctor", exact: true }).click();
    const join = page.getByRole("button", { name: "Join today's clinic list", exact: true });
    await expect(join).toBeEnabled();
    await join.click();
    await page.getByRole("button", { name: "Continue to visit details", exact: true }).click();
    cancelledClinicDates.add("2026-10-18");
    await page.evaluate(() => globalThis.qa.refresh());
    await expect(submit()).toBeDisabled();
    await expect(dialog.getByRole("alert")).toContainText("The clinic list is no longer available.");
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: "Back to doctor", exact: true }).click();
    await expect(join).toBeDisabled();
    assert.equal(posts.length, before);
    cancelledClinicDates.clear();
    await page.evaluate(() => globalThis.qa.refresh());
    await expect(join).toBeEnabled();
  });
  await check("same-day clinic visits accept a priority request without an ID", async () => {
    await open(`/patient/doctors/${doctorId}`);
    await page.getByRole("button", { name: "Join today's clinic list", exact: true }).click();
    await page.getByRole("button", { name: "Continue to visit details", exact: true }).click();
    await fillOther("Fictional same-day consultation");
    await selectDropdown(dialog.getByLabel("Priority category"), "PREGNANT");
    await submit().click();
    await expect(page).toHaveURL(origin + "/patient/appointments");
    assert.equal(posts.at(-1).bookingPath, "SCHEDULE");
    assert.equal(posts.at(-1).priorityCategory, "PREGNANT");
    assert.equal("priorityId" in posts.at(-1), false);
  });
  await check("same-day clinic visits can still include an optional ID", async () => {
    await open(`/patient/doctors/${doctorId}`);
    await page.getByRole("button", { name: "Join today's clinic list", exact: true }).click();
    await page.getByRole("button", { name: "Continue to visit details", exact: true }).click();
    await fillOther("Fictional same-day consultation with ID");
    await selectDropdown(dialog.getByLabel("Priority category"), "PERSON_WITH_DISABILITY");
    await upload().setInputFiles({ name: "priority-id.png", mimeType: "image/png", buffer: png });
    await submit().click();
    await expect(page).toHaveURL(origin + "/patient/appointments");
    assert.equal(posts.at(-1).bookingPath, "SCHEDULE");
    assert.equal(posts.at(-1).priorityId.name, "priority-id.png");
  });
  await check("maintained choices refresh live and when details reopen without clearing selections", async () => {
    await appointment();
    await concern("Pain").check();
    concerns = [...startingConcerns, {
      id: "77777777-7777-4777-8777-777777777777", label: "Another maintained concern",
      updatedAt: "2026-10-18T02:00:00.000Z",
    }];
    await page.evaluate(() => globalThis.qa.refresh());
    await expect(concern("Another maintained concern")).toBeVisible();
    await expect(concern("Another maintained concern")).not.toBeChecked();
    await expect(concern("Pain")).toBeChecked();
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    concerns = [...startingConcerns];
    await page.getByRole("button", { name: "Confirm schedule", exact: true }).click();
    await expect(concern("Another maintained concern")).toHaveCount(0);
    await expect(concern("Pain")).toBeChecked();
  });
  await check("renamed and removed choices require review without losing entered details", async () => {
    await appointment();
    await concern("Pain").check();
    await concern("Routine follow-up").check();
    await fillOther("Keep my entered details.");
    concerns = [{ ...startingConcerns[0], label: "Body pain", updatedAt: "2026-10-18T01:00:00.000Z" }];
    staleConcern = true;
    await submit().click();
    await expect(dialog.getByText("Some selected choices changed. Clear the earlier choice or select its updated wording below.")).toBeVisible();
    await expect(reason()).toHaveValue("Keep my entered details.");
    await expect(concern("Body pain")).not.toBeChecked();
    await concern("Body pain").check();
    await dialog.getByRole("checkbox", { name: /Routine follow-up.*No longer available/ }).click();
    await expect(dialog.getByRole("checkbox", { name: /Routine follow-up.*No longer available/ })).toHaveCount(0);
    await submit().click();
    await expect(page).toHaveURL(origin + "/patient/appointments");
    assert.deepEqual(posts.at(-1).concernSelections, [{ id: concerns[0].id, updatedAt: concerns[0].updatedAt }]);
    concerns = [...startingConcerns];
  });
  await check("catalog failures keep Other concern usable and allow retry", async () => {
    failConcernLoad = true;
    await appointment();
    await expect(dialog.getByText("Concern choices could not load. You can describe your concern below.")).toBeVisible();
    await fillOther("A concern described without a catalog.");
    failConcernLoad = false;
    await dialog.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(concern("Pain")).toBeVisible();
    await expect(reason()).toHaveValue("A concern described without a catalog.");
    await submit().click();
    await expect(page).toHaveURL(origin + "/patient/appointments");
    assert.deepEqual(posts.at(-1).concernSelections, []);
  });
  await check("an empty catalog and combined length validation preserve booking access", async () => {
    concerns = [];
    await appointment();
    await expect(dialog.getByRole("checkbox")).toHaveCount(1);
    await fillOther("Concern available through Other.");
    await submit().click();
    await expect(page).toHaveURL(origin + "/patient/appointments");
    concerns = [...startingConcerns];
    await appointment();
    await concern("Pain").check();
    await fillOther("x".repeat(500));
    const count = posts.length;
    await submit().click();
    await expect(dialog.getByRole("alert")).toHaveText("Keep your selected concerns and other details within 500 characters.");
    assert.equal(posts.length, count);
    await reason().fill("Short details");
    await concern("Other concern").uncheck();
    await submit().click();
    await expect(page).toHaveURL(origin + "/patient/appointments");
    assert.deepEqual(posts.at(-1).concernSelections, [{ id: startingConcerns[0].id, updatedAt: concernVersion }]);
    assert.equal("otherConcern" in posts.at(-1), false);
  });
  await check("changing doctor clears selections and Other concern details", async () => {
    await appointment();
    await concern("Pain").check();
    await fillOther("Concern for the first doctor.");
    await page.evaluate((url) => {
      globalThis.history.pushState({}, "", url);
      globalThis.dispatchEvent(new globalThis.PopStateEvent("popstate"));
    }, `/patient/doctors/${otherDoctor.id}`);
    await page.getByRole("button", { name: "Book an appointment", exact: true }).click();
    await page.getByRole("button", { name: /Oct.*19.*2026/ }).click();
    await page.getByRole("button", { name: "9:00 AM", exact: true }).click();
    await page.getByRole("button", { name: "Confirm schedule", exact: true }).click();
    await expect(dialog).toContainText("Other Doctor");
    await expect(concern("Pain")).not.toBeChecked();
    await expect(concern("Other concern")).not.toBeChecked();
    await concern("Other concern").check();
    await expect(reason()).toHaveValue("");
  });
  await check("a new restriction blocks both booking methods and clears after refresh", async () => {
    await appointment();
    await concern("Pain").check();
    restrictOnSubmit = true;
    await submit().click();
    await expect(dialog.getByRole("alert")).toContainText("October 25, 2026");
    await expect(dialog.getByRole("alert")).toContainText("Manila time");
    await expect(submit()).toBeDisabled();
    await expect(concern("Pain")).toBeChecked();
    await open(`/patient/doctors/${doctorId}`);
    await page.getByRole("button", { name: "Join today's clinic list", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Online booking paused after three missed visits");
    await expect(page.getByRole("button", { name: "Continue to visit details" })).toHaveCount(0);
    bookingRestriction = null;
    await page.evaluate(() => globalThis.qa.refresh());
    await expect(page.getByRole("button", { name: "Continue to visit details" })).toBeEnabled();
  });
  await check("booking reopens automatically at the displayed restriction expiry", async () => {
    const endsAt = await page.evaluate(() => new Date(Date.now() + 5000).toISOString());
    bookingRestriction = { id: "timed-restriction", startsAt: "2026-10-11T04:00:00Z", endsAt };
    await open(`/patient/doctors/${doctorId}`);
    await page.getByRole("button", { name: "Join today's clinic list", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Online booking paused");
    bookingRestriction = null;
    await page.clock.runFor(5001);
    await expect(page.getByRole("button", { name: "Continue to visit details" })).toBeEnabled();
  });
  await check("secretary can view a PDF and reject without a verification note", async () => {
    await open("/secretary/priorities");
    await expect(page.getByLabel("Verification note")).toHaveCount(0);
    await page.getByRole("button", { name: "Review", exact: true }).click();
    const review = page.getByRole("dialog", { name: "Review priority claim", exact: true });
    await expect(review.getByLabel(/Verification note/)).toHaveCount(0);
    await expect(review.getByRole("button", { name: "Reject claim", exact: true })).toBeEnabled();
    await review.getByRole("button", { name: "View submitted ID", exact: true }).click();
    const preview = page.getByRole("dialog", { name: "Submitted priority ID" });
    await expect(preview.locator("iframe")).toHaveAttribute("src", /^blob:/);
    const firstSrc = await preview.locator("iframe").getAttribute("src");
    const previousDocumentCalls = documentCalls;
    await page.evaluate(() => globalThis.qa.refresh());
    await expect(preview.locator("iframe")).toHaveAttribute("src", firstSrc);
    assert.equal(documentCalls, previousDocumentCalls, "list refresh must preserve the open ID preview");
    await preview.getByRole("button", { name: "Close", exact: true }).click();
    assert.equal(await page.evaluate(async (url) => { try { await globalThis.fetch(url); return false; } catch { return true; } }, firstSrc), true, "closing must revoke the private blob URL");
    await review.getByRole("button", { name: "Reject claim", exact: true }).click();
    await expect(page.getByText("Demo Patient’s priority claim rejected.", { exact: true })).toBeVisible();
    assert.deepEqual(reviews.at(-1), { status: "REJECTED" });
  });
  await check("secretary can view an image and approve without a note", async () => {
    reviewed = false; documentType = "image/png";
    await open("/secretary/priorities");
    await page.getByRole("button", { name: "Review", exact: true }).click();
    const review = page.getByRole("dialog", { name: "Review priority claim", exact: true });
    await review.getByRole("button", { name: "View submitted ID", exact: true }).click();
    const preview = page.getByRole("dialog", { name: "Submitted priority ID" });
    const image = preview.getByRole("img", { name: "Submitted priority ID" });
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((element) => element.naturalWidth)).toBeGreaterThan(0);
    if (screenshotDirectory) await page.screenshot({ path: path.join(screenshotDirectory, "secretary-id-preview.png") });
    await preview.getByRole("button", { name: "Close", exact: true }).click();
    await review.getByRole("button", { name: "Approve priority", exact: true }).click();
    await expect(page.getByText("Demo Patient’s priority claim approved.", { exact: true })).toBeVisible();
    assert.deepEqual(reviews.at(-1), { status: "APPROVED" });
  });
  await check("a failed ID preview shows an error inside the preview", async () => {
    reviewed = false; documentDenied = true;
    await open("/secretary/priorities");
    await page.getByRole("button", { name: "Review", exact: true }).click();
    await page.getByRole("dialog", { name: "Review priority claim", exact: true }).getByRole("button", { name: "View submitted ID", exact: true }).click();
    const preview = page.getByRole("dialog", { name: "Submitted priority ID", exact: true });
    await expect(preview.getByRole("alert")).toBeVisible();
    await expect(preview.getByRole("img")).toHaveCount(0);
    await expect(preview.locator("iframe")).toHaveCount(0);
  });
  assert.deepEqual(pageErrors, []);
  assert.equal(await page.evaluate(() => globalThis.qa.proofs), 0);
  console.log(JSON.stringify({ checks, bookings: posts.length, reviews: reviews.length, documentCalls, pageErrors, screenshotDirectory }));
} finally {
  await context.close();
  await browser.close();
  await server.close();
}
