// Run from the repository root: node tests/browser/patient-signup-dashboard.test.mjs
import assert from "node:assert/strict";
import console from "node:console";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const entry = `
  import React, {useEffect} from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter, Route, Routes, useLocation} from 'react-router-dom';
  import {AuthProvider,useAuth} from '/src/contexts/AuthContext.jsx';
  import {SignUpPage} from '/src/pages/auth/SignUpPage.jsx';
  import {ProtectedRoute} from '/src/routes/ProtectedRoute.jsx';
  function Trace(){
    const location=useLocation();
    const {user,loading}=useAuth();
    useEffect(()=>{window.fixtureRoutes.push(location.pathname)},[location.pathname]);
    useEffect(()=>{if(user) window.fixtureUsers.push({id:user.id,profileComplete:user.profileComplete,mfa:user.mfa,loading})},[user,loading]);
    return null;
  }
  createRoot(document.getElementById('root')).render(
    <MemoryRouter initialEntries={['/signup']}><AuthProvider><Trace/><Routes>
      <Route path="/signup" element={<SignUpPage/>}/>
      <Route element={<ProtectedRoute allowedRoles={['PATIENT']}/> }>
        <Route path="/patient/profile" element={<h1>Patient profile setup fallback</h1>}/>
        <Route path="/patient/dashboard" element={<h1>Patient dashboard</h1>}/>
      </Route>
      <Route path="/account/mfa-enrollment" element={<h1>Authenticator enrollment</h1>}/>
    </Routes></AuthProvider></MemoryRouter>
  );
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  define: {
    "import.meta.env.VITE_PATIENT_SIGNUP_EMAIL_CODE_ENABLED": JSON.stringify("true"),
    "import.meta.env.VITE_API_URL": JSON.stringify("/api"),
  },
  cacheDir: path.join(root, "node_modules/.cache/patient-signup-dashboard-browser"),
  plugins: [{
    name: "isolated-patient-signup-dashboard", enforce: "pre",
    resolveId(id) {
      if (["/patient-dashboard-fixture.jsx", "/__patient-dashboard-fixture.jsx"].includes(id)) return "/__patient-dashboard-fixture.jsx";
    },
    load(id) {
      if (id === "/__patient-dashboard-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/config/supabase.js")) return `
        const listeners=new Set();
        export const isSupabaseConfigured=true;
        const notify=(event,session)=>listeners.forEach(callback=>callback(event,session));
        window.fixtureSignOut=()=>{window.fixtureSession=null;notify('SIGNED_OUT',null)};
        export const supabase={auth:{
          getSession:async()=>({data:{session:window.fixtureSession}}),
          onAuthStateChange:(callback)=>{listeners.add(callback);return {data:{listener:null,subscription:{unsubscribe:()=>listeners.delete(callback)}}}},
          signUp:async(input)=>{window.fixtureAuth.push({type:'signup',input});return {data:{session:null},error:null}},
          verifyOtp:async(input)=>{
            window.fixtureAuth.push({type:'verify',input});
            if(input.token!=='00123456') return {data:{session:null},error:{message:'Invalid verification code'}};
            window.fixtureSession={access_token:'fixture-access-token',refresh_token:'fixture-refresh-token',user:{id:'fixture-auth-patient'}};
            notify('SIGNED_IN',window.fixtureSession);
            return {data:{session:window.fixtureSession},error:null};
          },
          signOut:async()=>{window.fixtureSignOut();return {error:null}},
        }};
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (new URL(req.url, "http://fixture.test").pathname !== "/signup") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><body><div id="root"></div><script type="module" src="/patient-dashboard-fixture.jsx"></script></body></html>'));
      });
    },
  }, react()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, hmr: false, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

