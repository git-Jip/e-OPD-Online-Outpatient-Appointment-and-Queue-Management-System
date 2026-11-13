// Run from the repository root: node tests/browser/medical-certificate-records.test.mjs
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";
import { CUSTOM_CERTIFICATE_TEMPLATE, PREDEFINED_CERTIFICATE_TEMPLATE, createEmptyCertificateBody } from "../../shared/certificateBody.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-certificate-records-browser-"));
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter,Route,Routes} from 'react-router-dom';
  import {DoctorMedicalRequestsPage} from '/src/pages/doctor/DoctorMedicalRequestsPage.jsx';
  import {CertificateVerificationPage} from '/src/pages/CertificateVerificationPage.jsx';
  import {api} from '/src/services/api.js';
  import {setPwaConnectionAvailable} from '/src/services/pwaActivity.js';
  import '/src/styles.css';
  globalThis.setCertificateFixtureConnection = setPwaConnectionAvailable;
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(
    <MemoryRouter initialEntries={[location.pathname]}><Routes>
      <Route path="/verify-certificate/:token" element={<CertificateVerificationPage/>}/>
      <Route path="*" element={<main className="mx-auto max-w-7xl p-4"><DoctorMedicalRequestsPage/></main>}/>
    </Routes></MemoryRouter>
  );
