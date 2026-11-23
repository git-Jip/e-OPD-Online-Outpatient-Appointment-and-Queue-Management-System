// Exercises the real encrypted vault, journal, local catalog and receipt mapping.
import assert from "node:assert/strict";
import console from "node:console";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  plugins: [{
    name: "offline-concern-fixture",
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/offline-concern-fixture") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url,
          '<!doctype html><html><body><script type="module">window.offline = await import("/src/services/pwaOffline/index.js");</script></body></html>'));
      });
    },
  }],
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/offline-concern-fixture`);
  await page.waitForFunction(() => Boolean(globalThis.offline));
  const result = await page.evaluate(async () => {
    const offline = globalThis.offline;
    const { saveManagedConcern, removeManagedConcern } = await import("/src/services/doctorConcernService.js");
    const { api } = await import("/src/services/api.js");
    const catalogPath = "/doctor/managed-concerns";
    const user = { id: globalThis.crypto.randomUUID(), role: "DOCTOR_SECRETARY", email: "fictional@example.invalid", mfa: { accessBlocked: false } };
    const doctorId = globalThis.crypto.randomUUID();
    const patient = { id: globalThis.crypto.randomUUID(), name: "Offline Concern Patient" };
    const doctor = { id: doctorId, name: "Offline Concern Doctor", isAcceptingAppointments: true,
      schedules: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"].map(dayOfWeek =>
        ({ dayOfWeek, isActive: true, startTime: "00:00", endTime: "23:59", bookingMethod: "SCHEDULE" })), scheduleExceptions: [] };
    const original = { id: globalThis.crypto.randomUUID(), label: "Headache", updatedAt: new Date().toISOString() };
    const catalog = new Map([[original.id, original]]);
    const receipts = new Map();
    const calls = [];
    const normalCalls = [];
    let holdReplay;
    let revision = 0;
    const version = () => new Date(Date.now() + ++revision).toISOString();
    const write = (method, url, data = {}) => offline.handlePwaOfflineRequest({ method, url, data });
    const read = () => offline.getPwaCachedResponse({ url: catalogPath });
    const grant = { token: "fixture-token", expiresAt: new Date(Date.now() + 3600000).toISOString(),
      userId: user.id, role: user.role, doctorId, deviceId: globalThis.crypto.randomUUID() };
    const normalWrite = async (method, url, data = {}) => {
      const local = await offline.handlePwaOfflineRequest({ method, url, data });
      if (local) return local;
      const id = url.split("/")[3];
      const existing = catalog.get(id);
      if (!existing) throw new Error("An online concern write used an unknown identity.");
      normalCalls.push({ method, url, label: data.label, previousLabel: existing.label });
      const concern = { ...existing, label: data.label, updatedAt: version() };
      if (method === "put") catalog.set(id, concern);
      else catalog.delete(id);
      const response = { data: method === "put" ? { concern } : { message: "Concern removed." } };
      await offline.cachePwaResponse({ method, url }, response.data);
      return response;
    };
    api.put = (url, data) => normalWrite("put", url, data);
    api.delete = url => normalWrite("delete", url);
    offline.initializePwaOffline({
      transport: async (config) => {
        if (config.url === "/pwa/bootstrap") return { data: {
          grant, snapshot: { doctors: [doctor], sessions: [],
            versions: Object.fromEntries([...catalog.values()].map(row => [`concern:${row.id}`, row.updatedAt])),
            responses: [{ url: catalogPath, params: {}, data: { concerns: [...catalog.values()] } },
              { url: "/doctor/patients", params: {}, data: { patients: [patient] } }] },
        } };
        if (config.url !== "/pwa/actions") throw new Error("Unexpected transport call.");
        const action = config.data.action;
        calls.push(globalThis.structuredClone(action));
        if (holdReplay) await holdReplay(action);
        if (receipts.has(action.id)) return { data: receipts.get(action.id) };
        if (action.url === "/doctor/walk-ins") {
          const selection = action.data.concernSelections[0];
          const option = catalog.get(selection.id);
          if (!option || option.updatedAt !== selection.updatedAt || option.label !== "General consultation") {
            throw new Error("A walk-in did not synchronize the created/edited concern's canonical ID and revision.");
          }
          const data = { status: "applied", actionId: action.id, mapping: {
            [action.localIds.appointmentId]: globalThis.crypto.randomUUID(),
          }, versions: {}, response: { data: { message: "Walk-in synchronized." } } };
          receipts.set(action.id, data);
          return { data };
        }
        const id = action.url.split("/")[3];
        const existing = catalog.get(id);
        let concern, mapping = {}, message;
        if (action.method === "POST" && action.data.label === "Conflict concern") {
          const data = { status: "conflict", actionId: action.id, response: {
            status: 409, data: { message: "This concern already exists on another device." },
          } };
          receipts.set(action.id, data);
          return { data };
        }
        if (action.method !== "POST" && action.baseVersion !== existing?.updatedAt) {
          const data = { status: "conflict", actionId: action.id, response: {
            status: 409, data: { message: "This concern was changed on another device." },
          } };
          receipts.set(action.id, data);
          return { data };
        }
        if (action.method === "POST") {
          concern = { id: globalThis.crypto.randomUUID(), label: action.data.label.trim(), updatedAt: version() };
          mapping = { [action.localIds.concernId]: concern.id };
          catalog.set(concern.id, concern);
        } else if (action.method === "PUT") {
          concern = { ...existing, label: action.data.label.trim(), updatedAt: version() };
          catalog.set(id, concern);
        } else {
          catalog.delete(id);
          message = "Concern removed.";
        }
        const data = { status: "applied", actionId: action.id,
          response: { data: concern ? { concern } : { message } }, mapping,
          versions: concern ? { [`concern:${concern.id}`]: concern.updatedAt } : {} };
        receipts.set(action.id, data);
        return { data };
      },
    });
    await offline.setPwaOfflineUser(user);
    await offline.authorizePwaOffline(user);
    offline.setPwaOfflineConnectionAvailable(false);
    const initialLabels = (await read()).concerns.map(row => row.label);
    const created = await write("post", catalogPath, { label: "Follow-up" });
    const localId = created.data.concern.id;
    await write("put", `${catalogPath}/${localId}`, { label: "General consultation" });
    const selected = (await read()).concerns.find(option => option.id === localId);
    const hospitalDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    await write("post", "/doctor/walk-ins", { existingPatientId: patient.id, appointmentDate: hospitalDate, bookingPath: "SCHEDULE",
      concernSelections: [{ id: selected.id, updatedAt: selected.updatedAt }], otherConcern: "Offline note", reasonForVisit: "Untrusted preview" });
    const offlineVisits = await offline.getPwaCachedResponse({ url: "/doctor/appointments" });
    if (offlineVisits.appointments[0].reasonForVisit !== "General consultation; Other concern: Offline note") {
      throw new Error("The offline visit lost its selected concern text.");
    }
    await write("delete", `${catalogPath}/${localId}`);
    const queuedCount = offline.getPwaOfflineStatus().pendingCount;
    const offlineLabels = (await read()).concerns.map(row => row.label);

    offline.setPwaOfflineConnectionAvailable(true);
    await offline.syncPwaOffline();
    const chain = calls.slice();
    const synchronizedCount = offline.getPwaOfflineStatus().pendingCount;
    const serverLabels = [...catalog.values()].map(row => row.label);

    // An option created online after bootstrap still has an offline edit version.
    const onlineConcern = { id: globalThis.crypto.randomUUID(), label: "Online-created concern", updatedAt: version() };
    catalog.set(onlineConcern.id, onlineConcern);
    await offline.cachePwaResponse({ method: "post", url: catalogPath }, { concern: onlineConcern });
    offline.setPwaOfflineConnectionAvailable(false);
    await write("put", `${catalogPath}/${onlineConcern.id}`, { label: "Edited offline" });
    offline.setPwaOfflineConnectionAvailable(true);
    await offline.syncPwaOffline();
    const onlineCreatedEdit = calls.at(-1);
    const editedLabel = catalog.get(onlineConcern.id).label;

    // The editor holds a provisional ID while reconnect replay is still running.
    offline.setPwaOfflineConnectionAvailable(false);
    const held = await write("post", catalogPath, { label: "Held editor concern" });
    const heldId = held.data.concern.id;
    let releaseReplay, replayStarted;
    const started = new Promise(resolve => { replayStarted = resolve; });
    const released = new Promise(resolve => { releaseReplay = resolve; });
    holdReplay = async () => { replayStarted(); await released; };
    offline.setPwaOfflineConnectionAvailable(true);
    const reconnect = offline.syncPwaOffline();
    await started;
    let saveSettled = false;
    const savingHeld = saveManagedConcern(heldId, "Wording entered during reconnect")
      .then(value => { saveSettled = true; return value; });
    await new Promise(resolve => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve)));
    const waitedForReplay = !saveSettled;
    holdReplay = null;
    releaseReplay();
    await reconnect;
    const savedHeld = await savingHeld;
    const heldCanonicalId = savedHeld.concern.id;
    const heldSaved = catalog.get(heldCanonicalId)?.label;
    await offline.authorizePwaOffline(user);
    const resolvedAfterBootstrap = await offline.resolvePwaConcernId(heldId);
    offline.setPwaOfflineConnectionAvailable(false);
    await saveManagedConcern(heldId, "Another offline edit");
    offline.setPwaOfflineConnectionAvailable(true);
    await removeManagedConcern(heldId);
    const heldRemoved = !catalog.has(heldCanonicalId);

    // An online editor also waits for a queued edit to an existing concern.
    offline.setPwaOfflineConnectionAvailable(false);
    await write("put", `${catalogPath}/${original.id}`, { label: "Queued earlier wording" });
    offline.setPwaOfflineConnectionAvailable(true);
    await saveManagedConcern(original.id, "Wording after synchronization");
    const canonicalSavePredecessor = normalCalls.at(-1).previousLabel;

    offline.setPwaOfflineConnectionAvailable(false);
    await write("delete", `${catalogPath}/${onlineConcern.id}`);
    offline.setPwaOfflineConnectionAvailable(true);
    const callsBeforeRemoved = normalCalls.length;
    let removedError;
    try { await removeManagedConcern(onlineConcern.id); } catch (error) { removedError = error.message; }
    const repeatedRemovalBlocked = normalCalls.length === callsBeforeRemoved;

    offline.setPwaOfflineConnectionAvailable(false);
    await write("put", `${catalogPath}/${original.id}`, { label: "Retained offline wording" });
    catalog.set(original.id, { ...original, label: "Other device wording", updatedAt: version() });
    offline.setPwaOfflineConnectionAvailable(true);
    await offline.syncPwaOffline();
    const conflicts = offline.getPwaOfflineStatus().conflicts;
    const review = await offline.getPwaOfflineReviewCopy();
    offline.setPwaOfflineConnectionAvailable(false);
    const failedCreate = await write("post", catalogPath, { label: "Conflict concern" });
    offline.setPwaOfflineConnectionAvailable(true);
    const callsBeforeConflict = normalCalls.length;
    let creationError;
    try { await saveManagedConcern(failedCreate.data.concern.id, "Keep these editor changes"); } catch (error) { creationError = error.message; }
    const failedCreationBlocked = normalCalls.length === callsBeforeConflict;
    const sealed = await new Promise((resolve, reject) => {
      const opening = globalThis.indexedDB.open("eopd-device-pwa-v1");
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const db = opening.result;
        const request = db.transaction("accounts", "readonly").objectStore("accounts").get(user.id);
        request.onerror = () => { db.close(); reject(request.error); };
        request.onsuccess = () => { db.close(); resolve(request.result); };
      };
    });
    return { initialLabels, offlineLabels, queuedCount, synchronizedCount, serverLabels,
      chain: chain.map(action => ({ method: action.method, url: action.url, baseVersion: action.baseVersion, dependsOn: action.dependsOn })),
      localId, onlineCreatedEdit, onlineVersion: onlineConcern.updatedAt, editedLabel,
      conflicts, review, encrypted: sealed.ciphertext instanceof ArrayBuffer && !("value" in sealed),
      waitedForReplay, heldId, heldCanonicalId, heldSaved, resolvedAfterBootstrap, heldRemoved,
      canonicalSavePredecessor, removedError, repeatedRemovalBlocked, creationError, failedCreationBlocked };
  });
  assert.deepEqual(result.initialLabels, ["Headache"]);
  assert.deepEqual(result.offlineLabels, ["Headache"]);
  assert.equal(result.queuedCount, 4);
  assert.equal(result.synchronizedCount, 0);
  assert.deepEqual(result.serverLabels, ["Headache"]);
  assert.deepEqual(result.chain.map(action => action.method), ["POST", "PUT", "POST", "DELETE"]);
  assert.ok(!result.chain[1].url.includes(result.localId), "Dependent writes use the mapped server identity.");
  assert.ok(result.chain[1].baseVersion && result.chain[3].baseVersion);
  assert.equal(result.chain[1].dependsOn.length, 1);
  assert.equal(result.chain[2].dependsOn.length, 2);
  assert.equal(result.chain[3].dependsOn.length, 2);
  assert.equal(result.onlineCreatedEdit.baseVersion, result.onlineVersion);
  assert.equal(result.editedLabel, "Edited offline");
  assert.equal(result.conflicts.length, 1);
  assert.match(result.conflicts[0].message, /changed on another device/);
  assert.equal(result.review.changes[0].data.label, "Retained offline wording");
  assert.equal(result.encrypted, true);
  assert.equal(result.waitedForReplay, true);
  assert.notEqual(result.heldCanonicalId, result.heldId);
  assert.equal(result.heldSaved, "Wording entered during reconnect");
  assert.equal(result.resolvedAfterBootstrap, result.heldCanonicalId);
  assert.equal(result.heldRemoved, true);
  assert.equal(result.canonicalSavePredecessor, "Queued earlier wording");
  assert.equal(result.repeatedRemovalBlocked, true);
  assert.match(result.removedError, /has been removed/);
  assert.equal(result.failedCreationBlocked, true);
  assert.match(result.creationError, /needs review/);
  console.log("Offline concern encrypted journal, create/edit/remove mapping, online cache versions and retained conflicts passed.");
} finally {
  await browser?.close();
  await server.close();
}
