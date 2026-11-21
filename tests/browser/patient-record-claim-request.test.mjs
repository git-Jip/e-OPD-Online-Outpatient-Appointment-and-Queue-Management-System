// Run from the repository root: node tests/browser/patient-record-claim-request.test.mjs
import assert from "node:assert/strict";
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
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-patient-record-request-"));
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter, Route, Routes} from 'react-router-dom';
  import {AuthProvider} from '/src/contexts/AuthContext.jsx';
  import {ProtectedRoute} from '/src/routes/ProtectedRoute.jsx';
  import {PatientProfilePage} from '/src/pages/patient/PatientProfilePage.jsx';
  import {PatientDashboard} from '/src/pages/patient/PatientDashboard.jsx';
  import {PatientRecordLinkPage} from '/src/pages/patient/PatientRecordLinkPage.jsx';
  import {DashboardLayout} from '/src/layouts/DashboardLayout.jsx';
  import '/src/styles.css';
  createRoot(document.getElementById('root')).render(
    <MemoryRouter initialEntries={['/patient/profile']}><AuthProvider><Routes>
      <Route element={<ProtectedRoute allowedRoles={['PATIENT']}/> }>
        <Route element={<DashboardLayout/>}>
        <Route path="/patient/profile" element={<PatientProfilePage/>}/>
        <Route path="/patient/link-record" element={<PatientRecordLinkPage/>}/>
        <Route path="/patient/dashboard" element={<><h1>Patient dashboard</h1><PatientDashboard/></>}/>
        {['doctors','appointments','medical-requests','payments'].map(path=><Route key={path} path={'/patient/'+path} element={<h1>{path}</h1>}/>)}
        </Route>
      </Route>
      <Route path="/login" element={<h1>Unexpected sign in</h1>}/>
    </Routes></AuthProvider></MemoryRouter>
  );
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") },
  cacheDir: temporaryDirectory,
  plugins: [{
    name: "isolated-patient-record-claim-request", enforce: "pre",
    resolveId(id) {
      if (id === "/record-claim-fixture.jsx") return "/__record-claim-fixture.jsx";
    },
    load(id) {
      if (id === "/__record-claim-fixture.jsx") return entry;
      const normalized = id.replaceAll("\\", "/");
      if (normalized.endsWith("/contexts/AuthContext.jsx")) return `
        import React, {createContext,useCallback,useContext,useEffect,useState} from 'react';
        import {api,setApiAccessTokenProvider} from '/src/services/api.js';
        const Context=createContext(null);
        setApiAccessTokenProvider(async()=> 'fixture-current-session');
        export function AuthProvider({children}) {
          const [user,setUser]=useState({id:'fixture-account',role:'PATIENT',profileComplete:window.fixtureProfileComplete,pendingRecordClaim:window.fixturePendingRecordClaim});
          const refreshUser=useCallback(async()=>{
            const response=await api.get('/auth/me');
            setUser(response.data.user);
            return response.data.user;
          },[]);
          useEffect(()=>{window.fixtureUser=user},[user]);
          return <Context.Provider value={{user,refreshUser,loading:false,logout:async()=>{}}}>{children}</Context.Provider>;
        }
        export function useAuth(){return useContext(Context)}
      `;
      if (normalized.endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect} from 'react';
        export function useRealtimeRefresh(callback){
          useEffect(()=>{
            const listener=()=>callback();
            window.addEventListener('fixture:realtime',listener);
            return ()=>window.removeEventListener('fixture:realtime',listener);
          },[callback]);
        }
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (new URL(req.url, "http://fixture.test").pathname !== "/fixture") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/record-claim-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, hmr: false, fs: { allow: [root, temporaryDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

const details = {
  firstName: "Fixture", middleName: "", lastName: "Patient", suffix: "",
  dateOfBirth: "1990-01-01", contactNumber: "09123456789", gender: "Male",
  email: "patient@example.test", addressLine: "Fixture address",
  lastHospitalVisitDate: "", previousHospitalDoctor: "",
  id: "current-profile", needsCompletion: undefined, hasSavedSignupDetails: false, isExistingHospitalPatient: true,
};
const candidates = [
  {id: "fixture-counter-record", maskedName: "F. P.", birthYear: 1990, contactNumberSuffix: "6789", registeredOn: "January 2025", lastVisitMonth: "February 2025", matchReason: "NAME_DOB"},
  {id: "fixture-second-counter-record", maskedName: "F. R. P.", birthYear: 1990, contactNumberSuffix: "4321", registeredOn: "March 2025", lastVisitMonth: "April 2025", matchReason: "NAME_DOB"},
];
const noMatchMessage = "We could not find an available hospital record matching your saved details. Ask OPD staff for help at the counter.";
let browser;
try {
  await server.listen();
  browser = await chromium.launch({headless: true, channel: "chrome"});
  const url = "http://127.0.0.1:" + server.httpServer.address().port + "/fixture";

  async function fixture({failRequest = false, noMatch = false, multiple = false, missingStored = false, deferRequest = false, connected = false, pending = false, existingHospitalPatient = true, hasMatchingPreviousRecord = true} = {}) {
    const context = await browser.newContext();
    // Each page load must recover its details from the server, without a browser draft.
    await context.addInitScript(({pending, complete}) => {
      globalThis.localStorage.clear(); globalThis.sessionStorage.clear();
      globalThis.fixturePendingRecordClaim = pending;
      globalThis.fixtureProfileComplete = complete;
    }, {pending, complete: !missingStored});
    const calls = [], errors = [], unexpected = [], createdClaims = [];
    let claim = pending ? {id: "fixture-request", targetPatientId: candidates[0].id, status: "PENDING", submittedAt: "2026-11-02T01:00:00.000Z"} : null;
    let complete = !missingStored, pairing = null, releaseRequest, markRequestStarted;
    const requestStarted = new Promise(resolve => {markRequestStarted = resolve;});
    const pendingResponse = deferRequest ? new Promise(resolve => {releaseRequest = resolve;}) : null;
    let storedProfile = {...details, isExistingHospitalPatient: existingHospitalPatient, recordConnected: connected, hasMatchingPreviousRecord, ...(missingStored ? {id: "", needsCompletion: true, hasSavedSignupDetails: false, firstName: "", middleName: "", lastName: "", contactNumber: "", dateOfBirth: "", addressLine: ""} : {})};
    const user = () => ({id: "fixture-account", role: "PATIENT", profileComplete: complete, pendingRecordClaim: claim?.status === "PENDING"});
    await context.route("**/*", async route => {
      const request = route.request(), requestUrl = new URL(request.url());
      if (requestUrl.origin === "https://fonts.googleapis.com" && requestUrl.pathname === "/css2") return route.fulfill({contentType: "text/css", body: ""});
      assert.equal(requestUrl.hostname, "127.0.0.1", "Never contact live account, patient, or staff services.");
      if (!requestUrl.pathname.startsWith("/api/")) return route.continue();
      const call = {method: request.method(), path: requestUrl.pathname, body: request.postDataJSON(), authorization: request.headers().authorization};
      calls.push(call);
      const respond = (status, body) => route.fulfill({status, contentType: "application/json", body: JSON.stringify(body)});
      if (call.path === "/api/patient/appointments") return respond(200, {appointments: []});
      if (call.path === "/api/patient/queue") return respond(200, {queues: []});
      if (call.path === "/api/notifications") return respond(200, {notifications: [], unreadCount: 0});
      if (call.path === "/api/patient/medical-requests") return respond(200, {requests: []});
      if (call.path === "/api/auth/me") return respond(200, {user: user()});
      if (call.path === "/api/patient/profile" && call.method === "GET") return respond(200, {profile: {...storedProfile}});
      if (call.path === "/api/patient/profile" && call.method === "PUT") {
        storedProfile = {...storedProfile, ...call.body, hasSavedSignupDetails: true};
        return respond(409, {message: "A matching record was found.", details: {code: "PATIENT_RECORD_MATCH_FOUND", candidates}});
      }
      if (call.path === "/api/patient/record-claims/from-profile" && call.method === "POST") {
        assert.equal(call.authorization, "Bearer fixture-current-session");
        assert.deepEqual(Object.keys(call.body).sort(), call.body.targetPatientId ? ["targetPatientId"] : [], "Identity must come from the signed-in account's stored profile, never a repeated form body.");
        markRequestStarted();
        if (pendingResponse) await pendingResponse;
        if (failRequest) {
          failRequest = false;
          return respond(503, {message: "Request could not be sent. Please try again."});
        }
        if (missingStored) return respond(409, {message: "Complete your patient details first.", details: {code: "PATIENT_SIGNUP_DETAILS_REQUIRED"}});
        if (noMatch) return respond(409, {message: noMatchMessage, details: {code: "PATIENT_RECORD_MATCH_NOT_FOUND"}});
        if (multiple && !call.body.targetPatientId) return respond(409, {message: "More than one hospital record matches your saved details.", details: {code: "PATIENT_RECORD_MATCH_FOUND", candidates}});
        const targetPatientId = call.body.targetPatientId ?? candidates[0].id;
        assert.ok(candidates.some(candidate => candidate.id === targetPatientId), "A confirmation may select only a returned masked candidate.");
        claim = {id: "fixture-request", targetPatientId, status: "PENDING", submittedAt: "2026-11-02T01:00:00.000Z"};
        createdClaims.push({...claim});
        return respond(201, {message: "Your request was sent.", claim});
      }
      if (call.path === "/api/patient/record-claims" && call.method === "GET") return respond(200, {claims: claim ? [claim] : []});
      if (candidates.some(candidate => call.path === "/api/patient/record-claims/" + candidate.id) && call.method === "DELETE") {
        if (claim) claim.status = "DISMISSED";
        storedProfile.hasMatchingPreviousRecord = false;
        return respond(200, {claim});
      }
      if (call.path === "/api/patient/account-pairings/current") return respond(200, {pairing});
      if (call.path === "/api/patient/account-pairings/bind") {
        assert.deepEqual(call.body, {code: "0123456789AB"});
        pairing = {status: "BOUND"};
        return respond(200, {pairing});
      }
      unexpected.push(call.method + " " + call.path);
      return respond(500, {message: "Unexpected isolated fixture API request."});
    });
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    await page.clock.install();
    await page.goto(url);
    return {
      page, calls, errors, unexpected, createdClaims, requestStarted,
      requests: () => calls.filter(call => call.path === "/api/patient/record-claims/from-profile" && call.method === "POST"),
      profileWrites: () => calls.filter(call => call.path === "/api/patient/profile" && call.method === "PUT"),
      profileReads: () => calls.filter(call => call.path === "/api/patient/profile" && call.method === "GET"),
      releaseRequest: () => releaseRequest?.(),
      approve: () => {complete = true; storedProfile.recordConnected = true; if (claim) claim.status = "APPROVED"; pairing = {status: "CONSUMED"};},
      reject: () => {claim.status = "REJECTED"; claim.reviewNote = "Please return with the correct identification."; storedProfile.hasMatchingPreviousRecord = false;},
      changeEligibility: value => {storedProfile.hasMatchingPreviousRecord = value;},
      close: () => context.close(),
    };
  }

  function assertClean(test) {
    assert.deepEqual(test.errors, []);
    assert.deepEqual(test.unexpected, [], "Retired identity lookup and claim endpoints must never be called.");
  }

  const connectionDialog = test => test.page.getByRole("dialog", {name: "Connect hospital record", exact: true});
  const connectionIcon = test => test.page.getByRole("button", {name: "Connect hospital record", exact: true});
  async function openConnection(test) {
    const dialog = connectionDialog(test);
    if (!await dialog.isVisible()) {
      await expect(connectionIcon(test)).toBeVisible();
      await connectionIcon(test).click();
    }
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Keep using all patient features");
    return dialog;
  }
  async function requestCard(test) {
    const dialog = await openConnection(test);
    const send = dialog.getByRole("button", {name: "Send connection request", exact: true});
    await expect(send).toBeEnabled();
    await expect(dialog.locator("input")).toHaveCount(0);
    await expect(test.page.getByRole("heading", {name: "Find your hospital record", exact: true})).toHaveCount(0);
    return send;
  }
  async function expectPending(test) {
    const dialog = connectionDialog(test);
    await expect(dialog.getByRole("heading", {name: "Your previous record is awaiting verification", exact: true})).toBeVisible();
    await expect(dialog.getByRole("button", {name: "Withdraw request", exact: true})).toBeEnabled();
    await expect.poll(() => test.page.evaluate(() => globalThis.fixtureUser.pendingRecordClaim)).toBe(true);
    await expect(test.page.getByRole("heading", {name: "Your details", exact: true})).toBeVisible();
  }
  async function sendUnique(test) {
    await (await requestCard(test)).click();
    await expectPending(test);
    assert.deepEqual(test.requests().at(-1).body, {});
    assert.equal(test.requests().at(-1).authorization, "Bearer fixture-current-session");
    assert.equal(test.createdClaims.length, 1);
  }
  async function expectConnectedProfile(test) {
    await expect(test.page.getByRole("heading", {name: "Your details", exact: true})).toBeVisible();
    await expect(test.page.getByRole("region", {name: "Your details", exact: true}).getByText("Fixture Patient", {exact: true})).toBeVisible();
    await expect(test.page.getByRole("button", {name: "Edit profile", exact: true})).toBeVisible();
    await expect(connectionIcon(test)).toHaveCount(0);
    await expect(connectionDialog(test)).toHaveCount(0);
    await expect(test.page.getByRole("heading", {name: "Connect your previous record", exact: true})).toHaveCount(0);
    await expect(test.page.getByLabel("Code from OPD staff", {exact: true})).toHaveCount(0);
  }

  for (const existingHospitalPatient of [false, true]) {
    const unmatched = await fixture({existingHospitalPatient, hasMatchingPreviousRecord: false});
    try {
      for (let load = 0; load < 2; load += 1) {
        if (load) await unmatched.page.reload();
        await expect(unmatched.page.getByRole("heading", {name: "Your details", exact: true})).toBeVisible();
        await expect.poll(() => unmatched.calls.filter(call => call.path === "/api/patient/record-claims").length).toBeGreaterThan(load);
        await expect(connectionIcon(unmatched)).toHaveCount(0);
        await expect(connectionDialog(unmatched)).toHaveCount(0);
      }
      unmatched.changeEligibility(true);
      await unmatched.page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("eopd:patient-profile-updated")));
      await expect(connectionIcon(unmatched)).toBeVisible();
      unmatched.changeEligibility(false);
      await unmatched.page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("fixture:realtime")));
      await expect(connectionIcon(unmatched)).toHaveCount(0);
      assert.equal(unmatched.requests().length, 0); assert.equal(unmatched.profileWrites().length, 0);
      assertClean(unmatched);
    } finally {await unmatched.close();}
  }

  for (const missingStored of [false, true]) {
    const pending = await fixture({pending: true, missingStored, hasMatchingPreviousRecord: false});
    try {
      const dialog = await openConnection(pending);
      await expect(dialog.getByRole("heading", {name: "Your previous record is awaiting verification", exact: true})).toBeVisible();
      await expect(dialog.getByRole("button", {name: "Withdraw request", exact: true})).toBeEnabled();
      await dialog.getByRole("button", {name: "I already have a code", exact: true}).click();
      await expect(dialog.getByLabel("Code from OPD staff", {exact: true})).toBeEnabled();
      await expect(pending.page.getByRole("form", {name: "Patient information", exact: true})).toHaveCount(0);
      assert.equal(pending.requests().length, 0); assert.equal(pending.profileWrites().length, 0);
      assertClean(pending);
    } finally {await pending.close();}
  }

  const alreadyConnected = await fixture({connected: true});
  try {
    await expectConnectedProfile(alreadyConnected);
    await alreadyConnected.page.reload();
    await expectConnectedProfile(alreadyConnected);
    await alreadyConnected.page.getByRole("button", {name: "Edit profile", exact: true}).click();
    await expect(alreadyConnected.page.getByRole("form", {name: "Patient information", exact: true})).toBeVisible();
    await expect(alreadyConnected.page.getByLabel("First name", {exact: true})).toHaveValue("Fixture");
    await alreadyConnected.page.getByRole("button", {name: "Cancel", exact: true}).click();
    await expectConnectedProfile(alreadyConnected);
    assert.equal(alreadyConnected.profileWrites().length, 0); assertClean(alreadyConnected);
  } finally {await alreadyConnected.close();}

  const durable = await fixture();
  try {
    await expect(connectionIcon(durable)).toBeVisible();
    await expect(connectionDialog(durable)).toHaveCount(0);
    const notificationBounds = await durable.page.getByRole("button", {name: "Notifications", exact: true}).boundingBox();
    const iconBounds = await connectionIcon(durable).boundingBox();
    assert.ok(notificationBounds && iconBounds && iconBounds.x > notificationBounds.x && iconBounds.x - notificationBounds.x < 70, "The record icon belongs immediately next to notifications.");
    await expect(durable.page.getByRole("heading", {name: "Connect your previous record", exact: true})).toHaveCount(0);
    await requestCard(durable);
    await durable.page.keyboard.press("Escape");
    await expect(connectionDialog(durable)).toHaveCount(0);
    await expect(connectionIcon(durable)).toBeFocused();
    await durable.page.reload();
    await requestCard(durable);
    await expect(connectionDialog(durable).getByRole("button", {name: "Close", exact: true})).toBeFocused();
    await durable.page.keyboard.press("Shift+Tab");
    await expect(connectionDialog(durable).getByRole("button", {name: "I already have a code", exact: true})).toBeFocused();
    await durable.page.keyboard.press("Tab");
    await expect(connectionDialog(durable).getByRole("button", {name: "Close", exact: true})).toBeFocused();
    await durable.page.keyboard.press("Shift+Tab");
    await durable.page.keyboard.press("Enter");
    await expect(connectionDialog(durable).getByLabel("Code from OPD staff", {exact: true})).toBeEnabled();
    assert.ok(await durable.page.evaluate(() => Boolean(globalThis.document.activeElement.closest('[role="dialog"]'))), "Entering the code view keeps keyboard focus in the dialog while status loads.");
    await durable.page.keyboard.press("Tab");
    assert.ok(await durable.page.evaluate(() => Boolean(globalThis.document.activeElement.closest('[role="dialog"]'))), "Switching to code entry keeps keyboard focus in the dialog.");
    await durable.page.keyboard.press("Escape");
    await expect(connectionDialog(durable)).toHaveCount(0);
    await expect(connectionIcon(durable)).toBeFocused();
    await requestCard(durable);
    await connectionDialog(durable).getByRole("button", {name: "I already have a code", exact: true}).click();
    await connectionDialog(durable).getByRole("button", {name: "Back to request", exact: true}).focus();
    await durable.page.keyboard.press("Enter");
    await expect(connectionDialog(durable).getByRole("button", {name: "Send connection request", exact: true})).toBeFocused();
    await durable.page.keyboard.press("Escape");
    await expect(connectionIcon(durable)).toBeFocused();
    await requestCard(durable);
    await durable.page.setViewportSize({width: 320, height: 844});
    assert.ok(await durable.page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), "The header and dialog fit a 320px screen.");
    for (const label of ["Send connection request", "I already have a code"]) {
      const action = connectionDialog(durable).getByRole("button", {name: label, exact: true});
      await action.scrollIntoViewIfNeeded();
      const bounds = await action.boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 320, label + " stays inside the screen.");
    }
    await durable.page.screenshot({path: path.join(temporaryDirectory, "record-connection-mobile.png"), fullPage: true});
    await durable.page.setViewportSize({width: 1440, height: 1000});
    await durable.page.screenshot({path: path.join(temporaryDirectory, "record-connection-desktop.png"), fullPage: true});
    await sendUnique(durable);
    await connectionDialog(durable).getByRole("button", {name: "Close", exact: true}).click();
    // Pending verification must not change normal route access or reopen a blocking dialog.
    const navigation = durable.page.getByRole("navigation", {name: "Primary navigation", exact: true});
    for (const [name, heading] of [["Dashboard", "Patient dashboard"], ["Doctors", "doctors"], ["My visits", "appointments"], ["Certificates & Requests", "medical-requests"], ["Payments", "payments"]]) {
      await navigation.getByRole("link", {name, exact: true}).click();
      await expect(durable.page.getByRole("heading", {name: heading, exact: true})).toBeVisible();
      await expect(connectionDialog(durable)).toHaveCount(0);
      await expect(connectionIcon(durable)).toBeVisible();
    }
    await openConnection(durable);
    await expect(connectionDialog(durable)).toContainText("Your previous record is awaiting verification");
    durable.approve();
    await durable.page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("fixture:realtime")));
    await expect(connectionIcon(durable)).toHaveCount(0);
    await expect(connectionDialog(durable)).toHaveCount(0);
    await expect(durable.page.getByRole("heading", {name: "payments", exact: true})).toBeVisible();
    assert.equal(durable.profileWrites().length, 0); assertClean(durable);
  } finally {await durable.close();}

  const automatic = await fixture();
  try {
    await sendUnique(automatic);
    automatic.approve();
    await automatic.page.clock.fastForward(15001);
    await expectConnectedProfile(automatic);
    assertClean(automatic);
  } finally {await automatic.close();}

  for (const decision of ["withdraw", "reject"]) {
    const test = await fixture();
    try {
      await sendUnique(test);
      if (decision === "withdraw") await connectionDialog(test).getByRole("button", {name: "Withdraw request", exact: true}).click();
      else { test.reject(); await test.page.clock.fastForward(15001); }
      await expect(connectionIcon(test)).toHaveCount(0);
      await expect(connectionDialog(test)).toHaveCount(0);
      await expect(test.page.getByRole("heading", {name: "Your details", exact: true})).toBeVisible();
      assert.equal(test.profileWrites().length, 0); assert.equal(test.requests().length, 1); assertClean(test);
    } finally {await test.close();}
  }

  const failed = await fixture({failRequest: true});
  try {
    await (await requestCard(failed)).click();
    await expect(connectionDialog(failed).getByRole("alert")).toHaveText("Request could not be sent. Please try again.");
    assert.equal(failed.createdClaims.length, 0);
    await sendUnique(failed);
    assert.equal(failed.requests().length, 2); assert.equal(failed.profileWrites().length, 0); assertClean(failed);
  } finally {await failed.close();}

  const doubleClicked = await fixture({deferRequest: true});
  try {
    await (await requestCard(doubleClicked)).dblclick();
    await doubleClicked.requestStarted;
    assert.equal(doubleClicked.requests().length, 1);
    await expect(connectionDialog(doubleClicked).getByRole("button", {name: "Sending request...", exact: true})).toBeDisabled();
    doubleClicked.releaseRequest();
    await expectPending(doubleClicked);
    assert.equal(doubleClicked.requests().length, 1); assertClean(doubleClicked);
  } finally {await doubleClicked.close();}

  for (const cancelled of [false, true]) {
    const multiple = await fixture({multiple: true});
    try {
      await (await requestCard(multiple)).click();
      const dialog = multiple.page.getByRole("dialog", {name: "Is this your hospital record?", exact: true});
      await expect(dialog).toBeVisible();
      await expect(multiple.page.getByRole("dialog")).toHaveCount(1);
      for (const candidate of candidates) await expect(dialog).toContainText(candidate.maskedName);
      await expect(dialog).not.toContainText(details.contactNumber);
      if (cancelled) {
        await dialog.getByRole("button", {name: "Close", exact: true}).click();
        await requestCard(multiple);
        assert.equal(multiple.requests().length, 1); assert.equal(multiple.createdClaims.length, 0);
      } else {
        await dialog.getByRole("listitem").nth(1).getByRole("button", {name: "Connect my previous record", exact: true}).click();
        await expectPending(multiple);
        assert.equal(multiple.requests().length, 2);
        assert.deepEqual(multiple.requests()[1].body, {targetPatientId: candidates[1].id});
        assert.equal(multiple.createdClaims[0].targetPatientId, candidates[1].id);
      }
      assert.equal(multiple.profileWrites().length, 0); assertClean(multiple);
    } finally {await multiple.close();}
  }

  const noMatch = await fixture({noMatch: true});
  try {
    await (await requestCard(noMatch)).click();
    await expect(connectionDialog(noMatch).getByRole("alert")).toHaveText(noMatchMessage);
    assert.equal(noMatch.createdClaims.length, 0); assertClean(noMatch);
  } finally {await noMatch.close();}

  const missing = await fixture({missingStored: true, hasMatchingPreviousRecord: false});
  try {
    await expect(missing.page.getByRole("heading", {name: "Your details", exact: true})).toBeVisible();
    await expect(connectionIcon(missing)).toHaveCount(0);
    await expect(missing.page.getByRole("form", {name: "Patient information", exact: true})).toHaveCount(0);
    await missing.page.getByRole("button", {name: "Edit profile", exact: true}).click();
    await expect(missing.page.getByLabel("First name", {exact: true})).toHaveValue("");
    assert.equal(missing.profileWrites().length, 0); assert.equal(missing.requests().length, 0); assertClean(missing);
  } finally {await missing.close();}

  const counter = await fixture();
  try {
    await openConnection(counter);
    const dialog = connectionDialog(counter);
    await dialog.getByRole("button", {name: "I already have a code", exact: true}).click();
    await dialog.getByLabel("Code from OPD staff", {exact: true}).fill("0123-4567-89AB");
    await dialog.getByRole("button", {name: "Use this code", exact: true}).click();
    await expect(dialog.getByText("Your account is presented. Wait for OPD staff to check your ID and confirm the connection.", {exact: true})).toBeVisible();
    counter.approve();
    await counter.page.clock.fastForward(15001);
    await expectConnectedProfile(counter);
    assert.equal(counter.requests().length, 0); assert.equal(counter.profileWrites().length, 0); assertClean(counter);
  } finally {await counter.close();}

  console.log("PASS: header connection icon only for matched/pending patients, no profile card, accessible desktop/mobile dialog, request/code/withdrawal/retry/multiple-match flows, single POST on double click, realtime/poll/profile-event refresh, connected icon removal, and all patient routes stay available. Screenshots: " + temporaryDirectory);
} finally {
  await browser?.close();
  await server.close();
}