const details = {
  firstName: "Fixture", middleName: "", lastName: "Patient", suffix: "",
  dateOfBirth: "1990-01-01", contactNumber: "09123456789", gender: "MALE",
  addressLine: "Fixture address", city: "Balayan", province: "Batangas", postalCode: "4213",
};
const mfa = { enrolled: false, sessionVerified: false, accessBlocked: false };
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const url = `http://127.0.0.1:${server.httpServer.address().port}/signup`;

  async function fixture({ choice = "new", complete = false, noDraft = false, blocked = false, failure = null, gate = false } = {}) {
    const context = await browser.newContext();
    const errors = [];
    const calls = [];
    let created = complete;
    let profileComplete = complete;
    let completedWrites = 0;
    let releaseWrite;
    const writeGate = gate ? new Promise((resolve) => { releaseWrite = resolve; }) : Promise.resolve();
    const user = () => ({ id: "fixture-patient", email: "patient@example.test", role: "PATIENT", profileComplete, pendingRecordClaim: false });
    await context.addInitScript(({ fixtureDetails, patientChoice, seedSession, accessBlocked }) => {
      globalThis.fixtureRoutes = [];
      globalThis.fixtureUsers = [];
      globalThis.fixtureAuth = [];
      globalThis.fixtureSession = seedSession
        ? {access_token: "fixture-access-token", user: {id: "fixture-auth-patient"}} : null;
      if (!seedSession) globalThis.sessionStorage.setItem("eopd_patient_signup_draft", JSON.stringify({
        choice: patientChoice, details: fixtureDetails, createdAt: Date.now(), boundUserId: null,
      }));
      if (seedSession || accessBlocked) {
        globalThis.sessionStorage.setItem("eopd_supabase_auth_mode", "sign-up");
        globalThis.sessionStorage.setItem("eopd_signup_terms_accepted", "true");
      }
      globalThis.open = () => { throw new Error("Signup must stay in its original tab."); };
    }, { fixtureDetails: details, patientChoice: choice, seedSession: noDraft, accessBlocked: blocked });
    await context.route("**/*", async (route) => {
      const request = route.request();
      const requestUrl = new URL(request.url());
      assert.equal(requestUrl.hostname, "127.0.0.1", "The fixture must never contact live services.");
      if (!requestUrl.pathname.startsWith("/api/")) return route.continue();
      const call = {method: request.method(), path: requestUrl.pathname, body: request.postDataJSON(), authorization: request.headers().authorization};
      calls.push(call);
      const respond = (status, body) => route.fulfill({status, contentType: "application/json", body: JSON.stringify(body)});
      if (call.path === "/api/auth/supabase/sync") {
        const createdDuringSync = !created;
        created = true;
        return respond(200, {user: {...user(), mfa: {...mfa, accessBlocked: blocked}}, createdDuringSync});
      }
      if (call.path === "/api/patient/profile" && call.method === "PUT") {
        await writeGate;
        if (failure) {
          const nextFailure = failure;
          if (nextFailure.status === 500) failure = null;
          return respond(nextFailure.status, {message: nextFailure.message, details: {code: nextFailure.code}});
        }
        completedWrites += 1;
        profileComplete = true;
        return respond(200, {profile: {id: "fixture-record", ...call.body, needsCompletion: false}});
      }
      if (call.path === "/api/auth/me") return respond(200, {user: user()});
      throw new Error(`Unexpected fixture API request: ${call.method} ${call.path}`);
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url);
    return {
      page, calls, errors, writes: () => calls.filter((call) => call.path === "/api/patient/profile"),
      completedWrites: () => completedWrites,
      release: () => releaseWrite?.(),
      close: async () => { releaseWrite?.(); await context.close(); },
    };
  }

  async function verifySignup(test) {
    await test.page.getByLabel("Email address", {exact: true}).fill("patient@example.test");
    await test.page.getByLabel("Password", {exact: true}).fill("fixture-signup-password");
    await test.page.getByLabel("Confirm password", {exact: true}).fill("fixture-signup-password");
    await test.page.getByRole("checkbox").check();
    await test.page.getByRole("button", {name: "Send verification code", exact: true}).click();
    await test.page.getByLabel("Verification code", {exact: true}).fill("00123456");
    await test.page.getByRole("button", {name: "Verify email", exact: true}).click();
  }

  for (const choice of ["new", "old"]) {
    const test = await fixture({choice, gate: true});
    try {
      await verifySignup(test);
      await expect.poll(() => test.writes().length).toBe(1);
      assert.equal(await test.page.getByRole("heading", {name: "Patient dashboard", exact: true}).count(), 0);
      assert.deepEqual(await test.page.evaluate(() => globalThis.fixtureUsers), [], "Do not publish an incomplete signup user while saving.");
      assert.equal((await test.page.evaluate(() => globalThis.fixtureRoutes)).includes("/patient/profile"), false);
      assert.deepEqual(test.writes()[0].body, {...details, needsCompletion: true, isExistingHospitalPatient: choice === "old"});
      assert.equal(test.writes()[0].authorization, "Bearer fixture-access-token");
      test.release();
      await expect(test.page.getByRole("heading", {name: "Patient dashboard", exact: true})).toBeVisible();
      assert.equal(test.writes().length, 1, "SIGNED_IN plus explicit completion must share one profile save.");
      assert.equal((await test.page.evaluate(() => globalThis.fixtureRoutes)).includes("/patient/profile"), false);
      const published = await test.page.evaluate(() => globalThis.fixtureUsers);
      assert.ok(published.length > 0 && published.every((entry) => entry.profileComplete));
      assert.deepEqual(published.at(-1).mfa, mfa, "Keep sync MFA assurance when /auth/me omits it.");
      assert.equal(test.calls.find((call) => call.path === "/api/auth/me").authorization, "Bearer fixture-access-token");
      assert.equal(await test.page.evaluate(() => globalThis.sessionStorage.getItem("eopd_patient_signup_draft")), null);
      assert.deepEqual(test.errors, []);
    } finally { await test.close(); }
  }

  const complete = await fixture({complete: true});
  try {
    await verifySignup(complete);
    await expect(complete.page.getByRole("heading", {name: "Patient dashboard", exact: true})).toBeVisible();
    assert.equal(complete.writes().length, 0, "Signing up against an existing complete identity must not overwrite its record.");
    assert.deepEqual(complete.errors, []);
  } finally { await complete.close(); }

  const transient = await fixture({failure: {status: 500, message: "Profile save is temporarily unavailable."}});
  try {
    await verifySignup(transient);
    await expect(transient.page.getByRole("alert")).toContainText("Profile save is temporarily unavailable.");
    assert.ok(await transient.page.evaluate(() => globalThis.sessionStorage.getItem("eopd_patient_signup_draft")));
    assert.equal(await transient.page.evaluate(() => globalThis.sessionStorage.getItem("eopd_supabase_auth_mode")), "sign-up");
    await transient.page.getByRole("button", {name: "Continue account setup", exact: true}).click();
    await expect(transient.page.getByRole("heading", {name: "Patient dashboard", exact: true})).toBeVisible();
    assert.equal(transient.writes().length, 2);
    assert.equal(await transient.page.evaluate(() => globalThis.fixtureAuth.filter((action) => action.type === "verify").length), 1);
    assert.deepEqual(transient.errors, []);
  } finally { await transient.close(); }

  const conflict = await fixture({failure: {status: 409, message: "Record match requires review.", code: "PATIENT_RECORD_MATCH_FOUND"}});
  try {
    await verifySignup(conflict);
    await expect(conflict.page.getByRole("heading", {name: "Patient profile setup fallback", exact: true})).toBeVisible();
    assert.equal(conflict.writes().length, 1);
    assert.ok(await conflict.page.evaluate(() => globalThis.sessionStorage.getItem("eopd_patient_signup_draft")));
    assert.equal(await conflict.page.getByRole("heading", {name: "Patient dashboard", exact: true}).count(), 0);
    assert.deepEqual(conflict.errors, []);
  } finally { await conflict.close(); }

  for (const [options, heading] of [
    [{noDraft: true}, "Patient profile setup fallback"],
    [{blocked: true}, "Authenticator enrollment"],
  ]) {
    const test = await fixture(options);
    try {
      if (!options.noDraft) await verifySignup(test);
      await expect(test.page.getByRole("heading", {name: heading, exact: true})).toBeVisible();
      assert.equal(test.writes().length, 0, "Missing draft or blocked assurance must retain its existing setup gate.");
      assert.deepEqual(test.errors, []);
    } finally { await test.close(); }
  }

  const stale = await fixture({gate: true});
  try {
    await verifySignup(stale);
    await expect.poll(() => stale.writes().length).toBe(1);
    await stale.page.evaluate(() => {
      globalThis.fixtureSignOut();
      globalThis.sessionStorage.setItem("eopd_patient_signup_draft", JSON.stringify({
        choice: "old", details: {firstName: "Another"}, createdAt: Date.now(), boundUserId: "another-patient",
      }));
    });
    stale.release();
    await expect(stale.page.getByRole("alert")).toContainText(/sign-in|session/i);
    assert.equal(stale.calls.filter((call) => call.path === "/api/auth/me").length, 0);
    assert.equal(await stale.page.getByRole("heading", {name: "Patient dashboard", exact: true}).count(), 0);
    assert.equal(JSON.parse(await stale.page.evaluate(() => globalThis.sessionStorage.getItem("eopd_patient_signup_draft"))).boundUserId, "another-patient");
    assert.deepEqual(await stale.page.evaluate(() => globalThis.fixtureUsers), []);
    assert.deepEqual(stale.errors, []);
  } finally { await stale.close(); }

  console.log("Patient signup dashboard checks passed: complete profile before navigation, one write, new/old choice, MFA retention, retry, conflicts, missing draft, and stale session.");
} finally {
  await browser?.close();
  await server.close();
}