`;
const server = await createServer({
  configFile: false,
  root: path.join(root, "client"),
  cacheDir: path.join(temporaryDirectory, "vite-cache"),
  logLevel: "error",
  define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") },
  plugins: [{
    name: "isolated-medical-certificate-editor",
    enforce: "pre",
    resolveId(id) { if (id === "/medical-certificate-fixture.jsx") return "/__medical-certificate-fixture.jsx"; },
    load(id) {
      if (id === "/__medical-certificate-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect,useRef} from 'react';
        export function useRealtimeRefresh(callback){
          const current=useRef(callback);current.current=callback;
          useEffect(()=>{const refresh=()=>current.current();window.addEventListener('certificate-fixture-refresh',refresh);
            return()=>window.removeEventListener('certificate-fixture-refresh',refresh);},[]);
        }
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/doctor/medical-requests" && !req.url.startsWith("/verify-certificate/")) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/medical-certificate-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { hmr: false, host: "127.0.0.1", port: 0, fs: { allow: [root, temporaryDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

// A valid, blank PDF lets the actual iframe consume a real PDF blob without a server or file artifact.
function blankPdf() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>",
    "<< /Length 0 >>\nstream\n\nendstream",
  ];
  let document = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(document));
    document += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(document);
  document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  document += offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  document += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(document);
}

function deferred() {
  let release;
  const promise = new Promise((resolve) => { release = resolve; });
  return { promise, release };
}

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Manila", acceptDownloads: true });
  await page.clock.install({ time: new Date("2026-10-30T10:00:00+08:00") });
  const errors = [];
  const unexpected = [];
  const writes = [];
  const reads = [];
  const recordQueries = [];
  const urls = { created: [], revoked: [] };
  await page.exposeFunction("recordCertificateUrl", (action, url) => urls[action].push(url));
  await page.addInitScript(() => {
    const create = globalThis.URL.createObjectURL.bind(globalThis.URL);
    const revoke = globalThis.URL.revokeObjectURL.bind(globalThis.URL);
    globalThis.URL.createObjectURL = (blob) => { const url = create(blob); globalThis.recordCertificateUrl("created", url); return url; };
    globalThis.URL.revokeObjectURL = (url) => { globalThis.recordCertificateUrl("revoked", url); return revoke(url); };
    globalThis.print = () => {};
  });
  page.on("pageerror", (error) => errors.push(error.message));
  const doctor = { name: "Dr. Isabel Ramos", licenseNumber: "PRC-012345", specialization: "INTERNAL MEDICINE", subSpecialization: "GASTRO" };
  const signature = { dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
    mimeType: "image/png", width: 120, height: 40, updatedAt: "2026-10-30T01:00:00Z", revision: 1 };
  const changedSignature = { ...signature, dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nvS8AAAAASUVORK5CYII=" };
  let profileSignature = signature;
  let signatureUploadGate;
  let failNextSignatureUpload = false;
  let signatureRevision = signature.revision;
  const patients = [
    { id: "no-visits", name: "Amelia Garcia", dateOfBirth: "1997-03-12", hasOnlineAccount: true, visits: [] },
    { id: "counter", name: "Tomas Dela Cruz", dateOfBirth: "1990-05-03", hasOnlineAccount: false, visits: [
      { id: "counter-visit", appointmentDate: "2026-10-30", startTime: "09:30", status: "IN_QUEUE", source: "WALK_IN", bookingPath: "SCHEDULE", diagnosis: "Doctor-only reference diagnosis" },
    ] },
  ];
  const rows = new Map();
  const editors = new Map();
  const pdf = blankPdf();
  let nextId = 1;
  let finalizeGate;
  let forceConflict = false;
  let failNextEditorRead = false;
  let retryCreation;
  let patientRequests = [];
  let failNextDraftDelete = false;
  let draftDeleteGate;
  let failNextIssuedDelete = false;
  const inView = (row, status) => status === "ARCHIVED"
    ? row.status === "ISSUED" && Boolean(row.archivedAt)
    : !row.archivedAt && (!status || row.status === status);
  const counts = () => Object.fromEntries(["DRAFT", "READY_FOR_RELEASE", "ISSUED", "ARCHIVED"].map((status) => [status, [...rows.values()].filter((row) => inView(row, status)).length]));
  function createFixture(id, input) {
    const patient = patients.find((item) => item.id === input.patientId);
    const appointment = patient.visits.find((visit) => visit.id === input.appointmentId) ?? null;
    const template = input.template ?? PREDEFINED_CERTIFICATE_TEMPLATE;
    rows.set(id, { id, status: "DRAFT", patient, purpose: input.purpose, deliveryMethod: input.deliveryMethod, appointment,
      updatedAt: "2026-10-30T02:00:00Z", createdAt: "2026-10-30T02:00:00Z", issuedAt: null, archivedAt: null, certificateNumber: null, payment: null, requestId: null });
    editors.set(id, { status: "DRAFT", context: { patient, patientId: patient.id, patientName: patient.name, dateOfBirth: patient.dateOfBirth,
      appointmentId: appointment?.id ?? null, consultationDate: appointment?.appointmentDate ?? "", doctorName: doctor.name, licenseNumber: doctor.licenseNumber,
      specialization: doctor.specialization, subSpecialization: doctor.subSpecialization,
      purpose: input.purpose, deliveryMethod: input.deliveryMethod, hasOnlineAccount: patient.hasOnlineAccount, canEdit: true, canChangeLayout: true, diagnosis: appointment?.diagnosis ?? "" },
    signature: profileSignature, draft: {
      template, ...(template === CUSTOM_CERTIFICATE_TEMPLATE ? { body: createEmptyCertificateBody() } : {}),
      statement: "", recommendations: "", issueDate: "2026-10-30", validUntil: "", signature: [],
    }, revision: 0, versions: [] });
  }
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (method === "GET") reads.push(url.pathname);
    if (url.pathname === "/api/doctor/medical-requests" && method === "GET") return route.fulfill({ json: { requests: patientRequests, summary: { total: patientRequests.length } } });
    if (url.pathname === "/api/doctor/profile/signature" && method === "GET") return route.fulfill({ json: { signature: profileSignature, revision: profileSignature?.revision ?? 0 } });
    if (url.pathname === "/api/doctor/profile/signature" && method === "PUT") {
      assert.match(request.headers()["content-type"], /^multipart\/form-data; boundary=/);
      const multipart = request.postDataBuffer();
      assert.ok(multipart.includes(Buffer.from('name="signature"')));
      const pngStart = multipart.indexOf(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      assert.ok(pngStart >= 0, "Drawing must be saved as an actual PNG image.");
      assert.ok(multipart.readUInt32BE(pngStart + 16) > 0);
      assert.ok(multipart.readUInt32BE(pngStart + 20) > 0);
      writes.push({ action: "signature-upload" });
      if (signatureUploadGate) await signatureUploadGate.promise;
      if (failNextSignatureUpload) {
        failNextSignatureUpload = false;
        return route.fulfill({ status: 422, json: { message: "Signature could not be saved. Try again." } });
      }
      signatureRevision++;
      profileSignature = { ...(signatureRevision % 2 === 0 ? changedSignature : signature), revision: signatureRevision };
      return route.fulfill({ json: { signature: profileSignature, revision: profileSignature.revision } });
    }
    if (url.pathname === "/api/doctor/profile/signature" && method === "DELETE") {
      writes.push({ action: "signature-delete" }); profileSignature = null;
      return route.fulfill({ json: { signature: null, revision: 4 } });
    }
    if (url.pathname === "/api/doctor/certificates/patients" && method === "GET") {
      const search = (url.searchParams.get("search") ?? "").toLowerCase();
      const selected = patients.filter((patient) => patient.name.toLowerCase().includes(search));
      return route.fulfill({ json: { doctor, signature: profileSignature, patients: selected, pagination: { page: 1, pageSize: 20, total: selected.length, totalPages: 1 } } });
    }
    if (url.pathname === "/api/doctor/certificates" && method === "GET") {
      const status = url.searchParams.get("status");
      const search = (url.searchParams.get("search") ?? "").toLowerCase();
      const requestedPage = Number(url.searchParams.get("page") ?? 1);
      const pageSize = Number(url.searchParams.get("pageSize") ?? 10);
      recordQueries.push({ status, search, page: requestedPage, pageSize });
      const matching = [...rows.values()].filter((row) => inView(row, status)
        && `${row.patient.name} ${row.purpose}`.toLowerCase().includes(search));
      const totalPages = Math.ceil(matching.length / pageSize);
      const currentPage = Math.min(requestedPage, Math.max(totalPages, 1));
      const first = (currentPage - 1) * pageSize;
      const certificates = matching.slice(first, first + pageSize).map((row) => ({ ...row,
        revision: editors.get(row.id).revision,
        canDeleteDraft: row.status === "DRAFT" && !row.documentAvailable && !editors.get(row.id).versions.length,
      }));
      return route.fulfill({ json: {
        certificates, counts: counts(), pagination: { page: currentPage, pageSize, total: matching.length, totalPages },
      } });
    }
    if (url.pathname === "/api/doctor/certificates/preview" && method === "POST") {
      writes.push({ action: "unsaved-preview", input: request.postDataJSON() });
      return route.fulfill({ contentType: "application/pdf", body: pdf });
    }
    if (url.pathname === "/api/doctor/certificates" && method === "POST") {
      const input = request.postDataJSON();
      writes.push({ action: "create", input });
      assert.match(input.idempotencyKey, /^[0-9a-f-]{36}$/i);
      if (retryCreation) {
        assert.equal(input.idempotencyKey, retryCreation.key);
        const id = retryCreation.id; retryCreation = null;
        return route.fulfill({ status: 201, json: { certificateId: id, reused: true, deliveryMethod: input.deliveryMethod } });
      }
      const id = `certificate-${nextId++}`;
      createFixture(id, input);
      if (failNextEditorRead) retryCreation = { key: input.idempotencyKey, id };
      return route.fulfill({ status: 201, json: { certificateId: id, reused: false, deliveryMethod: input.deliveryMethod } });
    }
    const requestMatch = url.pathname.match(/^\/api\/doctor\/certificates\/from-request\/([^/]+)$/u);
    if (requestMatch && method === "POST") {
      const patientRequest = patientRequests.find(({ id }) => id === requestMatch[1]);
      assert.ok(patientRequest);
      const { template } = request.postDataJSON() ?? {};
      const id = patientRequest.id === "request-patient" ? "from-request" : `from-${patientRequest.id}`;
      const reused = Boolean(patientRequest.hasSavedCertificate);
      writes.push({ action: "from-request", id, template });
      if (!rows.has(id)) {
        createFixture(id, { patientId: patientRequest.patient.id, purpose: patientRequest.purpose, deliveryMethod: patientRequest.deliveryMethod, template });
        rows.get(id).requestId = patientRequest.id;
        if (patientRequest.id === "request-patient") {
          editors.get(id).draft = { statement: "A previously saved medical statement.", recommendations: "Retain these existing recommendations.", issueDate: "2026-10-29", validUntil: "2026-11-15", signature: [] };
        }
        patientRequest.hasSavedCertificate = true;
      }
      return route.fulfill({ status: 201, json: { certificateId: id, reused, deliveryMethod: patientRequest.deliveryMethod } });
    }
    const match = url.pathname.match(/^\/api\/doctor\/certificates\/([^/]+)(?:\/(preview|finalize|release|document|archive|layout))?$/u);
    if (match && editors.has(match[1])) {
      const [, id, action] = match;
      const editor = editors.get(id);
      const record = rows.get(id);
      if (method === "GET" && !action) {
        if (failNextEditorRead) { failNextEditorRead = false; return route.fulfill({ status: 503, json: { message: "Certificate details could not be loaded. Please try again." } }); }
        return route.fulfill({ json: { ...editor, signature: editor.status === "ISSUED" ? editor.draft.signatureImage : profileSignature } });
      }
      if (method === "GET" && action === "document") return route.fulfill({ contentType: "application/pdf", body: pdf });
      if (method === "POST" && action === "archive") {
        assert.equal(record.status, "ISSUED");
        writes.push({ action, id });
        if (failNextIssuedDelete) {
          failNextIssuedDelete = false;
          return route.fulfill({ status: 503, json: { message: "Could not delete this certificate from your list. Try again." } });
        }
        record.archivedAt = "2026-10-30T03:15:00Z";
        return route.fulfill({ json: { certificate: record } });
      }
      if (method === "DELETE" && !action) {
        const input = request.postDataJSON();
        writes.push({ action: "delete-draft", id, input });
        assert.equal(input.revision, editor.revision, "Delete must use the revision captured from the record.");
        if (draftDeleteGate) await draftDeleteGate.promise;
        if (failNextDraftDelete) {
          failNextDraftDelete = false;
          return route.fulfill({ status: 409, json: { message: "This draft changed. Reload it before deleting." } });
        }
        assert.equal(record.status, "DRAFT"); assert.equal(editor.versions.length, 0);
        rows.delete(id); editors.delete(id);
        return route.fulfill({ json: { certificateId: id, message: "Draft deleted." } });
      }
      if (method === "PATCH" && action === "layout") {
        const input = request.postDataJSON();
        writes.push({ action, id, input });
        assert.equal(editor.context.canChangeLayout, true, "Only an eligible draft can switch layouts.");
        assert.equal(input.revision, editor.revision, "Layout changes must use the current draft revision.");
        assert.ok([PREDEFINED_CERTIFICATE_TEMPLATE, CUSTOM_CERTIFICATE_TEMPLATE].includes(input.template));
        assert.notEqual(input.template, editor.draft.template);
        editor.draft = {
          template: input.template,
          ...(input.template === CUSTOM_CERTIFICATE_TEMPLATE ? { body: createEmptyCertificateBody() } : {}),
          statement: "", recommendations: "", issueDate: editor.draft.issueDate,
          validUntil: editor.draft.validUntil, signature: editor.draft.signature,
        };
        editor.revision++;
        editor.signature = profileSignature;
        return route.fulfill({ json: editor });
      }
      const input = method === "PATCH" ? null : request.postDataJSON();
      writes.push({ action: action ?? "save", id, input });
      if (method === "PUT" && !action) {
        if (forceConflict) return route.fulfill({ status: 409, json: { message: "This certificate changed. Reload it before saving." } });
        assert.equal(input.revision, editor.revision);
        editor.draft = globalThis.structuredClone(input.draft); editor.revision++;
        editor.signature = profileSignature;
        return route.fulfill({ json: editor });
      }
      if (action === "preview") return route.fulfill({ contentType: "application/pdf", body: pdf });
      if (action === "finalize") {
        if (finalizeGate) await finalizeGate.promise;
        assert.equal(input.confirmed, true); assert.equal(input.revision, editor.revision);
        editor.draft = { ...globalThis.structuredClone(input.draft), signatureImage: globalThis.structuredClone(profileSignature) }; editor.revision++;
        editor.status = record.status = "READY_FOR_RELEASE"; record.requestId = `bridge-${id}`;
        editor.context.canChangeLayout = false;
        record.payment = { id: `payment-${id}`, status: "UNPAID", isPosted: false };
        record.certificateNumber = `MC-20261030-${id}`;
        editor.versions.push({ id: `version-${id}`, certificateNumber: record.certificateNumber, createdAt: "2026-10-30T02:00:00Z" });
        return route.fulfill({ status: 201, json: { certificate: { id, certificateNumber: record.certificateNumber } } });
      }
    }
    unexpected.push(`${method} ${url.pathname}`);
    return route.fulfill({ status: 404, json: { message: "Unexpected certificate fixture request" } });
  });
  const baseUrl = `http://127.0.0.1:${server.httpServer.address().port}`;
  const workspace = page.getByRole("region", { name: "Certificate workspace", exact: true });
  const records = page.getByRole("region", { name: "Certificate records", exact: true });
  const moreActions = (row, patientName) => row.getByRole("button", { name: `More actions for ${patientName}`, exact: true });
  const recordMenu = (patientName) => page.getByRole("menu", { name: `Certificate actions for ${patientName}`, exact: true });
  async function chooseRecordAction(row, patientName, action) {
    await moreActions(row, patientName).click();
    const menu = recordMenu(patientName);
    await menu.getByRole("menuitem", { name: action, exact: true }).click();
    await expect(menu).toHaveCount(0);
  }
  const statement = workspace.getByRole("textbox", { name: "Findings and diagnosis", exact: true });
  const body = workspace.getByRole("textbox", { name: "Certificate body", exact: true });
  const toolbar = workspace.getByRole("group", { name: "Certificate formatting", exact: true });
  const layoutOptions = workspace.getByRole("group", { name: "Certificate layout", exact: true });
  const predefinedLayout = layoutOptions.getByRole("radio", { name: "Predefined", exact: true });
  const blankLayout = layoutOptions.getByRole("radio", { name: "Blank", exact: true });
  const restMode = workspace.getByRole("combobox", { name: "Recommended rest", exact: true });
  const restCount = workspace.getByRole("spinbutton", { name: "Rest duration", exact: true });
  const restUnit = workspace.getByRole("combobox", { name: "Rest unit", exact: true });
  const restFrom = workspace.getByLabel("Rest Start", { exact: true });
  const restTo = workspace.getByLabel("Rest End", { exact: true });
  const restDates = { type: "DATE_RANGE", from: "2026-10-30", to: "2026-11-05" };
  const confirm = workspace.getByRole("checkbox", { name: "I have reviewed this certificate and my signature.", exact: true });
  const finish = workspace.getByRole("button", { name: "Sign and finish", exact: true });
  const preview = page.getByTitle("Medical certificate PDF preview");
  const patientName = workspace.getByRole("combobox", { name: "Patient name", exact: true });
  const previewDialog = page.getByRole("dialog", { name: "Certificate PDF preview", exact: true });
  const signatureImage = workspace.getByRole("img", { name: "Doctor certificate signature", exact: true });
  const signatureCanvas = workspace.getByLabel("Draw your signature", { exact: true });
  const saveSignature = workspace.getByRole("button", { name: "Save signature", exact: true });
  async function drawSignature(canvas) {
    await canvas.scrollIntoViewIfNeeded();
    const bounds = await canvas.boundingBox();
    assert.ok(bounds && bounds.width > 100 && bounds.height > 30);
    await page.mouse.move(bounds.x + bounds.width * 0.15, bounds.y + bounds.height * 0.65);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width * 0.35, bounds.y + bounds.height * 0.25, { steps: 6 });
    await page.mouse.move(bounds.x + bounds.width * 0.45, bounds.y + bounds.height * 0.7, { steps: 6 });
    await page.mouse.move(bounds.x + bounds.width * 0.75, bounds.y + bounds.height * 0.4, { steps: 6 });
    await page.mouse.up();
  }
  async function fits() {
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
    const bounds = await workspace.boundingBox();
    assert.ok(bounds && bounds.x >= -1 && bounds.x + bounds.width <= page.viewportSize().width + 1);
  }
  await page.goto(`${baseUrl}/doctor/medical-requests`);
  await expect(page.getByRole("tab", { name: "Certificates", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(workspace).toBeVisible();
  await expect(predefinedLayout).toBeChecked();
  await expect(statement).toHaveValue("");
  await expect(restMode).toHaveValue("NONE");
  await expect(body).toHaveCount(0);
  await expect(restCount).toHaveCount(0);
  await expect(restFrom).toHaveCount(0);
  await expect(workspace.getByRole("textbox", { name: "Purpose", exact: true })).toHaveCount(0);
  await expect(workspace.getByRole("textbox", { name: /^Recommendations/ })).toHaveCount(0);
  await expect(workspace.getByRole("combobox", { name: "Related consultation (optional)", exact: true })).toHaveCount(0);
  await expect(workspace.getByRole("radio", { name: "Send it online", exact: true })).toBeChecked();
  await expect(workspace.getByLabel("Issue date", { exact: true })).toHaveCount(0);
  await expect(workspace.getByLabel("Valid until (optional)", { exact: true })).toHaveCount(0);
  await expect(workspace.getByRole("textbox", { name: "Doctor's specialization", exact: true })).toHaveCount(0);
  await expect(workspace.getByRole("textbox", { name: "Doctor", exact: true })).toHaveCount(0);
  await expect(workspace.getByRole("textbox", { name: "Date issued", exact: true })).toHaveAttribute("readonly", "");
  await expect(patientName).toHaveAttribute("aria-expanded", "false");
  await expect(workspace.getByRole("region", { name: "Certificate details", exact: true })).toBeVisible();
  await expect(workspace.getByRole("article", { name: "Medical certificate document" })).toHaveCount(0);
  await expect(workspace.getByRole("img", { name: "Balayan Bayview Hospital and Medical Center", exact: true })).toHaveCount(0);
  await expect(workspace.getByText("Outpatient department", { exact: true })).toHaveCount(0);
  await expect(workspace.getByText("This medical certificate is issued for:", { exact: true })).toHaveCount(0);
  await expect(workspace.getByRole("listbox")).toHaveCount(0);
  await expect(preview).toHaveCount(0);
  await expect(workspace.getByRole("img", { name: "Doctor certificate signature", exact: true })).toBeVisible();
  await expect(records.getByRole("tab", { name: /^Drafts 0$/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Patient requests", exact: true })).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Create|Start)( medical)? certificate$/i })).toHaveCount(0);
  await expect(workspace.locator('input[type="file"]')).toHaveCount(0);
  await expect(signatureCanvas).toHaveCount(0);
  await expect(workspace.getByRole("link", { name: "Manage signature", exact: true })).toHaveCount(0);
  await expect(workspace.getByRole("button", { name: "Change signature", exact: true })).toBeVisible();
  assert.deepEqual(writes, []);

  await patientName.focus();
  await expect(workspace.getByRole("option", { name: /Amelia Garcia/ })).toBeVisible();
  await patientName.press("Escape");
  await expect(workspace.getByRole("listbox")).toHaveCount(0);
  await patientName.click();
  await expect(workspace.getByRole("option", { name: /Amelia Garcia/ })).toBeVisible();
  await patientName.fill("No matching patient");
  await expect(workspace.getByText("No registered patients match this name.", { exact: true })).toBeVisible();
  await expect(workspace.getByRole("button", { name: "Save draft", exact: true })).toBeDisabled();
  await patientName.fill("Amelia");
  await expect(workspace.getByRole("option", { name: /Amelia Garcia/ })).toBeVisible();
  await patientName.press("ArrowDown");
  await patientName.press("Enter");
  await expect(patientName).toHaveValue("Amelia Garcia");
  await expect(patientName).toHaveAttribute("aria-expanded", "false");
  await expect(workspace.getByRole("listbox")).toHaveCount(0);
  await patientName.click();
  await patientName.fill("Another name not selected");
  await patientName.press("Escape");
  await expect(patientName).toHaveValue("Amelia Garcia");
  const previewButton = workspace.getByRole("button", { name: "Preview PDF", exact: true });
  const predefinedScope = "The patient was examined and advised to rest.";
  await statement.fill(predefinedScope);
  await restMode.selectOption("DURATION");
  await previewButton.click();
  await expect(previewDialog).toBeVisible();
  assert.equal(writes.at(-1).input.draft.template, PREDEFINED_CERTIFICATE_TEMPLATE);
  assert.equal(writes.at(-1).input.draft.statement, predefinedScope);
  assert.deepEqual(writes.at(-1).input.draft.restPeriod, { type: "DURATION", count: 1, unit: "DAY" });
  assert.equal("body" in writes.at(-1).input.draft, false);
  await previewDialog.getByRole("button", { name: "Close preview", exact: true }).click();
  await blankLayout.click();
  await expect(workspace.getByRole("button", { name: "Discard changes", exact: true })).toBeVisible();
  await workspace.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(predefinedLayout).toBeChecked();
  await expect(statement).toHaveValue(predefinedScope);
  await expect(restMode).toHaveValue("DURATION");
  await blankLayout.click();
  await workspace.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(blankLayout).toBeChecked();
  await expect(patientName).toHaveValue("Amelia Garcia");
  await expect(workspace.getByRole("radio", { name: "Send it online", exact: true })).toBeChecked();
  await expect(body).toHaveText("");
  await expect(statement).toHaveCount(0);
  await expect(restMode).toHaveCount(0);
  await previewButton.click();
  await expect(previewDialog).toBeVisible();
  assert.deepEqual(writes.at(-1).input.draft.body, createEmptyCertificateBody());
  assert.equal(rows.size, 0, "A blank preview must not create a certificate.");
  await previewDialog.getByRole("button", { name: "Close preview", exact: true }).click();
  await confirm.check();
  await finish.click();
  await expect(workspace.getByRole("alert")).toHaveText("Enter a certificate body of at least 10 characters.");
  const initialText = "The patient has been assessed and may resume usual activities.";
  await body.fill(initialText);
  await expect(confirm).not.toBeChecked();
  await patientName.click();
  await patientName.fill("Tomas");
  await workspace.getByRole("option", { name: /Tomas Dela Cruz/ }).click();
  await expect(workspace.getByRole("alert").filter({ hasText: "You have unsaved changes." })).toContainText("Save your draft or discard them to switch certificates.");
  await workspace.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(patientName).toHaveValue("Amelia Garcia");
  await expect(body).toHaveText(initialText);
  assert.deepEqual(writes.map(write => write.action), ["unsaved-preview", "unsaved-preview"], "Editing and an incomplete finish must not save anything.");
  await body.press("ControlOrMeta+a");
  await toolbar.getByRole("button", { name: "Bold", exact: true }).click();
  await expect(body.locator("strong")).toHaveText(initialText);
  await confirm.check();
  await toolbar.getByRole("button", { name: "Align center", exact: true }).click();
  await expect(confirm).not.toBeChecked();
  await expect(body.locator("p")).toHaveCSS("text-align", "center");
  await previewButton.click();
  await expect(preview).toHaveAttribute("src", /^blob:/);
  await expect(previewDialog).toBeVisible();
  assert.equal(writes.at(-1).action, "unsaved-preview");
  assert.equal(writes.at(-1).input.appointmentId, null);
  assert.equal(writes.at(-1).input.purpose, "Medical certificate");
  assert.equal(writes.at(-1).input.draft.template, CUSTOM_CERTIFICATE_TEMPLATE);
  const previewBody = writes.at(-1).input.draft.body;
  assert.equal(previewBody.content[0].attrs.textAlign, "center");
  assert.deepEqual(previewBody.content[0].content[0].marks, [{ type: "bold" }]);
  assert.equal(writes.at(-1).input.deliveryMethod, "ONLINE");
  assert.equal(rows.size, 0, "An unsaved preview must not create a certificate or patient request.");
  const firstPreviewUrl = await preview.getAttribute("src");
  await page.setViewportSize({ width: 390, height: 844 }); await fits();
  await page.screenshot({ path: path.join(temporaryDirectory, "certificate-no-visit-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await previewDialog.getByRole("button", { name: "Close preview", exact: true }).click();
  await expect(previewDialog).toHaveCount(0);
  await expect(workspace.getByRole("button", { name: "Preview PDF", exact: true })).toBeFocused();
  await workspace.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(workspace.getByRole("status")).toHaveText("Draft saved in Certificate records → Drafts.");
  await expect(patientName).toHaveAttribute("readonly", "");
  assert.equal(rows.size, 1); assert.equal(rows.get("certificate-1").requestId, null);
  assert.equal(editors.get("certificate-1").draft.statement, initialText);
  assert.equal(editors.get("certificate-1").draft.template, CUSTOM_CERTIFICATE_TEMPLATE);
  assert.deepEqual(editors.get("certificate-1").draft.body, previewBody);
  await expect(records.getByRole("tab", { name: /^Drafts 1$/ })).toBeVisible();
  await expect(records.getByRole("row").filter({ hasText: "Amelia Garcia" }).getByRole("button", { name: "Resume", exact: true })).toBeVisible();

  await workspace.getByRole("button", { name: "New certificate", exact: true }).click();
  await expect(predefinedLayout).toBeChecked();
  await expect(statement).toHaveValue("");
  await records.getByRole("row").filter({ hasText: "Amelia Garcia" }).getByRole("button", { name: "Resume", exact: true }).click();
  await expect(body.locator("strong")).toHaveText(initialText);
  await expect(blankLayout).toBeChecked();
  await expect(predefinedLayout).toBeEnabled();
  await expect(body.locator("p")).toHaveCSS("text-align", "center");

  const inlineUnsaved = "Unsaved scope must remain in this certificate while the signature is changed.";
  await body.fill(inlineUnsaved);
  await confirm.check();
  const revisionBeforeSignature = editors.get("certificate-1").revision;
  const writesBeforeSignature = writes.length;
  const previousSignature = await signatureImage.getAttribute("src");
  await workspace.getByRole("button", { name: "Change signature", exact: true }).click();
  await expect(signatureCanvas).toBeVisible();
  await expect(finish).toBeDisabled();
  const emptyCanvas = await signatureCanvas.evaluate((canvas) => canvas.toDataURL());
  await saveSignature.click();
  await expect(workspace.getByRole("alert")).toHaveText("Draw your signature before saving. A dot or short mark is not enough.");
  assert.equal(writes.length, writesBeforeSignature, "A blank signature must never reach the API.");
  await signatureCanvas.click();
  await saveSignature.click();
  await expect(workspace.getByRole("alert")).toHaveText("Draw your signature before saving. A dot or short mark is not enough.");
  assert.equal(writes.length, writesBeforeSignature, "A dot must not be accepted as a saved signature.");
  await workspace.getByRole("button", { name: "Clear signature", exact: true }).click();
  assert.equal(await signatureCanvas.evaluate((canvas) => canvas.toDataURL()), emptyCanvas);
  await drawSignature(signatureCanvas);
  await workspace.getByRole("button", { name: "Undo stroke", exact: true }).click();
  assert.equal(await signatureCanvas.evaluate((canvas) => canvas.toDataURL()), emptyCanvas);
  await expect(workspace.getByRole("button", { name: "Undo stroke", exact: true })).toBeDisabled();
  assert.equal(writes.length, writesBeforeSignature, "Clearing and undoing drawings must not save a signature.");
  await workspace.getByRole("button", { name: "Cancel drawing", exact: true }).click();
  await expect(signatureCanvas).toHaveCount(0);
  await expect(signatureImage).toHaveAttribute("src", previousSignature);
  assert.equal(writes.length, writesBeforeSignature, "Cancelling a replacement must preserve the saved signature.");
  await workspace.getByRole("button", { name: "Change signature", exact: true }).click();
  await drawSignature(signatureCanvas);
  const unsavedDrawing = await signatureCanvas.evaluate((canvas) => canvas.toDataURL());
  await workspace.getByRole("button", { name: "New certificate", exact: true }).click();
  await expect(workspace.getByRole("alert")).toContainText("You have an unsaved signature. Save it or discard your changes before switching certificates.");
  await workspace.getByRole("button", { name: "Keep editing", exact: true }).click();
  assert.equal(await signatureCanvas.evaluate((canvas) => canvas.toDataURL()), unsavedDrawing);
  await expect(patientName).toHaveValue("Amelia Garcia");
  await expect(body).toHaveText(inlineUnsaved);
  failNextSignatureUpload = true;
  await saveSignature.click();
  await expect(workspace.getByRole("alert")).toHaveText("Signature could not be saved. Try again.");
  assert.equal(await signatureCanvas.evaluate((canvas) => canvas.toDataURL()), unsavedDrawing, "A failed save must keep the drawn signature for retry.");
  assert.equal(profileSignature.dataUrl, previousSignature);
  await expect(patientName).toHaveValue("Amelia Garcia");
  await expect(body).toHaveText(inlineUnsaved);
  assert.equal(editors.get("certificate-1").revision, revisionBeforeSignature);
  signatureUploadGate = deferred();
  const uploadsBeforePending = writes.filter((write) => write.action === "signature-upload").length;
  await saveSignature.click();
  await expect.poll(() => writes.filter((write) => write.action === "signature-upload").length).toBe(uploadsBeforePending + 1);
  await expect(workspace.getByRole("button", { name: "Saving signature...", exact: true })).toBeDisabled();
  await expect(signatureCanvas).toHaveAttribute("aria-disabled", "true");
  await expect(workspace.getByRole("button", { name: "Clear signature", exact: true })).toBeDisabled();
  await expect(workspace.getByRole("button", { name: "Cancel drawing", exact: true })).toBeDisabled();
  await expect(workspace.getByRole("button", { name: "Save draft", exact: true })).toBeDisabled();
  await expect(finish).toBeDisabled();
  await expect(page.getByRole("tab", { name: "Patient requests", exact: true })).toBeDisabled();
  await expect(body).toHaveText(inlineUnsaved);
  signatureUploadGate.release(); signatureUploadGate = null;
  await expect(signatureCanvas).toHaveCount(0);
  await expect(signatureImage).toHaveAttribute("src", changedSignature.dataUrl);
  await expect(workspace.getByRole("status")).toHaveText("Signature saved. It will be used automatically when you finish a certificate.");
  await expect(confirm).not.toBeChecked();
  await expect(finish).toBeDisabled();
  await expect(patientName).toHaveValue("Amelia Garcia");
  await expect(body).toHaveText(inlineUnsaved);
  assert.equal(editors.get("certificate-1").revision, revisionBeforeSignature, "Changing a shared signature must not save or revise the certificate.");
  assert.equal(editors.get("certificate-1").draft.statement, "The patient has been assessed and may resume usual activities.");
  assert.ok(writes.slice(writesBeforeSignature).every((write) => write.action === "signature-upload"));

  const unsaved = "These edits must survive switching the visible tab and background request refresh.";
  await body.fill(unsaved);
  await page.getByRole("tab", { name: "Patient requests", exact: true }).click();
  await expect(workspace).toHaveCount(0);
  await expect(page.getByText("No medical requests need preparation.", { exact: true })).toBeVisible();
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("certificate-fixture-refresh")));
  await page.getByRole("tab", { name: "Certificates", exact: true }).click();
  await expect(body).toHaveText(unsaved);
  forceConflict = true;
  await workspace.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(workspace.getByRole("alert")).toHaveText("This certificate changed. Reload it before saving.");
  await expect(body).toHaveText(unsaved);
  forceConflict = false;
  await workspace.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(workspace.getByRole("status")).toHaveText("Draft saved in Certificate records → Drafts.");
  await confirm.check(); finalizeGate = deferred();
  await finish.click();
  await expect(workspace.getByRole("button", { name: "Finishing...", exact: true })).toBeDisabled();
  await expect(page.getByRole("tab", { name: "Patient requests", exact: true })).toBeDisabled();
  assert.equal(writes.filter((write) => write.action === "finalize").length, 1);
  finalizeGate.release();
  await expect(workspace.getByText("Certificate prepared. Online copies send automatically after payment is verified.", { exact: true })).toBeVisible();
  assert.equal(writes.find((write) => write.action === "finalize").input.draft.statement, unsaved);
  await expect(confirm).not.toBeChecked();
  await expect(workspace.getByText("With secretary", { exact: true })).toBeVisible();
  await expect(layoutOptions).toHaveCount(0);
  await records.getByRole("tab", { name: /^With secretary 1$/ }).click();
  const readyRow = records.getByRole("row").filter({ hasText: "Amelia Garcia" });
  await expect(readyRow.getByRole("button", { name: "Resume", exact: true })).toBeVisible();
  await expect(readyRow.getByRole("button", { name: "View PDF", exact: true })).toHaveCount(0);
  await expect(readyRow.getByText("Secretary handles payment and delivery", { exact: true })).toBeVisible();
  await expect(readyRow.getByRole("button", { name: "Release", exact: true })).toHaveCount(0);
  const readyMoreActions = moreActions(readyRow, "Amelia Garcia");
  const ameliaMenu = recordMenu("Amelia Garcia");
  await readyMoreActions.focus();
  await page.keyboard.press("Enter");
  await expect(ameliaMenu).toBeVisible();
  await expect(ameliaMenu.getByRole("menuitem", { name: "Delete draft", exact: true })).toHaveCount(0);
  await expect(ameliaMenu.getByRole("menuitem", { name: "Delete", exact: true })).toHaveCount(0);
  const viewPdfItem = ameliaMenu.getByRole("menuitem", { name: "View PDF", exact: true });
  await expect(viewPdfItem).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(ameliaMenu.getByRole("menuitem", { name: "Download", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(viewPdfItem).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(ameliaMenu).toHaveCount(0);
  await expect(readyMoreActions).toBeFocused();
  await chooseRecordAction(readyRow, "Amelia Garcia", "View PDF");
  const documentDialog = page.getByRole("dialog");
  await expect(documentDialog.getByTitle("Certificate record PDF")).toHaveAttribute("src", /^blob:/);
  const recordPreviewUrl = await documentDialog.getByTitle("Certificate record PDF").getAttribute("src");
  await documentDialog.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect.poll(() => urls.revoked.includes(recordPreviewUrl)).toBe(true);
  const downloadEvent = page.waitForEvent("download");
  await chooseRecordAction(readyRow, "Amelia Garcia", "Download");
  assert.match((await downloadEvent).suggestedFilename(), /^MC-.*\.pdf$/);
  await page.clock.fastForward(1100);
  rows.get("certificate-1").payment.status = "VERIFIED";
  await records.getByRole("tab", { name: /^Drafts 0$/ }).click();
  await records.getByRole("tab", { name: /^With secretary 1$/ }).click();
  await expect(readyRow.getByText("Payment verified. Secretary handles delivery.", { exact: true })).toBeVisible();
  await expect(readyRow.getByRole("button", { name: "Release", exact: true })).toHaveCount(0);
  // Delivery happens in the secretary's workspace; the doctor's copy updates on refresh.
  rows.get("certificate-1").status = editors.get("certificate-1").status = "ISSUED";
  rows.get("certificate-1").issuedAt = "2026-10-30T03:00:00Z";
  editors.get("certificate-1").context.canEdit = false;
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("certificate-fixture-refresh")));
  await records.getByRole("tab", { name: /^Sent \/ completed 1$/ }).click();
  assert.equal(writes.filter((write) => write.action === "release").length, 0);
  const issuedRow = records.getByRole("row").filter({ hasText: "Amelia Garcia" });
  await expect(moreActions(issuedRow, "Amelia Garcia")).toBeVisible();
  await expect(issuedRow.getByRole("button", { name: "View details", exact: true })).toHaveCount(0);
  await expect(records.getByRole("tab", { name: /^Archived/u })).toHaveCount(0);
  await moreActions(issuedRow, "Amelia Garcia").click();
  await expect(ameliaMenu).toBeVisible();
  await page.screenshot({ path: path.join(temporaryDirectory, "certificate-records-menu-desktop.png") });
  await expect(ameliaMenu.getByRole("menuitem", { name: "Delete draft", exact: true })).toHaveCount(0);
  await expect(ameliaMenu.getByRole("menuitem", { name: "Delete", exact: true })).toBeVisible();
  await expect(ameliaMenu.getByRole("menuitem", { name: "Download", exact: true })).toBeVisible();
  await expect(ameliaMenu.getByRole("menuitem", { name: "Print", exact: true })).toBeVisible();
  await ameliaMenu.getByRole("menuitem", { name: "View PDF", exact: true }).click();
  await expect(ameliaMenu).toHaveCount(0);
  await expect(documentDialog.getByTitle("Certificate record PDF")).toHaveAttribute("src", /^blob:/);
  await documentDialog.getByRole("button", { name: "Close", exact: true }).last().click();
  await chooseRecordAction(issuedRow, "Amelia Garcia", "View details");
  await expect(body).toHaveAttribute("contenteditable", "false");
  await expect(layoutOptions).toHaveCount(0);
  await expect(toolbar).toHaveCount(0);
  await expect(workspace.getByRole("checkbox")).toHaveCount(0);
  await expect(workspace.getByRole("button", { name: "Save draft", exact: true })).toHaveCount(0);
  await expect(workspace.getByRole("img", { name: "Doctor certificate signature", exact: true })).toBeVisible();
  const issuedSignatureDataUrl = editors.get("certificate-1").draft.signatureImage.dataUrl;
  await expect(signatureImage).toHaveAttribute("src", issuedSignatureDataUrl);
  await expect(signatureCanvas).toHaveCount(0);
  await expect(workspace.locator('input[type="file"]')).toHaveCount(0);
  await expect(workspace.getByRole("button", { name: /^(Upload|Change) signature$/ })).toHaveCount(0);
  await expect.poll(() => urls.revoked.includes(firstPreviewUrl)).toBe(true);

  await workspace.getByRole("button", { name: "New certificate", exact: true }).click();
  await blankLayout.check();
  await patientName.fill("Tomas");
  await workspace.getByRole("option", { name: /Tomas Dela Cruz/ }).click();
  await expect(patientName).toHaveValue("Tomas Dela Cruz");
  await expect(body).toHaveText("");
  await expect(workspace.getByRole("listbox")).toHaveCount(0);
  await expect(workspace.getByText("Doctor-only reference diagnosis", { exact: true })).toHaveCount(0);
  const pickupText = "This registered walk-in patient was assessed during the outpatient visit.";
  await body.focus();
  await body.evaluate((editor) => {
    const clipboard = new globalThis.DataTransfer();
    clipboard.setData("text/html", '<ol type="i" start="0"><li>Example pasted item</li></ol>');
    editor.dispatchEvent(new globalThis.ClipboardEvent("paste", { clipboardData: clipboard, bubbles: true, cancelable: true }));
  });
  const pastedList = body.locator("ol");
  await expect(pastedList).toHaveText("Example pasted item");
  assert.deepEqual(await pastedList.evaluate((list) => ({ start: list.start, type: list.getAttribute("type") })), { start: 1, type: null });
  await body.fill(pickupText);
  await toolbar.getByRole("button", { name: "Bulleted list", exact: true }).click();
  await expect(body.locator("ul li")).toHaveText(pickupText);
  await toolbar.getByRole("button", { name: "Numbered list", exact: true }).click();
  await expect(body.locator("ol li")).toHaveText(pickupText);
  const creationCount = writes.filter((write) => write.action === "create").length;
  await previewButton.click();
  await expect(preview).toHaveAttribute("src", /^blob:/);
  await expect(previewDialog).toBeVisible();
  assert.equal(writes.filter((write) => write.action === "create").length, creationCount);
  assert.equal(writes.at(-1).input.appointmentId, null);
  assert.equal(writes.at(-1).input.deliveryMethod, "HOSPITAL_PICKUP");
  const pickupBody = writes.at(-1).input.draft.body;
  assert.equal(pickupBody.content[0].type, "orderedList");
  await previewDialog.getByRole("button", { name: "Close preview", exact: true }).click();
  failNextEditorRead = true;
  await workspace.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(workspace.getByRole("alert")).toHaveText("Certificate details could not be loaded. Please try again.");
  await expect(predefinedLayout).toBeDisabled();
  await expect(blankLayout).toBeChecked();
  await expect(body.locator("ol li")).toHaveText(pickupText);
  await workspace.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(workspace.getByRole("button", { name: "Restore my unsaved draft", exact: true })).toBeVisible();
  await workspace.getByRole("button", { name: "Restore my unsaved draft", exact: true }).click();
  await workspace.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(workspace.getByRole("status")).toHaveText("Draft saved in Certificate records → Drafts.");
  assert.equal(editors.get("certificate-2").draft.statement, pickupText);
  assert.deepEqual(editors.get("certificate-2").draft.body, pickupBody, "Retry recovery must retain the formatted body.");
  await expect(body.locator("ol li")).toHaveText(pickupText);
  assert.equal(rows.get("certificate-2").deliveryMethod, "HOSPITAL_PICKUP");
  assert.equal(rows.get("certificate-2").appointment, null);
  await fits(); await page.screenshot({ path: path.join(temporaryDirectory, "certificate-records-desktop.png"), fullPage: true });

  patientRequests = [{ id: "request-patient", requestType: "MEDICAL_CERTIFICATE", status: "PENDING", hasSavedCertificate: true, purpose: "Patient requested certificate", details: "",
    patient: patients[0], appointment: null, document: null, deliveryMethod: "ONLINE", createdAt: "2026-10-30T02:00:00Z", payment: null }];
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("certificate-fixture-refresh")));
  await page.getByRole("tab", { name: "Patient requests", exact: true }).click();
  const patientRequestRegion = page.getByRole("region", { name: "Patient requests", exact: true });
  await expect(patientRequestRegion.getByRole("button", { name: /^(Upload|Replace) document$/ })).toHaveCount(0);
  await patientRequestRegion.getByRole("button", { name: "View details", exact: true }).click();
  await expect(patientRequestRegion.locator('input[type="file"]')).toHaveCount(0);
  await expect(patientRequestRegion.getByLabel("Certificate issue date", { exact: true })).toHaveCount(0);
  await expect(patientRequestRegion.getByRole("button", { name: "Upload and notify patient", exact: true })).toHaveCount(0);
  await patientRequestRegion.getByRole("button", { name: "Prepare certificate", exact: true }).click();
  await expect(workspace).toBeVisible();
  await expect(statement).toHaveValue("A previously saved medical statement.");
  assert.deepEqual(writes.filter((write) => write.action === "from-request"), [{ action: "from-request", id: "from-request", template: undefined }]);
  await expect(page.getByRole("dialog", { name: "Choose certificate layout", exact: true })).toHaveCount(0);
  await workspace.getByText("Existing certificate details", { exact: true }).click();
  await expect(workspace.getByText("Patient requested certificate", { exact: true })).toBeVisible();
  await expect(workspace.getByText("Retain these existing recommendations.", { exact: true })).toBeVisible();
  await statement.fill("The updated scope must not discard the saved certificate details.");
  await workspace.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(workspace.getByRole("status")).toHaveText("Draft saved in Certificate records → Drafts.");
  assert.equal(editors.get("from-request").draft.recommendations, "Retain these existing recommendations.");
  assert.equal(editors.get("from-request").draft.issueDate, "2026-10-29");
  assert.equal(editors.get("from-request").draft.validUntil, "2026-11-15");
  assert.equal(editors.get("from-request").draft.template, undefined);
  assert.equal(Object.hasOwn(editors.get("from-request").draft, "restPeriod"), false, "Untouched legacy drafts retain the absent rest-period field.");
  assert.equal(editors.get("from-request").context.purpose, "Patient requested certificate");

  const saveDraft = workspace.getByRole("button", { name: "Save draft", exact: true });
  await restMode.selectOption("DURATION");
  await expect(restCount).toHaveValue("1");
  await expect(restUnit).toHaveValue("DAY");
  for (const count of ["0", "-1", "1.5", ""]) {
    await restCount.fill(count);
    await previewButton.click();
    await expect(workspace.getByRole("alert")).toHaveText("Enter a positive whole number for the rest duration.");
  }
  await restCount.fill("2");
  await restUnit.selectOption("MONTH");
  await saveDraft.click();
  await expect(workspace.getByRole("status")).toHaveText("Draft saved in Certificate records → Drafts.");
  assert.deepEqual(editors.get("from-request").draft.restPeriod, { type: "DURATION", count: 2, unit: "MONTH" });
  await restMode.selectOption("DATE_RANGE");
  await expect(restCount).toHaveCount(0);
  await expect(restFrom).toHaveValue(restDates.from);
  await expect(restFrom).toHaveAttribute("readonly", "");
  await expect(restTo).toHaveAttribute("min", restDates.from);
  await expect(restTo).toBeEditable();
  await previewButton.click();
  await expect(workspace.getByRole("alert")).toHaveText("Enter a valid Rest End date.");
  await restTo.fill("2026-10-29");
  await previewButton.click();
  await expect(workspace.getByRole("alert")).toHaveText("Rest End cannot be before Rest Start.");
  await restTo.fill(restDates.from);
  await saveDraft.click();
  await expect(workspace.getByRole("status")).toHaveText("Draft saved in Certificate records → Drafts.");
  assert.deepEqual(editors.get("from-request").draft.restPeriod, { ...restDates, to: restDates.from });
  await restTo.fill(restDates.to);
  await saveDraft.click();
  await expect(workspace.getByRole("status")).toHaveText("Draft saved in Certificate records → Drafts.");
  assert.deepEqual(editors.get("from-request").draft.restPeriod, restDates);
  await restMode.selectOption("NONE");
  await saveDraft.click();
  await expect(workspace.getByRole("status")).toHaveText("Draft saved in Certificate records → Drafts.");
  assert.equal(editors.get("from-request").draft.restPeriod, null);

  await workspace.getByRole("button", { name: "New certificate", exact: true }).click();
  profileSignature = null;
  await patientName.fill("Tomas");
  await expect(signatureCanvas).toBeVisible();
  const blankMissingSignature = await signatureCanvas.evaluate((canvas) => canvas.toDataURL());
  await drawSignature(signatureCanvas);
  const writesBeforeDiscard = writes.length;
  await workspace.getByRole("button", { name: "New certificate", exact: true }).click();
  await expect(workspace.getByRole("alert")).toContainText("You have an unsaved signature.");
  await workspace.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(patientName).toHaveValue("");
  await expect(signatureCanvas).toBeVisible();
  assert.equal(await signatureCanvas.evaluate((canvas) => canvas.toDataURL()), blankMissingSignature, "Discarding a new certificate must clear its unsaved drawing even when no saved signature exists.");
  assert.equal(writes.length, writesBeforeDiscard, "Discarding a drawing must not save a shared signature.");
  await blankLayout.check();
  await patientName.fill("Tomas");
  await workspace.getByRole("option", { name: /Tomas Dela Cruz/ }).click();
  await expect(patientName).toHaveValue("Tomas Dela Cruz");
  await expect(workspace.getByRole("listbox")).toHaveCount(0);
  await body.fill("A statement may be saved without a signature but cannot be finished.");
  await confirm.check(); await expect(finish).toBeDisabled();
  await expect(workspace.getByRole("link", { name: "Manage signature", exact: true })).toHaveCount(0);
  await expect(signatureCanvas).toBeVisible();
  await expect(signatureImage).toHaveCount(0);
  const missingUploadWrites = writes.length;
  await drawSignature(signatureCanvas);
  await saveSignature.click();
  await expect(signatureImage).toBeVisible();
  await expect(workspace.getByRole("button", { name: "Change signature", exact: true })).toBeVisible();
  await expect(confirm).not.toBeChecked();
  await expect(patientName).toHaveValue("Tomas Dela Cruz");
  await expect(body).toHaveText("A statement may be saved without a signature but cannot be finished.");
  assert.deepEqual(writes.slice(missingUploadWrites).map((write) => write.action), ["signature-upload"]);
  await confirm.check(); await expect(finish).toBeEnabled();
  profileSignature = signature;
  await workspace.getByRole("button", { name: "Refresh signature", exact: true }).click();
  await expect(workspace.getByRole("img", { name: "Doctor certificate signature", exact: true })).toBeVisible();
  await expect(confirm).not.toBeChecked();
  await expect(body).toHaveText("A statement may be saved without a signature but cannot be finished.");
  await confirm.check(); await expect(finish).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 844 }); await fits();
  await page.screenshot({ path: path.join(temporaryDirectory, "certificate-records-mobile.png"), fullPage: true });
  await page.goto(`${baseUrl}/doctor/medical-requests`);
  await expect.poll(() => urls.created.every((url) => urls.revoked.includes(url))).toBe(true);
  profileSignature = { ...changedSignature, revision: signatureRevision + 1 };
  assert.equal(editors.get("certificate-1").draft.signatureImage.dataUrl, issuedSignatureDataUrl, "Changing the signature saved for future certificates cannot alter the issued snapshot.");
  await page.goto(`${baseUrl}/doctor/medical-requests`);
  await records.getByRole("tab", { name: /^Sent \/ completed 1$/ }).click();
  await chooseRecordAction(records.getByRole("row").filter({ hasText: "Amelia Garcia" }), "Amelia Garcia", "View details");
  await expect(signatureImage).toHaveAttribute("src", issuedSignatureDataUrl);
  await expect(body).toHaveAttribute("contenteditable", "false");
  await expect(signatureCanvas).toHaveCount(0);
  await expect(workspace.getByRole("button", { name: /^(Upload|Change) signature$/ })).toHaveCount(0);

  const issuedDeleteDialog = page.getByRole("alertdialog", { name: "Delete certificate?", exact: true });
  const issuedDeleteButton = issuedDeleteDialog.getByRole("button", { name: "Delete", exact: true });
  const issuedDeleteWrites = () => writes.filter((write) => write.action === "archive");
  await chooseRecordAction(issuedRow, "Amelia Garcia", "Delete");
  await expect(issuedDeleteDialog).toContainText("Amelia Garcia");
  await expect(issuedDeleteDialog).toContainText(/signed (PDF|certificate)/iu);
  await issuedDeleteDialog.getByRole("button", { name: "Keep certificate", exact: true }).click();
  await expect(issuedDeleteDialog).toHaveCount(0);
  assert.equal(issuedDeleteWrites().length, 0);

  await chooseRecordAction(issuedRow, "Amelia Garcia", "Delete");
  await page.evaluate(() => globalThis.setCertificateFixtureConnection(false));
  await issuedDeleteButton.click();
  await expect(issuedDeleteDialog.getByRole("alert")).toHaveText(/Reconnect.*delete/iu);
  assert.equal(issuedDeleteWrites().length, 0);
  await page.evaluate(() => globalThis.setCertificateFixtureConnection(true));
  failNextIssuedDelete = true;
  await issuedDeleteButton.click();
  await expect(issuedDeleteDialog.getByRole("alert")).toHaveText("Could not delete this certificate from your list. Try again.");
  await expect(issuedRow).toBeVisible();
  assert.equal(rows.get("certificate-1").archivedAt, null);

  const signedEditor = globalThis.structuredClone(editors.get("certificate-1"));
  const signedRecord = globalThis.structuredClone(rows.get("certificate-1"));
  await issuedDeleteButton.click();
  await expect(issuedDeleteDialog).toHaveCount(0);
  await expect(records.getByRole("status")).toHaveText("Certificate deleted from your list.");
  await expect(issuedRow).toHaveCount(0);
  await expect(records.getByRole("tab", { name: "Sent / completed 0", exact: true })).toBeVisible();
  assert.deepEqual(issuedDeleteWrites(), [
    { action: "archive", id: "certificate-1" }, { action: "archive", id: "certificate-1" },
  ]);
  assert.deepEqual(editors.get("certificate-1"), signedEditor);
  assert.deepEqual(rows.get("certificate-1"), { ...signedRecord, archivedAt: "2026-10-30T03:15:00Z" });
  await page.goto(`${baseUrl}/doctor/medical-requests`);
  await records.getByRole("tab", { name: "Sent / completed 0", exact: true }).click();
  await expect(records.getByText("No certificates in this view.")).toBeVisible();
  await expect(records.getByRole("tab", { name: /^Archived/u })).toHaveCount(0);
  assert.ok(recordQueries.every((query) => query.status !== "ARCHIVED"));

  for (const [id, purpose] of [["delete-active", "Draft deletion active"], ["delete-other", "Draft deletion other"], ["delete-history", "Draft with generated history"]]) {
    createFixture(id, { patientId: "no-visits", purpose, deliveryMethod: "ONLINE" });
    editors.get(id).draft = { template: "PATIENT_SCOPE_V1", statement: `Saved scope for ${purpose}.`, recommendations: "", issueDate: "2026-10-30", validUntil: "", signature: [] };
    editors.get(id).revision = 7;
  }
  editors.get("delete-history").versions.push({ id: "protected-version", certificateNumber: "MC-EXISTING", createdAt: "2026-10-30T02:00:00Z" });
  editors.get("delete-history").context.canChangeLayout = false;
  await records.getByRole("tab", { name: /^Drafts / }).click();
  const activeDeleteRow = records.getByRole("row").filter({ hasText: "Draft deletion active" });
  const otherDeleteRow = records.getByRole("row").filter({ hasText: "Draft deletion other" });
  const historyDraftRow = records.getByRole("row").filter({ hasText: "Draft with generated history" });
  const deleteDialog = page.getByRole("alertdialog", { name: "Delete draft?", exact: true });
  await expect(moreActions(historyDraftRow, "Amelia Garcia")).toHaveCount(0);
  await activeDeleteRow.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(statement).toHaveValue("Saved scope for Draft deletion active.");
  const beforeDeleteCancel = writes.filter((write) => write.action === "delete-draft").length;
  await moreActions(activeDeleteRow, "Amelia Garcia").click();
  await expect(ameliaMenu.getByRole("menuitem")).toHaveCount(1);
  await ameliaMenu.getByRole("menuitem", { name: "Delete draft", exact: true }).click();
  await expect(ameliaMenu).toHaveCount(0);
  await expect(deleteDialog).toContainText("Amelia Garcia");
  await deleteDialog.getByRole("button", { name: "Keep draft", exact: true }).click();
  await expect(deleteDialog).toHaveCount(0);
  assert.equal(writes.filter((write) => write.action === "delete-draft").length, beforeDeleteCancel, "Cancelling deletion must not send a request.");
  await expect(statement).toHaveValue("Saved scope for Draft deletion active.");
  failNextDraftDelete = true;
  await chooseRecordAction(activeDeleteRow, "Amelia Garcia", "Delete draft");
  await deleteDialog.getByRole("button", { name: "Delete draft", exact: true }).click();
  await expect(deleteDialog).toContainText("This draft changed. Reload it before deleting.");
  assert.ok(rows.has("delete-active"));
  await expect(statement).toHaveValue("Saved scope for Draft deletion active.");
  await deleteDialog.getByRole("button", { name: "Keep draft", exact: true }).click();

  const preservedDeleteScope = "Unsaved scope remains while another patient's draft is deleted.";
  await statement.fill(preservedDeleteScope);
  await workspace.getByRole("button", { name: "Change signature", exact: true }).click();
  await drawSignature(signatureCanvas);
  const preservedDeleteDrawing = await signatureCanvas.evaluate((canvas) => canvas.toDataURL());
  await chooseRecordAction(otherDeleteRow, "Amelia Garcia", "Delete draft");
  draftDeleteGate = deferred();
  await deleteDialog.getByRole("button", { name: "Delete draft", exact: true }).click();
  await expect(deleteDialog.getByRole("button", { name: "Working...", exact: true })).toBeDisabled();
  await expect(deleteDialog.getByRole("button", { name: "Keep draft", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape"); await expect(deleteDialog).toBeVisible();
  draftDeleteGate.release(); draftDeleteGate = null;
  await expect(deleteDialog).toHaveCount(0);
  await expect(records.getByRole("status")).toHaveText("Draft deleted.");
  await expect(otherDeleteRow).toHaveCount(0);
  await expect(patientName).toHaveValue("Amelia Garcia");
  await expect(statement).toHaveValue(preservedDeleteScope);
  assert.equal(await signatureCanvas.evaluate((canvas) => canvas.toDataURL()), preservedDeleteDrawing, "Deleting another draft must preserve the current unsaved drawing.");
  await expect(records.getByRole("tab", { name: `Drafts ${counts().DRAFT}`, exact: true })).toBeVisible();

  await chooseRecordAction(activeDeleteRow, "Amelia Garcia", "Delete draft");
  await deleteDialog.getByRole("button", { name: "Delete draft", exact: true }).click();
  await expect(deleteDialog).toHaveCount(0);
  await expect(activeDeleteRow).toHaveCount(0);
  await expect(patientName).toHaveValue("");
  await expect(predefinedLayout).toBeChecked();
  await expect(statement).toHaveValue("");
  await expect(signatureCanvas).toHaveCount(0);
  await expect(records.getByRole("tab", { name: `Drafts ${counts().DRAFT}`, exact: true })).toBeVisible();
  assert.ok(rows.has("delete-history"), "A draft with a generated version must remain protected.");

  patientRequests = [
    { id: "request-predefined", patient: patients[0], deliveryMethod: "ONLINE", status: "PENDING" },
    { id: "request-blank", patient: patients[1], deliveryMethod: "HOSPITAL_PICKUP", status: "IN_REVIEW" },
  ].map(request => ({
    requestType: "MEDICAL_CERTIFICATE", hasSavedCertificate: false, purpose: "New requested certificate", details: "",
    appointment: null, document: null, createdAt: "2026-10-30T02:00:00Z", payment: null, ...request,
  }));
  await page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("certificate-fixture-refresh")));
  const requestsTab = page.getByRole("tab", { name: "Patient requests", exact: true });
  const chooseLayoutDialog = page.getByRole("dialog", { name: "Choose certificate layout", exact: true });
  for (const [requestedCertificate, selectedLayout, template] of [
    [patientRequests[0], "Predefined", PREDEFINED_CERTIFICATE_TEMPLATE],
    [patientRequests[1], "Blank", CUSTOM_CERTIFICATE_TEMPLATE],
  ]) {
    await requestsTab.click();
    const prepare = patientRequestRegion.getByRole("article").filter({ hasText: requestedCertificate.patient.name })
      .getByRole("button", { name: "Prepare certificate", exact: true });
    await prepare.click();
    await expect(chooseLayoutDialog).toBeVisible();
    await expect(chooseLayoutDialog.getByRole("radio", { name: "Predefined", exact: true })).toBeChecked();
    const beforeCancel = writes.length;
    await chooseLayoutDialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(chooseLayoutDialog).toHaveCount(0);
    await expect(prepare).toBeFocused();
    await expect(requestsTab).toHaveAttribute("aria-selected", "true");
    assert.equal(writes.length, beforeCancel, "Cancelling a layout choice must not create a certificate.");

    await prepare.click();
    await chooseLayoutDialog.getByRole("radio", { name: selectedLayout, exact: true }).check();
    await chooseLayoutDialog.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(chooseLayoutDialog).toHaveCount(0);
    await expect(workspace).toBeVisible();
    await expect(patientName).toHaveValue(requestedCertificate.patient.name);
    await expect(patientName).toHaveAttribute("readonly", "");
    await expect(layoutOptions.getByRole("radio", { name: selectedLayout, exact: true })).toBeChecked();
    const id = `from-${requestedCertificate.id}`;
    assert.deepEqual(writes.at(-1), { action: "from-request", id, template });
    if (template === PREDEFINED_CERTIFICATE_TEMPLATE) {
      await expect(statement).toHaveValue("");
      await expect(restMode).toHaveValue("NONE");
      await expect(body).toHaveCount(0);
      await statement.fill("Scope saved in the chosen predefined certificate.");
    } else {
      await expect(body).toHaveText("");
      await expect(statement).toHaveCount(0);
      await body.fill("Text saved in the chosen blank certificate.");
    }
    await saveDraft.click();
    await expect(workspace.getByRole("status")).toHaveText("Draft saved in Certificate records → Drafts.");
    assert.equal(editors.get(id).draft.template, template);
  }

  const linkedDraftId = "from-request-blank";
  const linkedDraftRow = records.getByRole("row").filter({ hasText: "Tomas Dela Cruz" }).filter({ hasText: "New requested certificate" });
  const confirmLayoutChange = workspace.getByRole("button", { name: "Change layout", exact: true });
  const unsavedLayoutText = "Keep this unsaved certificate text when cancelling.";
  await body.fill(unsavedLayoutText);
  await predefinedLayout.click();
  await expect(confirmLayoutChange).toBeVisible();
  await workspace.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(blankLayout).toBeChecked();
  await expect(body).toHaveText(unsavedLayoutText);
  assert.equal(writes.some((write) => write.action === "layout"), false, "Cancelling a saved layout change must not send a request.");

  const blankRevision = editors.get(linkedDraftId).revision;
  await predefinedLayout.click();
  await confirmLayoutChange.click();
  await expect(predefinedLayout).toBeChecked();
  await expect(statement).toHaveValue("");
  await expect(restMode).toHaveValue("NONE");
  await expect(patientName).toHaveValue("Tomas Dela Cruz");
  assert.deepEqual(writes.at(-1), { action: "layout", id: linkedDraftId, input: { template: PREDEFINED_CERTIFICATE_TEMPLATE, revision: blankRevision } });
  assert.equal(rows.get(linkedDraftId).requestId, "request-blank");

  await workspace.getByRole("button", { name: "New certificate", exact: true }).click();
  await linkedDraftRow.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(predefinedLayout).toBeChecked();
  await expect(statement).toHaveValue("");
  await expect(patientName).toHaveValue("Tomas Dela Cruz");
  await statement.fill("Predefined scope saved before choosing Blank again.");
  await restMode.selectOption("DURATION");
  await saveDraft.click();
  await expect(workspace.getByRole("status")).toHaveText("Draft saved in Certificate records → Drafts.");
  const predefinedRevision = editors.get(linkedDraftId).revision;
  await blankLayout.click();
  await confirmLayoutChange.click();
  await expect(blankLayout).toBeChecked();
  await expect(body).toHaveText("");
  await expect(restMode).toHaveCount(0);
  assert.deepEqual(writes.at(-1), { action: "layout", id: linkedDraftId, input: { template: CUSTOM_CERTIFICATE_TEMPLATE, revision: predefinedRevision } });
  assert.equal(editors.get(linkedDraftId).draft.statement, "");
  assert.equal(editors.get(linkedDraftId).draft.restPeriod, undefined);

  rows.clear();
  editors.clear();
  for (let index = 1; index <= 12; index++) {
    const id = `paged-issued-${index}`;
    const purpose = index === 1 ? "Pagination issued 01" : `Pagination issued ${String(index).padStart(2, "0")} follow-up`;
    createFixture(id, { patientId: patients[0].id, purpose, deliveryMethod: "ONLINE" });
    Object.assign(rows.get(id), { status: "ISSUED", issuedAt: "2026-10-30T03:00:00Z" });
  }
  for (let index = 1; index <= 11; index++) {
    createFixture(`paged-draft-${index}`, {
      patientId: patients[0].id, purpose: `Pagination draft ${index}`, deliveryMethod: "ONLINE",
    });
  }
  await page.goto(`${baseUrl}/doctor/medical-requests`);
  const issuedTab = records.getByRole("tab", { name: "Sent / completed 12", exact: true });
  const draftTab = records.getByRole("tab", { name: "Drafts 11", exact: true });
  const nextPage = records.getByRole("button", { name: "Next page of certificates", exact: true });
  const previousPage = records.getByRole("button", { name: "Previous page of certificates", exact: true });
  const pageOne = records.getByText("Page 1 of 2", { exact: true });
  const pageTwo = records.getByText("Page 2 of 2", { exact: true });
  const issuedRows = records.getByRole("row", { name: /Pagination issued/u });
  await issuedTab.click();
  await expect(pageOne).toBeVisible();
  await expect(records.getByText("Showing 1–10 of 12 certificates", { exact: true })).toBeVisible();
  await expect(issuedRows).toHaveCount(10);
  await expect(previousPage).toBeDisabled();
  await nextPage.click();
  await expect(pageTwo).toBeVisible();
  await expect(records.getByText("Showing 11–12 of 12 certificates", { exact: true })).toBeVisible();
  await expect(issuedRows).toHaveCount(2);
  await expect(issuedRows.first()).toContainText("Pagination issued 11");
  await expect(nextPage).toBeDisabled();
  assert.deepEqual(recordQueries.at(-1), { status: "ISSUED", search: "", page: 2, pageSize: 10 });
  await previousPage.click();
  await expect(pageOne).toBeVisible();
  await expect(issuedRows.first()).toContainText("Pagination issued 01");
  await fits();

  await nextPage.click();
  await expect(pageTwo).toBeVisible();
  const searchCertificates = records.getByRole("searchbox", { name: "Search certificates", exact: true });
  await searchCertificates.fill("follow-up");
  await expect(pageOne).toBeVisible();
  await expect(issuedRows).toHaveCount(10);
  await expect(issuedRows.first()).toContainText("Pagination issued 02");
  assert.deepEqual(recordQueries.at(-1), { status: "ISSUED", search: "follow-up", page: 1, pageSize: 10 });
  await expect(issuedTab).toBeVisible();
  await searchCertificates.fill("Pagination issued 12");
  await expect(issuedRows).toHaveCount(1);
  await expect(issuedRows.first()).toContainText("Pagination issued 12");
  await expect(nextPage).toHaveCount(0);

  await searchCertificates.clear();
  await expect(pageOne).toBeVisible();
  await nextPage.click();
  await expect(pageTwo).toBeVisible();
  await draftTab.click();
  await expect(pageOne).toBeVisible();
  await expect(records.getByRole("row", { name: /Pagination draft/u })).toHaveCount(10);
  assert.deepEqual(recordQueries.at(-1), { status: "DRAFT", search: "", page: 1, pageSize: 10 });

  assert.deepEqual(unexpected, []); assert.deepEqual(errors, []);
  assert.ok(reads.includes("/api/doctor/certificates/patients"));
  process.stdout.write(`Certificate records browser checks passed: predefined and blank layouts, protected unsaved edits, patient request layout selection and cancellation, saved draft layout changes and reopen, keyboard patient autocomplete, PDF previews, selectable delivery, signature drawing/save/reuse, private draft records, retry recovery, secretary delivery handoff, PDF view/download cleanup, issued list deletion, read-only issued copies, desktop/mobile fit, and pagination with search and tab changes. Screenshots: ${temporaryDirectory}\n`);
} finally {
  await browser?.close();
  await server.close();
}
