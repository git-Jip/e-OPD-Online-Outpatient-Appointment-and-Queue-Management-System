// Runs real counter-connection components against isolated, fictional HTTP fixtures.
// Run from the repository root: node tests/browser/patient-connection-code.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const newCode = "ABCD-2345-EFGH";
const existingCode = "JKMN-6789-PQRS";
const proof = "fictional-registration-proof";
const expiry = new Date(Date.now() + 5 * 60 * 1000).toISOString();
const handoffExpiry = new Date(Date.now() + 15 * 60 * 1000).toISOString();
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {BrowserRouter} from 'react-router-dom';
  import {WalkInRegistrationSuccess} from '/src/pages/common/WalkInRegistrationSuccess.jsx';
  import {PatientCounterConnection} from '/src/components/patient/PatientCounterConnection.jsx';
  import {api} from '/src/services/api.js';
  api.defaults.baseURL=location.origin+'/api';
  const existing=location.pathname.endsWith('/existing');
  const parameters=new URLSearchParams(location.search);
  const registration={
    bookingPath:'SCHEDULE', queueNumber:'F001',
    patientId:existing?'fictional-existing-patient':'fictional-new-patient',
    patientName:'Fictional Patient', newPatient:!existing,
    accountConnectionEligible:true,
    invitationRequested:!parameters.has('noEmail'),
    registrationHandoff:existing||parameters.has('noHandoff')?null:{proof:${JSON.stringify(proof)},expiresAt:${JSON.stringify(handoffExpiry)}}
  };
  const content=location.pathname.endsWith('/patient')?<PatientCounterConnection/>:
    <WalkInRegistrationSuccess registration={registration} allowPatientConnection
      doctorSelectable onDismiss={()=>{}} onHandoffClosed={()=>{}}/>;
  createRoot(document.getElementById('root')).render(<BrowserRouter><main>{content}</main></BrowserRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  plugins: [{
    name: "isolated-patient-connection-code", enforce: "pre",
    resolveId(id) { if (id === "/connection-code-fixture.jsx") return "/__connection-code-fixture.jsx"; },
    load(id) {
      if (id === "/__connection-code-fixture.jsx") return entry;
      const normalized = id.replaceAll("\\", "/");
      if (normalized.endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(){}";
      if (normalized.endsWith("/contexts/AuthContext.jsx")) {
        return "const auth={refreshUser:async()=>({profileComplete:false})}; export function useAuth(){return auth;}";
      }
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!req.url.startsWith("/connection-fixture/")) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/connection-code-fixture.jsx"></script></body></html>'));
      });
    },
  }, react()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});
