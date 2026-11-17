// Run from the repository root: node tests/browser/doctor-queue-finish.test.mjs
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
const { default: tailwindPlugin } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-doctor-queue-finish-"));
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter} from 'react-router-dom';
  import {DoctorQueuePage} from '/src/pages/doctor/DoctorQueuePage.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<React.StrictMode><MemoryRouter><main className="mx-auto max-w-7xl p-4 sm:p-6"><DoctorQueuePage/></main></MemoryRouter></React.StrictMode>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{
    name: "isolated-doctor-queue-finish", enforce: "pre",
    resolveId(id) { if (id === "/doctor-queue-fixture.jsx") return "/__doctor-queue-fixture.jsx"; },
    load(id) {
      if (id === "/__doctor-queue-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect,useRef} from 'react';
        export function useRealtimeRefresh(callback){const current=useRef(callback);current.current=callback;
          useEffect(()=>{const refresh=()=>current.current();window.addEventListener('fixture-refresh',refresh);return()=>window.removeEventListener('fixture-refresh',refresh);},[]);}
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/doctor/queue") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/doctor-queue-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindPlugin()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, temporaryDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Manila" });
  await page.clock.install({ time: new Date("2026-11-03T09:00:00+08:00") });
  const today = "2026-11-03";
  const visit = (id, diagnosis = "", appointmentDate = today) => ({
    id, bookingPath: "SCHEDULE", status: "IN_CONSULTATION", appointmentDate,
    startTime: "09:00", endTime: "09:30", reasonForVisit: "Follow-up", diagnosis,
    patient: { id: `patient-${id}`, name: `Patient ${id}`, contactNumber: "09171234567" },
    queue: { id: `queue-${id}`, lane: "SCHEDULE", status: "SERVING", queueNumber: 1, boardPosition: 1,
      session: { id: "session", status: "OPEN" }, priority: null },
  });
  let active = visit("unsaved");
  active.queue.priority = { id: "priority-unsaved", category: "SENIOR_CITIZEN", status: "APPROVED" };
  const waiting = visit("waiting");
  waiting.status = "IN_QUEUE";
  waiting.queue = { ...waiting.queue, status: "WAITING", queueNumber: 2, boardPosition: 2,
    priority: { id: "priority-waiting", category: "PERSON_WITH_DISABILITY", status: "PENDING" } };
  const past = visit("past", "Previously recorded diagnosis", "2026-11-02");
  past.status = "COMPLETED";
  past.queue.status = "COMPLETED";
  const writes = [];
  const unexpected = [];
  const errors = [];
  let refuseSave = true;
  let saveGate = null;
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname === "/api/doctor/appointments") {
      return route.fulfill({ json: { appointments: url.searchParams.get("date") === today ? [active, waiting] : [past] } });
    }
    if (request.method() === "PATCH" && url.pathname === `/api/doctor/appointments/${active.id}/diagnosis`) {
      const body = request.postDataJSON();
      writes.push({ method: request.method(), path: url.pathname, body });
      if (refuseSave) return route.fulfill({ status: 409, json: { message: "Unable to finish this visit. Please try again." } });
      if (saveGate) await saveGate;
      if (body.diagnosis !== undefined) active.diagnosis = body.diagnosis;
      if (body.finishConsultation) {
        active.status = "COMPLETED";
        active.queue.status = "COMPLETED";
        active.queue.boardPosition = null;
      }
      return route.fulfill({ json: { appointment: active } });
    }
    unexpected.push(`${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 500, json: { message: "Unexpected fixture request" } });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(`${origin}/doctor/queue`);
  const row = (id) => page.getByRole("article").filter({ has: page.getByRole("heading", { name: `Patient ${id}`, exact: true }) });
  const consultationActions = (visitRow) => visitRow.getByRole("button", {
    name: /^(Finish|Record diagnosis|Edit diagnosis|Save diagnosis and finish)$/,
  });
  const unsaved = row("unsaved");
  await expect(row("waiting")).toBeVisible();
  await expect(row("waiting").getByText("Next up", { exact: true })).toBeVisible();
  await expect(page.getByRole("article").getByText("WAITING", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("article").getByText(/^(?:Person with disability|Senior citizen|Pregnant) · (?:Pending|Priority|Not approved)$/iu)).toHaveCount(0);
  await expect(page.getByRole("article").getByText("09:00 - 09:30", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("article").getByText(/^Position \d+$/u)).toHaveCount(0);
  await expect(unsaved.getByText("Now serving", { exact: true })).toBeVisible();
  await unsaved.getByRole("button", { name: "Record diagnosis", exact: true }).click();
  const diagnosis = unsaved.getByRole("textbox", { name: "Diagnosis", exact: true });
  const finish = unsaved.getByRole("button", { name: "Save diagnosis and finish", exact: true });
  await expect(finish).toBeDisabled();
  await diagnosis.fill("Viral respiratory infection");
  await finish.click();
  await expect(unsaved.getByRole("alert")).toHaveText("Unable to finish this visit. Please try again.");
  await expect(diagnosis).toHaveValue("Viral respiratory infection");
  await expect(finish).toBeEnabled();
  await expect(unsaved.getByText("Now serving", { exact: true })).toBeVisible();
  assert.deepEqual(writes.at(-1), { method: "PATCH", path: "/api/doctor/appointments/unsaved/diagnosis", body: { diagnosis: "Viral respiratory infection", finishConsultation: true } });
  refuseSave = false;
  await finish.click();
  await expect(unsaved).toHaveCount(0);
  assert.equal(active.diagnosis, "Viral respiratory infection");
  await expect(row("waiting")).toBeVisible();
  await expect(row("waiting").getByText("Next up", { exact: true })).toBeVisible();

  active = visit("saved", "Saved earlier diagnosis");
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("fixture-refresh")));
  const saved = row("saved");
  await saved.getByRole("button", { name: "Edit diagnosis", exact: true }).click();
  await expect(saved.getByRole("textbox", { name: "Diagnosis", exact: true })).toHaveValue("Saved earlier diagnosis");
  let releaseSave;
  saveGate = new Promise((resolve) => { releaseSave = resolve; });
  const beforeSave = writes.length;
  await saved.getByRole("button", { name: "Save diagnosis and finish", exact: true }).click();
  await expect(saved.getByRole("button", { name: "Saving...", exact: true })).toBeDisabled();
  await expect(saved.getByRole("textbox", { name: "Diagnosis", exact: true })).toBeDisabled();
  await expect.poll(() => writes.length).toBe(beforeSave + 1);
  assert.deepEqual(writes.at(-1).body, { diagnosis: "Saved earlier diagnosis", finishConsultation: true });
  releaseSave();
  saveGate = null;
  await expect(saved).toHaveCount(0);
  assert.equal(active.diagnosis, "Saved earlier diagnosis");
  await page.screenshot({ path: path.join(temporaryDirectory, "doctor-queue-finished.png"), fullPage: true });

  active = visit("no-diagnosis", null);
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("fixture-refresh")));
  const noDiagnosis = row("no-diagnosis");
  const finishOnly = noDiagnosis.getByRole("button", { name: "Finish", exact: true });
  await expect(noDiagnosis.getByRole("button", { name: "Record diagnosis", exact: true })).toBeVisible();
  await expect(row("waiting").getByRole("button", { name: "Finish", exact: true })).toHaveCount(0);
  refuseSave = true;
  await finishOnly.click();
  await expect(noDiagnosis.getByRole("alert")).toHaveText("Unable to finish this visit. Please try again.");
  refuseSave = false;
  await finishOnly.click();
  await expect(noDiagnosis).toHaveCount(0);
  assert.deepEqual(writes.at(-1).body, { finishConsultation: true });
  assert.equal(active.diagnosis, null);
  await expect(row("waiting")).toBeVisible();
  await page.reload();
  await expect(noDiagnosis).toHaveCount(0);
  await expect(row("waiting")).toBeVisible();

  waiting.status = "COMPLETED";
  waiting.queue.status = "COMPLETED";
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("fixture-refresh")));
  await expect(page.getByRole("heading", { name: "No patients in this queue", exact: true })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(page.getByText("OPEN", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "No patients in this queue", exact: true })).toBeVisible();

  const beforeHistory = writes.length;
  await page.getByLabel("Queue date", { exact: true }).fill("2026-11-02");
  await expect(row("past")).toBeVisible();
  await expect(page.getByText("Past queue · View only", { exact: true })).toBeVisible();
  await expect(row("past").getByText("Diagnosis: Previously recorded diagnosis", { exact: true })).toBeVisible();
  await expect(consultationActions(row("past"))).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Diagnosis", exact: true })).toHaveCount(0);
  assert.equal(writes.length, beforeHistory);
  assert.ok(writes.every((write) => write.body.finishConsultation === true));
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  process.stdout.write(`Doctor queue finish checks passed: completed rows leave the active queue after refresh/reload, waiting patients remain, and past consultations stay viewable. Screenshot: ${temporaryDirectory}\n`);
} finally {
  await browser?.close();
  await server.close();
}
