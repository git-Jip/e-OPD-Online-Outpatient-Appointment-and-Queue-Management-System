import assert from "node:assert/strict";
import console from "node:console";
import fs from "node:fs/promises";
import os from "node:os";
import process from "node:process";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-feedback-browser-"));
const previews = process.argv.includes("--preview") ? path.join(os.tmpdir(), "eopd-feedback-preview") : null;
if (previews) await fs.mkdir(previews, { recursive: true });
const entry = `
  import React from 'react'; import {createRoot} from 'react-dom/client';
  import {MemoryRouter,Routes,Route} from 'react-router-dom';
  import {DashboardLayout} from '/src/layouts/DashboardLayout.jsx';
  import {AppointmentListPage} from '/src/pages/patient/AppointmentListPage.jsx';
  import {AdminFeedbackPage} from '/src/pages/administrator/AdminFeedbackPage.jsx';
  import {FeedbackPage} from '/src/pages/FeedbackPage.jsx';
  import {api} from '/src/services/api.js'; import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={[location.pathname]}><Routes>
    <Route element={<DashboardLayout/>}>
      <Route path="/patient/dashboard" element={<section><h1>Patient dashboard</h1><form><label>Visit view<select defaultValue="all"><option value="all">All visits</option></select></label></form></section>}/>
      <Route path="/patient/appointments" element={<AppointmentListPage/>}/><Route path="/admin/feedback" element={<AdminFeedbackPage/>}/>
    </Route>
    <Route path="/feedback" element={<FeedbackPage/>}/>
  </Routes></MemoryRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{
    name: "feedback-fixture", enforce: "pre",
    resolveId(id) { if (id === "/feedback-fixture.jsx") return "/__feedback-fixture.jsx"; },
    load(id) {
      if (id === "/__feedback-fixture.jsx") return entry;
      const normalized = id.replaceAll("\\", "/");
      if (normalized.endsWith("/contexts/AuthContext.jsx")) return `export const useAuth=()=>({user:location.pathname==='/feedback'?null:{id:location.pathname.startsWith('/admin')?'admin':'patient',role:location.pathname.startsWith('/admin')?'ADMIN':'PATIENT',displayName:'Fixture Patient'},logout:async()=>{}});`;
      if (normalized.endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect,useRef} from 'react';
        export function useRealtimeRefresh(callback){const ref=useRef(callback);ref.current=callback;
          useEffect(()=>{const refresh=()=>ref.current();window.addEventListener('feedback-refresh',refresh);
          return()=>window.removeEventListener('feedback-refresh',refresh);},[]);}`;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!["/patient/dashboard", "/patient/appointments", "/admin/feedback", "/feedback"].includes(req.url)) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/feedback-fixture.jsx"></script></body></html>'));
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  let visit = { id: "visit-one", appointmentDate: "2026-11-14", bookingPath: "APPOINTMENT" };
  let invitation = visit;
  let paymentVerified = false;
  let patientPaymentRequests = 0;
  let feedback = null;
  let failSave = true;
  let saves = 0;
  let dismissals = 0;
  const summary = rows => ({ count: rows.length, average: rows.length ? rows.reduce((sum, row) => sum + row.rating, 0) / rows.length : null,
    distribution: [5, 4, 3, 2, 1].map(rating => ({ rating, count: rows.filter(row => row.rating === rating).length })),
    states: { PENDING_REVIEW: rows.filter(row => row.status === "PENDING_REVIEW").length } });
  await page.route("**/api/**", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const data = req.postDataJSON();
    if (url.pathname === "/api/patient/feedback") {
      if (req.method() === "GET") return route.fulfill({ json: { submitted: Boolean(feedback), feedback,
        eligibleVisits: feedback || !paymentVerified ? [] : [visit], invitation: feedback || !paymentVerified ? null : invitation } });
      saves++;
      assert.equal("publicationConsent" in data, false);
      if (failSave) return route.fulfill({ status: 503, json: { message: "Feedback could not be saved. Please retry." } });
      feedback ??= { id: "feedback-one", ...data, status: "PENDING_REVIEW", revision: 0, createdAt: "2026-11-14T12:00:00Z",
        patient: { firstName: "Private", lastName: "Patient" }, appointment: visit };
      return route.fulfill({ json: { submitted: true, feedback } });
    }
    if (url.pathname === "/api/patient/feedback/dismiss") {
      dismissals++;
      invitation = null;
      return route.fulfill({ json: { dismissed: true } });
    }
    if (url.pathname === "/api/admin/feedback") return route.fulfill({ json: { feedback: feedback ? [feedback] : [], summary: summary(feedback ? [feedback] : []), total: feedback ? 1 : 0, page: 1, pageSize: 10 } });
    if (url.pathname === "/api/admin/feedback/feedback-one") {
      assert.equal(data.revision, feedback.revision);
      Object.assign(feedback, data, { revision: feedback.revision + 1, reviewedAt: "2026-11-14T12:05:00Z", reviewedBy: { email: "admin@example.test" } });
      return route.fulfill({ json: { updated: true } });
    }
    if (url.pathname === "/api/feedback") {
      const rows = feedback?.status === "PUBLISHED" ? [feedback] : [];
      return route.fulfill({ json: { reviews: rows.map(row => ({ id: row.id, rating: row.rating, comment: row.comment, submittedMonth: "November 2026" })),
        summary: summary(rows), total: rows.length, page: 1, pageSize: 5 } });
    }
    if (url.pathname === "/api/patient/appointments") return route.fulfill({ json: { appointments: [{ ...visit, status: "COMPLETED", reasonForVisit: "Checkup", diagnosis: null,
      startTime: "08:00", endTime: "08:15", doctor: { name: "Ana Reyes, MD", specialization: "Internal Medicine" } }] } });
    if (url.pathname === "/api/patient/profile") return route.fulfill({ json: { profile: { recordConnected: true, hasMatchingPreviousRecord: false } } });
    if (url.pathname === "/api/patient/record-claims") return route.fulfill({ json: { claims: [] } });
    if (url.pathname === "/api/patient/medical-requests") return route.fulfill({ json: { requests: [] } });
    if (url.pathname === "/api/patient/payments") patientPaymentRequests++;
    return route.fulfill({ json: { notifications: [], unreadCount: 0, documents: [], pendingRequests: [] } });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(`${origin}/patient/dashboard`);
  await expect(page.getByRole("heading", { name: "Patient dashboard", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Another open dialog must finish before the optional invitation can appear.
  await page.evaluate(() => { const blocker = globalThis.document.createElement("div"); blocker.id = "fixture-dialog"; blocker.setAttribute("role", "dialog"); globalThis.document.body.append(blocker); });
  // Hospital-recorded payment is verified on the server, then the patient receives
  // the normal shared data-change signal while remaining on the dashboard.
  paymentVerified = true;
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("feedback-refresh")));
  await page.waitForTimeout(1900);
  await expect(page.getByRole("heading", { name: "How was your experience booking your visit through e-OPD?" })).toHaveCount(0);
  await page.evaluate(() => globalThis.document.querySelector("#fixture-dialog").remove());
  let dialog = page.getByRole("dialog", { name: "How was your experience booking your visit through e-OPD?" });
  await expect(dialog).toBeVisible();
  assert.equal(new URL(page.url()).pathname, "/patient/dashboard");
  assert.equal(patientPaymentRequests, 0, "Feedback must open without loading the patient's Payments page.");
  console.log("PASS verified hospital payment opens feedback automatically on the patient dashboard.");
  await expect(dialog.getByRole("button", { name: "Submit feedback", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
  await expect(dialog.getByText("Submitted feedback is reviewed by the administrator and may be published without your name.", { exact: false })).toBeVisible();
  await dialog.getByRole("button", { name: "Later", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  assert.equal(dismissals, 1);
  await page.goto(`${origin}/patient/appointments`);
  await page.waitForTimeout(1800);
  await expect(page.getByRole("link", { name: "Read patient feedback", exact: true })).toHaveCount(0);
  if (previews) await page.screenshot({ path: path.join(previews, "patientAppointmentsBeforeSubmit.png") });
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "History", exact: true }).click();
  await page.getByRole("button", { name: "Leave feedback", exact: true }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Later", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  console.log("PASS feedback prompt deferral, persistent Later, and manual history entry.");
  visit = { ...visit, id: "visit-two", bookingPath: "SCHEDULE" };
  invitation = visit;
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("feedback-refresh")));
  await expect(dialog).toBeVisible();
  const ratingGroup = dialog.getByRole("radiogroup", { name: "Your rating (required)" });
  await dialog.getByRole("button", { name: "Close", exact: true }).press("Tab");
  await expect(ratingGroup.getByRole("radio", { name: "1 star — Very poor", exact: true })).toBeFocused();
  await page.keyboard.press("End");
  await expect(ratingGroup.getByRole("radio", { name: "5 stars — Excellent", exact: true })).toBeChecked();
  await page.keyboard.press("ArrowLeft");
  const good = dialog.getByRole("radio", { name: "4 stars — Good", exact: true });
  await expect(good).toBeFocused();
  await expect(good).toBeChecked();
  const poor = dialog.getByRole("radio", { name: "2 stars — Poor", exact: true });
  await poor.click();
  await expect(poor).toBeChecked();
  const comment = dialog.getByRole("textbox", { name: "Comment (optional)", exact: true });
  await expect(comment).toHaveJSProperty("required", false);
  await expect(comment).toHaveValue("");
  await expect(dialog.getByRole("button", { name: "Submit feedback", exact: true })).toBeEnabled();
  if (previews) await dialog.screenshot({ path: path.join(previews, "patientFeedbackDialog.png") });
  await page.setViewportSize({ width: 320, height: 780 });
  await expect(ratingGroup.getByRole("radio", { name: "5 stars — Excellent", exact: true })).toBeInViewport();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await comment.fill("Booking took too many steps.");
  await dialog.getByRole("button", { name: "Submit feedback", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Feedback could not be saved. Please retry.");
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("feedback-refresh")));
  await expect(dialog.getByRole("textbox")).toHaveValue("Booking took too many steps.");
  await expect(poor).toBeChecked();
  failSave = false;
  await dialog.getByRole("button", { name: "Submit feedback", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  assert.equal(saves, 2);
  assert.equal(feedback.rating, 2);
  console.log("PASS keyboard rating, failed save retry, and preserved feedback draft.");
  await page.reload();
  await expect(page.getByText("Feedback submitted — thank you.", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Read patient feedback", exact: true })).toHaveCount(0);
  if (previews) await page.screenshot({ path: path.join(previews, "patientAppointmentsAfterSubmit.png") });
  await expect(dialog).toHaveCount(0);
  await page.goto(`${origin}/admin/feedback`);
  await page.getByRole("button", { name: "Review", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Review patient feedback", exact: true });
  await expect(dialog.getByText("Booking took too many steps.", { exact: true })).toBeVisible();
  const internalNote = dialog.getByRole("textbox", { name: "Internal note (optional)", exact: true });
  await expect(internalNote).toHaveValue("");
  await expect(internalNote).not.toHaveAttribute("required", "");
  await dialog.getByRole("button", { name: "Save review", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  assert.equal(feedback.status, "REVIEWED_PRIVATE");
  assert.equal(feedback.moderationNote, "");
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await dialog.getByLabel("Review decision", { exact: true }).selectOption("PUBLISHED");
  await expect(dialog.getByRole("button", { name: "Save review", exact: true })).toBeDisabled();
  await dialog.getByRole("checkbox").check();
  if (previews) await page.screenshot({ path: path.join(previews, "adminFeedbackReview.png") });
  await dialog.getByRole("button", { name: "Save review", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.goto(`${origin}/feedback`);
  console.log("PASS administrator review and publication without patient checkbox or internal note.");
  await expect(page.getByText("Booking took too many steps.", { exact: true })).toBeVisible();
  await expect(page.getByText("1 published review", { exact: true })).toBeVisible();
  assert.equal(await page.getByText("Private Patient", { exact: true }).count(), 0);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
    if (previews && width === 320) await page.screenshot({ path: path.join(previews, "publicFeedbackMobile.png"), fullPage: true });
  }
  await page.goto(`${origin}/patient/appointments`);
  await expect(page.getByRole("button", { name: "Withdraw public display consent", exact: true })).toHaveCount(0);
  await page.goto(`${origin}/admin/feedback`);
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await dialog.getByLabel("Review decision", { exact: true }).selectOption("HIDDEN");
  await expect(dialog.getByRole("textbox", { name: "Internal note (optional)", exact: true })).toHaveValue("");
  await dialog.getByRole("button", { name: "Save review", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  assert.equal(feedback.status, "HIDDEN");
  await page.goto(`${origin}/feedback`);
  await expect(page.getByText("No patient feedback has been published yet.", { exact: true })).toBeVisible();
  assert.deepEqual(errors, []);
  console.log("Patient feedback browser checks passed: deferred dialog, Later/reload, next consultation, keyboard stars, optional comment, failed retry, preserved draft, one-time submission, no patient consent control, optional internal notes, admin publication/hiding, public privacy and mobile layout.");
} finally {
  await browser?.close();
  await server.close();
  assert(path.resolve(temporaryDirectory).startsWith(path.resolve(os.tmpdir()) + path.sep));
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