await server.listen();
const browser = await chromium.launch({ headless: true, channel: "chrome" });
try {
  const context = await browser.newContext({ viewport: { width: 1360, height: 1000 }, timezoneId: "Asia/Manila" });
  const errors = [];
  const requests = [];
  const allRequests = [];
  const unexpected = [];
  let connected = false;
  const newPairing = () => ({ id: "fictional-new-pairing", targetPatientId: "fictional-new-patient", status: connected ? "CONSUMED" : "ISSUED", expiresAt: expiry });
  const existingPairing = { id: "fictional-existing-pairing", targetPatientId: "fictional-existing-patient", status: "ISSUED", expiresAt: expiry };
  context.on("page", (page) => page.on("pageerror", (error) => errors.push(error.message)));
  await context.route("**/api/**", async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const method = request.method();
    allRequests.push(`${method} ${pathname}`);
    if (method === "POST") requests.push({ pathname, body: request.postDataJSON() });
    if (method === "POST" && pathname === "/api/staff/patients/fictional-new-patient/account-pairings") {
      return route.fulfill({ json: { pairing: newPairing(), code: newCode } });
    }
    if (method === "GET" && pathname === "/api/staff/account-pairings/fictional-new-pairing") {
      return route.fulfill({ json: { pairing: newPairing() } });
    }
    if (method === "GET" && pathname === "/api/patient/account-pairings/current") {
      return route.fulfill({ json: { pairing: connected ? newPairing() : null } });
    }
    if (method === "POST" && pathname === "/api/patient/account-pairings/bind") {
      connected = true;
      return route.fulfill({ json: { pairing: newPairing(), connection: { status: "CONSUMED" } } });
    }
    if (method === "GET" && pathname === "/api/staff/patients/fictional-existing-patient/pending-record-claims") {
      return route.fulfill({ json: { claims: [] } });
    }
    if (method === "POST" && pathname === "/api/staff/patients/fictional-existing-patient/account-pairings") {
      return route.fulfill({ json: { pairing: existingPairing, code: existingCode } });
    }
    if (method === "GET" && pathname === "/api/staff/account-pairings/fictional-existing-pairing") {
      return route.fulfill({ json: { pairing: existingPairing } });
    }
    unexpected.push(`${method} ${pathname}`);
    return route.abort();
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const withoutEmail = await context.newPage();
  for (const variant of ["new?noEmail", "new?noEmail&noHandoff", "existing?noEmail"]) {
    const requestCount = allRequests.length;
    await withoutEmail.goto(`${origin}/connection-fixture/${variant}`);
    await expect(withoutEmail.getByText("Queue number issued", { exact: true })).toHaveCount(0);
    await expect(withoutEmail.getByRole("heading", { name: "Patient information", exact: true })).toHaveCount(0);
    await expect(withoutEmail.getByRole("button", { name: "Issue five-minute code", exact: true })).toHaveCount(0);
    await expect(withoutEmail.getByRole("button", { name: "Register another walk-in", exact: true })).toHaveCount(0);
    assert.equal(allRequests.length, requestCount, "Registration without account setup must not load or issue account codes.");
  }
  await withoutEmail.close();
  const staff = await context.newPage();
  await staff.goto(`${origin}/connection-fixture/new`);
  await expect(staff.getByRole("heading", { name: "Patient account setup", exact: true })).toBeVisible();
  await expect(staff.getByText("Queue number issued", { exact: true })).toHaveCount(0);
  await expect(staff.getByRole("heading", { name: "Give this patient their account code" })).toBeVisible();
  await expect(staff.getByLabel("One-time counter code", { exact: true })).toHaveCount(0);
  await staff.getByRole("button", { name: "Issue five-minute code", exact: true }).click();
  const codeDisplay = staff.getByLabel("One-time counter code", { exact: true });
  await expect(codeDisplay).toHaveText(newCode);
  const displayedCode = await codeDisplay.innerText();
  assert.match(displayedCode, /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  assert.deepEqual(requests[0], {
    pathname: "/api/staff/patients/fictional-new-patient/account-pairings",
    body: { registrationProof: proof },
  });

  const patient = await context.newPage();
  await patient.goto(`${origin}/connection-fixture/patient`);
  await patient.getByLabel("Code from OPD staff", { exact: true }).fill(displayedCode);
  await patient.getByRole("button", { name: "Use this code", exact: true }).click();
  await expect(patient.getByRole("status")).toHaveText("Your new hospital record is connected. Checking your account access now.");
  assert.deepEqual(requests[1], {
    pathname: "/api/patient/account-pairings/bind",
    body: { code: newCode.replaceAll("-", "") },
  });
  await expect(patient.getByRole("alert")).toHaveCount(0);
  await staff.getByRole("button", { name: "Refresh code status", exact: true }).click();
  await expect(staff.getByRole("status")).toHaveText("Account connected");
  await expect(codeDisplay).toHaveCount(0);

  const existing = await context.newPage();
  await existing.goto(`${origin}/connection-fixture/existing`);
  const issueExisting = existing.getByRole("button", { name: "Issue five-minute code", exact: true });
  await expect(issueExisting).toBeDisabled();
  await existing.getByRole("checkbox", { name: "I checked this patient’s physical ID before issuing a code for their existing record." }).check();
  await issueExisting.click();
  await expect(existing.getByLabel("One-time counter code", { exact: true })).toHaveText(existingCode);
  assert.deepEqual(requests[2], {
    pathname: "/api/staff/patients/fictional-existing-patient/account-pairings",
    body: { physicalIdChecked: true },
  });
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  process.stdout.write("Patient connection code browser checks passed: account panels hidden without an email, new-registration issuance, unchanged grouped code, patient code acceptance, consumed-code hiding, and existing-record physical-ID gate and display.\n");
} finally {
  await browser.close();
  await server.close();
}
