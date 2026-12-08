// Fictional patients only. Exercises actual role pages and real PDF downloads.
/* global window, document */
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import console from "node:console";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";
import { selectDropdown } from "../helpers/searchableSelect.js";
import { pdfStreams } from "../../server/tests/helpers/pdfStreams.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output = path.join(root, "node_modules/.cache/patient-print");
await fs.mkdir(output, { recursive: true });
const { PDFDocument } = createRequire(path.join(root, "client/package.json"))("pdf-lib");
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const entry = `
  import React from 'react'; import {createRoot} from 'react-dom/client'; import {MemoryRouter} from 'react-router-dom';
  import {DoctorPatientsPage} from '/src/pages/doctor/DoctorPatientsPage.jsx';
  import {SecretaryPatientsPage} from '/src/pages/doctor-secretary/SecretaryPatientsPage.jsx';
  import {StaffPatientsPage} from '/src/pages/opd-staff/StaffPatientsPage.jsx';
  import {AppointmentPatientDialog} from '/src/components/patient/AppointmentPatientDialog.jsx';
  import {api} from '/src/services/api.js'; import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  const role=location.pathname.split('/')[1];
  const Page=role==='staff'?StaffPatientsPage:role==='secretary'?SecretaryPatientsPage:DoctorPatientsPage;
  createRoot(document.getElementById('root')).render(<MemoryRouter><main className="mx-auto max-w-7xl p-4 sm:p-6">{location.pathname.endsWith('/appointment')?<AppointmentPatientDialog appointment={{id:'visit-one',patient:{name:'Appointment patient'}}} onClose={()=>{}}/>:<Page/>}</main></MemoryRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error", cacheDir: path.join(output, "vite"),
  plugins: [{ name: "patient-print-fixture", enforce: "pre",
    resolveId(id) { if (id === "/patient-print-fixture.jsx") return "/__patient-print-fixture.jsx"; },
    load(id) {
      if (id === "/__patient-print-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(){}";
    },
    configureServer(instance) { instance.middlewares.use(async (req, res, next) => {
      if (!/^\/(doctor|secretary|staff)\/(patients|appointment)$/u.test(req.url)) return next();
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/patient-print-fixture.jsx"></script></body></html>'));
    }); },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios", "pdf-lib"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
});

const doctors = [{ id: "10000000-0000-4000-8000-000000000001", name: "Sample Doctor, MD" },
  { id: "10000000-0000-4000-8000-000000000002", name: "Other Doctor, MD" }];
const patients = Array.from({ length: 63 }, (_, i) => ({
  id: `patient-${i + 1}`, name: i === 0 ? "José Dela Cruz 李" : `Patient ${String(i + 1).padStart(3, "0")}`,
  contactNumber: "09123456789", email: `patient-${i + 1}@example.test`, gender: "Female", dateOfBirth: "1990-01-02",
  addressLine: "12 Fictional Street", city: "Example City", province: "Batangas", postalCode: "4213",
  hospitalPatientNumber: `OPD-${i + 1}`, isExistingHospitalPatient: true, appointmentCount: i === 62 ? 0 : 2,
  hasOnlineAccount: false, isInvitationEligible: false, lastHospitalVisitDate: "2026-12-01", previousHospitalDoctor: "Sample Doctor, MD",
  latestAppointment: { id: `visit-${i}`, appointmentDate: "2026-12-17", startTime: "16:00", status: "CANCELLED", reasonForVisit: "EXCLUDED_CONCERN", diagnosis: "EXCLUDED_DIAGNOSIS", doctor: doctors[i < 61 ? 0 : 1], queue: { queueNumber: 987, status: "CANCELLED" } },
  visitHistory: Array.from({ length: i === 0 ? 12 : 1 }, (_, index) => ({
    id: `history-${i}-${index}`, status: "COMPLETED", appointmentDate: `2026-12-${String(index + 1).padStart(2, "0")}`,
    startTime: "09:00", endTime: "09:30", bookingPath: index === 1 ? "SCHEDULE" : "APPOINTMENT",
    reasonForVisit: `COMPLETED_CONCERN_${index + 1}`, diagnosis: index === 0
      ? `COMPLETED_DIAGNOSIS_1 ${"Clinical findings were documented. ".repeat(27)} COMPLETE_END_1`
      : `COMPLETED_DIAGNOSIS_${index + 1}`,
    doctor: doctors[i < 61 ? 0 : 1],
  })),
}));
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const errors = [], writes = [], reads = [];
  let failSecondPage = false;
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    if (window === window.top) {
      window.printedPatients = [];
      window.addEventListener("message", event => { if (event.data?.kind === "patient-print") window.printedPatients.push(event.data); });
    }
    window.print = () => {
      window.top.postMessage({ kind: "patient-print", html: document.documentElement.outerHTML, text: document.body.innerText }, "*");
      window.setTimeout(() => window.dispatchEvent(new window.Event("afterprint")), 0);
    };
  });
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== "GET") { writes.push(url.pathname); return route.fulfill({ status: 405, json: { message: "Print must not mutate records." } }); }
    if (url.pathname === "/api/staff/doctors") return route.fulfill({ json: { doctors } });
    if (url.pathname === "/api/doctor/appointments/visit-one/patient") return route.fulfill({ json: { patient: patients[0] } });
    assert.ok(["/api/staff/patients", "/api/doctor/patients"].includes(url.pathname), `Unexpected patient-print API: ${url.pathname}`);
    const query = Object.fromEntries(url.searchParams);
    reads.push({ path: url.pathname, ...query });
    if (url.pathname.includes("/doctor/")) assert.equal(query.records, "COMPLETED");
    const scoped = url.pathname.includes("/doctor/") ? patients.slice(0, 61) : query.doctorId
      ? patients.filter(p => p.latestAppointment.doctor.id === query.doctorId) : patients;
    const matching = scoped.filter(p => `${p.name} ${p.email}`.toLowerCase().includes((query.search ?? "").toLowerCase()));
    const offset = Number(query.cursor ?? 0);
    const size = Number(query.pageSize);
    if (failSecondPage && size === 50 && offset) return route.fulfill({ status: 503, json: { message: "Patient list temporarily unavailable." } });
    return route.fulfill({ json: { patients: matching.slice(offset, offset + size), pageInfo: { nextCursor: offset + size < matching.length ? String(offset + size) : null } } });
  });
  const base = server.resolvedUrls.local[0];
  const printedCount = () => page.evaluate(() => window.printedPatients.length);
  const lastPrint = () => page.evaluate(() => window.printedPatients.at(-1));
  async function download(button, name) {
    const event = page.waitForEvent("download");
    await button.click();
    const result = await Promise.race([event, page.getByRole("alert").first().waitFor({ state: "visible" }).then(async () => {
      throw new Error(`PDF download failed: ${await page.getByRole("alert").first().textContent()}`);
    })]).catch(async error => {
      console.log("PDF_DIAGNOSTIC", { url: page.url(), errors, buttons: await page.getByRole("button").allTextContents(), alerts: await page.getByRole("alert").allTextContents(), reads: reads.slice(-4), printCount: await printedCount() });
      throw error;
    });
    assert.match(result.suggestedFilename(), /\.pdf$/u);
    const file = path.join(output, name);
    await result.saveAs(file);
    const bytes = await fs.readFile(file);
    assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
    const pdf = await PDFDocument.load(bytes);
    const text = pdfStreams(bytes).map(stream => [...stream.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/gu)]
      .map(match => Buffer.from(match[1], "hex").toString("latin1")).join("\n")).join("\n");
    assert.doesNotMatch(text, /EXCLUDED_|Latest OPD visit|CANCELLED|Queue/u);
    return { pdf, text };
  }
  for (const role of ["doctor", "secretary", "staff"]) {
    await page.goto(`${base}${role}/patients`);
    const listPdf = page.getByRole("button", { name: "Download List", exact: true });
    await expect(listPdf).toBeEnabled();
    await expect(page.getByRole("button", { name: /Print|Download PDF/u })).toHaveCount(0);
    const list = await download(listPdf, `${role}-patient-list.pdf`);
    assert.ok(list.pdf.getPageCount() > 1);
    assert.match(list.text, /Patient 061/u);
    if (role !== "staff") assert.doesNotMatch(list.text, /Patient 062|Patient 063/u);
    assert.doesNotMatch(list.text, /COMPLETED_CONCERN_|COMPLETED_DIAGNOSIS_|Completed consultation history/u);
    assert.match(list.text, new RegExp(`Total patients: ${role === "staff" ? 63 : 61}`, "u"));
    assert.equal((list.text.match(/Patient name/gu) ?? []).length, list.pdf.getPageCount(), "Every list page repeats column headings.");

    await page.getByRole("button", { name: `View record for ${patients[0].name}`, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: `Patient record for ${patients[0].name}`, exact: true });
    await expect(dialog.getByRole("heading", { name: "Latest OPD visit", exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Print", exact: true }).click();
    await expect.poll(printedCount).toBe(1);
    const information = await lastPrint();
    assert.match(information.text, /José Dela Cruz 李/u);
    assert.match(information.text, /12 Fictional Street/u);
    assert.doesNotMatch(information.text, /EXCLUDED_|Latest OPD visit|Queue|CANCELLED/u);
    assert.match(information.text, /Completed consultation history/u);
    for (let index = 1; index <= 12; index++) {
      assert.ok(information.text.includes(`COMPLETED_CONCERN_${index}`));
      assert.ok(information.text.includes(`COMPLETED_DIAGNOSIS_${index}`));
    }
    assert.match(information.text, /By schedule/u);
    const personal = await download(dialog.getByRole("button", { name: "Download PDF", exact: true }), `${role}-patient-information.pdf`);
    assert.ok(personal.pdf.getPageCount() > 1, "Completed history continues across headed PDF pages.");
    assert.match(personal.text, /12 Fictional Street/u);
    assert.match(personal.text, /Completed consultation history/u);
    assert.match(personal.text, /COMPLETE_END_1/u, "The full long diagnosis must be preserved.");
    for (let index = 1; index <= 12; index++) {
      assert.ok(personal.text.includes(`COMPLETED_CONCERN_${index}`));
      assert.ok(personal.text.includes(`COMPLETED_DIAGNOSIS_${index}`));
    }
    assert.match(personal.text, /By schedule/u);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width + 1);
      await expect(dialog.getByRole("button", { name: "Print", exact: true })).toBeInViewport();
      await page.screenshot({ path: path.join(output, `${role}-dialog-${width}.png`), fullPage: true });
    }
    await dialog.getByRole("button", { name: "Close patient record", exact: true }).click();
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  await selectDropdown(page.getByRole("combobox", { name: "Doctor", exact: true }), doctors[1].id);
  await expect(page.getByRole("button", { name: "Download List", exact: true })).toBeEnabled();
  const doctorList = await download(page.getByRole("button", { name: "Download List", exact: true }), "staff-by-doctor.pdf");
  assert.match(doctorList.text, /Other Doctor, MD/u); assert.doesNotMatch(doctorList.text, /Patient 061/u);
  assert.match(doctorList.text, /Total patients: 2/u);
  await selectDropdown(page.getByRole("combobox", { name: "Doctor", exact: true }), "");
  await expect(page.getByRole("button", { name: "Download List", exact: true })).toBeEnabled();
  failSecondPage = true;
  const beforeFailure = await printedCount();
  let unexpectedDownload = false;
  const onUnexpectedDownload = () => { unexpectedDownload = true; };
  page.on("download", onUnexpectedDownload);
  await page.getByRole("button", { name: "Download List", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Patient list temporarily unavailable.");
  assert.equal(await printedCount(), beforeFailure);
  assert.equal(unexpectedDownload, false, "A failed page must not download the first fifty patients alone.");
  page.off("download", onUnexpectedDownload);
  failSecondPage = false;
  for (const role of ["doctor", "secretary"]) {
    await page.goto(`${base}${role}/appointment`);
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Print", exact: true })).toBeEnabled();
    await download(dialog.getByRole("button", { name: "Download PDF", exact: true }), `${role}-appointment-information.pdf`);
  }
  assert.ok(reads.some(read => read.pageSize === "50" && read.cursor === "50"));
  assert.deepEqual(writes, []); assert.deepEqual(errors, []);
  console.log(`PASS: all three roles have Download List without list printing; real PDF lists retain pagination and staff doctor scope; patient record printing, completed history, Unicode names, failure handling, appointment dialogs and mobile actions remain verified. Artifacts: ${output}`);
} finally { await browser?.close(); await server.close(); }
