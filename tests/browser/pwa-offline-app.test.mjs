// Production App/Auth/ConnectivityGate integration. This fixture never contacts
// a hospital database, identity provider, or live API.
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import console from "node:console";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import process from "node:process";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const client = path.join(root, "client");
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-offline-app-"));
const dist = path.join(temporaryDirectory, "dist");
const { build } = await import(pathToFileURL(path.join(client, "node_modules/vite/dist/node/index.js")));
const ids = Object.fromEntries(["staff", "doctor", "secretary", "patient", "appointment", "session", "queue"].map(k => [k, crypto.randomUUID()]));
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const [currentYear, currentMonth] = today.split("-").map(Number);
const appointmentDate = new Date(Date.UTC(currentYear, currentMonth, 1)).toISOString().slice(0, 10);
const scheduleOnlyDate = `${appointmentDate.slice(0, 7)}-02`;
const user = { id: ids.staff, role: "OPD_STAFF", email: "fictional.staff@example.test", firstName: "Fictional", lastName: "Staff", displayName: "Fictional Staff", profileComplete: true, mfa: { accessBlocked: false } };
const users = { staff: user,
  doctor: { ...user, id: ids.doctor, role: "DOCTOR", email: "fictional.doctor@example.test", lastName: "Doctor", displayName: "Fictional Doctor" },
  secretary: { ...user, id: ids.secretary, role: "DOCTOR_SECRETARY", email: "fictional.secretary@example.test", lastName: "Secretary", displayName: "Fictional Secretary" } };
const doctor = { id: ids.doctor, name: "Fictional Doctor", firstName: "Fictional", lastName: "Doctor", specialization: "INTERNAL MEDICINE", roomNumber: "101", isAcceptingAppointments: true,
  schedules: [
    ...["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"].map(dayOfWeek => ({ id: crypto.randomUUID(), dayOfWeek, startTime: "00:00", endTime: "23:59", registrationOpenTime: "00:00", bookingMethod: "SCHEDULE", effectiveFrom: "2020-01-01", isActive: true })),
    { id: crypto.randomUUID(), dayOfWeek: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" }).format(new Date(`${appointmentDate}T12:00:00Z`)).toUpperCase(),
      startTime: "14:00", endTime: "15:00", slotDurationMinutes: 30, maxPatients: 1, bookingMethod: "APPOINTMENT", effectiveFrom: appointmentDate, effectiveUntil: appointmentDate, isActive: true },
  ], scheduleExceptions: [] };
const patient = { id: ids.patient, name: "Fictional Queue Patient", firstName: "Fictional", lastName: "Queue Patient", contactNumber: "09123456789", dateOfBirth: "2000-01-01", addressLine: "Existing Walkin Street", hasOnlineAccount: false, isArchived: false };
const walkInPatient = { ...patient, id: crypto.randomUUID(), name: "Fictional Existing Walkin", lastName: "Existing Walkin", contactNumber: "09912345678" };
const appointment = { id: ids.appointment, patient, doctor, appointmentDate: today, bookingPath: "SCHEDULE", source: "WALK_IN", status: "IN_QUEUE", reasonForVisit: "Fictional concern", startTime: "00:00", endTime: "23:59", createdAt: new Date().toISOString(),
  queue: { id: ids.queue, lane: "SCHEDULE", queueNumber: 17, status: "WAITING", boardPosition: 1, session: { id: ids.session, doctorId: ids.doctor, queueDate: today, status: "OPEN" } } };
