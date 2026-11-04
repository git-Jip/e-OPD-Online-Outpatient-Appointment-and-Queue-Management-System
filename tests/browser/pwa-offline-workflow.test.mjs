// Exercises the actual IndexedDB vault and offline engine in Chrome. All people,
// authorizations and replay receipts below are fictional; no hospital API is used.
import assert from "node:assert/strict";
import console from "node:console";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-device-offline-"));
const entry = `
  import * as engine from '/src/services/pwaOffline/index.js';
  import * as vault from '/src/services/pwaOffline/vault.js';
  globalThis.offlineEngine=engine; globalThis.offlineVault=vault;
  engine.initializePwaOffline({transport:async config=>{
    const result=await globalThis.fixtureTransport(config);
    if(result.error){const error=new Error(result.error.message);Object.assign(error,result.error);throw error;}
    return result.response;
  }});
  globalThis.fixtureReady=true;
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{
    name: "device-offline-fixture", enforce: "pre",
    resolveId(id) { if (id === "/offline-fixture.js") return "/__offline-fixture.js"; },
    load(id) { if (id === "/__offline-fixture.js") return entry; },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (new URL(req.url, "http://fixture.test").pathname !== "/") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><body><h1>Offline engine fixture</h1><script type="module" src="/offline-fixture.js"></script></body></html>'));
      });
    },
  }],
  server: { host: "127.0.0.1", port: 0, hmr: false,
    fs: { allow: [root, temporaryDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: [] },
});

const ids = Object.fromEntries(["staff", "secondStaff", "secretary", "doctor", "patient", "appointment", "session", "queue"]
  .map(name => [name, crypto.randomUUID()]));
const businessDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const doctor = { id: ids.doctor, firstName: "Fictional", lastName: "Doctor", name: "Fictional Doctor", specialization: "INTERNAL MEDICINE",
  roomNumber: "101", isAcceptingAppointments: true,
  schedules: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"].map(dayOfWeek => ({ id: crypto.randomUUID(), dayOfWeek,
    startTime: "00:00", endTime: "23:59", registrationOpenTime: "00:00", bookingMethod: "SCHEDULE",
    effectiveFrom: "2020-01-01T00:00:00.000Z", effectiveUntil: null, isActive: true })), scheduleExceptions: [] };
const patient = { id: ids.patient, name: "Fictional Existing Patient", firstName: "Fictional", lastName: "Patient",
  contactNumber: "09123456789", dateOfBirth: "2000-01-01", user: { email: "fictional@example.test" } };
const userFor = (id = ids.staff, role = "OPD_STAFF") => ({ id, role, email: `${id}@example.test`, profileComplete: true, mfa: { accessBlocked: false } });
function bootstrap(user, expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString()) {
  const today = businessDate();
  const appointment = { id: ids.appointment, patient, doctor, appointmentDate: today, bookingPath: "SCHEDULE", source: "WALK_IN",
    status: "IN_QUEUE", reasonForVisit: "Fictional concern", startTime: "08:00", endTime: "23:59",
    queue: { id: ids.queue, session: { id: ids.session, doctorId: ids.doctor, queueDate: today, status: "OPEN" }, queueNumber: 1, status: "WAITING", boardPosition: 1 } };
  const session = { id: ids.session, doctorId: ids.doctor, doctor, queueDate: today, status: "OPEN", queues: [] };
  return {
    grant: { token: `fictional-grant-${user.id}`, userId: user.id, role: user.role, deviceId: crypto.randomUUID(),
      sessionId: `fictional-session-${user.id}`, doctorId: user.role === "OPD_STAFF" ? null : ids.doctor,
      issuedAt: new Date(Date.now() - 1000).toISOString(), expiresAt }, user,
    snapshot: { doctors: [doctor], preparedAt: new Date().toISOString(),
      versions: { [`queue:${ids.queue}`]: "a".repeat(64), [`appointment:${ids.appointment}`]: "b".repeat(64), [`queueSession:${ids.session}`]: "c".repeat(64) },
      responses: user.role === "OPD_STAFF" ? [
        { url: "/staff/profile", params: {}, data: { profile: { id: user.id, firstName: "Fictional", role: user.role } } },
        { url: "/staff/doctors", params: {}, data: { doctors: [doctor] } },
        { url: "/staff/patients", params: {}, data: { patients: [patient] } },
        { url: "/staff/appointments", params: { date: today }, data: { appointments: [], nextCursor: null } },
        { url: "/staff/visit-monitor/queues", params: { date: today }, data: { sessions: [session] } },
        { url: "/staff/payments", params: {}, data: { payments: [] } },
      ] : [
        { url: "/doctor/profile", params: {}, data: { profile: { id: user.id, role: user.role, doctor } } },
        { url: "/doctor/schedules", params: {}, data: { schedules: doctor.schedules } },
        { url: "/doctor/appointments", params: {}, data: { appointments: [appointment], summary: { total: 1 } } },
        { url: "/doctor/patients", params: {}, data: { patients: [patient] } },
        { url: "/doctor/priority-requests", params: {}, data: { requests: [] } },
        { url: "/doctor/payments", params: {}, data: { payments: [] } },
      ],
    },
  };
}

let browser;
try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  async function fixture(user = userFor()) {
    const context = await browser.newContext();
    const state = { user, bootstrap: bootstrap(user), attempts: [], receipts: new Map(), writes: 0, replay: "apply", lostOnce: false, conflictIds: new Set(), bootstrapFails: false };
    await context.exposeBinding("fixtureTransport", async (_source, config) => {
      const payload = typeof config.data === "string" ? JSON.parse(config.data) : config.data;
      if (String(config.url).endsWith("/pwa/bootstrap")) return state.bootstrapFails
        ? { error: { message: "Reconnection failed.", code: "ERR_NETWORK" } }
        : { response: { status: 200, data: state.bootstrap } };
      assert.ok(String(config.url).endsWith("/pwa/actions"), `Unexpected live request: ${config.url}`);
      const action = payload.action;
      state.attempts.push(globalThis.structuredClone(action));
      const prior = state.receipts.get(action.id);
      if (prior) {
        assert.deepEqual(action, prior.action, "An uncertain replay must retain the exact action payload.");
        return { response: { status: 200, data: prior.receipt } };
      }
      const receipt = state.replay === "conflict" || state.conflictIds.has(action.id)
        ? { status: "conflict", actionId: action.id, response: { status: 409, data: { message: "This record changed in the clinic." } } }
        : { status: "applied", actionId: action.id, response: { status: 200, data: { message: "Saved.", ...(action.data.status ? { queue: { id: ids.queue, status: action.data.status } } : {}) } }, mapping: {}, versions: {} };
      state.receipts.set(action.id, { action: globalThis.structuredClone(action), receipt });
      if (receipt.status === "applied") state.writes++;
      if (state.replay === "lose-response" && !state.lostOnce) {
        state.lostOnce = true;
        return { error: { message: "The connection closed after the server committed.", code: "ERR_NETWORK" } };
      }
      return { response: { status: 200, data: receipt } };
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await context.route("**/*", route => {
      assert.equal(new URL(route.request().url()).origin, origin, "Tests must never contact a real hospital or auth service.");
      assert.ok(!new URL(route.request().url()).pathname.startsWith("/api/"), "Offline tests must use the isolated transport.");
      return route.continue();
    });
    await page.goto(origin);
    await page.waitForFunction(() => globalThis.fixtureReady);
    return { context, page, state, errors };
  }
  const evaluate = (page, method, ...args) => page.evaluate(async ({ method, args }) => globalThis.offlineEngine[method](...args), { method, args });
  const offline = page => evaluate(page, "setPwaOfflineConnectionAvailable", false);
  const pending = page => evaluate(page, "getPwaOfflineStatus").then(value => value.pendingCount);

  // AES-GCM encryption persists a non-exportable key and detects tampering or
  // account substitution. Concurrent tabs share atomic compare-and-set writes.
  const protectedStorage = await fixture();
  try {
    const result = await protectedStorage.page.evaluate(async () => {
      const backend = globalThis.offlineVault.createIndexedDbBackend();
      const vault = globalThis.offlineVault.createEncryptedVault({ backend });
      await vault.mutate("vault-fixture", () => ({ value: { name: "PRIVATE FICTIONAL PATIENT", count: 0 } }));
      await Promise.all(Array.from({ length: 20 }, () => vault.mutate("vault-fixture", value => ({ value: { ...value, count: value.count + 1 } }))));
      const sealed = await backend.get("accounts", "vault-fixture");
      const key = await backend.get("keys", "device");
      await backend.put("accounts", "wrong-account", sealed);
      let substituted = false;
      try { await vault.read("wrong-account"); } catch { substituted = true; }
      const secondVault = globalThis.offlineVault.createEncryptedVault({ backend });
      return { value: await secondVault.read("vault-fixture"), extractable: key.extractable,
        encrypted: !new globalThis.TextDecoder().decode(sealed.ciphertext).includes("PRIVATE FICTIONAL PATIENT"), substituted };
    });
    assert.equal(result.value.count, 20);
    assert.equal(result.extractable, false);
    assert.equal(result.encrypted, true);
    assert.equal(result.substituted, true);
  } finally { await protectedStorage.context.close(); }

  const signOutRace = await fixture();
  try {
    await evaluate(signOutRace.page, "setPwaOfflineUser", signOutRace.state.user);
    await evaluate(signOutRace.page, "authorizePwaOffline", signOutRace.state.user);
    const result = await signOutRace.page.evaluate(async user => {
      const engine = globalThis.offlineEngine;
      async function interrupt(operation, method) {
        const original = globalThis.crypto.subtle[method].bind(globalThis.crypto.subtle);
        let entered, release;
        const started = new Promise(resolve => { entered = resolve; });
        const paused = new Promise(resolve => { release = resolve; });
        let first = true;
        globalThis.crypto.subtle[method] = async (...args) => {
          if (first) { first = false; entered(); await paused; }
          return original(...args);
        };
        const pending = operation();
        await started;
        await engine.lockPwaOfflineUser();
        release();
        await pending;
        globalThis.crypto.subtle[method] = original;
        return { restored: await engine.restorePwaOfflineUser(), usable: engine.isPwaOfflineUsable() };
      }
      const saving = await interrupt(() => engine.setPwaOfflineUser(user), "encrypt");
      await engine.setPwaOfflineUser(user);
      const restoring = await interrupt(() => engine.restorePwaOfflineUser(), "decrypt");
      return { saving, restoring };
    }, signOutRace.state.user);
    assert.deepEqual(result, { saving: { restored: null, usable: false }, restoring: { restored: null, usable: false } },
      "Neither a slow account save nor a slow restore may unlock records after sign-out.");
  } finally { await signOutRace.context.close(); }

  const staff = await fixture();
  try {
    await evaluate(staff.page, "setPwaOfflineUser", staff.state.user);
    await evaluate(staff.page, "authorizePwaOffline", staff.state.user);
    await offline(staff.page);
    assert.equal(await evaluate(staff.page, "isPwaOfflineUsable"), true);
    assert.equal((await evaluate(staff.page, "restorePwaOfflineUser")).id, ids.staff);
    const registration = await evaluate(staff.page, "handlePwaOfflineRequest", {
      method: "post", url: "/staff/walk-ins", data: { doctorId: ids.doctor, appointmentDate: businessDate(), bookingPath: "SCHEDULE",
        newPatient: { firstName: "Offline", middleName: "Fictional", lastName: "Patient", contactNumber: "09987654321", gender: "Male",
          dateOfBirth: "2001-01-01", addressLine: "Fictional street" }, reasonForVisit: "Fictional checkup", invitePatient: false },
    });
    assert.ok(registration.data.appointmentId);
    assert.equal(await pending(staff.page), 1);
    const list = await evaluate(staff.page, "handlePwaOfflineRequest", { method: "get", url: "/staff/appointments", params: { date: businessDate() } });
    assert.ok(list.data.appointments.some(item => item.id === registration.data.appointmentId), "The existing worklist sees the local registration.");
    await staff.page.reload();
    await staff.page.waitForFunction(() => globalThis.fixtureReady);
    await offline(staff.page);
    assert.equal((await evaluate(staff.page, "restorePwaOfflineUser")).id, ids.staff);
    assert.equal(await pending(staff.page), 1, "Reopening retains unacknowledged work.");
    const restored = await evaluate(staff.page, "handlePwaOfflineRequest", { method: "get", url: "/staff/appointments", params: { date: businessDate() } });
    assert.ok(restored.data.appointments.some(item => item.id === registration.data.appointmentId));
    const forbidden = await staff.page.evaluate(async () => {
      try { await globalThis.offlineEngine.handlePwaOfflineRequest({ method: "patch", url: "/doctor/queues/00000000-0000-4000-8000-000000000000/status", data: { status: "SERVING" } }); return false; }
      catch { return true; }
    });
    assert.equal(forbidden, true, "Staff cannot use secretary queue controls offline.");
    await evaluate(staff.page, "lockPwaOfflineUser");
    assert.equal(await evaluate(staff.page, "restorePwaOfflineUser"), null);
    assert.equal(await evaluate(staff.page, "isPwaOfflineUsable"), false);
    await staff.page.reload();
    await staff.page.waitForFunction(() => globalThis.fixtureReady);
    await offline(staff.page);
    assert.equal(await evaluate(staff.page, "restorePwaOfflineUser"), null, "Explicit sign-out remains locked after reopening.");
    assert.deepEqual(staff.errors, []);
  } finally { await staff.context.close(); }

  const isolation = await fixture();
  try {
    await evaluate(isolation.page, "setPwaOfflineUser", isolation.state.user);
    await evaluate(isolation.page, "authorizePwaOffline", isolation.state.user);
    await offline(isolation.page);
    await evaluate(isolation.page, "handlePwaOfflineRequest", {
      method: "post", url: "/staff/walk-ins", data: { doctorId: ids.doctor, existingPatientId: ids.patient,
        appointmentDate: businessDate(), bookingPath: "SCHEDULE", invitePatient: false },
    });
    assert.equal(await pending(isolation.page), 1);
    await evaluate(isolation.page, "lockPwaOfflineUser");
    isolation.state.user = userFor(ids.secondStaff);
    isolation.state.bootstrap = bootstrap(isolation.state.user);
    const secondPatients = isolation.state.bootstrap.snapshot.responses.find(row => row.url === "/staff/patients");
    secondPatients.data.patients = [{ ...patient, id: crypto.randomUUID(), name: "Second Scope Only" }];
    await evaluate(isolation.page, "setPwaOfflineConnectionAvailable", true);
    await evaluate(isolation.page, "setPwaOfflineUser", isolation.state.user);
    await evaluate(isolation.page, "authorizePwaOffline", isolation.state.user);
    await offline(isolation.page);
    assert.equal((await evaluate(isolation.page, "restorePwaOfflineUser")).id, ids.secondStaff);
    const secondSnapshot = await evaluate(isolation.page, "handlePwaOfflineRequest", { method: "get", url: "/staff/patients" });
    assert.equal(secondSnapshot.data.patients.length, 1);
    assert.equal(secondSnapshot.data.patients[0].name, "Second Scope Only");
    assert.equal(await pending(isolation.page), 0, "Another signed-in account cannot replay the previous account's journal.");
    assert.equal(isolation.state.attempts.length, 0);
    assert.deepEqual(isolation.errors, []);
  } finally { await isolation.context.close(); }

  // Two successive queue transitions retain their journal entries until receipt.
  // A server commit followed by a lost response retries the same UUID and body.
  const secretary = await fixture(userFor(ids.secretary, "DOCTOR_SECRETARY"));
  try {
    await evaluate(secretary.page, "setPwaOfflineUser", secretary.state.user);
    await evaluate(secretary.page, "authorizePwaOffline", secretary.state.user);
    await offline(secretary.page);
    for (const status of ["CALLED", "SERVING"]) await evaluate(secretary.page, "handlePwaOfflineRequest", {
      method: "patch", url: `/doctor/queues/${ids.queue}/status`, data: { status },
    });
    assert.equal(await pending(secretary.page), 2);
    const local = await evaluate(secretary.page, "handlePwaOfflineRequest", { method: "get", url: "/doctor/appointments" });
    assert.equal(local.data.appointments[0].queue.status, "SERVING");
    secretary.state.replay = "lose-response";
    await evaluate(secretary.page, "setPwaOfflineConnectionAvailable", true);
    await evaluate(secretary.page, "syncPwaOffline").catch(() => {});
    await evaluate(secretary.page, "syncPwaOffline").catch(() => {});
    await expect.poll(() => pending(secretary.page)).toBe(0);
    assert.equal(secretary.state.writes, 2, "The uncertain first response must not duplicate the server mutation.");
    assert.ok(secretary.state.attempts.length >= 3);
    assert.equal(secretary.state.attempts[0].id, secretary.state.attempts[1].id);
    assert.deepEqual(secretary.state.attempts[0], secretary.state.attempts[1]);
    assert.deepEqual(secretary.errors, []);
  } finally { await secretary.context.close(); }

  const conflict = await fixture(userFor(ids.secretary, "DOCTOR_SECRETARY"));
  try {
    await evaluate(conflict.page, "setPwaOfflineUser", conflict.state.user);
    await evaluate(conflict.page, "authorizePwaOffline", conflict.state.user);
    await offline(conflict.page);
    await evaluate(conflict.page, "handlePwaOfflineRequest", { method: "patch", url: `/doctor/queues/${ids.queue}/status`, data: { status: "CALLED" } });
    conflict.state.replay = "conflict";
    await evaluate(conflict.page, "setPwaOfflineConnectionAvailable", true);
    await evaluate(conflict.page, "syncPwaOffline").catch(() => {});
    const status = await evaluate(conflict.page, "getPwaOfflineStatus");
    assert.equal(status.pendingCount, 1);
    assert.equal(status.conflicts.length, 1);
    assert.match(JSON.stringify(status.conflicts), /changed in the clinic/);
    await conflict.page.reload();
    await conflict.page.waitForFunction(() => globalThis.fixtureReady);
    await offline(conflict.page);
    await evaluate(conflict.page, "restorePwaOfflineUser");
    assert.equal((await evaluate(conflict.page, "getPwaOfflineStatus")).conflicts.length, 1);
    assert.equal(conflict.state.writes, 0);
    // Clearing a rejected operation must first obtain the actual shared state.
    await evaluate(conflict.page, "setPwaOfflineConnectionAvailable", true);
    conflict.state.bootstrapFails = true;
    await assert.rejects(() => evaluate(conflict.page, "discardPwaOfflineConflicts"));
    assert.equal((await evaluate(conflict.page, "getPwaOfflineReviewCopy")).changes.length, 1);
    conflict.state.bootstrapFails = false;
    await evaluate(conflict.page, "discardPwaOfflineConflicts");
    assert.equal(await pending(conflict.page), 0);
    const review = await evaluate(conflict.page, "getPwaOfflineReviewCopy");
    assert.equal(review.changes.length, 1, "Rejected work remains recoverable after the canonical snapshot is restored.");
    assert.ok(review.changes[0].discardedAt);
    assert.deepEqual(conflict.errors, []);
  } finally { await conflict.context.close(); }

  const independent = await fixture(userFor(ids.secretary, "DOCTOR_SECRETARY"));
  try {
    await evaluate(independent.page, "setPwaOfflineUser", independent.state.user);
    await evaluate(independent.page, "authorizePwaOffline", independent.state.user);
    await offline(independent.page);
    for (const status of ["CALLED", "SERVING"]) await evaluate(independent.page, "handlePwaOfflineRequest", {
      method: "patch", url: `/doctor/queues/${ids.queue}/status`, data: { status },
    });
    // A second patient's registration is independent of the first patient's
    // queue call, even when both use the same clinic on this device.
    const secondPatient = { ...patient, id: crypto.randomUUID(), name: "Other fictional patient" };
    await independent.page.evaluate(async secondPatient => {
      const vault = globalThis.offlineVault.createEncryptedVault();
      const user = await globalThis.offlineEngine.restorePwaOfflineUser();
      await vault.mutate(user.id, value => { value.entities.patients[secondPatient.id] = secondPatient; return { value }; });
    }, secondPatient);
    await evaluate(independent.page, "handlePwaOfflineRequest", { method: "post", url: "/doctor/walk-ins", data: {
      existingPatientId: secondPatient.id, appointmentDate: businessDate(), bookingPath: "SCHEDULE", invitePatient: false,
    } });
    const changes = (await evaluate(independent.page, "getPwaOfflineReviewCopy")).changes;
    independent.state.conflictIds.add(changes[0].id);
    await evaluate(independent.page, "setPwaOfflineConnectionAvailable", true);
    await evaluate(independent.page, "syncPwaOffline");
    const status = await evaluate(independent.page, "getPwaOfflineStatus");
    assert.equal(status.conflicts.length, 2, "A dependent serve action stays rejected with its call action.");
    assert.equal(independent.state.writes, 1, "An unrelated patient's registration must still synchronize.");
    assert.equal(independent.state.attempts.length, 2, "The dependent action must not be sent.");
    assert.deepEqual(independent.errors, []);
  } finally { await independent.context.close(); }

  const expired = await fixture();
  try {
    expired.state.bootstrap = bootstrap(expired.state.user, new Date(Date.now() - 1000).toISOString());
    await evaluate(expired.page, "setPwaOfflineUser", expired.state.user);
    await evaluate(expired.page, "authorizePwaOffline", expired.state.user).catch(() => {});
    await offline(expired.page);
    assert.equal(await evaluate(expired.page, "isPwaOfflineUsable"), false);
    assert.equal(await evaluate(expired.page, "restorePwaOfflineUser"), null);
  } finally { await expired.context.close(); }
  console.log("Device PWA offline browser checks passed: encrypted persistence, expiry/sign-out isolation, local registration, queue transitions, safe replay after a lost response, and durable conflicts.");
} finally {
  await browser?.close();
  await server.close();
  assert.equal(path.dirname(path.resolve(temporaryDirectory)), path.resolve(os.tmpdir()));
  assert.ok(path.basename(temporaryDirectory).startsWith("eopd-device-offline-"));
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
