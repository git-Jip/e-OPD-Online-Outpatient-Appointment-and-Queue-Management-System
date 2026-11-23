// Real UI and encrypted journal, with an isolated synchronization transport.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import console from "node:console";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindPlugin } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-offline-diagnosis-"));
const day = "2026-11-03";
const doctor = { id: randomUUID(), name: "Fictional Doctor, MD" };
const user = { id: randomUUID(), role: "DOCTOR", email: "fictional@example.invalid", mfa: { accessBlocked: false } };
const session = { id: randomUUID(), doctorId: doctor.id, queueDate: day, status: "OPEN", regularCallsSincePriority: 1,
  currentlyServingNumber: null, scheduleQueueOrder: [] };
const visits = [["First", 1, "08:00", "SCHEDULE"], ["Priority", 3, "08:30", "SCHEDULE"], ["Booked", 2, "09:00", "APPOINTMENT"]]
  .map(([label, queueNumber, startTime, bookingPath], index) => ({ id: randomUUID(), label, doctor, startTime, endTime: "23:59",
    appointmentDate: day, status: "IN_QUEUE", bookingPath, diagnosis: label === "Booked" ? "Existing diagnosis" : null,
    patient: { id: randomUUID(), name: `Patient ${label}`, contactNumber: "09991234567" },
    queue: { id: randomUUID(), queueNumber, status: "WAITING", lane: bookingPath, boardPosition: index + 1,
      session, priority: label === "Priority" ? { id: randomUUID(), status: "APPROVED", category: "SENIOR_CITIZEN" } : null } }));
session.scheduleQueueOrder = visits.filter(row => row.bookingPath === "SCHEDULE").map(row => row.queue.id);
const bootstrap = { grant: { token: "fixture-grant", userId: user.id, role: user.role, doctorId: doctor.id,
  expiresAt: "2026-11-03T20:00:00+08:00" }, snapshot: { doctors: [doctor], sessions: [session],
  versions: Object.fromEntries(visits.map(row => [`appointment:${row.id}`, `saved-${row.label}`])),
  responses: [{ url: "/doctor/appointments", params: {}, data: { appointments: visits } }] } };
