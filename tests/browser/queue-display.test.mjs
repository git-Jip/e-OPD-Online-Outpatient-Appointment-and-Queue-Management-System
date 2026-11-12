// Run from the repository root: node tests/browser/queue-display.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import process from "node:process";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-queue-display-"));
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {BrowserRouter,Routes,Route} from 'react-router-dom';
  import {SecretaryQueuePage} from '/src/pages/doctor-secretary/SecretaryQueuePage.jsx';
  import {QueueDisplayPage} from '/src/pages/doctor-secretary/QueueDisplayPage.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<React.StrictMode><BrowserRouter><Routes>
    <Route path="/secretary/queue" element={<main className="mx-auto max-w-7xl p-6"><SecretaryQueuePage/></main>}/>
    <Route path="/secretary/queue-display" element={<QueueDisplayPage/>}/>
    <Route path="*" element={<p>Unexpected navigation</p>}/>
  </Routes></BrowserRouter></React.StrictMode>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{
    name: "isolated-queue-display", enforce: "pre",
    resolveId(id) { if (id === "/queue-display-fixture.jsx") return "/__queue-display-fixture.jsx"; },
    load(id) {
      if (id === "/__queue-display-fixture.jsx") return entry;
      const normalized = id.replaceAll("\\", "/").split("?")[0];
      if (normalized.endsWith("/contexts/AuthContext.jsx")) return `
        import {useEffect,useState} from 'react';
        export function useAuth(){
          const [state,setState]=useState({user:{id:'secretary',role:'DOCTOR_SECRETARY',mfa:{accessBlocked:false}},loading:false});
          useEffect(()=>{const update=(event)=>setState(event.detail);window.addEventListener('fixture-auth',update);return()=>window.removeEventListener('fixture-auth',update);},[]);
          return state;
        }
      `;
      if (normalized.endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect,useRef} from 'react';
        export function useRealtimeRefresh(callback){
          const current=useRef(callback);current.current=callback;
          useEffect(()=>{const refresh=()=>current.current();window.addEventListener('fixture-refresh',refresh);return()=>window.removeEventListener('fixture-refresh',refresh);},[]);
        }
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!["/secretary/queue", "/secretary/queue-display"].includes(req.url)) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/queue-display-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, temporaryDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, timezoneId: "Asia/Manila" });
  const errors = [];
  const unexpected = [];
  const displayRequests = [];
  context.on("page", (page) => page.on("pageerror", (error) => errors.push(error.message)));
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  let display = {
    queueDate: today, specialization: "Pediatrics", roomNumber: "104", status: "OPEN",
    current: { queueNumber: 10, status: "CALLED" },
    consultationInProgress: false, nextQueueNumbers: [8, 2, 5],
  };
  let failDisplay = false;
  let responseGate = null;
  await context.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname === "/api/doctor/appointments") return route.fulfill({ json: { appointments: [] } });
    if (request.method() === "GET" && url.pathname === "/api/doctor/queue-display") {
      displayRequests.push({ method: request.method(), query: url.search });
      if (responseGate) await responseGate;
      if (failDisplay) return route.fulfill({ status: 503, json: { message: "Fixture unavailable" } });
      return route.fulfill({ json: { display } }).catch(() => {});
    }
    unexpected.push(`${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 500, json: { message: "Unexpected fixture request" } });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const secretary = await context.newPage();
  await secretary.goto(`${origin}/secretary/queue`);
  const link = secretary.getByRole("link", { name: "Open queue display (opens in a new tab)", exact: true });
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  const popup = secretary.waitForEvent("popup");
  await link.click();
  const monitor = await popup;
  await monitor.waitForURL(`${origin}/secretary/queue-display`);
  const queueHeading = monitor.getByRole("heading", { level: 1 });
  const current = monitor.getByRole("region", { name: "Current queue number", exact: true });
  const next = monitor.getByRole("list", { name: "Next queue numbers", exact: true });
  const currentNumber = current.locator(".queue-display-number");
  const refresh = () => monitor.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("fixture-refresh")));
  await expect(current.getByRole("heading", { name: "Now calling", exact: true })).toBeVisible();
  await expect(currentNumber).toHaveText("10");
  assert.deepEqual(await next.getByRole("listitem").allTextContents(), ["8", "2", "5"], "Display preserves the server's priority rotation.");
  await expect(monitor.getByText("104", { exact: true })).toBeVisible();
  await expect(queueHeading).toHaveText("Pediatrics QUEUE");
  await expect(monitor).toHaveTitle("Pediatrics QUEUE · e-OPD");
  assert.equal(new URL(secretary.url()).pathname, "/secretary/queue");
  await secretary.getByLabel("Queue date", { exact: true }).fill("2026-10-20");
  await expect(secretary.getByText("Past queue · View only", { exact: true })).toBeVisible();
  await expect(currentNumber).toHaveText("10");
  assert.equal(await monitor.evaluate(() => globalThis.opener === null), true, "Monitor cannot navigate its opener.");
  await expect(monitor.getByRole("link")).toHaveCount(0);
  for (const text of ["Patient", "Priority", "Diagnosis", "contact", "Call patient", "Serve now", "Complete"]) {
    assert.equal((await monitor.locator("body").innerText()).includes(text), false, `No patient/workspace content: ${text}`);
  }
  assert.ok((await monitor.getByRole("button").allTextContents()).every((text) => !text.trim()), "Monitor only has the full-screen icon control.");
  await monitor.screenshot({ path: path.join(temporaryDirectory, "queue-display-desktop.png"), fullPage: true });
  assert.equal(await monitor.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth && globalThis.document.documentElement.scrollHeight <= globalThis.innerHeight), true, "16:9 display fits without scrolling.");

  const updatedSpecialization = "Otorhinolaryngology and Head and Neck Surgery";
  display = { ...display, specialization: updatedSpecialization, current: { queueNumber: 10, status: "SERVING" } };
  await refresh();
  await expect(current.getByRole("heading", { name: "Now serving", exact: true })).toBeVisible();
  await expect(queueHeading).toHaveText(`${updatedSpecialization} QUEUE`);
  await expect(monitor).toHaveTitle(`${updatedSpecialization} QUEUE · e-OPD`);
  display = { ...display, current: null, consultationInProgress: true };
  await refresh();
  await expect(currentNumber).toHaveText("—");
  await expect(current.getByText("Consultation in progress", { exact: true })).toBeVisible();
  for (const [status, heading] of [["PAUSED", "Queue paused"], ["CLOSED", "Clinic closed"]]) {
    // Defensive rendering hides numbers even if the response contains an old call.
    display = { ...display, status, current: { queueNumber: 10, status: "CALLED" } };
    await refresh();
    await expect(current.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await expect(currentNumber).toHaveText("—");
    assert.deepEqual(await next.getByRole("listitem").allTextContents(), ["—", "—", "—"]);
  }
  display = { ...display, status: "OPEN", current: { queueNumber: 12, status: "CALLED" }, consultationInProgress: false };
  await refresh();
  await expect(currentNumber).toHaveText("12");
  failDisplay = true;
  await refresh();
  await expect(current.getByRole("heading", { name: "Connecting to the clinic", exact: true })).toBeVisible();
  await expect(queueHeading).toHaveText("Clinic queue");
  await expect(monitor).toHaveTitle("Clinic queue · e-OPD");
  await expect(currentNumber).toHaveText("—");
  assert.deepEqual(await next.getByRole("listitem").allTextContents(), ["—", "—", "—"]);
  failDisplay = false;
  await refresh();
  await expect(currentNumber).toHaveText("12");
  await monitor.setViewportSize({ width: 1366, height: 768 });
  assert.equal(await monitor.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth && globalThis.document.documentElement.scrollHeight <= globalThis.innerHeight), true, "Common monitor fits without scrolling.");
  await monitor.screenshot({ path: path.join(temporaryDirectory, "queue-display-laptop.png"), fullPage: true });
  await monitor.setViewportSize({ width: 390, height: 844 });
  await expect(currentNumber).toHaveText("12");
  await expect(queueHeading).toHaveText(`${updatedSpecialization} QUEUE`);
  assert.equal(await monitor.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true, "Mobile layout has no horizontal overflow.");
  await monitor.screenshot({ path: path.join(temporaryDirectory, "queue-display-mobile.png"), fullPage: true });

  await monitor.setViewportSize({ width: 1920, height: 1080 });
  await monitor.getByRole("button", { name: "Enter full screen", exact: true }).click();
  await expect(monitor.getByRole("button", { name: "Exit full screen", exact: true })).toBeVisible();
  assert.equal(await monitor.evaluate(() => Boolean(globalThis.document.fullscreenElement)), true);
  await monitor.getByRole("button", { name: "Exit full screen", exact: true }).click();
  await expect(monitor.getByRole("button", { name: "Enter full screen", exact: true })).toBeVisible();
  await context.setOffline(true);
  await expect(currentNumber).toHaveText("—");
  assert.deepEqual(await next.getByRole("listitem").allTextContents(), ["—", "—", "—"]);
  await context.setOffline(false);
  await expect(currentNumber).toHaveText("12");

  // A silent server cannot leave an old call on the monitor indefinitely.
  await monitor.clock.install({ time: new Date(`${today}T09:00:00+08:00`) });
  await monitor.clock.pauseAt(new Date(`${today}T09:00:01+08:00`));
  await refresh();
  await expect(currentNumber).toHaveText("12");
  let releaseResponse;
  responseGate = new Promise((resolve) => { releaseResponse = resolve; });
  const beforeHold = displayRequests.length;
  await refresh();
  await expect.poll(() => displayRequests.length).toBeGreaterThan(beforeHold);
  await monitor.clock.fastForward(16001);
  await expect(currentNumber).toHaveText("—");
  assert.deepEqual(await next.getByRole("listitem").allTextContents(), ["—", "—", "—"]);
  responseGate = null;
  releaseResponse();
  await refresh();
  await expect(currentNumber).toHaveText("12");

  // The display follows the hospital day, never yesterday's queue.
  await monitor.clock.setSystemTime(new Date(`${today}T23:59:59+08:00`));
  await refresh();
  await expect(currentNumber).toHaveText("12");
  await monitor.clock.fastForward(2001);
  await expect(currentNumber).toHaveText("—");
  const tomorrow = await monitor.evaluate(() => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()));
  assert.notEqual(tomorrow, today);
  display = { ...display, queueDate: tomorrow, current: { queueNumber: 1, status: "CALLED" }, nextQueueNumbers: [2, 3, 4] };
  await refresh();
  await expect(currentNumber).toHaveText("1");

  for (const user of [{ id: "patient", role: "PATIENT" }, { id: "secretary", role: "DOCTOR_SECRETARY", mfa: { accessBlocked: true } }]) {
    await monitor.evaluate((nextUser) => globalThis.dispatchEvent(new globalThis.CustomEvent("fixture-auth", { detail: { user: nextUser, loading: false } })), user);
    await expect(monitor.getByRole("heading", { name: "Display unavailable", exact: true })).toBeVisible();
    await expect(currentNumber).toHaveText("—");
    const readsWithoutAccess = displayRequests.length;
    await refresh();
    await monitor.waitForTimeout(100);
    assert.equal(displayRequests.length, readsWithoutAccess, "Wrong role or blocked MFA stops fetching.");
  }

  await monitor.evaluate(() => globalThis.dispatchEvent(new globalThis.CustomEvent("fixture-auth", { detail: { user: null, loading: false } })));
  await expect(monitor.getByRole("heading", { name: "Display unavailable", exact: true })).toBeVisible();
  await expect(currentNumber).toHaveText("—");
  assert.equal(new URL(monitor.url()).pathname, "/secretary/queue-display");
  await expect(monitor.getByRole("textbox")).toHaveCount(0);
  await expect(monitor.getByRole("link")).toHaveCount(0);
  const readsAfterLogout = displayRequests.length;
  await refresh();
  await monitor.waitForTimeout(150);
  assert.equal(displayRequests.length, readsAfterLogout, "Signed-out monitor stops fetching.");
  assert.ok(displayRequests.length >= 7);
  assert.ok(displayRequests.every((request) => request.method === "GET" && request.query === ""), "Display is read-only and cannot select an arbitrary doctor/date.");
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  process.stdout.write(`Queue display browser checks passed. Screenshots: ${temporaryDirectory}\n`);
} finally {
  await browser?.close();
  await server.close();
}
