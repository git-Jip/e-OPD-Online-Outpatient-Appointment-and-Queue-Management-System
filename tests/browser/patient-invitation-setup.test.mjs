// Run from the repository root: node tests/browser/patient-invitation-setup.test.mjs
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
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {BrowserRouter, Route, Routes} from 'react-router-dom';
  import {AuthProvider} from '/src/contexts/AuthContext.jsx';
  import {AuthCompletePage} from '/src/pages/auth/SupabaseSecurityPages.jsx';
  import {PatientPasswordSetupPage} from '/src/pages/auth/PatientPasswordSetupPage.jsx';
  import {LoginPage} from '/src/pages/auth/LoginPage.jsx';
  import {getPatientSetupPath} from '/src/utils/auth.js';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  window.fixtureSetupPath=(user)=>getPatientSetupPath(user);
  createRoot(document.getElementById('root')).render(
    <BrowserRouter><AuthProvider><Routes>
      <Route path="/auth/complete" element={<AuthCompletePage/>}/>
      <Route path="/patient/setup-password" element={<PatientPasswordSetupPage/>}/>
      <Route path="/login" element={<LoginPage/>}/>
      <Route path="/signup" element={<h1>Patient signup must not open</h1>}/>
      <Route path="/patient/link-record" element={<h1>Connect your hospital record</h1>}/>
      <Route path="/patient/dashboard" element={<h1>Patient dashboard</h1>}/>
      <Route path="/patient/profile" element={<h1>Patient details must not be repeated</h1>}/>
    </Routes></AuthProvider></BrowserRouter>
  );