const entry = `
  import React from 'react';import {createRoot} from 'react-dom/client';import {MemoryRouter} from 'react-router-dom';
  import {DoctorQueuePage} from '/src/pages/doctor/DoctorQueuePage.jsx';
  import {PwaOfflineStatus} from '/src/components/common/PwaOfflineStatus.jsx';
  import * as engine from '/src/services/pwaOffline/index.js';
  import {setPwaConnectionAvailable} from '/src/services/pwaActivity.js';
  import {api,setApiAccessTokenProvider} from '/src/services/api.js';import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';setApiAccessTokenProvider(()=>null);
  const restored=await engine.restorePwaOfflineUser();
  if(!restored){await engine.setPwaOfflineUser(${JSON.stringify(user)});await engine.authorizePwaOffline(${JSON.stringify(user)});}
  globalThis.offline=engine;
  globalThis.connection=(value)=>{setPwaConnectionAvailable(value);engine.setPwaOfflineConnectionAvailable(value);};
  globalThis.connection(false);
  const post=api.post.bind(api);api.post=(url,...args)=>{
    if(globalThis.failNextSave && url.endsWith('/offline-completion')){
      globalThis.failNextSave=false;return Promise.reject({response:{data:{message:'The device could not save this visit.'}}});
    }return post(url,...args);
  };
  createRoot(document.getElementById('root')).render(<MemoryRouter><main className="mx-auto max-w-7xl p-4 sm:p-6">
    <div className="mb-4 flex justify-end"><PwaOfflineStatus/></div><DoctorQueuePage/></main></MemoryRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{ name: "offline-doctor-diagnosis", enforce: "pre",
    resolveId(id) { if (id === "/diagnosis-fixture.jsx") return "/__diagnosis-fixture.jsx"; },
    load(id) {
      if (id === "/__diagnosis-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect,useRef} from 'react';export function useRealtimeRefresh(callback){const current=useRef(callback);current.current=callback;
        useEffect(()=>{const refresh=()=>current.current();window.addEventListener('eopd:pwa-offline-data-changed',refresh);
        return()=>window.removeEventListener('eopd:pwa-offline-data-changed',refresh);},[]);}`;
    },
    configureServer(instance) { instance.middlewares.use(async (req, res, next) => {
      if (req.url !== "/doctor/queue") return next();
      res.setHeader("Content-Type", "text/html");
      res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/diagnosis-fixture.jsx"></script></body></html>'));
    }); },
  }, react(), tailwindPlugin()], resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, temporaryDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const errors = [], unexpected = [], attempts = [], receipts = new Map();
  let writes = 0, loseReceipt = true, rejectFirst = false;
  let hospitalVisits = globalThis.structuredClone(visits);
  async function openPage() {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Manila" });
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    await page.clock.install({ time: new Date("2026-11-03T12:00:00+08:00") });
    await page.route("**/api/**", async route => {
      const req = route.request(), pathname = new URL(req.url()).pathname;
      if (pathname === "/api/pwa/bootstrap") return route.fulfill({ json: bootstrap });
      if (pathname === "/api/doctor/appointments" && req.method() === "GET") return route.fulfill({ json: { appointments: hospitalVisits } });
      if (pathname === "/api/pwa/actions") {
        const body = req.postDataJSON(), saved = body.action;
        attempts.push(globalThis.structuredClone(saved));
        if (rejectFirst) return route.fulfill({ json: { status: "conflict", actionId: saved.id,
          response: { status: 409, data: { message: "The clinic changed. Saved diagnosis retained." } } } });
        if (!receipts.has(saved.id)) {
          const visit = hospitalVisits.find(row => saved.url === `/doctor/appointments/${row.id}/offline-completion`);
          assert.ok(visit); assert.equal(visit.status, "IN_QUEUE");
          visit.status = "COMPLETED"; visit.queue.status = "COMPLETED";
          if (saved.data.diagnosis !== undefined) visit.diagnosis = saved.data.diagnosis;
          writes++;
          receipts.set(saved.id, { status: "applied", actionId: saved.id, response: { status: 200, data: { appointment: globalThis.structuredClone(visit) } },
            versions: { [`appointment:${visit.id}`]: `completed-${writes}` }, mapping: {} });
        }
        if (loseReceipt) { loseReceipt = false; return route.abort("failed"); }
        return route.fulfill({ json: receipts.get(saved.id) });
      }
      unexpected.push(`${req.method()} ${pathname}`);
      return route.fulfill({ status: 500, json: { message: "Unexpected fixture request" } });
    });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/doctor/queue`);
    await expect(page.getByRole("heading", { name: "Clinic queue" })).toBeVisible();
    return page;
  }
  const page = await openPage();
  const row = label => page.getByRole("article").filter({ has: page.getByRole("heading", { name: `Patient ${label}`, exact: true }) });
  await expect(row("First").getByRole("button", { name: "Record diagnosis", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Finish", exact: true })).toHaveCount(1);
  await expect(row("Priority").getByRole("button", { name: "Finish", exact: true })).toHaveCount(0);
  await expect(row("Booked").getByRole("button", { name: "Finish", exact: true })).toHaveCount(0);
  await page.screenshot({ path: path.join(temporaryDirectory, "offline-queue-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => globalThis.document.body.scrollWidth <= globalThis.innerWidth), true);
  await page.screenshot({ path: path.join(temporaryDirectory, "offline-queue-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await row("First").getByRole("button", { name: "Record diagnosis", exact: true }).click();
  await row("First").getByRole("textbox", { name: "Diagnosis", exact: true }).fill("Cancelled draft");
  await row("First").getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(await page.evaluate(() => globalThis.offline.getPwaOfflineStatus().pendingCount), 0);
  await row("First").getByRole("button", { name: "Record diagnosis", exact: true }).click();
  await row("First").getByRole("textbox", { name: "Diagnosis", exact: true }).fill("Viral respiratory infection");
  await page.evaluate(() => { globalThis.failNextSave = true; });
  await row("First").getByRole("button", { name: "Save diagnosis and finish", exact: true }).click();
  await expect(row("First").getByRole("alert")).toHaveText("The device could not save this visit.");
  await expect(row("First").getByRole("textbox", { name: "Diagnosis", exact: true })).toHaveValue("Viral respiratory infection");
  assert.equal(await page.evaluate(() => globalThis.offline.getPwaOfflineStatus().pendingCount), 0);
  await row("First").getByRole("button", { name: "Save diagnosis and finish", exact: true }).click();
  await expect(row("First")).toHaveCount(0);
  await expect(row("Priority").getByRole("button", { name: "Finish", exact: true })).toBeVisible();
  await page.reload();
  await expect(row("First")).toHaveCount(0);
  await row("Priority").getByRole("button", { name: "Record diagnosis", exact: true }).click();
  await row("Priority").getByRole("textbox", { name: "Diagnosis", exact: true }).fill("Draft kept on reconnection");
  await page.evaluate(() => globalThis.connection(true));
  await expect(row("Priority").getByRole("textbox", { name: "Diagnosis", exact: true })).toHaveValue("Draft kept on reconnection");
  await expect(row("Priority").getByRole("button", { name: "Save diagnosis and finish", exact: true })).toBeDisabled();
  await page.evaluate(() => globalThis.connection(false));
  await row("Priority").getByRole("button", { name: "Cancel", exact: true }).click();
  await row("Priority").getByRole("button", { name: "Finish", exact: true }).click();
  await expect(row("Booked").getByRole("button", { name: "Finish", exact: true })).toBeVisible();
  await row("Booked").getByRole("button", { name: "Edit diagnosis", exact: true }).click();
  await row("Booked").getByRole("textbox", { name: "Diagnosis", exact: true }).fill("Booked draft kept on reconnection");
  await page.evaluate(() => globalThis.connection(true));
  await expect(row("Booked").getByRole("textbox", { name: "Diagnosis", exact: true })).toHaveValue("Booked draft kept on reconnection");
  await expect(row("Booked").getByRole("button", { name: "Save diagnosis and finish", exact: true })).toBeDisabled();
  await page.evaluate(() => globalThis.connection(false));
  await row("Booked").getByRole("button", { name: "Cancel", exact: true }).click();
  await row("Booked").getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No patients in this queue" })).toBeVisible();
  assert.equal(await page.evaluate(() => globalThis.offline.getPwaOfflineStatus().pendingCount), 3);
  await page.reload();
  await expect(page.getByRole("heading", { name: "No patients in this queue" })).toBeVisible();
  const cached = await page.evaluate(async () => (await globalThis.offline.getPwaCachedResponse({ url: "/doctor/appointments" })).appointments);
  assert.equal(cached.find(visit => visit.id === visits[0].id).diagnosis, "Viral respiratory infection");
  assert.equal(cached.find(visit => visit.id === visits[2].id).diagnosis, "Existing diagnosis");
  const lost = await page.evaluate(async () => { globalThis.connection(true);try { await globalThis.offline.syncPwaOffline();return false; } catch { return true; } });
  assert.equal(lost, true);
  await page.evaluate(() => globalThis.offline.syncPwaOffline());
  assert.equal(writes, 3); assert.equal(attempts.length, 4);
  assert.deepEqual(attempts[0], attempts[1], "A lost receipt must retry the identical action");
  assert.deepEqual(attempts.map(saved => saved.url.split("/")[3]), [visits[0].id, visits[0].id, visits[1].id, visits[2].id]);
  assert.deepEqual(attempts[2].dependsOn, [attempts[0].id]);
  assert.deepEqual(attempts[3].dependsOn, [attempts[2].id]);
  assert.equal(await page.evaluate(() => globalThis.offline.getPwaOfflineStatus().pendingCount), 0);
  await page.context().close();

  hospitalVisits = globalThis.structuredClone(visits); rejectFirst = true;
  const conflictPage = await openPage();
  const conflictRow = label => conflictPage.getByRole("article").filter({ has: conflictPage.getByRole("heading", { name: `Patient ${label}`, exact: true }) });
  await conflictRow("First").getByRole("button", { name: "Record diagnosis", exact: true }).click();
  await conflictRow("First").getByRole("textbox", { name: "Diagnosis", exact: true }).fill("Retained offline diagnosis");
  await conflictRow("First").getByRole("button", { name: "Save diagnosis and finish", exact: true }).click();
  await conflictRow("Priority").getByRole("button", { name: "Finish", exact: true }).click();
  const before = attempts.length;
  await conflictPage.evaluate(async () => { globalThis.connection(true);await globalThis.offline.syncPwaOffline(); });
  assert.equal(attempts.length, before + 1, "Dependent visits cannot overtake a conflicting first completion");
  assert.equal(await conflictPage.evaluate(() => globalThis.offline.getPwaOfflineStatus().conflicts.length), 2);
  const review = await conflictPage.evaluate(() => globalThis.offline.getPwaOfflineReviewCopy());
  assert.match(JSON.stringify(review), /Retained offline diagnosis/);
  await expect(conflictPage.getByRole("status").filter({ hasText: "Sync needs attention" })).toHaveCount(0);
  await expect(conflictPage.getByText("Changes saved on device", { exact: true })).toHaveCount(0);
  await expect(conflictPage.getByRole("button", { name: /Review saved changes|Download saved changes|clear rejected changes/i })).toHaveCount(0);
  await expect(conflictPage.getByRole("region", { name: "Offline and synchronization status" })).toHaveCount(0);
  assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
  console.log(`Offline doctor diagnosis: sequential eligibility, failed-save/cancel protection, reload durability, reconnection drafts, idempotent replay, dependent conflicts and passive sync indicator passed. Screenshots: ${temporaryDirectory}`);
} finally {
  await browser?.close(); await server.close();
}
