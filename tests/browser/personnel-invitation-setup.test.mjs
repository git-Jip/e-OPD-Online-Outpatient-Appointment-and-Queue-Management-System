// Run from the repository root: node tests/browser/personnel-invitation-setup.test.mjs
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
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {BrowserRouter, Route, Routes} from 'react-router-dom';
  import {AuthProvider,useAuth} from '/src/contexts/AuthContext.jsx';
  import {AuthCompletePage,ResetPasswordPage} from '/src/pages/auth/SupabaseSecurityPages.jsx';
  import {PersonnelPasswordSetupPage} from '/src/pages/auth/PersonnelPasswordSetupPage.jsx';
  import {ForgotPasswordPage} from '/src/pages/auth/ForgotPasswordPage.jsx';
  import {ApplicationMfaPage} from '/src/pages/auth/ApplicationMfaPage.jsx';
  import {ProtectedRoute} from '/src/routes/ProtectedRoute.jsx';
  import {api} from '/src/services/api.js';
  api.defaults.baseURL=location.origin+'/api';
  api.interceptors.response.use((response)=>{
    if(response.config.url==='/auth/personnel/setup-password' && window.fixtureInvalidateOnComplete)
      window.fixtureExpireSession();
    return response;
  });
  function AuthProbe(){
    const {loading,supabaseSignedIn}=useAuth();
    React.useEffect(()=>{window.fixtureAuthSnapshots.push({loading,supabaseSignedIn})},
      [loading,supabaseSignedIn]);
    return null;
  }
  createRoot(document.getElementById('root')).render(
    <BrowserRouter><AuthProvider><AuthProbe/><Routes>
      <Route path="/auth/complete" element={<AuthCompletePage/>}/>
      <Route path="/personnel/setup-password" element={<PersonnelPasswordSetupPage/>}/>
      <Route path="/reset-password" element={<ResetPasswordPage/>}/>
      <Route path="/forgot-password" element={<ForgotPasswordPage/>}/>
      <Route path="/account/mfa-enrollment" element={<ApplicationMfaPage/>}/>
      <Route path="/login" element={<h1>Sign in</h1>}/>
      <Route path="/signup" element={<h1>Patient signup must not open</h1>}/>
      <Route element={<ProtectedRoute allowedRoles={['DOCTOR']}/> }>
        <Route path="/doctor/dashboard" element={<h1>Doctor dashboard</h1>}/>
      </Route>
    </Routes></AuthProvider></BrowserRouter>
  );
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/personnel-invitation-browser"),
  plugins: [{
    name: "isolated-personnel-invitation", enforce: "pre",
    resolveId(id) {
      if (id === "/personnel-invitation-fixture.jsx") return "/__personnel-invitation-fixture.jsx";
    },
    load(id) {
      if (id === "/__personnel-invitation-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/config/supabase.js")) return `
        const listeners=new Set();
        let session=sessionStorage.getItem('fixtureSession')
          ? {access_token:'invited-access',refresh_token:'invited-refresh',user:{id:'staff-identity'}} : null;
        const notify=(event,value)=>listeners.forEach(callback=>callback(event,value));
        window.fixtureExpireSession=()=>{session=null;sessionStorage.removeItem('fixtureSession')};
        window.fixtureRefreshSession=()=>{
          session={...session,access_token:'fresh-refresh-access'};
          notify('SIGNED_IN',session);
        };
        export const isSupabaseConfigured=true;
        export const supabase={auth:{
          getSession:async()=>({data:{session}}),
          onAuthStateChange:(callback)=>{listeners.add(callback);return {data:{subscription:{unsubscribe:()=>listeners.delete(callback)}}}},
          exchangeCodeForSession:async(code)=>{
            window.fixtureAuth.push({type:'exchange',code});
            session={access_token:'invited-access',refresh_token:'invited-refresh',user:{id:'staff-identity'}};
            sessionStorage.setItem('fixtureSession','true');
            notify('SIGNED_IN',session);
            return {data:{session},error:null};
          },
          setSession:async(nextSession)=>{
            window.fixtureAuth.push({type:'set-session',token:nextSession.access_token});
            session=nextSession;
            sessionStorage.setItem('fixtureSession','true');
            notify('SIGNED_IN',session);
            return {data:{session},error:null};
          },
          updateUser:async(input)=>{window.fixtureAuth.push({type:'password-update',input});return {error:null}},
          resetPasswordForEmail:async(email,options)=>{
            window.fixtureAuth.push({type:'recovery-email',email,options});return {error:null};
          },
          verifyOtp:async(input)=>{
            window.fixtureAuth.push({type:'verify-recovery',input});
            session={access_token:'recovered-access',refresh_token:'recovered-refresh',
              user:{id:'staff-identity',email:input.email}};
            notify('PASSWORD_RECOVERY',session);return {data:{session,user:session.user},error:null};
          },
          signOut:async()=>{session=null;sessionStorage.removeItem('fixtureSession');notify('SIGNED_OUT',null);return {error:null}},
        }};
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        const pathname = new URL(req.url, "http://fixture.test").pathname;
        if (!["/auth/complete", "/personnel/setup-password", "/account/mfa-enrollment",
          "/doctor/dashboard", "/login", "/reset-password", "/forgot-password"].includes(pathname)) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url,
          '<!doctype html><html><body><div id="root"></div><script type="module" src="/personnel-invitation-fixture.jsx"></script></body></html>'));
      });
    },
  }, react()],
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

  async function fixture({ existing = false, invalidateOnComplete = false,
    rejectSyncAfterSetup = false, setupStatus = 200, passwordLoginStatus = 200,
    delayEnrollment = false, delayRefreshSync = false,
    route = "/auth/complete?mode=personnel-invitation&code=fixture-code" } = {}) {
    const context = await browser.newContext();
    const calls = [];
    const errors = [];
    let pending = !existing;
    let enrollmentStartedResolve;
    const enrollmentStarted = new Promise((resolve) => { enrollmentStartedResolve = resolve; });
    let releaseEnrollment;
    const enrollmentReleased = new Promise((resolve) => { releaseEnrollment = resolve; });
    let refreshSyncStartedResolve;
    const refreshSyncStarted = new Promise((resolve) => { refreshSyncStartedResolve = resolve; });
    let releaseRefreshSync;
    const refreshSyncReleased = new Promise((resolve) => { releaseRefreshSync = resolve; });
    await context.addInitScript(({ seedSession, expireAfterSetup }) => {
      globalThis.fixtureAuth = [];
      globalThis.fixtureAuthSnapshots = [];
      globalThis.fixtureInvalidateOnComplete = expireAfterSetup;
      if (seedSession) globalThis.sessionStorage.setItem("fixtureSession", "true");
    }, { seedSession: !["/auth/complete?mode=personnel-invitation&code=fixture-code", "/forgot-password"].includes(route),
      expireAfterSetup: invalidateOnComplete });
    await context.route("**/*", async (routeRequest) => {
      const request = routeRequest.request();
      const url = new URL(request.url());
      assert.equal(url.hostname, "127.0.0.1", "Fixture must never reach live services.");
      if (!url.pathname.startsWith("/api/")) return routeRequest.continue();
      calls.push({ method: request.method(), path: url.pathname,
        authorization: request.headers().authorization, body: request.postDataJSON() });
      const reply = (status, body) => routeRequest.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
      if (url.pathname === "/api/auth/supabase/sync" && !pending && rejectSyncAfterSetup &&
          request.headers().authorization === "Bearer invited-access") {
        return reply(401, { message: "Invalid session." });
      }
      if (url.pathname === "/api/auth/supabase/sync" &&
          request.headers().authorization === "Bearer fresh-refresh-access") {
        refreshSyncStartedResolve();
        if (delayRefreshSync) await refreshSyncReleased;
      }
      if (url.pathname === "/api/auth/supabase/sync") return reply(200, {
        user: { id: "staff-local", email: "staff@example.test", role: "DOCTOR",
          personnelPasswordSetupRequired: pending, mfa: { accessBlocked: true } },
      });
      if (url.pathname === "/api/auth/personnel/setup-password") {
        if (setupStatus !== 200) return reply(setupStatus, { message: "Unable to save password." });
        pending = false;
        return reply(200, { message: "Password created." });
      }
      if (url.pathname === "/api/auth/password-login") {
        if (passwordLoginStatus !== 200) return reply(passwordLoginStatus,
          { message: "Unable to create a new session." });
        return reply(200, { session: { access_token: "fresh-access",
          refresh_token: "fresh-refresh", user: { id: "staff-identity" } } });
      }
      if (url.pathname === "/api/auth/mfa/status") return reply(200,
        { required: true, enrolled: false, sessionVerified: false });
      if (url.pathname === "/api/auth/mfa/enroll") {
        enrollmentStartedResolve();
        if (delayEnrollment) await enrollmentReleased;
        return reply(201,
          { secret: "JBSWY3DPEHPK3PXP", uri: "otpauth://totp/e-OPD:staff@example.test?secret=JBSWY3DPEHPK3PXP&issuer=e-OPD" });
      }
      if (["/api/auth/mfa/revoke", "/api/auth/session/revoke", "/api/auth/sessions/revoke-all"].includes(url.pathname)) {
        return reply(200, { revoked: true });
      }
      throw new Error(`Unexpected API call: ${request.method()} ${url.pathname}`);
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${baseUrl}${route}`);
    return { page, calls, errors, waitForEnrollment: () => enrollmentStarted,
      releaseEnrollment, waitForRefreshSync: () => refreshSyncStarted,
      releaseRefreshSync, close: () => context.close() };
  }

  const invited = await fixture();
  try {
    await expect(invited.page.getByRole("heading", { name: "Create your password" })).toBeVisible();
    assert.equal(await invited.page.getByRole("heading", { name: "Patient signup must not open" }).count(), 0);
    assert.equal(await invited.page.getByRole("heading", { name: "Authenticator security" }).count(), 0);
    assert.deepEqual(await invited.page.evaluate(() => globalThis.fixtureAuth), [{ type: "exchange", code: "fixture-code" }]);
    assert.equal(await invited.page.evaluate(() => globalThis.sessionStorage.getItem("eopd_supabase_auth_mode")), null);
    for (const [password, message] of [
      ["abcdef1!", "uppercase letter"], ["ABCDEF1!", "lowercase letter"],
      ["Abcdefg!", "number"], ["Abcdef12", "special character"],
    ]) {
      await invited.page.getByLabel("Password", { exact: true }).fill(password);
      await invited.page.getByLabel("Confirm password", { exact: true }).fill(password);
      await invited.page.getByRole("button", { name: "Save password and continue" }).click();
      await expect(invited.page.getByRole("alert")).toContainText(message);
      assert.equal(invited.calls.filter((call) => call.path.endsWith("/setup-password")).length, 0);
    }
    await invited.page.getByLabel("Password", { exact: true }).fill("Fixture-password1!");
    await invited.page.getByLabel("Confirm password", { exact: true }).fill("other-password");
    await invited.page.getByRole("button", { name: "Save password and continue" }).click();
    await expect(invited.page.getByRole("alert")).toHaveText("Passwords do not match.");
    assert.equal(invited.calls.filter((call) => call.path.endsWith("/setup-password")).length, 0);
    await invited.page.getByLabel("Confirm password", { exact: true }).fill("Fixture-password1!");
    await invited.page.getByRole("button", { name: "Save password and continue" }).click();
    await expect(invited.page.getByRole("heading", { name: "Authenticator security" })).toBeVisible();
    await expect(invited.page.getByText("Scan this QR code, or enter the setup key in your authenticator app.")).toBeVisible();
    await expect(invited.page.getByText("JBSWY3DPEHPK3PXP")).toBeVisible();
    await expect(invited.page.locator('section:has-text("Scan this QR code") svg')).toBeVisible();
    assert.equal(invited.calls.filter((call) => call.path === "/api/auth/mfa/enroll").length, 1);
    assert.deepEqual(invited.calls.filter((call) => call.path.endsWith("/setup-password"))
      .map((call) => call.body), [{ password: "Fixture-password1!" }]);
    assert.deepEqual(invited.calls.filter((call) => call.path === "/api/auth/password-login")
      .map((call) => call.body), [{ email: "staff@example.test", password: "Fixture-password1!" }]);
    const setupCallIndex = invited.calls.findIndex((call) => call.path.endsWith("/setup-password"));
    assert.ok(invited.calls.slice(setupCallIndex + 1).some((call) =>
      call.path === "/api/auth/supabase/sync" && call.authorization === "Bearer fresh-access"));
    assert.equal(await invited.page.getByRole("heading", { name: "Opening authenticator" }).count(), 0);
    assert.equal(await invited.page.getByRole("heading", { name: "Doctor dashboard" }).count(), 0);
    assert.deepEqual(invited.errors, []);
  } finally { await invited.close(); }

  const refreshingDuringEnrollment = await fixture({ delayEnrollment: true, delayRefreshSync: true });
  try {
    const { page, calls } = refreshingDuringEnrollment;
    await expect(page.getByRole("heading", { name: "Create your password" })).toBeVisible();
    await page.getByLabel("Password", { exact: true }).fill("Fixture-password1!");
    await page.getByLabel("Confirm password", { exact: true }).fill("Fixture-password1!");
    await page.getByRole("button", { name: "Save password and continue" }).click();
    await expect.poll(() => calls.filter((call) => call.path === "/api/auth/mfa/enroll").length)
      .toBe(1);
    await refreshingDuringEnrollment.waitForEnrollment();
    const snapshotCount = await page.evaluate(() => globalThis.fixtureAuthSnapshots.length);
    await page.evaluate(() => globalThis.fixtureRefreshSession());
    await expect.poll(() => calls.some((call) => call.path === "/api/auth/supabase/sync" &&
      call.authorization === "Bearer fresh-refresh-access")).toBe(true);
    await refreshingDuringEnrollment.waitForRefreshSync();
    await expect.poll(() => page.evaluate((before) =>
      globalThis.fixtureAuthSnapshots.slice(before).some((snapshot) => snapshot.loading),
    snapshotCount)).toBe(true);
    refreshingDuringEnrollment.releaseRefreshSync();
    await expect.poll(() => page.evaluate(() =>
      globalThis.fixtureAuthSnapshots.at(-1)?.loading === false)).toBe(true);
    assert.equal(calls.filter((call) => call.path === "/api/auth/mfa/enroll").length, 1);
    refreshingDuringEnrollment.releaseEnrollment();
    await expect(page.getByText("JBSWY3DPEHPK3PXP")).toBeVisible();
    await expect(page.locator('section:has-text("Scan this QR code") svg')).toBeVisible();
    await expect(page.getByRole("button", { name: "Verify" })).toBeEnabled();
    assert.equal(calls.filter((call) => call.path === "/api/auth/mfa/enroll").length, 1);
    assert.deepEqual(refreshingDuringEnrollment.errors, []);
  } finally {
    refreshingDuringEnrollment.releaseRefreshSync();
    refreshingDuringEnrollment.releaseEnrollment();
    await refreshingDuringEnrollment.close();
  }

  for (const setupStatus of [400, 500]) {
    const failed = await fixture({ setupStatus });
    try {
      await expect(failed.page.getByRole("heading", { name: "Create your password" })).toBeVisible();
      await failed.page.getByLabel("Password", { exact: true }).fill("Fixture-password1!");
      await failed.page.getByLabel("Confirm password", { exact: true }).fill("Fixture-password1!");
      await failed.page.getByRole("button", { name: "Save password and continue" }).click();
      await expect(failed.page.getByRole("alert")).toHaveText("Unable to save password.");
      assert.equal(await failed.page.getByRole("heading", { name: "Authenticator security" }).count(), 0);
      assert.equal(await failed.page.getByRole("heading", { name: "Doctor dashboard" }).count(), 0);
      assert.equal(failed.calls.filter((call) => call.path.endsWith("/setup-password")).length, 1);
      assert.equal(failed.calls.filter((call) => call.path === "/api/auth/password-login").length, 0);
      assert.deepEqual(failed.errors, []);
    } finally { await failed.close(); }
  }

  const reloaded = await fixture({ route: "/doctor/dashboard" });
  try {
    await expect(reloaded.page.getByRole("heading", { name: "Create your password" })).toBeVisible();
    assert.equal(await reloaded.page.getByRole("heading", { name: "Doctor dashboard" }).count(), 0);
    assert.deepEqual(reloaded.errors, []);
  } finally { await reloaded.close(); }

  const expiredSession = await fixture({ invalidateOnComplete: true });
  try {
    await expect(expiredSession.page.getByRole("heading", { name: "Create your password" })).toBeVisible();
    await expiredSession.page.getByLabel("Password", { exact: true }).fill("Fixture-password1!");
    await expiredSession.page.getByLabel("Confirm password", { exact: true }).fill("Fixture-password1!");
    await expiredSession.page.getByRole("button", { name: "Save password and continue" }).click();
    await expect(expiredSession.page.getByRole("heading", { name: "Authenticator security" })).toBeVisible();
    assert.equal(expiredSession.calls.filter((call) => call.path === "/api/auth/password-login").length, 1);
    assert.equal(await expiredSession.page.getByRole("heading", { name: "Sign in" }).count(), 0);
    assert.deepEqual(expiredSession.errors, []);
  } finally { await expiredSession.close(); }

  const revokedSession = await fixture({ rejectSyncAfterSetup: true });
  try {
    await expect(revokedSession.page.getByRole("heading", { name: "Create your password" })).toBeVisible();
    await revokedSession.page.getByLabel("Password", { exact: true }).fill("Fixture-password1!");
    await revokedSession.page.getByLabel("Confirm password", { exact: true }).fill("Fixture-password1!");
    await revokedSession.page.getByRole("button", { name: "Save password and continue" }).click();
    await expect(revokedSession.page.getByRole("heading", { name: "Authenticator security" })).toBeVisible();
    assert.ok(revokedSession.calls.some((call) => call.path === "/api/auth/supabase/sync" &&
      call.authorization === "Bearer fresh-access"));
    assert.equal(revokedSession.calls.filter((call) => call.path === "/api/auth/password-login").length, 1);
    assert.deepEqual(revokedSession.errors, []);
  } finally { await revokedSession.close(); }

  const failedHandoff = await fixture({ invalidateOnComplete: true, passwordLoginStatus: 503 });
  try {
    await expect(failedHandoff.page.getByRole("heading", { name: "Create your password" })).toBeVisible();
    await failedHandoff.page.getByLabel("Password", { exact: true }).fill("Fixture-password1!");
    await failedHandoff.page.getByLabel("Confirm password", { exact: true }).fill("Fixture-password1!");
    await failedHandoff.page.getByRole("button", { name: "Save password and continue" }).click();
    await expect(failedHandoff.page.getByRole("heading", { name: "Password created" })).toBeVisible();
    assert.equal(failedHandoff.calls.filter((call) => call.path === "/api/auth/password-login").length, 1);
    await failedHandoff.page.getByRole("button", { name: "Sign in with your new password" }).click();
    await expect(failedHandoff.page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    assert.equal(failedHandoff.calls.filter((call) => call.path === "/api/auth/password-login").length, 1,
      "Manual fallback must not trigger a second automatic attempt.");
    assert.deepEqual(failedHandoff.errors, []);
  } finally { await failedHandoff.close(); }

  const reset = await fixture({ route: "/reset-password?code=fixture-code" });
  try {
    await expect(reset.page.getByRole("heading", { name: "Reset password" })).toBeVisible();
    for (const [password, message] of [
      ["abcdef1!", "uppercase letter"], ["ABCDEF1!", "lowercase letter"],
      ["Abcdefg!", "number"], ["Abcdef12", "special character"],
    ]) {
      await reset.page.getByLabel("New password", { exact: true }).fill(password);
      await reset.page.getByLabel("Confirm new password", { exact: true }).fill(password);
      await reset.page.getByRole("button", { name: "Save new password" }).click();
      await expect(reset.page.getByRole("alert")).toContainText(message);
      assert.equal((await reset.page.evaluate(() => globalThis.fixtureAuth))
        .filter((event) => event.type === "password-update").length, 0);
    }
    await reset.page.getByLabel("New password", { exact: true }).fill("Abcdef1!");
    await reset.page.getByLabel("Confirm new password", { exact: true }).fill("Abcdef1!");
    await reset.page.getByRole("button", { name: "Save new password" }).click();
    await expect(reset.page).toHaveURL(baseUrl + "/login");
    assert.equal(reset.calls.filter((call) => call.path === "/api/auth/sessions/revoke-all").length, 1);
    assert.deepEqual((await reset.page.evaluate(() => globalThis.fixtureAuth))
      .filter((event) => event.type === "password-update"),
    [{ type: "password-update", input: { password: "Abcdef1!" } }]);
    assert.deepEqual(reset.errors, []);
  } finally { await reset.close(); }

  const recovery = await fixture({ route: "/forgot-password" });
  try {
    await expect(recovery.page.getByRole("heading", {name:"Choose a way to continue",exact:true})).toBeVisible();
    await recovery.page.getByRole("button", {name:"Continue",exact:true}).click();
    await recovery.page.getByLabel("Email address", {exact:true}).fill("staff@example.test");
    await recovery.page.getByRole("button", {name:"Continue",exact:true}).click();
    await recovery.page.getByLabel("Verification code", {exact:true}).fill("00123456");
    await recovery.page.getByRole("button", {name:"Verify code",exact:true}).click();
    await expect(recovery.page.getByRole("heading", {name:"Choose a new password",exact:true})).toBeVisible();
    // Supabase can repeat SIGNED_IN when the user returns to this tab.
    await recovery.page.evaluate(() => globalThis.fixtureRefreshSession());
    await recovery.page.evaluate(() => new Promise(resolve=>globalThis.setTimeout(resolve,30)));
    assert.equal(recovery.calls.length, 0, "Recovery must not bootstrap signup or complete normal application sign-in.");
    await recovery.page.getByLabel("New password", {exact:true}).fill("Fixture-recovered-password1!");
    await recovery.page.getByLabel("Confirm new password", {exact:true}).fill("Fixture-recovered-password1!");
    await recovery.page.getByRole("button", {name:"Save new password",exact:true}).click();
    await expect(recovery.page).toHaveURL(baseUrl + "/login");
    assert.deepEqual(recovery.calls.map(call=>({method:call.method,path:call.path,authorization:call.authorization})), [
      {method:"POST",path:"/api/auth/sessions/revoke-all",authorization:"Bearer fresh-refresh-access"},
    ]);
    assert.equal(recovery.page.context().pages().length, 1);
    assert.deepEqual(recovery.errors, []);
  } finally { await recovery.close(); }

  const existing = await fixture({ existing: true, route: "/personnel/setup-password" });
  try {
    await expect(existing.page.getByRole("heading", { name: "Authenticator security" })).toBeVisible();
    assert.equal(existing.calls.filter((call) => call.path.endsWith("/setup-password")).length, 0);
    assert.deepEqual(existing.errors, []);
  } finally { await existing.close(); }

  console.log("Personnel invitation browser checks passed: invite callback, automatic password sign-in and MFA routing, failed saves, reload gate, expired/revoked sessions, fallback, existing account.");
} finally {
  await browser?.close();
  await server.close();
}