`;

const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/patient-invitation-browser"),
  plugins: [{
    name: "isolated-patient-invitation", enforce: "pre",
    resolveId(id) {
      if (id === "/patient-invitation-fixture.jsx") return "/__patient-invitation-fixture.jsx";
    },
    load(id) {
      if (id === "/__patient-invitation-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/config/supabase.js")) return `
        const listeners=new Set();
        const invitedUser={id:'patient-identity',email:'patient@example.test',invited_at:'2026-11-02T00:00:00Z'};
        const invitedSession={access_token:'invited-access',refresh_token:'invited-refresh',user:invitedUser};
        let session=sessionStorage.getItem('fixtureSession')?invitedSession:null;
        const notify=(event,value)=>listeners.forEach(callback=>callback(event,value));
        window.fixtureChangeIdentity=()=>{
          session={access_token:'other-access',refresh_token:'other-refresh',user:{id:'other-identity',email:'other@example.test'}};
          notify('SIGNED_IN',session);
        };
        export const isSupabaseConfigured=true;
        export const supabase={auth:{
          getSession:async()=>({data:{session}}),
          onAuthStateChange:(callback)=>{listeners.add(callback);return {data:{subscription:{unsubscribe:()=>listeners.delete(callback)}}}},
          exchangeCodeForSession:async(code)=>{
            window.fixtureAuth.push({type:'exchange'});
            if(code==='expired')return {data:{session:null},error:{message:'This invitation has expired.'}};
            session=invitedSession;
            sessionStorage.setItem('fixtureSession','true');
            notify('SIGNED_IN',session);
            return {data:{session},error:null};
          },
          updateUser:async(input)=>{
            window.fixtureAuth.push({type:'update',body:input,identity:session?.user.id});
            if(window.fixtureUpdateFailures-->0)return {data:{user:null},error:{message:'Unable to save password.'}};
            return {data:{user:session.user},error:null};
          },
          setSession:async(nextSession)=>{
            window.fixtureAuth.push({type:'set-session',token:nextSession.access_token});
            session={...nextSession,user:nextSession.access_token==='other-access'
              ? {id:'other-identity',email:'other@example.test'}:invitedUser};
            sessionStorage.setItem('fixtureSession','true');
            notify('SIGNED_IN',session);
            return {data:{session},error:null};
          },
          signOut:async()=>{session=null;sessionStorage.removeItem('fixtureSession');notify('SIGNED_OUT',null);return {error:null}},
        }};
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        const pathname = new URL(req.url, "http://fixture.test").pathname;
        if (!["/auth/complete", "/patient/setup-password", "/patient/link-record",
          "/patient/dashboard", "/patient/profile", "/login", "/signup"].includes(pathname)) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url,
          '<!doctype html><html><body><div id="root"></div><script type="module" src="/patient-invitation-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, hmr: false,
    fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const baseUrl = `http://127.0.0.1:${server.httpServer.address().port}`;
  async function fixture({ route = "/auth/complete?mode=invitation&code=fixture-code",
    profileComplete = false, role = "PATIENT", updateFailures = 0,
    passwordLoginFailures = 0, seedSession = false, seedStaleDraft = false,
    existingLocalAccount = false, expiredMarker = false, activationFailures = 0,
    activationStatus = 200, passwordLoginIdentity = "patient" } = {}) {
    const context = await browser.newContext();
    const calls = [];
    const errors = [];
    let localCreated = existingLocalAccount;
    let loginFailures = passwordLoginFailures;
    let connected = profileComplete;
    let connectionFailures = activationFailures;
    const revokedTokens = new Set();
    await context.addInitScript(({ failures, seed, stale, expired }) => {
      globalThis.fixtureAuth = [];
      globalThis.fixtureUpdateFailures = failures;
      if (seed) globalThis.sessionStorage.setItem("fixtureSession", "true");
      if (expired) globalThis.sessionStorage.setItem("eopd_patient_invitation_setup", JSON.stringify({
        authUserId: "patient-identity", email: "patient@example.test", localUserId: "patient-local",
        createdAt: Date.now() - 31 * 60 * 1000,
      }));
      if (stale) {
        globalThis.sessionStorage.setItem("eopd_patient_signup_draft", JSON.stringify({
          choice: "new", createdAt: Date.now(), intendedEmail: "patient@example.test",
          details: { firstName: "Unrelated", lastName: "Draft", contactNumber: "09123456789" },
        }));
        globalThis.sessionStorage.setItem("eopd_patient_signup_choice", "new");
        globalThis.sessionStorage.setItem("eopd_signup_terms_accepted", "true");
        globalThis.sessionStorage.setItem("eopd_supabase_auth_mode", "sign-up");
      }
    }, { failures: updateFailures, seed: seedSession, stale: seedStaleDraft, expired: expiredMarker });
    await context.route("**/*", async (routeRequest) => {
      const request = routeRequest.request();
      const url = new URL(request.url());
      if (url.hostname === "fonts.googleapis.com") return routeRequest.abort();
      assert.equal(url.hostname, "127.0.0.1", "Fixture must never reach live services.");
      if (!url.pathname.startsWith("/api/")) return routeRequest.continue();
      const body = request.postData() ? request.postDataJSON() : null;
      calls.push({ path: url.pathname, method: request.method(), body,
        authorization: request.headers().authorization });
      const reply = (status, payload) => routeRequest.fulfill({ status,
        contentType: "application/json", body: JSON.stringify(payload) });
      if (url.pathname === "/api/auth/supabase/sync") {
        if (!localCreated && body.mode !== "sign-up") return reply(403,
          { message: "Create a patient account first or contact the hospital administrator." });
        if (!localCreated && !body.termsAccepted) return reply(403,
          { message: "Accept the Terms and Conditions and Privacy Notice before creating an account." });
        localCreated = true;
        return reply(200, { createdDuringSync: true,
          user: { id: "patient-local", email: "patient@example.test", role, profileComplete: connected } });
      }
      if (url.pathname === "/api/auth/password-login") {
        if (loginFailures-- > 0) return reply(503, { message: "Unable to create a new session." });
        assert.equal(localCreated, true, "Consented local account must exist before reauthentication.");
        // The application API returns tokens only. Supabase validates them and
        // supplies the user in setSession's result, never in this response.
        return reply(200, { session: { access_token: passwordLoginIdentity === "patient" ? "fresh-access" : "other-access",
          refresh_token: "fresh-refresh" } });
      }
      if (url.pathname === "/api/patient/invitation/activate") {
        assert.equal(request.method(), "POST");
        assert.deepEqual(body, {}, "Activation must not trust any client-supplied patient/record identifier.");
        const authorization = request.headers().authorization;
        assert.equal(revokedTokens.has(authorization), false, "Activation must never reuse a revoked invitation session.");
        assert.equal(authorization, existingLocalAccount ? "Bearer invited-access" : "Bearer fresh-access",
          "Password setup must activate using the newly established password session.");
        if (connectionFailures-- > 0) return reply(503, { message: "We could not connect your hospital record. Try again." });
        if (activationStatus !== 200) return reply(activationStatus, {
          message: "This invitation is not connected to a hospital record. Contact OPD staff.",
        });
        connected = true;
        return reply(200, { connected: true });
      }
      if (url.pathname === "/api/auth/me") return reply(200, {
        user: { id: "patient-local", email: "patient@example.test", role, profileComplete: connected },
      });
      if (url.pathname === "/api/auth/session/revoke") {
        assert.equal(request.method(), "POST");
        if (request.headers().authorization) revokedTokens.add(request.headers().authorization);
        return reply(200, {});
      }
      if (url.pathname === "/api/auth/mfa/revoke") return reply(200, {});
      throw new Error(`Unexpected API call: ${request.method()} ${url.pathname}`);
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${baseUrl}${route}`);
    return { page, calls, errors, close: () => context.close() };
  }

  const consentDialog = (page) => page.getByRole("dialog", { name: "Terms and Conditions and Privacy Notice" });
  const acceptButton = (dialog) => dialog.getByRole("button", {
    name: "I have read the Terms and Conditions and Privacy Notice",
  });
  async function acceptTerms(page) {
    const dialog = consentDialog(page);
    await expect(dialog).toBeVisible();
    await dialog.getByRole("region", { name: "Legal documents" }).press("End");
    await acceptButton(dialog).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("checkbox")).not.toBeChecked();
    await expect(submitButton(page)).toBeDisabled();
    await page.getByRole("checkbox").check();
    await expect(page.getByRole("checkbox")).toBeChecked();
  }
  async function enterPassword(page) {
    await acceptTerms(page);
    await page.getByLabel("Password", { exact: true }).fill("Fixture-password1!");
    await page.getByLabel("Confirm password", { exact: true }).fill("Fixture-password1!");
  }
  const submitButton = (page) => page.getByRole("button", { name: "Save password and continue" });
  const submit = (page) => submitButton(page).click();

  for (const route of ["/auth/complete?mode=invitation&code=fixture-code",
    "/auth/complete?mode=invitation#access_token=fragment-access&refresh_token=fragment-refresh&type=invite"]) {
    const invited = await fixture({ route, seedStaleDraft: true });
    try {
      if (route.includes("#")) await invited.page.setViewportSize({ width: 360, height: 640 });
      await expect(invited.page).toHaveURL(`${baseUrl}/patient/setup-password`);
      const dialog = consentDialog(invited.page);
      await expect(dialog).toBeVisible();
      await expect(acceptButton(dialog)).toBeDisabled();
      assert.equal(invited.calls.length, 0, "Invitation must not create/sync an account before consent.");
      await invited.page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(invited.page.getByRole("heading", { name: "Create your password" })).toBeVisible();
      await expect(invited.page.getByRole("checkbox")).not.toBeChecked();
      assert.equal(await invited.page.getByLabel(/First name|Last name|Date of birth/).count(), 0);
      await invited.page.getByLabel("Password", { exact: true }).fill("Fixture-password1!");
      await invited.page.getByLabel("Confirm password", { exact: true }).fill("different-password");
      await expect(submitButton(invited.page)).toBeDisabled();
      assert.equal(invited.calls.length, 0, "A password alone is not consent to create the account.");
      await invited.page.getByRole("checkbox").click();
      await acceptTerms(invited.page);
      await expect(invited.page.getByLabel("Password", { exact: true })).toHaveValue("Fixture-password1!");
      await expect(invited.page.getByLabel("Confirm password", { exact: true })).toHaveValue("different-password");
      await submit(invited.page);
      await expect(invited.page.getByRole("alert")).toContainText("Passwords do not match");
      assert.equal(invited.calls.length, 0);
      await invited.page.getByLabel("Confirm password", { exact: true }).fill("Fixture-password1!");
      // A stale signup restored while setup is open must not be submitted either.
      await invited.page.evaluate(() => globalThis.sessionStorage.setItem("eopd_patient_signup_draft", JSON.stringify({
        choice: "new", createdAt: Date.now(), intendedEmail: "patient@example.test",
        details: { firstName: "Other", lastName: "Person" },
      })));
      await submit(invited.page);
      await expect(invited.page.getByRole("heading", { name: "Patient dashboard" })).toBeVisible();
      assert.deepEqual(invited.calls.filter((call) => call.path === "/api/auth/supabase/sync")
        .map((call) => call.body), [{ mode: "sign-up", termsAccepted: true }, { mode: "sign-in", termsAccepted: false }]);
      assert.equal(invited.calls.filter((call) => call.path === "/api/patient/invitation/activate").length, 1);
      const revokedInvitation = invited.calls.filter((call) => call.path === "/api/auth/session/revoke");
      assert.deepEqual(revokedInvitation, [{ path: "/api/auth/session/revoke", method: "POST", body: {},
        authorization: route.includes("#") ? "Bearer fragment-access" : "Bearer invited-access" }]);
      assert.ok(invited.calls.indexOf(revokedInvitation[0]) < invited.calls.findIndex((call) => call.path === "/api/auth/password-login"),
        "The original invitation session must be retired before normal password sign-in.");
      assert.equal(invited.calls.find((call) => call.path === "/api/patient/invitation/activate").authorization,
        "Bearer fresh-access");
      assert.equal(invited.calls.filter((call) => call.path === "/api/auth/me").length, 1);
      assert.deepEqual(invited.calls.filter((call) => call.path === "/api/auth/password-login")
        .map((call) => call.body), [{ email: "patient@example.test", password: "Fixture-password1!" }]);
      const updates = await invited.page.evaluate(() => globalThis.fixtureAuth.filter((call) => call.type === "update"));
      assert.deepEqual(updates, [{ type: "update", body: { password: "Fixture-password1!" }, identity: "patient-identity" }]);
      assert.equal(await invited.page.locator('input[type="password"]').count(), 0);
      assert.deepEqual(invited.errors, []);
    } finally { await invited.close(); }
  }

  const linked = await fixture({ profileComplete: true });
  try {
    await enterPassword(linked.page);
    await submit(linked.page);
    await expect(linked.page.getByRole("heading", { name: "Patient dashboard" })).toBeVisible();
  } finally { await linked.close(); }

  const retry = await fixture({ updateFailures: 1 });
  try {
    await enterPassword(retry.page);
    await submit(retry.page);
    await expect(retry.page.getByRole("alert")).toContainText(/save password|request could not be completed/i);
    assert.equal(retry.calls.filter((call) => call.path === "/api/auth/password-login").length, 0);
    await expect(retry.page.getByRole("heading", { name: "Create your password" })).toBeVisible();
    await submit(retry.page);
    await expect(retry.page.getByRole("heading", { name: "Patient dashboard" })).toBeVisible();
    assert.deepEqual(retry.errors, []);
  } finally { await retry.close(); }

  const interrupted = await fixture({ passwordLoginFailures: 1 });
  try {
    await enterPassword(interrupted.page);
    await submit(interrupted.page);
    await expect(interrupted.page.getByRole("heading", { name: "Password created" })).toBeVisible();
    assert.equal(await interrupted.page.evaluate(() => globalThis.fixtureSetupPath({ id: "patient-local", role: "PATIENT", profileComplete: false })), "/patient/setup-password");
    await interrupted.page.getByRole("button", { name: "Sign in with your new password" }).click();
    await expect(interrupted.page).toHaveURL(`${baseUrl}/login`);
    await interrupted.page.getByLabel("Email address", { exact: true }).fill("patient@example.test");
    await interrupted.page.getByLabel("Password", { exact: true }).fill("Fixture-password1!");
    await interrupted.page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(interrupted.page).toHaveURL(`${baseUrl}/patient/setup-password`);
    await expect(interrupted.page.locator('input[type="password"]')).toHaveCount(0);
    await interrupted.page.getByRole("button", { name: "Continue to dashboard" }).click();
    await expect(interrupted.page.getByRole("heading", { name: "Patient dashboard" })).toBeVisible();
    assert.deepEqual(interrupted.errors, []);
  } finally { await interrupted.close(); }

  const changed = await fixture();
  try {
    await enterPassword(changed.page);
    await changed.page.evaluate(() => globalThis.fixtureChangeIdentity());
    await submit(changed.page);
    await expect(changed.page.getByRole("alert")).toBeVisible();
    assert.equal(changed.calls.length, 0, "A switched identity must not bootstrap the invitation account.");
    assert.equal(await changed.page.evaluate(() => globalThis.fixtureAuth.filter((call) => call.type === "update").length), 0);
  } finally { await changed.close(); }

  const changedAfterPasswordLogin = await fixture({ passwordLoginIdentity: "other" });
  try {
    await enterPassword(changedAfterPasswordLogin.page);
    await submit(changedAfterPasswordLogin.page);
    await expect(changedAfterPasswordLogin.page.getByRole("alert")).toBeVisible();
    await expect(changedAfterPasswordLogin.page.locator('input[type="password"]')).toHaveCount(0);
    assert.equal(changedAfterPasswordLogin.calls.filter((call) => call.path === "/api/patient/invitation/activate").length, 0,
      "Activation must not run when the established token session identifies another patient.");
    assert.deepEqual(changedAfterPasswordLogin.calls.filter((call) => call.path === "/api/auth/supabase/sync")
      .map((call) => call.body), [{ mode: "sign-up", termsAccepted: true }],
    "A different established identity must not be synchronized into invitation setup.");
    assert.deepEqual(changedAfterPasswordLogin.errors, []);
  } finally { await changedAfterPasswordLogin.close(); }

  const personnel = await fixture({ role: "DOCTOR" });
  try {
    await enterPassword(personnel.page);
    await submit(personnel.page);
    await expect(personnel.page.getByRole("alert")).toBeVisible();
    assert.equal(await personnel.page.evaluate(() => globalThis.fixtureAuth.filter((call) => call.type === "update").length), 0,
      "Patient setup must not change a personnel password.");
  } finally { await personnel.close(); }

  for (const seedSession of [false, true]) {
    const direct = await fixture({ route: "/patient/setup-password", seedSession });
    try {
      await expect(direct.page.getByRole("alert")).toContainText("invitation");
      await expect(direct.page.locator('input[type="password"]')).toHaveCount(0);
      await expect(direct.page.getByRole("button", { name: "Save password and continue" })).toHaveCount(0);
      await expect(consentDialog(direct.page)).toHaveCount(0);
      assert.equal(direct.calls.length, 0);
    } finally { await direct.close(); }
  }
  const expired = await fixture({ route: "/auth/complete?mode=invitation&code=expired" });
  try {
    await expect(expired.page.getByRole("alert")).toContainText("expired");
    await expect(expired.page.getByRole("heading", { name: "Patient signup must not open" })).toHaveCount(0);
    assert.equal(expired.calls.length, 0);
  } finally { await expired.close(); }

  const expiredSetup = await fixture({ route: "/patient/setup-password", seedSession: true,
    existingLocalAccount: true, expiredMarker: true });
  try {
    await expect(expiredSetup.page.getByRole("alert")).toContainText("invitation");
    await expect(expiredSetup.page.locator('input[type="password"]')).toHaveCount(0);
    assert.equal(expiredSetup.calls.length, 0, "Expired setup must not silently bootstrap an account.");
  } finally { await expiredSetup.close(); }

  for (const expiredMarker of [false, true]) {
    const resumed = await fixture({ route: "/login", seedSession: true,
      existingLocalAccount: true, expiredMarker });
    try {
      await expect(resumed.page).toHaveURL(`${baseUrl}/patient/setup-password`);
      await expect(resumed.page.locator('input[type="password"]')).toHaveCount(0);
      await expect(consentDialog(resumed.page)).toHaveCount(0);
      assert.deepEqual(resumed.calls.map((call) => ({ path: call.path, body: call.body })), [{
        path: "/api/auth/supabase/sync", body: { mode: "sign-in", termsAccepted: false },
      }], "A later sign-in only restores connection routing; no new account/password mutation.");
      assert.equal(await resumed.page.evaluate(() => globalThis.fixtureAuth.filter((call) => call.type === "update").length), 0);
      const marker = await resumed.page.evaluate(() => JSON.parse(globalThis.sessionStorage.getItem("eopd_patient_invitation_setup")));
      assert.equal(marker.authUserId, "patient-identity");
      assert.equal(marker.localUserId, "patient-local");
      assert.equal(marker.passwordSaved, true);
      assert.ok(Date.now() - marker.createdAt < 60000);
      assert.deepEqual(resumed.errors, []);
    } finally { await resumed.close(); }
  }

  const failedActivation = await fixture({ activationFailures: 1 });
  try {
    await enterPassword(failedActivation.page);
    await submit(failedActivation.page);
    await expect(failedActivation.page.getByRole("alert")).toContainText(/connect|record|try again/i);
    await expect(failedActivation.page).toHaveURL(`${baseUrl}/patient/setup-password`);
    await expect(failedActivation.page.locator('input[type="password"]')).toHaveCount(0);
    assert.equal(failedActivation.calls.filter((call) => call.path === "/api/patient/invitation/activate").length, 1);
    await failedActivation.page.getByRole("button", { name: "Continue to dashboard" }).click();
    await expect(failedActivation.page.getByRole("heading", { name: "Patient dashboard" })).toBeVisible();
    assert.equal(failedActivation.calls.filter((call) => call.path === "/api/patient/invitation/activate").length, 2);
    assert.equal(failedActivation.calls.filter((call) => call.path === "/api/auth/password-login").length, 1);
    assert.equal(await failedActivation.page.evaluate(() => globalThis.fixtureAuth.filter((call) => call.type === "update").length), 1);
    assert.deepEqual(failedActivation.errors, []);
  } finally { await failedActivation.close(); }

  for (const activationStatus of [403, 409]) {
    const unbound = await fixture({ activationStatus });
    try {
      await enterPassword(unbound.page);
      await submit(unbound.page);
      await expect(unbound.page.getByRole("alert")).toContainText(/invitation|record|OPD staff/i);
      await expect(unbound.page).toHaveURL(`${baseUrl}/patient/setup-password`);
      await expect(unbound.page.locator('input[type="password"]')).toHaveCount(0);
      await expect(unbound.page.getByRole("heading", { name: "Patient dashboard" })).toHaveCount(0);
      await expect(unbound.page.getByRole("heading", { name: "Connect your hospital record" })).toHaveCount(0);
      assert.equal(unbound.calls.filter((call) => call.path === "/api/patient/invitation/activate").length, 1);
      assert.deepEqual(unbound.errors, []);
    } finally { await unbound.close(); }
  }
  console.log("Patient invitation password setup: code/fragment links, consent, stale-draft isolation, activation/retry, identity protection, and sign-in recovery passed.");
} finally {
  await browser?.close();
  await server.close();
}
