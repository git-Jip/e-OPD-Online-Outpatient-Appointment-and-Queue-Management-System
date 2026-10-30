/* global window, document */
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import console from "node:console";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-secretary-priority-"));
const entry = `
  import React from 'react'; import {createRoot} from 'react-dom/client';
  import {SecretaryPriorityPage} from '/src/pages/doctor-secretary/SecretaryPriorityPage.jsx';
  import {api} from '/src/services/api.js'; import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<main className="mx-auto max-w-7xl p-4 sm:p-6"><SecretaryPriorityPage/></main>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error", cacheDir: path.join(temporary, "vite-cache"),
  plugins: [{ name: "secretary-priority-fixture", enforce: "pre",
    resolveId(id) { if (id === "/priority-fixture.jsx") return "/__secretary-priority.jsx"; },
    load(id) {
      if (id === "/__secretary-priority.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(){}";
    },
    configureServer(instance) { instance.middlewares.use(async (req, res, next) => {
      if (req.url !== "/secretary/priority") return next();
      res.setHeader("Content-Type", "text/html");
      res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/priority-fixture.jsx"></script></body></html>'));
    }); },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, temporary, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "axios"] },
});
const today = "2098-04-14";
const rolloverRequest = "2098-04-13T16:30:00Z";
const previousDayRequest = "2098-04-13T07:45:00Z";
const fixture = (id, name, overrides = {}) => ({
  id, category: "PERSON_WITH_DISABILITY", status: "PENDING", canReview: true,
  requestedAt: `${today}T01:00:00Z`, verifiedAt: null, verificationNote: null,
  patient: { id: `patient-${id}`, name, contactNumber: "09170000001" },
  appointment: { id: `appointment-${id}`, appointmentDate: today, startTime: "09:30", endTime: "10:00", bookingPath: "APPOINTMENT", status: "CONFIRMED" },
  queue: null, document: null, ...overrides,
});
let browser;
let holdDecision;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "UTC" });
  await page.clock.setFixedTime(new Date(`${today}T04:00:00Z`));
  let requests = [
    fixture("direct", "Alicia Santos", { requestedAt: rolloverRequest, document: { fileName: "fictional-pwd-id.png", mimeType: "image/png", fileSize: 68 } }),
    fixture("schedule", "Beatriz Reyes", { category: "SENIOR_CITIZEN", requestedAt: previousDayRequest,
      appointment: { id: "appointment-schedule", appointmentDate: today, startTime: "10:00", endTime: "12:00", bookingPath: "SCHEDULE", status: "IN_QUEUE" },
      queue: { id: "queue-schedule", queueNumber: 17, queueDate: today, status: "WAITING", doctor: { id: "doctor-one", name: "Dr. Fictional Cruz" } },
      patient: { id: "patient-schedule", name: "Beatriz Reyes", contactNumber: "09172223333" },
    }),
    fixture("ended", "Carmen Garcia", { canReview: false, requestedAt: `${today}T03:00:00Z`,
      appointment: { id: "appointment-ended", appointmentDate: today, startTime: "08:00", endTime: "08:30", bookingPath: "APPOINTMENT", status: "COMPLETED" },
    }),
    fixture("approved", "Diana Ramos", { status: "APPROVED", canReview: false, verifiedAt: `${today}T02:00:00Z`, verificationNote: "ID checked at the clinic." }),
    fixture("rejected", "Elena Torres", { category: "PREGNANT", status: "REJECTED", canReview: false, verifiedAt: `${today}T02:30:00Z`, verificationNote: "No supporting confirmation available." }),
    fixture("past-visit", "Farah Dizon", {
      appointment: { id: "appointment-past", appointmentDate: "2098-04-13", startTime: "08:00", endTime: "08:30", bookingPath: "APPOINTMENT", status: "COMPLETED" },
    }),
  ];
  const writes = [];
  const listQueries = [];
  const pageErrors = [];
  let failNextDecision = false;
  let failNextList = false;
  let documentReads = 0;
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    assert.ok(url.pathname.startsWith("/api/doctor/priority-requests"), "Review must use the existing assigned-doctor API.");
    if (request.method() === "GET" && url.pathname.endsWith("/document")) {
      documentReads++;
      assert.equal(url.pathname, "/api/doctor/priority-requests/direct/document");
      return route.fulfill({ contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6mQAAAAASUVORK5CYII=", "base64") });
    }
    if (request.method() === "GET") {
      listQueries.push(Object.fromEntries(url.searchParams));
      assert.ok(!url.searchParams.has("date") || url.searchParams.get("date") === today, "The page cannot request a historical worklist.");
      if (failNextList) {
        failNextList = false;
        return route.fulfill({ status: 503, json: { message: "Priority claims could not be loaded. Please try again." } });
      }
      return route.fulfill({ json: { requests: requests.filter(item => !url.searchParams.has("status") || item.status === url.searchParams.get("status")) } });
    }
    assert.equal(request.method(), "PATCH");
    assert.ok(url.pathname.endsWith("/verify"));
    const payload = request.postDataJSON();
    const id = url.pathname.split("/").at(-2);
    writes.push({ id, payload });
    if (holdDecision) await new Promise(resolve => { holdDecision.release = resolve; });
    if (failNextDecision) {
      failNextDecision = false;
      return route.fulfill({ status: 409, json: { message: "This decision could not be saved. Please try again." } });
    }
    const claim = requests.find(item => item.id === id);
    assert.equal(claim.status, "PENDING");
    assert.equal(claim.canReview, true);
    requests = requests.map(item => item.id === id ? { ...item, ...payload, canReview: false, verifiedAt: `${today}T04:00:00Z` } : item);
    return route.fulfill({ json: { request: requests.find(item => item.id === id) } });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const row = name => page.locator("tr, article").filter({ hasText: name });
  const pendingTab = () => page.getByRole("tab", { name: /^Pending\b/ });
  const reviewedTab = () => page.getByRole("tab", { name: /^Reviewed\b/ });
  const reviewDialog = () => page.getByRole("dialog", { name: "Review priority claim", exact: true });
  const expectRequestDate = async (name, value, label) => {
    const time = row(name).locator("time").filter({ hasText: label });
    await expect(time).toHaveText(label);
    await expect(time).toHaveAttribute("datetime", value);
  };
  await page.goto(`${origin}/secretary/priority`);
  await expect(page.getByRole("heading", { name: "Priority verification", exact: true })).toBeVisible();
  await expect(page.locator(".admin-hero-card").getByText("Today", { exact: true })).toHaveCount(0);
  await expect(pendingTab()).toHaveAttribute("aria-selected", "true");
  await pendingTab().focus();
  await page.keyboard.press("ArrowRight");
  await expect(reviewedTab()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(pendingTab()).toHaveAttribute("aria-selected", "true");
  await expect(row("Alicia Santos")).toBeVisible();
  await expect(row("Beatriz Reyes")).toBeVisible();
  await expect(row("Carmen Garcia")).toBeVisible();
  await expect(row("Farah Dizon")).toHaveCount(0);
  await expect(page.getByText("Request date", { exact: true }).first()).toBeVisible();
  await expectRequestDate("Alicia Santos", rolloverRequest, "Apr 14, 2098");
  await expectRequestDate("Beatriz Reyes", previousDayRequest, "Apr 13, 2098");
  await expectRequestDate("Carmen Garcia", `${today}T03:00:00Z`, "Apr 14, 2098");
  const pendingRowsText = await page.locator("main").innerText();
  assert.ok(pendingRowsText.indexOf("Carmen Garcia") < pendingRowsText.indexOf("Alicia Santos") && pendingRowsText.indexOf("Alicia Santos") < pendingRowsText.indexOf("Beatriz Reyes"), "Priority claims show newest requests first without moving older actionable claims above them.");
  await expect(row("Alicia Santos")).toContainText(/By appointment/i);
  await expect(row("Beatriz Reyes")).toContainText(/By schedule/i);
  await expect(row("Beatriz Reyes")).toContainText(/17/);
  assert.equal(await page.locator('input[type="date"]').count(), 0, "Today's worklist has no date picker.");
  assert.equal(await row("Alicia Santos").getByRole("button", { name: /^Approve/ }).count(), 0, "The row opens an intentional review before any decision.");
  await expect(row("Carmen Garcia").getByRole("button", { name: "Review", exact: true })).toHaveCount(0);
  await page.screenshot({ path: path.join(temporary, "desktop-pending.png"), fullPage: true });

  const search = page.getByRole("searchbox", { name: "Search patients", exact: true });
  await search.fill("09172223333");
  await expect(row("Beatriz Reyes")).toBeVisible();
  await expect(row("Alicia Santos")).toHaveCount(0);
  await search.fill("Alicia");
  await row("Alicia Santos").getByRole("button", { name: "Review", exact: true }).click();
  await expect(reviewDialog()).toContainText("Alicia Santos");
  await expect(reviewDialog()).toContainText(/appointment/i);
  await page.screenshot({ path: path.join(temporary, "desktop-review.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(temporary, "mobile-review.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await reviewDialog().getByRole("button", { name: "View submitted ID", exact: true }).click();
  const preview = page.getByRole("dialog", { name: "Submitted priority ID", exact: true });
  await expect(preview).toBeVisible();
  await expect(preview.getByRole("img", { name: "Submitted priority ID", exact: true })).toBeVisible();
  assert.equal(documentReads, 1);
  await preview.getByRole("button", { name: "Close", exact: true }).click();
  await expect(reviewDialog()).toBeVisible();
  await reviewDialog().getByLabel(/Verification note/).fill("Physical PWD ID checked.");
  failNextDecision = true;
  holdDecision = {};
  await reviewDialog().getByRole("button", { name: "Approve priority", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  await expect(reviewDialog().getByRole("button", { name: /^(Approve priority|Approving.*)$/ })).toBeDisabled();
  await expect(reviewDialog().getByRole("button", { name: "Reject claim", exact: true })).toBeDisabled();
  await expect(reviewDialog().getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
  await expect(reviewDialog().getByRole("button", { name: "Close", exact: true })).toBeDisabled();
  await expect(reviewDialog().getByLabel(/Verification note/)).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(reviewDialog()).toBeVisible();
  assert.equal(writes.length, 1, "A busy review cannot submit a second decision.");
  holdDecision.release();
  holdDecision = null;
  await expect(page.getByText("This decision could not be saved. Please try again.", { exact: true })).toBeVisible();
  await expect(reviewDialog()).toBeVisible();
  await expect(reviewDialog().getByLabel(/Verification note/)).toHaveValue("Physical PWD ID checked.");
  await reviewDialog().getByRole("button", { name: "Approve priority", exact: true }).click();
  await expect(reviewDialog()).toHaveCount(0);
  assert.deepEqual(writes.at(-1), { id: "direct", payload: { status: "APPROVED", verificationNote: "Physical PWD ID checked." } });
  await search.fill("");
  await expect(row("Alicia Santos")).toHaveCount(0);

  await row("Beatriz Reyes").getByRole("button", { name: "Review", exact: true }).click();
  await expect(reviewDialog().getByRole("button", { name: "View submitted ID", exact: true })).toHaveCount(0);
  await expect(reviewDialog()).toContainText(/physical ID or maternal record/i);
  await reviewDialog().getByLabel(/Verification note/).fill("Patient could not confirm eligibility.");
  await reviewDialog().getByRole("button", { name: "Reject claim", exact: true }).click();
  await expect(reviewDialog()).toHaveCount(0);
  assert.deepEqual(writes.at(-1), { id: "schedule", payload: { status: "REJECTED", verificationNote: "Patient could not confirm eligibility." } });

  await reviewedTab().click();
  await expect(reviewedTab()).toHaveAttribute("aria-selected", "true");
  await expect(row("Alicia Santos")).toBeVisible();
  await expect(row("Beatriz Reyes")).toBeVisible();
  await expectRequestDate("Alicia Santos", rolloverRequest, "Apr 14, 2098");
  await expectRequestDate("Beatriz Reyes", previousDayRequest, "Apr 13, 2098");
  await row("Alicia Santos").getByRole("button", { name: "View details", exact: true }).click();
  const details = page.getByRole("dialog").filter({ hasText: "Alicia Santos" });
  await expect(details).toContainText("Physical PWD ID checked.");
  await expect(details.getByRole("button", { name: "Approve priority", exact: true })).toHaveCount(0);
  await details.getByRole("button", { name: "Close", exact: true }).last().click();
  await search.fill("No such patient");
  await expect(row("Alicia Santos")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "No matching patients", exact: true })).toBeVisible();
  await search.fill("");
  await page.screenshot({ path: path.join(temporary, "desktop-reviewed.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "The page must fit a 390px viewport.");
  await expectRequestDate("Alicia Santos", rolloverRequest, "Apr 14, 2098");
  await expectRequestDate("Beatriz Reyes", previousDayRequest, "Apr 13, 2098");
  await page.screenshot({ path: path.join(temporary, "mobile-reviewed.png"), fullPage: true });
  await pendingTab().click();
  await expect(row("Carmen Garcia")).toBeVisible();
  await expect(row("Carmen Garcia").getByText("Request date", { exact: true })).toBeVisible();
  await expectRequestDate("Carmen Garcia", `${today}T03:00:00Z`, "Apr 14, 2098");
  await page.screenshot({ path: path.join(temporary, "mobile-pending.png"), fullPage: true });
  assert.deepEqual(pageErrors, []);
  assert.ok(listQueries.length >= 2);

  failNextList = true;
  await page.reload();
  await expect(page.getByText("Priority claims could not be loaded. Please try again.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(row("Carmen Garcia")).toBeVisible();
  await expect(page.getByText("Priority claims could not be loaded. Please try again.", { exact: true })).toHaveCount(0);
  assert.deepEqual(pageErrors, []);
  console.log(`PASS: today's appointment and schedule claims, Manila request dates, search, pending/reviewed tabs, private ID preview, deliberate decisions, busy-state protection, failed-save note retention, read-only details, mobile fit and load failure. Screenshots: ${temporary}`);
} finally {
  holdDecision?.release?.();
  await browser?.close();
  await server.close();
}
