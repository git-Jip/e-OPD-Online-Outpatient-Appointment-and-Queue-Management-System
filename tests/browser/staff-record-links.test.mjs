/* global window */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

// This fixture deliberately has no application server or database connection.
// Every API response and every account-connection write below is browser-local.
const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-staff-record-links-"));
const entry = `
  import React from 'react';import {createRoot} from 'react-dom/client';import {MemoryRouter} from 'react-router-dom';
  import {StaffPatientsPage} from '/src/pages/opd-staff/StaffPatientsPage.jsx';import {api} from '/src/services/api.js';import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<MemoryRouter><main className="mx-auto max-w-7xl p-4 sm:p-6"><StaffPatientsPage/></main></MemoryRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{ name: "staff-record-links-fixture", enforce: "pre",
    resolveId(id) { if (id === "/record-links-fixture.jsx") return "/__record-links-fixture.jsx"; },
    load(id) {
      if (id === "/__record-links-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return "import {useEffect,useRef} from 'react';export function useRealtimeRefresh(callback){const ref=useRef(callback);ref.current=callback;useEffect(()=>{const refresh=()=>ref.current();window.addEventListener('fixture:realtime',refresh);return()=>window.removeEventListener('fixture:realtime',refresh);},[]);}";
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/staff/patients") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/record-links-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()], resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, temporaryDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

function makeClaim(index, status = "PENDING") {
  const suffix = String(index).padStart(2, "0");
  return {
    id: `claim-${status.toLowerCase()}-${suffix}`, status,
    submittedAt: new Date(Date.UTC(2026, 9, 30, 12 - index)).toISOString(),
    reviewedAt: status === "PENDING" ? null : `2026-11-01T0${index}:00:00.000Z`,
    resolvedAt: status === "PENDING" ? null : `2026-11-01T0${index}:00:00.000Z`,
    reviewedBy: status === "PENDING" ? null : { userId: "fixture-reviewer", name: "Mira Staff Example" },
    reviewNote: status === "REJECTED" ? "Presented identity did not match the hospital record." : null,
    claimant: {
      userId: `fixture-account-${status.toLowerCase()}-${suffix}`,
      email: `patient-${status.toLowerCase()}-${suffix}@example.test`, accountCreatedAt: "2026-10-01T01:00:00.000Z",
      submitted: { fullName: `Patient ${suffix} Example`, contactNumber: `091712300${suffix}`, dateOfBirth: "2000-01-02" },
    },
    record: {
      patientId: `fixture-patient-${status.toLowerCase()}-${suffix}`, name: `Patient ${suffix} Example`,
      contactNumber: `091712300${suffix}`, dateOfBirth: "2000-01-02", gender: "FEMALE",
      addressLine: "123 Fixture Street", registeredAt: "2026-09-01T02:00:00.000Z",
      lastVisitDate: "2026-10-20", visitCount: 2, isClaimable: status === "PENDING",
    },
  };
}

function accountItem(claim) {
  return {
    id: claim.id, type: "ACCOUNT_CONNECTION", requestedAt: claim.submittedAt,
    patientName: claim.claimant.submitted.fullName, accountEmail: claim.claimant.email,
    status: claim.status, reviewedAt: claim.reviewedAt ?? claim.resolvedAt,
    reviewedBy: claim.reviewedBy, reviewNote: claim.reviewNote, claim, duplicate: null,
  };
}

function duplicateItem(index, status = "PENDING") {
  const suffix = String(index).padStart(2, "0");
  const existingPatient = { id: `duplicate-existing-${suffix}`, name: `Duplicate ${suffix} Example`, dateOfBirth: "1985-04-03", contactNumber: "09171234567", accountEmail: `duplicate-${suffix}@example.test`, hasOnlineAccount: true };
  const otherPatient = { id: `duplicate-other-${suffix}`, name: `Other ${suffix} Example`, dateOfBirth: "1985-04-04", contactNumber: "09171234568", accountEmail: null, hasOnlineAccount: false };
  return {
    id: `duplicate-${status.toLowerCase()}-${suffix}`, type: "POSSIBLE_DUPLICATE",
    requestedAt: new Date(Date.UTC(2026, 9, 30, 11 - index, 30)).toISOString(),
    patientName: existingPatient.name, accountEmail: existingPatient.accountEmail, status,
    reviewedAt: status === "PENDING" ? null : "2026-11-01T04:30:00.000Z",
    reviewedBy: status === "PENDING" ? null : { userId: "fixture-reviewer", name: "Mira Staff Example" },
    reviewNote: status === "PENDING" ? null : "Identification and registration details compared at the OPD counter.",
    claim: null, duplicate: { source: "WALK_IN", existingPatient, otherPatient },
  };
}

let browser;
try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Manila" });
  await page.clock.install({ time: new Date() });
  const errors = [], unexpected = [], blockedExternal = [], queries = [], writes = [];
  const pendingClaims = Array.from({ length: 12 }, (_, index) => makeClaim(index));
  const historyClaims = [makeClaim(2, "APPROVED"), makeClaim(3, "REJECTED"), { ...makeClaim(4, "DISMISSED"), reviewedAt: null, reviewedBy: null }];
  const pendingDuplicates = Array.from({ length: 3 }, (_, index) => duplicateItem(index));
  pendingDuplicates[2].duplicate.otherPatient = null;
  const newestFirst = (left, right) => right.requestedAt.localeCompare(left.requestedAt);
  const pendingItems = [...pendingClaims.map(accountItem), ...pendingDuplicates].sort(newestFirst);
  const historyItems = [...historyClaims.map(accountItem), duplicateItem(4, "DIFFERENT_PATIENTS"), duplicateItem(5, "DUPLICATE_NEEDS_CORRECTION")].sort(newestFirst);
  const duplicateWrites = [], reviewedDuplicates = new Map();
  let permissionDenied = false, pairingStatus = "ISSUED", connected = false, pairingAttempts = 0;
  let cancellationFailuresRemaining = 0, pairingReads = 0, withdrawnClaimId = null;
  let duplicateSaveFailuresRemaining = 0, duplicatePermissionDenied = false;
  let delayedDuplicateReview = null;
  const selectedClaim = pendingClaims[0];
  let previewNewSubmission = true, previewSubmitted = false;
  let pairingId = "fixture-pairing-0";
  const pairing = () => ({ id: pairingId, targetPatientId: selectedClaim.record.patientId, legacyClaimId: selectedClaim.id, status: pairingStatus, expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString() });
  const pairingPreview = () => ({
    pairing: pairing(),
    target: { ...selectedClaim.record, id: selectedClaim.record.patientId, firstName: "Patient", lastName: "00 Example" },
    receivingAccount: pairingStatus === "ISSUED" ? null : { userId: selectedClaim.claimant.userId, email: selectedClaim.claimant.email },
    legacyEvidence: { submittedFullName: selectedClaim.claimant.submitted.fullName, submittedDateOfBirth: "2000-01-02", submittedContactNumber: selectedClaim.record.contactNumber },
  });
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.origin === "https://fonts.googleapis.com" && url.pathname === "/css2") return route.fulfill({ contentType: "text/css", body: "" });
    blockedExternal.push(route.request().url());
    return route.abort("blockedbyclient");
  });
  await page.route("**/api/**", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) { blockedExternal.push(url.href); return route.abort("blockedbyclient"); }
    if (url.pathname === "/api/staff/patients" && request.method() === "GET") return route.fulfill({ json: { patients: [], pageInfo: { hasMore: false, nextCursor: null } } });
    if (url.pathname === "/api/staff/doctors" && request.method() === "GET") return route.fulfill({ json: { doctors: [] } });
    if (url.pathname === "/api/staff/record-links" && request.method() === "GET") {
      const query = Object.fromEntries(url.searchParams); queries.push(query);
      if (permissionDenied) return route.fulfill({ status: 403, json: { message: "Your staff permissions do not include account connection requests." } });
      assert.equal(query.pageSize, "10", "The Record Links list must use ten-row pages.");
      assert.ok(["PENDING", "HISTORY"].includes(query.status), "The list must explicitly request Pending or History.");
      let items = query.status === "PENDING"
        ? pendingItems.filter(item => (!connected || item.id !== selectedClaim.id) && !reviewedDuplicates.has(item.id))
        : [...historyItems, ...reviewedDuplicates.values()].sort(newestFirst);
      if (previewNewSubmission && query.status === "PENDING") items = previewSubmitted ? [accountItem(selectedClaim)] : [];
      if (query.search) items = items.filter(item => `${item.patientName} ${item.accountEmail ?? ""}`.toLowerCase().includes(query.search.toLowerCase()));
      const offset = query.cursor ? Number(query.cursor.replace("fixture-offset-", "")) : 0;
      return route.fulfill({ json: { items: items.slice(offset, offset + 10), hasMore: items.length > offset + 10, nextCursor: items.length > offset + 10 ? `fixture-offset-${offset + 10}` : null } });
    }
    if (/^\/api\/staff\/duplicate-flags\/duplicate-pending-\d{2}\/review$/u.test(url.pathname) && request.method() === "POST") {
      const input = request.postDataJSON(), duplicateId = url.pathname.split("/")[4];
      duplicateWrites.push({ path: url.pathname, input });
      if (duplicatePermissionDenied) return route.fulfill({ status: 403, json: { message: "Your staff permissions no longer include duplicate review." } });
      if (duplicateSaveFailuresRemaining > 0) {
        duplicateSaveFailuresRemaining -= 1;
        return route.fulfill({ status: 503, json: { message: "The duplicate review could not be saved. Try again." } });
      }
      if (delayedDuplicateReview) {
        const deferred = delayedDuplicateReview;
        delayedDuplicateReview = null;
        deferred.started();
        await deferred.response;
        return route.fulfill({ status: 503, json: { message: "The pending review could not be completed." } });
      }
      const item = { ...pendingDuplicates.find(duplicate => duplicate.id === duplicateId), status: input.decision, reviewedAt: "2026-11-02T05:00:00.000Z", reviewedBy: { userId: "fixture-reviewer", name: "Mira Staff Example" }, reviewNote: input.note };
      reviewedDuplicates.set(item.id, item);
      return route.fulfill({ json: { item } });
    }
    if (/^\/api\/staff\/patients\/fixture-patient-pending-\d{2}\/pending-record-claims$/u.test(url.pathname) && request.method() === "GET") {
      const patientId = url.pathname.split("/")[4];
      const claim = pendingClaims.find(item => item.record.patientId === patientId);
      const competingClaim = pendingClaims.find(item => item.id !== claim.id);
      const claims = connected && claim.id === selectedClaim.id ? [] : [claim, { ...competingClaim, record: claim.record }];
      return route.fulfill({ json: { claims: claims.filter(item => item.id !== withdrawnClaimId) } });
    }
    if (url.pathname === `/api/staff/patients/${selectedClaim.record.patientId}/account-pairings` && request.method() === "POST") {
      writes.push({ path: url.pathname, input: request.postDataJSON() });
      pairingId = `fixture-pairing-${++pairingAttempts}`; pairingStatus = "ISSUED";
      return route.fulfill({ json: { pairing: pairing(), code: "123456" } });
    }
    if (url.pathname === `/api/staff/account-pairings/${pairingId}` && request.method() === "GET") { pairingReads += 1; return route.fulfill({ json: pairingPreview() }); }
    if (url.pathname === `/api/staff/account-pairings/${pairingId}` && request.method() === "DELETE") {
      writes.push({ path: url.pathname, method: request.method() });
      if (cancellationFailuresRemaining > 0) {
        cancellationFailuresRemaining -= 1;
        return route.fulfill({ status: 503, json: { message: "The code could not be cancelled. Keep this request open and try again." } });
      }
      pairingStatus = "CANCELLED";
      return route.fulfill({ json: { pairing: pairing() } });
    }
    if (url.pathname === `/api/staff/account-pairings/${pairingId}/complete` && request.method() === "POST") {
      writes.push({ path: url.pathname, input: request.postDataJSON() }); connected = true; pairingStatus = "CONSUMED";
      return route.fulfill({ json: { connection: { patientId: selectedClaim.record.patientId, userId: selectedClaim.claimant.userId } } });
    }
    unexpected.push(`${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 500, json: { message: "Unexpected isolated fixture request" } });
  });

  await page.goto(`${origin}/staff/patients`);
  const directoryTab = page.getByRole("button", { name: "Patient directory", exact: true });
  const linksTab = page.getByRole("button", { name: "Record Links", exact: true });
  const duplicatesTab = page.getByRole("button", { name: "Possible duplicates", exact: true });
  await expect(directoryTab).toHaveAttribute("aria-pressed", "true");
  await expect(linksTab).toBeVisible(); await expect(duplicatesTab).toHaveCount(0);
  await linksTab.click();
  await expect(page.getByRole("heading", {name: "No records awaiting review", exact: true})).toBeVisible();
  previewSubmitted = true;
  await page.evaluate(() => window.dispatchEvent(new window.Event("fixture:realtime")));
  await expect(page.getByRole("table").getByRole("button", {name: selectedClaim.record.name, exact: true})).toBeVisible();
  await expect(page.getByRole("table")).toContainText(selectedClaim.claimant.email);
  await expect(page.getByRole("button", {name: "Pending", exact: true})).toHaveAttribute("aria-pressed", "true");
  previewSubmitted = false;
  await page.clock.fastForward(15001);
  await expect(page.getByRole("heading", {name: "No records awaiting review", exact: true})).toBeVisible();
  previewSubmitted = true;
  await page.clock.fastForward(15001);
  await expect(page.getByRole("table").getByRole("button", {name: selectedClaim.record.name, exact: true})).toBeVisible();
  previewNewSubmission = false;
  await page.evaluate(() => window.dispatchEvent(new window.Event("fixture:realtime")));
  const search = page.getByRole("searchbox", { name: "Search record links", exact: true });
  const pendingTab = page.getByRole("button", { name: "Pending", exact: true });
  const historyTab = page.getByRole("button", { name: "History", exact: true });
  const next = page.getByRole("button", { name: /^Next page of /u });
  const previous = page.getByRole("button", { name: /^Previous page of /u });
  const table = page.getByRole("table");
  const assertSingleNameAction = async () => {
    for (const row of await table.getByRole("row").all()) {
      if (!(await row.getByRole("cell").count())) continue;
      await expect(row.getByRole("button")).toHaveCount(1);
      await expect(row.getByRole("button")).toHaveText(/^(?:Patient|Duplicate) \d{2} Example$/u);
      const patientName = await row.getByRole("button").textContent();
      const item = [...pendingItems, ...historyItems].find(item => item.patientName === patientName);
      await expect(row.getByRole("cell").first()).toContainText(item.type === "ACCOUNT_CONNECTION" ? "Account connection" : "Possible duplicate");
      await expect(row.getByRole("link")).toHaveCount(0);
    }
  };
  await expect(pendingTab).toHaveAttribute("aria-pressed", "true");
  await expect(table.getByRole("row")).toHaveCount(11);
  assert.deepEqual(await table.getByRole("columnheader").allTextContents(), ["Patient", "Account email", "Date received", "Review status"]);
  assert.ok(await table.locator("th,td").evaluateAll(cells => cells.every(cell => cell.scrollWidth <= cell.clientWidth)), "Every desktop table cell must show its content without clipping.");
  assert.deepEqual(await table.getByRole("button").allTextContents(), pendingItems.slice(0, 10).map(item => item.patientName), "Account connections and duplicates must share newest-first ordering.");
  await assertSingleNameAction();
  await expect(previous).toBeDisabled(); await expect(next).toBeEnabled();
  await next.click();
  await expect(table.getByRole("button")).toHaveCount(pendingItems.length - 10);
  assert.deepEqual(await table.getByRole("button").allTextContents(), pendingItems.slice(10).map(item => item.patientName));
  assert.equal(queries.at(-1).cursor, "fixture-offset-10");
  await expect(next).toBeDisabled(); await expect(previous).toBeEnabled();
  await search.fill("patient-pending-03@example.test");
  await expect(table.getByRole("button")).toHaveCount(1);
  await expect(table.getByRole("button", { name: pendingClaims[3].record.name, exact: true })).toBeVisible();
  assert.equal(queries.at(-1).search, "patient-pending-03@example.test");
  assert.equal(queries.at(-1).cursor, undefined, "Changing search must reset the cursor to page one.");
  await expect(previous).toBeDisabled();
  await search.fill("");
  await expect(table.getByRole("button")).toHaveCount(10);
  await search.fill(pendingDuplicates[0].accountEmail);
  await expect(table.getByRole("button")).toHaveCount(1);
  await expect(table.getByRole("button", { name: pendingDuplicates[0].patientName, exact: true })).toBeVisible();
  assert.equal(queries.at(-1).search, pendingDuplicates[0].accountEmail, "The same search must include possible-duplicate items.");
  await search.fill("");
  await expect(table.getByRole("button")).toHaveCount(10);
  await historyTab.click();
  await expect(historyTab).toHaveAttribute("aria-pressed", "true");
  await expect(table.getByRole("button")).toHaveCount(historyItems.length);
  assert.equal(queries.at(-1).status, "HISTORY");
  assert.equal(queries.at(-1).cursor, undefined, "Changing status must reset pagination.");
  await assertSingleNameAction();
  assert.deepEqual(await table.getByRole("button").allTextContents(), historyItems.map(item => item.patientName), "Both record-link types must share newest-first history ordering.");
  let dialog = page.getByRole("dialog", { name: "Record connection request", exact: true });
  for (const claim of historyClaims) {
    await table.getByRole("button", { name: claim.record.name, exact: true }).click();
    await expect(dialog).toBeVisible();
    const decision = dialog.getByRole("region", { name: "Connection decision", exact: true });
    await expect(decision).toContainText(claim.reviewedBy?.name ?? "Patient");
    const reviewedAt = await page.evaluate(value => new Date(value).toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }), claim.reviewedAt ?? claim.resolvedAt);
    await expect(decision).toContainText(reviewedAt);
    if (claim.reviewNote) await expect(decision).toContainText(claim.reviewNote);
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: /Issue|Connect|Refuse|Escalate/iu })).toHaveCount(0);
    await dialog.press("Escape"); await expect(dialog).toHaveCount(0);
  }
  const duplicateDialog = page.getByRole("dialog", { name: "Possible duplicate record", exact: true });
  for (const item of historyItems.filter(item => item.type === "POSSIBLE_DUPLICATE")) {
    await table.getByRole("button", { name: item.patientName, exact: true }).click();
    await expect(duplicateDialog).toBeVisible();
    await expect(duplicateDialog).toContainText(item.reviewedBy.name);
    await expect(duplicateDialog).toContainText(item.reviewNote);
    const reviewedAt = await page.evaluate(value => new Date(value).toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }), item.reviewedAt);
    await expect(duplicateDialog).toContainText(reviewedAt);
    await expect(duplicateDialog.getByRole("checkbox")).toHaveCount(0);
    await expect(duplicateDialog.getByRole("button", { name: /Different patients|Duplicate needs correction|Issue|Connect/iu })).toHaveCount(0);
    await duplicateDialog.press("Escape"); await expect(duplicateDialog).toHaveCount(0);
  }
  await pendingTab.click();
  await expect(table.getByRole("button")).toHaveCount(10);

  const patientName = table.getByRole("button", { name: selectedClaim.record.name, exact: true });
  await patientName.focus(); await page.keyboard.press("Enter");
  dialog = page.getByRole("dialog", { name: "Record connection request", exact: true });
  await expect(dialog).toBeVisible();
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  assert.equal(await dialog.evaluate(element => element.contains(window.document.activeElement)), true, "Shift+Tab must stay inside the request dialog.");
  await page.keyboard.press("Tab"); await expect(close).toBeFocused();
  await dialog.press("Escape"); await expect(dialog).toHaveCount(0); await expect(patientName).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("button", { name: "Issue five-minute code", exact: true })).toBeDisabled();
  await expect(dialog.getByText("Connect another signed-in account after checking its identity", { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("radio")).toHaveCount(0);
  const issuanceCheck = dialog.getByRole("checkbox", { name: "I checked this patient’s physical ID before issuing a code for their existing record.", exact: true });
  await issuanceCheck.check();
  await dialog.getByRole("button", { name: "Issue five-minute code", exact: true }).click();
  await expect(dialog.getByLabel("One-time counter code", { exact: true })).toHaveText("123456");
  assert.deepEqual(writes, [{ path: `/api/staff/patients/${selectedClaim.record.patientId}/account-pairings`, input: { physicalIdChecked: true, legacyClaimId: selectedClaim.id } }], "The selected request must be locked to the issued code.");
  const cancelledPairingId = pairingId;
  cancellationFailuresRemaining = 1;
  const readsBeforeFailedClose = pairingReads;
  await close.click();
  await expect.poll(() => pairingReads).toBeGreaterThan(readsBeforeFailedClose);
  await expect(close).toBeEnabled();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveText("The code could not be cancelled. Keep this request open and try again.");
  await expect(dialog.getByText("Code status: Waiting for patient", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel this code", exact: true })).toBeEnabled();
  await expect(dialog.getByRole("button", { name: "Issue five-minute code", exact: true })).toHaveCount(0);
  assert.equal(pairingId, cancelledPairingId, "A failed close must retain the active pairing for cancellation or review.");
  assert.equal(pairingAttempts, 1, "A failed close must not start a replacement pairing.");
  await close.click();
  await expect(dialog).toHaveCount(0);
  assert.deepEqual(writes.slice(1), Array.from({ length: 2 }, () => ({ path: `/api/staff/account-pairings/${cancelledPairingId}`, method: "DELETE" })), "A failed cancellation must keep the attempt available for a successful retry before closing.");
  await expect(patientName).toBeFocused();
  await patientName.press("Enter");
  await expect(dialog.getByLabel("One-time counter code", { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Issue five-minute code", exact: true })).toBeDisabled();
  await issuanceCheck.check();
  await dialog.getByRole("button", { name: "Issue five-minute code", exact: true }).click();
  await expect(dialog.getByLabel("One-time counter code", { exact: true })).toHaveText("123456");
  assert.notEqual(pairingId, cancelledPairingId, "Reopening must require a new pairing attempt.");
  assert.deepEqual(writes[3], writes[0]);
  pairingStatus = "BOUND";
  await dialog.getByRole("button", { name: "Refresh code status", exact: true }).click();
  const confirm = dialog.getByRole("button", { name: "Confirm ID and connect account", exact: true });
  await expect(confirm).toBeDisabled();
  await expect(dialog.getByText(`Receiving signed-in account: ${selectedClaim.claimant.email}`, { exact: true })).toBeVisible();
  await dialog.getByRole("checkbox", { name: "I checked the patient’s physical ID and confirmed this exact signed-in account and counter record.", exact: true }).check();
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect.poll(() => writes.length).toBe(5);
  assert.deepEqual(writes[4], { path: `/api/staff/account-pairings/${pairingId}/complete`, input: { physicalIdChecked: true, expectedLegacyClaimId: selectedClaim.id } });
  await expect(table.getByRole("button", { name: selectedClaim.record.name, exact: true })).toHaveCount(0);
  if (await dialog.count()) await dialog.press("Escape");

  for (const [index, decision] of ["DIFFERENT_PATIENTS", "DUPLICATE_NEEDS_CORRECTION"].entries()) {
    const item = pendingDuplicates[index];
    await table.getByRole("button", { name: item.patientName, exact: true }).click();
    await expect(duplicateDialog).toBeVisible();
    await expect(duplicateDialog.getByText(item.duplicate.existingPatient.name, { exact: true })).toBeVisible();
    await expect(duplicateDialog.getByText(item.duplicate.otherPatient.name, { exact: true })).toBeVisible();
    await expect(duplicateDialog).toContainText(item.duplicate.existingPatient.contactNumber);
    await expect(duplicateDialog).toContainText(item.duplicate.otherPatient.contactNumber);
    await expect(duplicateDialog.getByRole("button", { name: /Issue|Connect account|Confirm ID/iu })).toHaveCount(0);
    const idCheck = duplicateDialog.getByRole("checkbox", { name: "I checked the relevant identification and compared the available details.", exact: true });
    const note = duplicateDialog.getByRole("textbox", { name: "Review note", exact: true });
    const different = duplicateDialog.getByRole("button", { name: "Different patients", exact: true });
    const correction = duplicateDialog.getByRole("button", { name: "Duplicate needs correction", exact: true });
    await expect(different).toBeDisabled(); await expect(correction).toBeDisabled();
    await note.fill("Reviewed identity documents and the supplied registration details.");
    await expect(different).toBeDisabled(); await expect(correction).toBeDisabled();
    await idCheck.check(); await note.fill("ab");
    await expect(different).toBeDisabled(); await expect(correction).toBeDisabled();
    const reviewNote = index === 0 ? "Identification confirms that these are two different patients." : "Identification indicates a duplicate record requiring correction.";
    await note.fill(reviewNote);
    await expect(different).toBeEnabled(); await expect(correction).toBeEnabled();
    const decisionButton = decision === "DIFFERENT_PATIENTS" ? different : correction;
    if (index === 0) {
      duplicateSaveFailuresRemaining = 1;
      await decisionButton.click();
      await expect(duplicateDialog.getByRole("alert")).toHaveText("The duplicate review could not be saved. Try again.");
      await expect(duplicateDialog).toBeVisible();
      await expect(note).toHaveValue(reviewNote); await expect(idCheck).toBeChecked();
      await expect(decisionButton).toBeEnabled();
    }
    await decisionButton.click();
    await expect(duplicateDialog).toHaveCount(0);
    await expect(table.getByRole("button", { name: item.patientName, exact: true })).toHaveCount(0);
    assert.deepEqual(duplicateWrites.at(-1), { path: `/api/staff/duplicate-flags/${item.id}/review`, input: { decision, physicalIdChecked: true, note: reviewNote } });
    assert.equal(writes.length, 5, "Reviewing duplicate flags must never issue, cancel or complete account pairings.");
  }
  await historyTab.click();
  for (const item of reviewedDuplicates.values()) {
    await table.getByRole("button", { name: item.patientName, exact: true }).click();
    await expect(duplicateDialog).toContainText(item.reviewNote);
    await expect(duplicateDialog).toContainText(item.reviewedBy.name);
    await expect(duplicateDialog.getByRole("checkbox")).toHaveCount(0);
    await expect(duplicateDialog.getByRole("button", { name: /Different patients|Duplicate needs correction/iu })).toHaveCount(0);
    await duplicateDialog.press("Escape");
  }
  await pendingTab.click();
  const missingRecordDuplicate = pendingDuplicates[2];
  await table.getByRole("button", { name: missingRecordDuplicate.patientName, exact: true }).click();
  await expect(duplicateDialog).toContainText("No patient record is available for this side of the comparison.");
  await duplicateDialog.getByRole("checkbox", { name: "I checked the relevant identification and compared the available details.", exact: true }).check();
  await duplicateDialog.getByRole("textbox", { name: "Review note", exact: true }).fill("Compare the available identity details and follow up the missing record.");
  duplicatePermissionDenied = true;
  await duplicateDialog.getByRole("button", { name: "Duplicate needs correction", exact: true }).click();
  await expect(duplicateDialog).toContainText(/permission/iu);
  await expect(duplicateDialog).toBeVisible();
  assert.ok(await duplicateDialog.getByRole("button", { name: /Different patients|Duplicate needs correction/iu }).evaluateAll(buttons => buttons.every(button => button.disabled)), "Losing duplicate-review permission must leave no available decision action.");
  await expect(duplicateDialog.locator('input:not(:disabled):not([readonly]),textarea:not(:disabled):not([readonly])')).toHaveCount(0);
  await expect(duplicateDialog.getByRole("button", { name: "Close", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(duplicateDialog).toHaveCount(0);
  assert.equal(duplicateWrites.length, 4, "Only explicit duplicate decision attempts may write a review.");

  // A permission refresh can unmount the editor while its mutation is pending.
  // The next dialog must remain closable without remounting the whole page.
  duplicatePermissionDenied = false;
  await table.getByRole("button", { name: missingRecordDuplicate.patientName, exact: true }).click();
  await duplicateDialog.getByRole("checkbox", { name: "I checked the relevant identification and compared the available details.", exact: true }).check();
  await duplicateDialog.getByRole("textbox", { name: "Review note", exact: true }).fill("Review the remaining available identification and registration details.");
  let releaseReview, reviewStarted;
  const reviewBegun = new Promise(resolve => { reviewStarted = resolve; });
  delayedDuplicateReview = { started: reviewStarted, response: new Promise(resolve => { releaseReview = resolve; }) };
  await duplicateDialog.getByRole("button", { name: "Duplicate needs correction", exact: true }).click();
  await reviewBegun;
  await expect(duplicateDialog.getByRole("button", { name: "Close", exact: true })).toBeDisabled();
  permissionDenied = true;
  await page.clock.fastForward(15000);
  await expect(duplicateDialog).toHaveCount(0);
  await expect(page.getByText(/staff permissions.*record reviews/iu)).toBeVisible();
  const lateResponse = page.waitForResponse(response => response.url() === `${origin}/api/staff/duplicate-flags/${missingRecordDuplicate.id}/review` && response.status() === 503);
  releaseReview(); await lateResponse;
  permissionDenied = false;
  await page.clock.fastForward(15000);
  await expect(table.getByRole("button")).toHaveCount(10);
  await historyTab.click();
  const restoredHistoryItem = historyItems.find(item => item.type === "POSSIBLE_DUPLICATE");
  await table.getByRole("button", { name: restoredHistoryItem.patientName, exact: true }).click();
  const restoredClose = duplicateDialog.getByRole("button", { name: "Close", exact: true });
  await expect(restoredClose).toBeEnabled(); await expect(restoredClose).toBeFocused();
  await page.keyboard.press("Escape"); await expect(duplicateDialog).toHaveCount(0);
  await pendingTab.click();
  await expect(table.getByRole("button")).toHaveCount(10);
  assert.equal(duplicateWrites.length, 5, "Permission refreshes and opening the next dialog must not retry the interrupted mutation.");

  await page.setViewportSize({ width: 320, height: 844 });
  assert.ok(await page.evaluate(() => window.document.documentElement.scrollWidth <= window.innerWidth), "The tab controls and Record Links table must fit a 320px viewport.");
  await expect(search).toBeVisible();
  const mobileList = page.getByRole("list", { name: "Record reviews", exact: true });
  await expect(mobileList).toBeVisible();
  await expect(table).toBeHidden();
  await expect(mobileList.getByRole("listitem")).toHaveCount(10);
  for (const item of await mobileList.getByRole("listitem").all()) {
    await expect(item.getByRole("button")).toHaveCount(1);
    await expect(item.getByRole("button")).toHaveText(/^(?:Patient|Duplicate) \d{2} Example$/u);
    await expect(item).toContainText("Pending");
    assert.ok(await item.evaluate(element => element.scrollWidth <= element.clientWidth), "Every mobile request must wrap its identity and status without clipping.");
  }
  await page.screenshot({ path: path.join(temporaryDirectory, "record-links-mobile.png"), fullPage: true });
  await historyTab.click();
  await expect(mobileList.getByRole("listitem")).toHaveCount(historyItems.length + reviewedDuplicates.size);
  const correctionRow = mobileList.getByRole("listitem").filter({ has: page.getByRole("button", { name: pendingDuplicates[1].patientName, exact: true }) });
  await expect(correctionRow).toContainText("Needs correction");
  const correctionBadge = correctionRow.getByText("Needs correction", { exact: true });
  assert.ok(await correctionBadge.evaluate(element => element.scrollWidth <= element.clientWidth), "The longer duplicate-correction status must fit its mobile badge.");
  assert.ok(await page.evaluate(() => window.document.documentElement.scrollWidth <= window.innerWidth), "Mixed review history must fit a 320px viewport.");
  await page.screenshot({ path: path.join(temporaryDirectory, "record-links-history-mobile.png"), fullPage: true });
  await correctionRow.getByRole("button").click();
  await expect(duplicateDialog).toBeVisible();
  assert.ok(await duplicateDialog.evaluate(element => element.scrollWidth <= element.clientWidth), "Duplicate comparison and its decision must wrap within the mobile dialog.");
  await page.screenshot({ path: path.join(temporaryDirectory, "record-links-duplicate-dialog-mobile.png"), fullPage: true });
  await duplicateDialog.press("Escape");
  await pendingTab.click();
  await expect(mobileList.getByRole("listitem")).toHaveCount(10);
  await mobileList.getByRole("button", { name: pendingClaims[1].record.name, exact: true }).click();
  const mobileDialog = page.getByRole("dialog", { name: "Record connection request", exact: true });
  const bounds = await mobileDialog.boundingBox();
  assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 320, "The connection dialog must fit a 320px viewport.");
  assert.ok(await mobileDialog.evaluate(element => element.scrollWidth <= element.clientWidth), "Request evidence must wrap within the mobile dialog.");
  await page.screenshot({ path: path.join(temporaryDirectory, "record-links-dialog-mobile.png"), fullPage: true });
  await mobileDialog.press("Escape");
  withdrawnClaimId = pendingClaims[1].id;
  await mobileList.getByRole("button", { name: pendingClaims[1].record.name, exact: true }).click();
  await expect(mobileDialog.getByText("This request is no longer pending. Close this dialog and check History.", { exact: true })).toBeVisible();
  await expect(mobileDialog.getByRole("checkbox")).toHaveCount(0);
  await expect(mobileDialog.getByRole("button", { name: /Issue|Confirm ID and connect|Refuse|Escalate/iu })).toHaveCount(0);
  assert.equal(writes.length, 5, "A stale list entry whose selected request was withdrawn elsewhere must remain unconnectable.");
  await mobileDialog.press("Escape");
  permissionDenied = true;
  await directoryTab.click(); await linksTab.click();
  await expect(page.getByText(/staff permissions.*record reviews/iu)).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Issue five-minute code", exact: true })).toHaveCount(0);
  assert.equal(writes.length, 5, "List navigation, layout checks and permission denial must not write patient data.");
  assert.deepEqual(errors, []); assert.deepEqual(unexpected, []); assert.deepEqual(blockedExternal, []);
  process.stdout.write(`Staff Record Links passed: unified account/duplicate pending and history, ten-row cursor pagination, mixed newest-first order, search reset, name-only row action with type labels, read-only reviewer/time/note history, gated duplicate decisions, failed review save/retry, lost-permission focus/Escape, permission loss during a pending mutation and restored dialog closability, claim-locked account pairing, failed cancellation preserves the dialog/error/active pairing, clean reopen, withdrawn request stays unconnectable, denied permissions and 320px layout. All API calls were mocked. Screenshots: ${temporaryDirectory}\n`);
} finally { await browser?.close(); await server.close(); }