const queue = { id: ids.queue, patient, appointment, lane: "SCHEDULE", queueNumber: 17, status: "WAITING", boardPosition: 1, priorityCategory: "NONE" };
const session = { id: ids.session, doctorId: ids.doctor, doctor, queueDate: today, status: "OPEN", entries: [queue], currentPatient: null, waitingCount: 1 };
const pageInfo = { page: 1, pageSize: 20, pageCount: 1, total: 1, hasNextPage: false, hasPreviousPage: false, nextCursor: null };
const versions = { [`queue:${ids.queue}`]: "fixture-queue-version", [`appointment:${ids.appointment}`]: "fixture-appointment-version", [`queueSession:${ids.session}`]: "fixture-session-version" };
const concern = { id: crypto.randomUUID(), label: "Follow-up checkup", updatedAt: new Date().toISOString() };
const responses = [
  { url: "/staff/profile", params: {}, data: { profile: { ...user, isActive: true } } },
  { url: "/staff/doctors", params: {}, data: { doctors: [doctor] } },
  { url: `/staff/doctors/${doctor.id}/concerns`, params: {}, data: { concerns: [concern] } },
  { url: "/staff/patients", params: {}, data: { patients: [patient], pageInfo } },
  { url: "/staff/appointments", params: { limit: "300" }, data: { appointments: [appointment], nextCursor: null, pageInfo } },
  { url: "/staff/visit-monitor/queues", params: { date: today }, data: { sessions: [session] } },
  { url: "/staff/payments", params: { page: "1", pageSize: "50" }, data: { payments: [], pageInfo: { ...pageInfo, total: 0 } } },
  { url: "/staff/reports", params: { page: "1", pageSize: "50" }, data: { reports: [], pageInfo: { ...pageInfo, total: 0 } } },
  { url: "/notifications", params: {}, data: { notifications: [], unreadCount: 0 } },
  { url: "/doctor-specializations", params: {}, data: { specializations: [{ id: crypto.randomUUID(), name: "INTERNAL MEDICINE", subSpecializations: [] }] } },
];
function roleResponses(role) {
  if (role === "staff") return responses;
  const visit = globalThis.structuredClone(appointment);
  if (role === "doctor") { visit.status = "IN_CONSULTATION"; visit.queue.status = "SERVING"; }
  return [
    ...(role === "secretary" ? [{ url: "/doctor/managed-concerns", params: {}, data: { concerns: [concern] } }] : []),
    { url: "/doctor/profile", params: {}, data: { profile: { ...doctor, assignedDoctor: doctor } } },
    { url: "/doctor/schedules", params: {}, data: { schedules: doctor.schedules } },
    { url: "/doctor/unavailability", params: {}, data: { exceptions: [] } },
    { url: "/doctor/appointments", params: {}, data: { appointments: [visit] } },
    { url: "/doctor/patients", params: {}, data: { patients: [patient, walkInPatient], pageInfo: { ...pageInfo, total: 2 } } },
    { url: "/doctor/medical-requests", params: {}, data: { requests: [] } },
    { url: "/doctor/price-rules", params: {}, data: { priceRules: [] } },
    { url: "/doctor/managed-price-rules", params: {}, data: { priceRules: [] } },
    { url: "/doctor/payments", params: {}, data: { payments: [] } },
    { url: "/doctor/priority-requests", params: {}, data: { requests: [] } },
    { url: "/doctor/certificates/patients", params: {}, data: { patients: [{ ...patient, visits: [] }], doctor: { ...doctor, licenseNumber: "FICTIONAL-PRC" }, signature: null,
      pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 } } },
    { url: "/doctor/certificates", params: {}, data: { certificates: [], counts: { DRAFT: 0, READY_FOR_RELEASE: 0, ISSUED: 0 } } },
    { url: "/doctor/profile/signature", params: {}, data: { signature: null, revision: 0 } },
    ...responses.filter(r => ["/notifications", "/doctor-specializations"].includes(r.url)),
  ];
}
const fakeAuth = `
  export const isSupabaseConfigured=true;
  export const supabaseUrl='https://fictional.example.test';
  export const supabasePublishableKey='fictional-publishable';
  const listeners=new Set();
  const role=localStorage.getItem('fixtureRole')||'staff';
  const users=${JSON.stringify(users)};
  const session=()=>localStorage.getItem('fixtureSignedOut')?null:({access_token:'fictional-'+role+'-token',user:users[role]});
  export const supabase={auth:{
    getSession:async()=>({data:{session:session()},error:null}),
    onAuthStateChange:callback=>{listeners.add(callback);return {data:{subscription:{unsubscribe:()=>listeners.delete(callback)}}};},
    signOut:async()=>{localStorage.setItem('fixtureSignedOut','1');for(const listener of listeners)listener('SIGNED_OUT',null);return {error:null};},
  }};
`;
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml" };
const requests = [];
const syncFixtures = Object.fromEntries(["secretary", "doctor"].map(role => [role, { attempts: [], receipts: new Map(), writes: 0 }]));
let browser, server;
try {
  const originalCwd = process.cwd();
  try {
    process.chdir(client);
    await build({ root: client, configFile: path.join(client, "vite.config.js"), logLevel: "warn", define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") }, build: { outDir: dist, emptyOutDir: true },
      plugins: [{ name: "isolated-offline-app-fixture", enforce: "pre",
        load(id) { if (id.replaceAll("\\", "/").endsWith("/config/supabase.js")) return fakeAuth; if (id === "/__offlineAppFixture.js") return "import * as engine from '/src/services/pwaOffline/index.js';globalThis.offlineEngine=engine;"; },
        resolveId(id) { if (id === "/__offlineAppFixture.js") return id; },
        transformIndexHtml: { order: "pre", handler() { return [{ tag: "script", attrs: { type: "module", src: "/__offlineAppFixture.js" }, injectTo: "body" }]; } },
      }],
    });
  } finally { process.chdir(originalCwd); }
  server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://fixture.test");
      if (url.pathname.startsWith("/api/")) {
        const endpoint = url.pathname.slice(4); requests.push({ endpoint, method: req.method });
        const role = req.headers.authorization?.includes("doctor-token") ? "doctor" : req.headers.authorization?.includes("secretary-token") ? "secretary" : "staff";
        const actor = users[role], snapshotResponses = roleResponses(role);
        let data;
        if (endpoint === "/pwa/actions") {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const { action } = JSON.parse(Buffer.concat(chunks).toString());
          const fixture = syncFixtures[role];
          fixture.attempts.push({ action, at: Date.now() });
          if (role === "secretary" && fixture.attempts.length <= 2) {
            res.writeHead(503, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ message: "The clinic changed while saved work was being synchronized. Retry safely." }));
            return;
          }
          data = fixture.receipts.get(action.id);
          if (!data) {
            data = role === "doctor"
              ? { status: "conflict", actionId: action.id, response: { status: 409, data: { message: "This visit was changed by another clinician." } } }
              : { status: "applied", actionId: action.id, response: { status: 200, data: { message: "Saved." } }, mapping: {}, versions: {} };
            fixture.receipts.set(action.id, data);
            if (data.status === "applied") fixture.writes++;
            // The next retry must reuse this committed receipt, not add a visit twice.
            if (role === "secretary" && fixture.attempts.length === 3) { req.socket.destroy(); return; }
          }
        }
        else if (endpoint === "/health") data = { status: "ok", service: "e-OPD API" };
        else if (endpoint === "/auth/supabase/sync") data = { user: actor, redirectPath: `/${role}/dashboard` };
        else if (endpoint === "/auth/me") data = { user: actor };
        else if (endpoint === "/pwa/bootstrap") data = { grant: { token: "fictional-grant", userId: actor.id, role: actor.role, deviceId: crypto.randomUUID(), sessionId: "fictional-session", doctorId: role === "staff" ? null : doctor.id, issuedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 12 * 3600000).toISOString() }, user: actor, snapshot: { preparedAt: new Date().toISOString(), doctors: [doctor], sessions: [{ ...session, queues: [queue] }], versions, responses: snapshotResponses } };
        else if (endpoint.startsWith("/doctors/") && endpoint.endsWith("/availability")) data = { hasClinicSchedule: true, scheduleWindows: doctor.schedules, appointmentTimes: [], appointmentSlots: [], bookingStatus: "OPEN" };
        else data = snapshotResponses.find(r => r.url === endpoint)?.data;
        if (!data) { res.writeHead(404, { "Content-Type": "application/json" }); res.end(JSON.stringify({ message: `Unexpected fixture endpoint ${endpoint}` })); return; }
        res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(data)); return;
      }
      if (url.pathname.startsWith("/socket.io")) { res.writeHead(404); res.end(); return; }
      const requested = path.join(dist, decodeURIComponent(url.pathname));
      const filename = path.extname(requested) ? requested : path.join(dist, "index.html");
      const data = await fs.readFile(filename);
      res.writeHead(200, { "Content-Type": mime[path.extname(filename)] ?? "application/octet-stream", "Cache-Control": "no-cache" }); res.end(data);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ serviceWorkers: "allow", viewport: { width: 1440, height: 1000 } });
  await context.route("**/*", route => {
    if (!route.request().url().startsWith(origin)) return route.abort();
    return route.continue();
  });
  const page = await context.newPage();
  const pageErrors = []; page.on("pageerror", error => pageErrors.push(error.message));
  await page.goto(`${origin}/staff/dashboard`);
  await expect(page.getByRole("heading", { name: "Appointment intake", exact: true })).toBeVisible({ timeout: 30000 });
  await page.waitForFunction(() => Boolean(globalThis.offlineEngine?.getPwaOfflineStatus().expiresAt), null, { timeout: 30000 });
  await page.evaluate(async () => { await globalThis.navigator.serviceWorker.ready; });
  await page.waitForFunction(() => Boolean(globalThis.navigator.serviceWorker.controller));
  assert(requests.some(r => r.endpoint === "/pwa/bootstrap"), "The actual bridge must prepare offline access automatically");
  await context.setOffline(true);
  for (const [route, heading] of [["/staff/patients", "All OPD patients"], ["/staff/walk-ins", "Walk-in registration"], ["/staff/appointments", "Visits & Queue"], ["/staff/payments", "Payments"], ["/staff/reports", "Reports"]]) {
    await page.locator(`aside a[href='${route}']`).click();
    await expect(page.getByRole("heading", { name: heading, exact: true }).first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole("heading", { name: "Connection unavailable" })).toHaveCount(0);
    await expect(page.getByText("This information has not been saved on this device.", { exact: false })).toHaveCount(0);
  }
  await page.locator("aside a[href='/staff/walk-ins']").click();
  await page.getByRole("combobox", { name: "Doctor", exact: true }).click();
  await page.getByRole("option", { name: /Fictional Doctor/ }).click();
  await page.getByRole("button", { name: "New patient", exact: true }).click();
  for (const [name, value] of [["firstName", "Offline"], ["middleName", "Fictional"], ["lastName", "Registration"], ["contactNumber", "09987654321"], ["dateOfBirth", "2001-01-02"], ["addressLine", "456 Fictional Street"]]) {
    await page.locator(`input[name="${name}"]`).fill(value);
  }
  await expect(page.getByRole("checkbox", { name: "Follow-up checkup", exact: true })).not.toBeChecked();
  await page.getByRole("checkbox", { name: "Follow-up checkup", exact: true }).check();
  await page.getByRole("checkbox", { name: "Other concern", exact: true }).check();
  await page.getByRole("textbox", { name: "Describe your concern", exact: true }).fill("Fictional offline registration concern");
  await page.getByRole("button", { name: "Register and issue queue number", exact: true }).click();
  await expect(page.getByText("Patient registered successfully. Queue number: 18.", { exact: true })).toBeVisible();
  await page.waitForFunction(() => globalThis.offlineEngine.getPwaOfflineStatus().pendingCount === 1);
  const staffOfflineConcern = await page.evaluate(async () => {
    const data = await globalThis.offlineEngine.getPwaCachedResponse({ url: "/staff/appointments", params: { limit: "300" } });
    return data.appointments.find(visit => visit.patient.name === "Offline Fictional Registration")?.reasonForVisit;
  });
  assert.equal(staffOfflineConcern, "Follow-up checkup; Other concern: Fictional offline registration concern");
  assert(!requests.some(r => r.endpoint === "/staff/walk-ins"), "An offline registration must stay local until reconnecting");
  await page.locator("aside a[href='/staff/appointments']").click();
  await page.getByRole("button", { name: "Clinic queue", exact: true }).click();
  await expect(page.getByText(patient.name, { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Queue 17", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "View clinic queue for Fictional Doctor", exact: true }).click();
  await expect(page.getByText("Offline Fictional Registration", { exact: true }).first()).toBeVisible();
  const registrationRow = page.getByRole("row").filter({ has: page.getByRole("button", { name: "View queue entry for Offline Fictional Registration", exact: true }) });
  await expect(registrationRow.getByRole("cell", { name: "18", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Visits & Queue", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Connection unavailable" })).toHaveCount(0);
  await page.getByRole("button", { name: "Clinic queue", exact: true }).click();
  await page.getByRole("button", { name: "View clinic queue for Fictional Doctor", exact: true }).click();
  await expect(registrationRow.getByRole("cell", { name: "18", exact: true })).toBeVisible();
  assert.equal(await page.evaluate(() => globalThis.offlineEngine.getPwaOfflineStatus().pendingCount), 1, "The offline registration must survive a reload");
  assert.deepEqual(pageErrors, [], "Production pages must not throw when offline");
  const cacheUrls = await page.evaluate(async () => (await Promise.all((await globalThis.caches.keys()).map(async key => (await (await globalThis.caches.open(key)).keys()).map(request => request.url)))).flat());
  assert(cacheUrls.length > 0, "A production service worker must cache the shell");
  assert(!cacheUrls.some(url => /\/api(?:\/|$)|\/auth\/|fictional/i.test(url)), "The public service worker must never cache private API responses");
  await page.getByRole("button", { name: "Open profile menu" }).click();
  await page.getByRole("menuitem", { name: "Log out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Connection unavailable", exact: true })).toBeVisible();
  await page.goto(`${origin}/staff/patients`);
  await expect(page.getByRole("heading", { name: "Connection unavailable", exact: true })).toBeVisible();
  await expect(page.getByText(patient.name, { exact: true })).toHaveCount(0);
  for (const role of ["secretary", "doctor"]) {
    const roleContext = await browser.newContext({ serviceWorkers: "allow", viewport: { width: 1440, height: 1000 } });
    await roleContext.addInitScript(value => globalThis.localStorage.setItem("fixtureRole", value), role);
    await roleContext.route("**/*", route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
    const rolePage = await roleContext.newPage();
    rolePage.on("pageerror", error => pageErrors.push(error.message));
    await rolePage.goto(`${origin}/${role}/queue`);
    await expect(rolePage.getByRole("heading", { name: "Clinic queue", exact: true })).toBeVisible({ timeout: 30000 });
    await rolePage.waitForFunction(() => Boolean(globalThis.offlineEngine?.getPwaOfflineStatus().expiresAt));
    await rolePage.evaluate(async () => { await globalThis.navigator.serviceWorker.ready; });
    await rolePage.waitForFunction(() => Boolean(globalThis.navigator.serviceWorker.controller));
    await roleContext.setOffline(true);
    await expect(rolePage.getByText(patient.name, { exact: true })).toBeVisible();
    if (role === "secretary") {
      await rolePage.getByRole("button", { name: "Call next patient", exact: true }).click();
      await expect(rolePage.getByRole("button", { name: "Serve now", exact: true })).toBeVisible();
      await rolePage.getByRole("button", { name: "Serve now", exact: true }).click();
      await rolePage.waitForFunction(() => globalThis.offlineEngine.getPwaOfflineStatus().pendingCount === 2);
      await expect(rolePage.getByText("Now serving", { exact: false }).first()).toBeVisible();
      await rolePage.locator("aside a[href='/secretary/walk-ins']").click();
      await expect(rolePage.getByRole("heading", { name: "Existing patient walk-in", exact: true })).toBeVisible();
      await expect(rolePage.getByRole("region", { name: "Visit details", exact: true }).getByText("Fictional Doctor · INTERNAL MEDICINE · 101", { exact: true })).toBeVisible();
      await rolePage.getByRole("combobox", { name: "Find a patient", exact: true }).fill("Existing Walkin");
      await expect(rolePage.getByRole("option", { name: /Fictional Existing Walkin/ })).toBeVisible();
      await expect(rolePage.locator('#walk-in-patient-options [role="option"]')).toHaveCount(1);
      await rolePage.getByRole("option", { name: /Fictional Existing Walkin/ }).click();
      await expect(rolePage.getByRole("checkbox", { name: "Follow-up checkup", exact: true })).not.toBeChecked();
      await rolePage.getByRole("checkbox", { name: "Follow-up checkup", exact: true }).check();
      await rolePage.getByRole("checkbox", { name: "Other concern", exact: true }).check();
      await rolePage.getByRole("textbox", { name: "Describe your concern", exact: true }).fill("Fictional secretary offline walk-in");
      const visitType = rolePage.getByRole("combobox", { name: "Visit type", exact: true });
      await visitType.click();
      await rolePage.locator('[role="option"][data-value="APPOINTMENT"]').click();
      const bookAppointment = rolePage.getByRole("button", { name: "Book appointment", exact: true });
      await expect(bookAppointment).toBeDisabled();
      await rolePage.getByRole("button", { name: "Visit date", exact: true }).click();
      const calendar = rolePage.getByRole("dialog", { name: "Choose appointment date", exact: true });
      await calendar.getByRole("button", { name: "Next month", exact: true }).click();
      await expect(calendar.locator(`[data-date="${appointmentDate}"]`)).toBeEnabled();
      await expect(calendar.locator(`[data-date="${scheduleOnlyDate}"]`)).toBeDisabled();
      await calendar.locator(`[data-date="${scheduleOnlyDate}"]`).click({ force: true });
      await expect(rolePage.locator('input[type="hidden"][name="appointmentDate"]')).toHaveValue(today);
      await expect(calendar).toBeVisible();
      await calendar.locator(`[data-date="${appointmentDate}"]`).click();
      await expect(calendar).toHaveCount(0);
      await expect(rolePage.locator('input[type="hidden"][name="appointmentDate"]')).toHaveValue(appointmentDate);
      const appointmentTime = rolePage.getByRole("combobox", { name: "Available appointment time", exact: true });
      await expect(appointmentTime).toBeEnabled();
      await appointmentTime.click();
      await rolePage.locator('[role="option"][data-value="14:00"]').click();
      await expect(appointmentTime).toHaveAttribute("data-value", "14:00");
      await expect(bookAppointment).toBeEnabled();
      assert(!requests.some(r => r.endpoint.endsWith("/monthly-availability")), "The offline calendar must derive available dates from the saved assigned doctor");
      await visitType.click();
      await rolePage.locator('[role="option"][data-value="SCHEDULE"]').click();
      await expect(rolePage.locator('input[type="hidden"][name="appointmentDate"]')).toHaveValue(today);
      await expect(rolePage.getByRole("button", { name: "Visit date", exact: true })).toHaveCount(0);
      await expect(appointmentTime).toHaveCount(0);
      await expect(rolePage.getByText(walkInPatient.name, { exact: true })).toBeVisible();
      await expect(rolePage.getByRole("textbox", { name: "Describe your concern", exact: true })).toHaveValue("Fictional secretary offline walk-in");
      assert.equal(await rolePage.evaluate(() => globalThis.offlineEngine.getPwaOfflineStatus().pendingCount), 2, "Choosing appointment details must not register a visit");
      await rolePage.getByRole("button", { name: "Register and issue queue number", exact: true }).click();
      await expect(rolePage.getByText("Patient registered successfully. Queue number: 18.", { exact: true })).toBeVisible();
      await rolePage.waitForFunction(() => globalThis.offlineEngine.getPwaOfflineStatus().pendingCount === 3);
      const secretaryOfflineConcern = await rolePage.evaluate(async patientId => {
        const data = await globalThis.offlineEngine.getPwaCachedResponse({ url: "/doctor/appointments" });
        return data.appointments.find(visit => visit.patient.id === patientId)?.reasonForVisit;
      }, walkInPatient.id);
      assert.equal(secretaryOfflineConcern, "Follow-up checkup; Other concern: Fictional secretary offline walk-in");
      assert(!requests.some(r => r.endpoint === "/doctor/walk-ins"), "A secretary's offline registration must stay local until reconnecting");
      await rolePage.locator("aside a[href='/secretary/queue']").click();
      await expect(rolePage.getByText(walkInPatient.name, { exact: true })).toBeVisible();
    } else {
      await rolePage.getByRole("button", { name: "Record diagnosis", exact: true }).click();
      await rolePage.getByRole("textbox", { name: "Diagnosis", exact: true }).fill("Fictional diagnosis for offline verification");
      await rolePage.getByRole("button", { name: "Save diagnosis and finish", exact: true }).click();
      await rolePage.waitForFunction(() => globalThis.offlineEngine.getPwaOfflineStatus().pendingCount === 1);
      await expect(rolePage.getByRole("textbox", { name: "Diagnosis", exact: true })).toHaveCount(0);
      await expect(rolePage.getByRole("heading", { name: "No patients in this queue", exact: true })).toBeVisible();
      const completedStatus = await rolePage.evaluate(async appointmentId => {
        const data = await globalThis.offlineEngine.getPwaCachedResponse({ url: "/doctor/appointments", params: { status: "COMPLETED" } });
        return data.appointments.find(visit => visit.id === appointmentId)?.status;
      }, ids.appointment);
      assert.equal(completedStatus, "COMPLETED");
    }
    await rolePage.reload();
    await expect(rolePage.getByRole("heading", { name: "Clinic queue", exact: true })).toBeVisible();
    assert.equal(await rolePage.evaluate(() => globalThis.offlineEngine.getPwaOfflineStatus().pendingCount), role === "secretary" ? 3 : 1, "Saved work must survive the actual app's offline reload");
    if (role === "secretary") await expect(rolePage.getByText(walkInPatient.name, { exact: true })).toBeVisible();
    await expect(rolePage.getByRole("heading", { name: "Connection unavailable" })).toHaveCount(0);
    await roleContext.setOffline(false);
    const syncFixture = syncFixtures[role];
    if (role === "secretary") {
      await expect.poll(() => syncFixture.attempts.length, { timeout: 15000 }).toBe(1);
      await expect(rolePage.getByRole("status").filter({ hasText: "Changes saved on device" })).toBeVisible();
      await expect(rolePage.getByRole("button", { name: "Changes saved on device", exact: true })).toHaveCount(0);
      await expect(rolePage.getByRole("button", { name: "Try synchronization again", exact: true })).toHaveCount(0);
      await expect(rolePage.getByRole("region", { name: "Offline and synchronization status" })).toHaveCount(0);
      await expect.poll(() => rolePage.evaluate(() => globalThis.offlineEngine.getPwaOfflineStatus().pendingCount), { timeout: 35000 }).toBe(0);
      assert.equal(syncFixture.writes, 3, "Reconnection must automatically save each change exactly once");
      assert.equal(syncFixture.attempts.length, 6, "Transient failures and a lost receipt both retry without user input");
      assert.deepEqual(syncFixture.attempts[0].action, syncFixture.attempts[1].action);
      assert.deepEqual(syncFixture.attempts[1].action, syncFixture.attempts[2].action);
      assert.deepEqual(syncFixture.attempts[2].action, syncFixture.attempts[3].action);
      assert(syncFixture.attempts[1].at - syncFixture.attempts[0].at >= 4500, "Retries must wait instead of hammering the API");
      assert(syncFixture.attempts[2].at - syncFixture.attempts[1].at >= 9500, `Repeated failures must back off: ${syncFixture.attempts.map((attempt, index) => index ? attempt.at - syncFixture.attempts[index - 1].at : 0).join(", ")}`);
    } else {
      await rolePage.waitForFunction(() => globalThis.offlineEngine.getPwaOfflineStatus().conflicts.length === 1);
      await expect(rolePage.getByRole("status").filter({ hasText: "Sync needs attention" })).toHaveCount(0);
      await expect(rolePage.getByText("Changes saved on device", { exact: true })).toHaveCount(0);
      await expect(rolePage.getByRole("button", { name: "Review saved changes", exact: true })).toHaveCount(0);
      await expect(rolePage.getByRole("button", { name: "Download saved changes", exact: true })).toHaveCount(0);
      const saved = await rolePage.evaluate(() => globalThis.offlineEngine.getPwaOfflineReviewCopy());
      assert.match(JSON.stringify(saved), /This visit was changed by another clinician/);
      await expect(rolePage.getByRole("button", { name: "Try synchronization again", exact: true })).toHaveCount(0);
      assert.equal(syncFixture.writes, 0, "Automatic sync must not overwrite a conflicting clinical record");
      await rolePage.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("eopd:connection-restored")));
      await rolePage.waitForFunction(() => !globalThis.offlineEngine.getPwaOfflineStatus().syncing);
      assert.equal(syncFixture.attempts.length, 1, "A rejected change must remain for review instead of being replayed");
    }
    await roleContext.close();
  }
  assert.deepEqual(pageErrors, [], "Personnel pages must not throw during offline work");
  console.log("Production offline app: offline navigation, registration, appointment calendar, call/serve, diagnosis/finish, durable reload, automatic reconnect/retry with backoff and no duplicate writes, retained clinical conflicts, private-cache isolation, and sign-out lock passed.");
} catch (error) {
  console.error(error);
  if (browser) for (const context of browser.contexts()) for (const page of context.pages()) console.error("Fixture page", page.url(), (await page.locator("body").innerText().catch(() => "")).slice(0, 6000));
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
