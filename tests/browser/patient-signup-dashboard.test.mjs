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
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const entry = `
  import React, {useEffect} from 'react';
  import {createRoot} from 'react-dom/client';
  import {BrowserRouter, Route, Routes, useLocation} from 'react-router-dom';
  import {AuthProvider,useAuth} from '/src/contexts/AuthContext.jsx';
  import {SignUpPage} from '/src/pages/auth/SignUpPage.jsx';
  import {AuthCompletePage} from '/src/pages/auth/SupabaseSecurityPages.jsx';
  import {ProtectedRoute} from '/src/routes/ProtectedRoute.jsx';
  import '/src/styles.css';
  function Trace(){
    const location=useLocation();
    const {user,loading}=useAuth();
    useEffect(()=>{window.fixtureRoutes.push(location.pathname)},[location.pathname]);
    useEffect(()=>{if(user) window.fixtureUsers.push({id:user.id,profileComplete:user.profileComplete,mfa:user.mfa,loading})},[user,loading]);
    return null;
  }
  createRoot(document.getElementById('root')).render(
    <BrowserRouter><AuthProvider><Trace/><Routes>
      <Route path="/signup" element={<SignUpPage/>}/>
      <Route path="/auth/complete" element={<AuthCompletePage/>}/>
      <Route element={<ProtectedRoute allowedRoles={['PATIENT']}/> }>
        <Route path="/patient/profile" element={<h1>Patient profile setup fallback</h1>}/>
        <Route path="/patient/dashboard" element={<h1>Patient dashboard</h1>}/>
      </Route>
      <Route path="/account/mfa-enrollment" element={<h1>Authenticator enrollment</h1>}/>
    </Routes></AuthProvider></BrowserRouter>
  );
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  define: {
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
        window.fixtureEmitStoredSession=()=>notify('SIGNED_IN',window.fixtureSession);
        const acceptCallback=async(type)=>{
          window.fixtureAuth.push({type});
          if(window.fixtureDelayCallback) await new Promise(resolve=>{window.fixtureReleaseCallback=resolve});
          if(window.fixtureRejectCallback) return {data:{session:null},error:{message:'Callback exchange failed'}};
          window.fixtureSession={access_token:'fixture-access-token',user:{id:'fixture-auth-patient',email:window.fixtureIdentityEmail}};
          notify('SIGNED_IN',window.fixtureSession);
          return {data:{session:window.fixtureSession},error:null};
        };
        export const supabase={auth:{
          getSession:async()=>({data:{session:window.fixtureSession}}),
          onAuthStateChange:(callback)=>{listeners.add(callback);return {data:{listener:null,subscription:{unsubscribe:()=>listeners.delete(callback)}}}},
          signUp:async(input)=>{window.fixtureAuth.push({type:'signup',input});return {data:{session:null},error:null}},
          verifyOtp:async(input)=>{
            window.fixtureAuth.push({type:'verify',input});
            if(input.token!=='00123456') return {data:{session:null},error:{message:'Invalid verification code'}};
            window.fixtureSession={access_token:'fixture-access-token',refresh_token:'fixture-refresh-token',user:{id:'fixture-auth-patient',email:window.fixtureIdentityEmail}};
            notify('SIGNED_IN',window.fixtureSession);
            return {data:{session:window.fixtureSession},error:null};
          },
          signOut:async()=>{window.fixtureSignOut();return {error:null}},
          exchangeCodeForSession:async()=>acceptCallback('exchange'),
          setSession:async()=>acceptCallback('fragment'),
        }};
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!["/signup", "/auth/complete"].includes(new URL(req.url, "http://fixture.test").pathname)) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><body><div id="root"></div><script type="module" src="/patient-dashboard-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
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

  async function fixture({ choice = "new", complete = false, existing = false, pendingClaim = false,
    persistAtSync = false, identityEmail = "patient@example.test", syncFailure = false,
    noDraft = false, oauth = false, callbackFragment = false, missingCallback = false, delayCallback = false,
    rejectCallback = false, blocked = false, failure = null, gate = false, resumeVerification = false } = {}) {
    const context = await browser.newContext();
    const errors = [];
    const calls = [];
    let created = complete || existing;
    let profileComplete = complete;
    let completedWrites = 0;
    let releaseWrite;
    const writeGate = gate ? new Promise((resolve) => { releaseWrite = resolve; }) : Promise.resolve();
    const user = () => ({ id: "fixture-patient", email: identityEmail, role: "PATIENT", profileComplete, pendingRecordClaim: pendingClaim });
    await context.addInitScript(({ fixtureDetails, patientChoice, seedSession, oauthCallback,
      holdCallback, failCallback, accessBlocked, accountEmail, restoreVerification }) => {
      globalThis.fixtureRoutes = [];
      globalThis.fixtureUsers = [];
      globalThis.fixtureAuth = [];
      globalThis.fixtureIdentityEmail = accountEmail;
      globalThis.fixtureDelayCallback = holdCallback;
      globalThis.fixtureRejectCallback = failCallback;
      globalThis.fixtureSession = oauthCallback
        ? {access_token: "previous-account-token", user: {id: "previous-auth-user", email: "previous@example.test"}}
        : seedSession ? {access_token: "fixture-access-token", user: {id: "fixture-auth-patient", email: accountEmail}} : null;
      if (!seedSession) globalThis.sessionStorage.setItem("eopd_patient_signup_draft", JSON.stringify({
        choice: patientChoice, details: fixtureDetails, createdAt: Date.now(), boundUserId: null,
        ...(oauthCallback ? {oauthStartedAt: Date.now()} : {}),
      }));
      if (seedSession || oauthCallback || accessBlocked) {
        globalThis.sessionStorage.setItem("eopd_supabase_auth_mode", "sign-up");
        globalThis.sessionStorage.setItem("eopd_signup_terms_accepted", "true");
      }
      if (restoreVerification && !globalThis.sessionStorage.getItem("eopd_patient_signup_verification")) {
        const draft = JSON.parse(globalThis.sessionStorage.getItem("eopd_patient_signup_draft"));
        globalThis.sessionStorage.setItem("eopd_patient_signup_verification", JSON.stringify({
          email: accountEmail, requestedAt: Date.now(), draftCreatedAt: draft.createdAt,
        }));
        globalThis.sessionStorage.setItem("eopd_supabase_auth_mode", "sign-up");
        globalThis.sessionStorage.setItem("eopd_signup_terms_accepted", "true");
        globalThis.fixtureSession = {
          access_token: "fixture-access-token",
          user: {id: "fixture-auth-patient", email: accountEmail, email_confirmed_at: new Date().toISOString()},
        };
      }
      globalThis.open = () => { throw new Error("Signup must stay in its original tab."); };
    }, { fixtureDetails: details, patientChoice: choice, seedSession: noDraft, oauthCallback: oauth,
      holdCallback: delayCallback, failCallback: rejectCallback,
      accessBlocked: blocked, accountEmail: identityEmail, restoreVerification: resumeVerification });
    await context.route("**/*", async (route) => {
      const request = route.request();
      const requestUrl = new URL(request.url());
      assert.equal(requestUrl.hostname, "127.0.0.1", "The fixture must never contact live services.");
      if (!requestUrl.pathname.startsWith("/api/")) return route.continue();
      const call = {method: request.method(), path: requestUrl.pathname, body: request.postDataJSON(), authorization: request.headers().authorization};
      calls.push(call);
      const respond = (status, body) => route.fulfill({status, contentType: "application/json", body: JSON.stringify(body)});
      if (call.path === "/api/auth/supabase/sync") {
        if (!created && call.body.termsAccepted !== true) {
          return respond(403, {message: "Accept the Terms and Conditions and Privacy Notice before creating an account."});
        }
        const createdDuringSync = !created;
        created = true;
        if (persistAtSync && call.body.signupProfile && !blocked) profileComplete = true;
        if (syncFailure) {
          syncFailure = false;
          return respond(500, {message: "Account sync response was interrupted."});
        }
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
    await context.route("https://fonts.googleapis.com/**", (route) => route.abort());
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    const callbackPath = missingCallback ? "/auth/complete?mode=sign-up" : callbackFragment
      ? "/auth/complete?mode=sign-up#access_token=callback-access&refresh_token=callback-refresh"
      : "/auth/complete?mode=sign-up&code=fixture-code";
    await page.goto(oauth ? new URL(callbackPath, url).toString() : url);
    return {
      page, calls, errors, writes: () => calls.filter((call) => call.path === "/api/patient/profile"),
      completedWrites: () => completedWrites,
      release: () => releaseWrite?.(),
      close: async () => { releaseWrite?.(); await context.close(); },
    };
  }

  async function acceptSignupTerms(test) {
    const reader = test.page.getByRole("dialog", {name: "Terms and Conditions and Privacy Notice", exact: true});
    await expect(reader).toBeVisible();
    await reader.getByRole("region", {name: "Legal documents", exact: true})
      .evaluate((area) => { area.scrollTop = area.scrollHeight; });
    await reader.getByRole("button", {
      name: "I have read the Terms and Conditions and Privacy Notice", exact: true,
    }).click();
    await expect(reader).toHaveCount(0);
    await expect(test.page.getByRole("checkbox")).not.toBeChecked();
    await test.page.getByRole("checkbox").check();
  }

  async function verifySignup(test) {
    await acceptSignupTerms(test);
    await test.page.getByLabel("Email address", {exact: true}).fill("patient@example.test");
    await test.page.getByLabel("Password", {exact: true}).fill("Fixture-signup-password1!");
    await test.page.getByLabel("Confirm password", {exact: true}).fill("Fixture-signup-password1!");
    await test.page.getByRole("button", {name: "Send verification code", exact: true}).click();
    await test.page.getByLabel("Verification code", {exact: true}).fill("00123456");
    await test.page.getByRole("button", {name: "Create Account", exact: true}).click();
  }

  for (const choice of ["new", "old"]) {
    const test = await fixture({choice, gate: true});
    try {
      await verifySignup(test);
      await expect.poll(() => test.writes().length).toBe(1);
      assert.equal(test.calls.find((call) => call.path === "/api/auth/supabase/sync").body.termsAccepted, true);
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

  // The real sync now saves patient details before responding, including older
  // incomplete identities. Neither case may visit the repeated Profile setup.
  for (const pendingClaim of [false, true]) {
    const test = await fixture({choice: "old", existing: true, pendingClaim, persistAtSync: true});
    try {
      await verifySignup(test);
      await expect(test.page.getByRole("heading", {name: "Patient dashboard", exact: true})).toBeVisible();
      const sync = test.calls.find((call) => call.path === "/api/auth/supabase/sync");
      assert.equal(sync.body.signupEmail, "patient@example.test");
      assert.deepEqual(sync.body.signupProfile, {...details, isExistingHospitalPatient: true});
      assert.equal(test.writes().length, 0, "Durable sync owns the initial profile save.");
      assert.equal((await test.page.evaluate(() => globalThis.fixtureRoutes)).includes("/patient/profile"), false);
      assert.equal(await test.page.evaluate(() => globalThis.sessionStorage.getItem("eopd_patient_signup_draft")), null);
      assert.deepEqual(test.errors, []);
    } finally { await test.close(); }
  }

  const existing = await fixture({existing: true, pendingClaim: true});
  try {
    await verifySignup(existing);
    await expect(existing.page.getByRole("heading", {name: "Patient dashboard", exact: true})).toBeVisible();
    assert.equal(existing.writes().length, 1, "A same-email older account can finish after a prior sync without a profile.");
    assert.deepEqual(existing.errors, []);
  } finally { await existing.close(); }

  const resumed = await fixture({resumeVerification: true, persistAtSync: true});
  try {
    await expect.poll(() => resumed.calls.find((call) => call.path === "/api/auth/supabase/sync")?.body.termsAccepted).toBe(false);
    await acceptSignupTerms(resumed);
    await resumed.page.getByRole("button", {name: "Continue account setup", exact: true}).click();
    await expect(resumed.page.getByRole("heading", {name: "Patient dashboard", exact: true})).toBeVisible();
    const syncs = resumed.calls.filter((call) => call.path === "/api/auth/supabase/sync");
    assert.equal(syncs.at(-1).body.termsAccepted, true);
    assert.equal(await resumed.page.evaluate(() => globalThis.fixtureAuth.length), 0, "A verified email needs no second code.");
    assert.deepEqual(resumed.errors, []);
  } finally { await resumed.close(); }

  const lostSync = await fixture({existing: true, persistAtSync: true, syncFailure: true});
  try {
    await verifySignup(lostSync);
    await expect(lostSync.page.getByRole("alert")).toContainText("Account sync response was interrupted.");
    assert.equal(JSON.parse(await lostSync.page.evaluate(() => globalThis.sessionStorage.getItem("eopd_patient_signup_draft"))).boundUserId, null);
    await lostSync.page.getByRole("button", {name: "Continue account setup", exact: true}).click();
    await expect(lostSync.page.getByRole("heading", {name: "Patient dashboard", exact: true})).toBeVisible();
    assert.equal(lostSync.writes().length, 0);
    assert.deepEqual(lostSync.errors, []);
  } finally { await lostSync.close(); }

  const mismatched = await fixture({existing: true, identityEmail: "another@example.test"});
  try {
    await verifySignup(mismatched);
    await expect(mismatched.page.getByRole("heading", {name: "Patient profile setup fallback", exact: true})).toBeVisible();
    assert.equal(mismatched.writes().length, 0);
    const sync = mismatched.calls.find((call) => call.path === "/api/auth/supabase/sync");
    assert.equal(sync.body.signupProfile, undefined);
    assert.equal(sync.body.termsAccepted, false);
    assert.deepEqual(mismatched.errors, []);
  } finally { await mismatched.close(); }

  const googleSignup = await fixture({oauth: true, existing: true, persistAtSync: true});
  try {
    await expect(googleSignup.page.getByRole("heading", {name: "Patient dashboard", exact: true})).toBeVisible();
    const sync = googleSignup.calls.find((call) => call.path === "/api/auth/supabase/sync");
    assert.equal(sync.body.signupEmail, "patient@example.test");
    assert.deepEqual(sync.body.signupProfile, {...details, isExistingHospitalPatient: false});
    assert.equal(googleSignup.writes().length, 0);
    assert.equal((await googleSignup.page.evaluate(() => globalThis.fixtureRoutes)).includes("/patient/profile"), false);
    assert.deepEqual(googleSignup.errors, []);
  } finally { await googleSignup.close(); }

  for (const callbackFragment of [false, true]) {
    const callback = await fixture({oauth: true, existing: true, persistAtSync: true,
      callbackFragment, delayCallback: true});
    try {
      await expect.poll(() => callback.page.evaluate(() => typeof globalThis.fixtureReleaseCallback)).toBe("function");
      await callback.page.evaluate(async () => {
        globalThis.fixtureEmitStoredSession();
        await new Promise((resolve) => globalThis.setTimeout(resolve, 10));
      });
      assert.equal(callback.calls.length, 0, "An unresolved callback cannot synchronize the previous account.");
      const unboundDraft = JSON.parse(await callback.page.evaluate(() => globalThis.sessionStorage.getItem("eopd_patient_signup_draft")));
      assert.equal(unboundDraft.intendedAuthUserId, undefined);
      assert.equal(unboundDraft.intendedEmail, undefined);
      await callback.page.evaluate(() => globalThis.fixtureReleaseCallback());
      await expect(callback.page.getByRole("heading", {name: "Patient dashboard", exact: true})).toBeVisible();
      const syncs = callback.calls.filter((call) => call.path === "/api/auth/supabase/sync");
      assert.equal(syncs.length, 1, "Callback completion owns one sync after exchange.");
      assert.equal(syncs[0].authorization, "Bearer fixture-access-token");
      assert.equal(syncs[0].body.signupEmail, "patient@example.test");
      assert.deepEqual(syncs[0].body.signupProfile, {...details, isExistingHospitalPatient: false});
      assert.equal(callback.writes().length, 0);
      assert.ok(callback.calls.every((call) => call.authorization !== "Bearer previous-account-token"));
      assert.deepEqual(callback.errors, []);
    } finally { await callback.close(); }
  }

  const rejectedCallback = await fixture({oauth: true, rejectCallback: true});
  try {
    await expect(rejectedCallback.page.getByRole("alert")).toHaveText("Callback exchange failed");
    assert.equal(rejectedCallback.calls.length, 0, "Failed exchange cannot fall back to a previous session.");
    const draft = JSON.parse(await rejectedCallback.page.evaluate(() => globalThis.sessionStorage.getItem("eopd_patient_signup_draft")));
    assert.equal(draft.intendedAuthUserId, undefined);
    assert.equal(draft.intendedEmail, undefined);
    assert.deepEqual(rejectedCallback.errors, []);
  } finally { await rejectedCallback.close(); }

  const incompleteCallback = await fixture({oauth: true, missingCallback: true});
  try {
    await expect(incompleteCallback.page.getByRole("alert")).toHaveText("This sign-in link is incomplete or expired. Please start again.");
    assert.equal(incompleteCallback.calls.length, 0, "A callback without credentials cannot reuse a previous session.");
    assert.equal((await incompleteCallback.page.evaluate(() => globalThis.fixtureAuth)).length, 0);
    assert.deepEqual(incompleteCallback.errors, []);
  } finally { await incompleteCallback.close(); }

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

  const missingDraft = await fixture({noDraft: true});
  try {
    await expect(missingDraft.page.getByRole("heading", {name: "Patient profile setup fallback", exact: true})).toBeVisible();
    assert.equal(missingDraft.writes().length, 0, "A missing draft must retain its existing profile setup gate.");
    assert.deepEqual(missingDraft.errors, []);
  } finally { await missingDraft.close(); }

  const stalePatientMfa = await fixture({blocked: true});
  try {
    await verifySignup(stalePatientMfa);
    await expect(stalePatientMfa.page.getByRole("heading", {name: "Patient dashboard", exact: true})).toBeVisible();
    assert.equal(stalePatientMfa.writes().length, 1, "Stale patient MFA must not prevent saving a valid signup draft.");
    await expect(stalePatientMfa.page.getByRole("heading", {name: "Authenticator enrollment", exact: true})).toHaveCount(0);
    assert.deepEqual(stalePatientMfa.errors, []);
  } finally { await stalePatientMfa.close(); }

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

  console.log("Patient signup dashboard checks passed: durable email/Google sync, existing incomplete account, pending link, interrupted sync retry, identity mismatch, profile fallback, stale patient MFA, and stale session.");
} finally {
  await browser?.close();
  await server.close();
}
