// Run from the repository root: node tests/browser/secretary-patients-list.test.mjs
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
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-secretary-patients-"));
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter} from 'react-router-dom';
  import {SecretaryPatientsPage} from '/src/pages/doctor-secretary/SecretaryPatientsPage.jsx';
  import {DoctorPatientsPage} from '/src/pages/doctor/DoctorPatientsPage.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  const Page=location.pathname.startsWith('/doctor/')?DoctorPatientsPage:SecretaryPatientsPage;
  createRoot(document.getElementById('root')).render(
    <MemoryRouter><main className="mx-auto max-w-7xl p-4 sm:p-6"><Page/></main></MemoryRouter>
  );
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{
    name: "isolated-secretary-patients", enforce: "pre",
    resolveId(id) { if (id === "/secretary-patients-fixture.jsx") return "/__secretary-patients-fixture.jsx"; },
    load(id) {
      if (id === "/__secretary-patients-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect,useRef} from 'react';
        export function useRealtimeRefresh(callback){
          const current=useRef(callback);current.current=callback;
          useEffect(()=>{const refresh=()=>current.current();window.addEventListener('directory-fixture-refresh',refresh);
            return()=>window.removeEventListener('directory-fixture-refresh',refresh);},[]);
        }
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!["/secretary/patients", "/doctor/patients"].includes(req.url)) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/secretary-patients-fixture.jsx"></script></body></html>'));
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Manila" });
  const errors = [];
  const unexpected = [];
  const reads = [];
  const writes = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const fixture = (index, name) => ({
    id: `patient-${index}`, name: name ?? `Patient Example ${String(index).padStart(2, "0")}`,
    contactNumber: `0917123${String(index).padStart(4, "0")}`, email: `patient-${index}@eopd.test`,
    gender: "Female", dateOfBirth: "1990-01-02", appointmentCount: index,
    hasOnlineAccount: true, isExistingHospitalPatient: false, hospitalPatientNumber: `TEST-${index}`,
    latestAppointment: { id: `visit-${index}`, appointmentDate: "2026-10-30", startTime: "09:00", endTime: "09:30", status: "COMPLETED", reasonForVisit: "Routine follow-up", diagnosis: `Recorded diagnosis ${index}`, bookingPath: "APPOINTMENT", queue: null },
    visitHistory: [{ id: `visit-${index}`, appointmentDate: "2026-10-30", startTime: "09:00", endTime: "09:30", reasonForVisit: "Routine follow-up", diagnosis: `Recorded diagnosis ${index}`, bookingPath: "APPOINTMENT" }],
    archive: null,
  });
  const first = fixture(1, "Amelia Santos Rivera");
  const second = fixture(2, "Benito Santiago De Los Reyes");
  const activePatients = [first, second, ...Array.from({ length: 10 }, (_, index) => fixture(index + 3))];
  const archivedPatients = [{ ...fixture(21, "Celine Archived Cruz"), archive: { archivedAt: "2026-10-29T08:00:00.000Z", archivedByName: "Test Secretary", reason: "Patient directory cleanup." } }];
  let refuseArchive = true;
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname === "/api/doctor/patients") {
      const parameters = Object.fromEntries(url.searchParams);
      reads.push(parameters);
      assert.equal(parameters.records, "COMPLETED");
      assert.equal(parameters.pageSize, "10");
      const source = parameters.view === "ARCHIVED" ? archivedPatients : activePatients;
      const query = (parameters.search ?? "").toLowerCase();
      const filtered = source.filter((item) => `${item.name} ${item.email} ${item.contactNumber}`.toLowerCase().includes(query));
      const offset = Number(parameters.cursor?.replace("offset-", "") ?? 0);
      const patients = filtered.slice(offset, offset + 10);
      return route.fulfill({ json: { patients, pageInfo: { nextCursor: offset + 10 < filtered.length ? `offset-${offset + 10}` : null } } });
    }
    const archive = url.pathname.match(/^\/api\/doctor\/patients\/(patient-\d+)\/archive$/u);
    if (archive && request.method() === "POST") {
      writes.push({ action: "archive", id: archive[1], input: request.postDataJSON() });
      if (archive[1] === second.id && refuseArchive) {
        refuseArchive = false;
        return route.fulfill({ status: 409, json: { message: "This patient has an unpaid bill.", details: { code: "PATIENT_ARCHIVE_UNPAID_BILL" } } });
      }
      const index = activePatients.findIndex((item) => item.id === archive[1]);
      const [patient] = activePatients.splice(index, 1);
      archivedPatients.unshift({ ...patient, archive: { archivedAt: "2026-10-30T08:00:00.000Z", archivedByName: "Test Secretary", reason: "Archived from the patient directory." } });
      return route.fulfill({ json: { archive: { id: `archive-${patient.id}` } } });
    }
    const restore = url.pathname.match(/^\/api\/doctor\/patients\/(patient-\d+)\/restore$/u);
    if (restore && request.method() === "POST") {
      writes.push({ action: "restore", id: restore[1] });
      const index = archivedPatients.findIndex((item) => item.id === restore[1]);
      const [patient] = archivedPatients.splice(index, 1);
      activePatients.unshift({ ...patient, archive: null });
      return route.fulfill({ json: { restored: true } });
    }
    if (request.method() === "POST" && url.pathname === "/api/notifications/admin-events/bulk-archive-failure") {
      writes.push({ action: "archive-failure-notice", input: request.postDataJSON() });
      return route.fulfill({ json: { success: true } });
    }
    unexpected.push(`${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 500, json: { message: "Unexpected fixture request." } });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(`${origin}/secretary/patients`);
  await expect(page.getByRole("heading", { name: "Patient records", exact: true })).toBeVisible();
  const table = page.getByRole("table", { name: "Patient records" });
  const recordButton = (name) => page.getByRole("button", { name: `View record for ${name}`, exact: true });
  const search = page.getByRole("textbox", { name: "Search patients", exact: true });
  const selectAll = page.getByRole("checkbox", { name: "Select all patients on this page", exact: true });
  const nextPage = page.getByRole("button", { name: "Next page of patient records" });
  const previousPage = page.getByRole("button", { name: "Previous page of patient records" });
  await expect(recordButton(first.name)).toBeVisible();
  await expect(table.getByRole("button", { name: /^(?:Archive|Restore)\b/iu })).toHaveCount(0);
  const archiveSelected = page.getByRole("button", { name: "Archive", exact: true });
  await expect(archiveSelected).toBeDisabled();
  await expect(page.getByRole("region", { name: "Selected patients", exact: true })).toHaveCount(0);
  const actionBounds = await archiveSelected.boundingBox();
  const tableBounds = await table.boundingBox();
  await expect(page.getByRole("button", { name: "Search", exact: true })).toHaveCount(0);
  const searchBounds = await search.boundingBox();
  assert.ok(actionBounds && tableBounds && actionBounds.y + actionBounds.height <= tableBounds.y, "The single archive action stays above the list.");
  assert.ok(searchBounds && actionBounds.x >= searchBounds.x + searchBounds.width && Math.abs(actionBounds.y - searchBounds.y) <= 1, "Archive stays directly beside the search field.");
  await expect(table.getByText("COMPLETED", { exact: true })).toHaveCount(0);
  await expect(table.getByText("New hospital patient", { exact: true })).toHaveCount(0);
  await expect(table.getByRole("row")).toHaveCount(11);
  await recordButton(first.name).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: first.name, exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Completed consultation history", exact: true })).toBeVisible();
  await expect(page.getByText("Recorded diagnosis 1", { exact: true }).last()).toBeVisible();
  await page.getByRole("button", { name: "Close patient record" }).click();
  await page.getByRole("checkbox", { name: `Select ${first.name}`, exact: true }).check();
  await expect(selectAll).toHaveJSProperty("indeterminate", true);
  await expect(archiveSelected).toHaveCount(1);
  await expect(archiveSelected).toBeEnabled();
  await expect(page.getByRole("region", { name: "Selected patients", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Clear selection", exact: true })).toHaveCount(0);
  await expect(page.getByText(/^\d+ selected$/u)).toHaveCount(0);
  await page.getByRole("checkbox", { name: `Select ${first.name}`, exact: true }).uncheck();
  await expect(archiveSelected).toBeDisabled();
  await selectAll.check();
  await expect(table.getByRole("checkbox").nth(1)).toBeChecked();
  await selectAll.uncheck();
  await nextPage.click();
  await expect(page.getByText("Page 2", { exact: true })).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(3);
  assert.equal(reads.at(-1).cursor, "offset-10");
  await search.fill(second.contactNumber);
  await expect(recordButton(second.name)).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(2);
  assert.equal(reads.at(-1).cursor, undefined);
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(recordButton(first.name)).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(11);

  // One toolbar action archives a selection, preserving server refusals beside the confirmation.
  await page.getByRole("checkbox", { name: `Select ${first.name}`, exact: true }).check();
  await page.getByRole("checkbox", { name: `Select ${second.name}`, exact: true }).check();
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  let archiveDialog = page.getByRole("dialog", { name: /archive these 2 patients/iu });
  await expect(archiveDialog).toBeVisible();
  assert.equal(writes.length, 0, "Choosing Archive only opens the confirmation.");
  await archiveDialog.getByRole("button", { name: "Archive 2 patients", exact: true }).click();
  archiveDialog = page.getByRole("dialog", { name: new RegExp(`archive ${second.name}`, "iu") });
  await expect(archiveDialog.getByRole("alert")).toContainText("This patient still has an unpaid bill.");
  await expect(recordButton(first.name)).toHaveCount(0);
  await archiveDialog.getByRole("button", { name: "Archive patient", exact: true }).click();
  await expect(archiveDialog).toHaveCount(0);
  await expect(recordButton(second.name)).toHaveCount(0);
  assert.deepEqual(writes.filter((item) => item.action === "archive").map((item) => item.id), [first.id, second.id, second.id]);

  await page.getByRole("button", { name: "Archived", exact: true }).click();
  await expect(recordButton(second.name)).toBeVisible();
  await expect(table.getByRole("button", { name: /^(?:Archive|Restore)\b/iu })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Restore selected", exact: true })).toBeDisabled();
  await page.getByRole("checkbox", { name: `Select ${second.name}`, exact: true }).check();
  await page.getByRole("button", { name: "Restore selected", exact: true }).click();
  const restoreDialog = page.getByRole("alertdialog", { name: new RegExp(`restore ${second.name}`, "iu") });
  await restoreDialog.getByRole("button", { name: "Restore patient", exact: true }).click();
  await expect(restoreDialog).toHaveCount(0);
  await expect(recordButton(second.name)).toHaveCount(0);
  await page.getByRole("button", { name: "Active", exact: true }).click();
  await expect(recordButton(second.name)).toBeVisible();
  await page.getByRole("checkbox", { name: `Select ${second.name}`, exact: true }).check();
  await page.getByRole("button", { name: "Archived", exact: true }).click();
  await expect(page.getByRole("button", { name: "Restore selected", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Active", exact: true }).click();
  await expect(recordButton(second.name)).toBeVisible();
  await expect(previousPage).toBeDisabled();
  await page.getByRole("checkbox", { name: `Select ${second.name}`, exact: true }).check();
  await page.screenshot({ path: path.join(temporaryDirectory, "secretary-patients-desktop.png"), fullPage: true });
  await page.getByRole("checkbox", { name: `Select ${second.name}`, exact: true }).uncheck();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(recordButton(second.name)).toBeVisible();
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true, `${width}px layout must not overflow.`);
    await page.getByRole("checkbox", { name: `Select ${second.name}`, exact: true }).check();
    await expect(page.getByRole("button", { name: "Archive", exact: true })).toBeVisible();
    const mobileArchiveBounds = await archiveSelected.boundingBox();
    const mobileSearchBounds = await search.boundingBox();
    assert.ok(mobileArchiveBounds && mobileSearchBounds && mobileArchiveBounds.x >= mobileSearchBounds.x + mobileSearchBounds.width && Math.abs(mobileArchiveBounds.y - mobileSearchBounds.y) <= 1, `${width}px Archive stays beside Search.`);
    await expect(page.getByRole("region", { name: "Selected patients", exact: true })).toHaveCount(0);
    await page.screenshot({ path: path.join(temporaryDirectory, `secretary-patients-${width}.png`), fullPage: true });
    await page.getByRole("checkbox", { name: `Select ${second.name}`, exact: true }).uncheck();
  }

  // Doctor uses the same table and live search without secretary-only actions.
  const writesBeforeDoctor = writes.length;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${origin}/doctor/patients`);
  await expect(page.getByRole("heading", { name: "Patient records", exact: true })).toBeVisible();
  await expect(recordButton(second.name)).toBeVisible();
  await expect(table).toBeVisible();
  await expect(table.getByRole("columnheader")).toHaveCount(4);
  await expect(table.getByRole("columnheader")).toHaveText(["Patient", "Contact", "Completed visits", "Latest visit"]);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(?:Archive|Restore|Search|Refresh)(?:$| )/u })).toHaveCount(0);
  await expect(table.getByText("New hospital patient", { exact: true })).toHaveCount(0);
  await expect(table.getByText("COMPLETED", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/patient records on this page|^Updated /u)).toHaveCount(0);
  await expect(search.locator("..").locator("svg")).toHaveCount(1);
  await recordButton(second.name).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: second.name, exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Completed consultation history", exact: true })).toBeVisible();
  await expect(page.getByText("Recorded diagnosis 2", { exact: true }).last()).toBeVisible();
  await expect(page.getByRole("button", { name: /Record diagnosis|Save diagnosis|Edit diagnosis|Archive patient|Restore patient/u })).toHaveCount(0);
  await page.getByRole("button", { name: "Close patient record", exact: true }).click();
  await nextPage.click();
  await expect(page.getByText("Page 2", { exact: true })).toBeVisible();
  await expect(recordButton(activePatients.at(-1).name)).toBeVisible();
  await search.fill(second.email);
  await expect(recordButton(second.name)).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(2);
  assert.equal(reads.at(-1).search, second.email);
  assert.equal(reads.at(-1).cursor, undefined, "Doctor live search resets pagination.");
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(table.getByRole("row")).toHaveCount(11);
  await page.getByRole("button", { name: "Archived", exact: true }).click();
  await expect(recordButton(first.name)).toBeVisible();
  await expect(table.getByRole("columnheader").last()).toHaveText("Archived on");
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(?:Archive|Restore)(?:$| )/u })).toHaveCount(0);
  await search.fill("No matching patient");
  await expect(page.getByText("No matching patients", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(recordButton(first.name)).toBeVisible();
  await page.getByRole("button", { name: "Active", exact: true }).click();
  await expect(recordButton(second.name)).toBeVisible();
  await page.screenshot({ path: path.join(temporaryDirectory, "doctor-patients-desktop.png"), fullPage: true });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(recordButton(second.name)).toBeVisible();
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true, `Doctor ${width}px layout must not overflow.`);
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await page.screenshot({ path: path.join(temporaryDirectory, `doctor-patients-${width}.png`), fullPage: true });
  }
  assert.equal(writes.length, writesBeforeDoctor, "Doctor directory browsing stays read-only.");
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  process.stdout.write(`Doctor/Secretary patient directories passed: shared table, live search, pagination, keyboard-opened records/history, doctor read-only permissions, secretary archive refusal/retry and restore, no redundant controls, and 390/320px layouts. Screenshots: ${temporaryDirectory}\n`);
} finally {
  await browser?.close();
  await server.close();
}
