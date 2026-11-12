/* global window */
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
  import React from 'react'; import {createRoot} from 'react-dom/client';
  import {BrowserRouter,Routes,Route} from 'react-router-dom';
  import {AuthProvider,useAuth} from '/src/contexts/AuthContext.jsx';
  import {LoginPage} from '/src/pages/auth/LoginPage.jsx';
  import {AccountSecurityPage,AuthCompletePage} from '/src/pages/auth/SupabaseSecurityPages.jsx';
  import {ApplicationMfaPage} from '/src/pages/auth/ApplicationMfaPage.jsx';
  import {ProtectedRoute} from '/src/routes/ProtectedRoute.jsx';
  import {api} from '/src/services/api.js'; api.defaults.baseURL=location.origin+'/api';
  function Probe(){window.fixtureAuth=useAuth();return null}
  createRoot(document.getElementById('root')).render(<React.StrictMode><BrowserRouter><AuthProvider><Probe/><Routes>
    <Route path="/login" element={<LoginPage/>}/>
    <Route path="/auth/complete" element={<AuthCompletePage/>}/>
    <Route path="/account/mfa-enrollment" element={<ApplicationMfaPage/>}/>
    <Route element={<ProtectedRoute/>}>
      <Route path="/patient/dashboard" element={<h1>Patient dashboard</h1>}/>
      <Route path="/patient/profile" element={<h1>Patient profile setup</h1>}/>
      <Route path="/admin/dashboard" element={<h1>Admin dashboard</h1>}/>
      <Route path="/account/security" element={<AccountSecurityPage/>}/>
    </Route>
  </Routes></AuthProvider></BrowserRouter></React.StrictMode>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/auth-sync-limit-browser"),
  plugins: [{ name: "isolated-auth-sync-limit", enforce: "pre",
    resolveId(id) { if (id === "/auth-sync-fixture.jsx") return "/__auth-sync-fixture.jsx"; },
    load(id) {
      if (id === "/__auth-sync-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/config/supabase.js")) return `
        const listeners=new Set(); const identity={id:'fixture-identity',email:'user@example.test'};
        let session=sessionStorage.getItem('fixtureSignOutScope')?null:{access_token:'identity-a',refresh_token:'fixture-refresh',user:identity};
        const notify=(event)=>listeners.forEach(callback=>callback(event,session));
        window.fixtureIdentity={emit(event,token){
          if(event==='SIGNED_OUT')session=null;
          else if(token)session={access_token:token,refresh_token:'fixture-refresh',user:identity};
          notify(event);
        }};
        export const isSupabaseConfigured=true;
        export const supabase={auth:{
          getSession:async()=>({data:{session}}),
          onAuthStateChange(callback){listeners.add(callback);return {data:{subscription:{unsubscribe(){listeners.delete(callback)}}}}},
          signOut:async(options)=>{session=null;sessionStorage.setItem('fixtureSignOutScope',options.scope);notify('SIGNED_OUT');return {error:null}},
          exchangeCodeForSession:async(code)=>{
            const attempts=Number(sessionStorage.getItem('fixtureCodeExchanges')??0)+1;
            sessionStorage.setItem('fixtureCodeExchanges',String(attempts));
            if(code==='missing-verifier'||attempts>1)return {error:{code:'pkce_code_verifier_not_found',message:'PKCE code verifier not found in storage.'}};
            notify('SIGNED_IN');return {data:{session},error:null};
          },
          setSession:async()=>{throw new Error('This flow must not sign in with a password again')},
          signInWithOAuth:async()=>{throw new Error('This fixture must not contact Google')}
        }};
      `;
    },
    configureServer(instance) { instance.middlewares.use(async (req, res, next) => {
      if (!["/login", "/auth/complete", "/account/mfa-enrollment", "/patient/dashboard", "/patient/profile", "/admin/dashboard", "/account/security"].includes(new URL(req.url, "http://fixture.test").pathname)) return next();
      res.setHeader("Content-Type", "text/html");
      res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><body><div id="root"></div><script type="module" src="/auth-sync-fixture.jsx"></script></body></html>'));
    }); },
  }, react()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, hmr: false, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  async function fixture({ status = 429, headers = {}, details = { code: "AUTH_SYNC_LIMIT", retryAfterSeconds: 60 },
    message = "Too many sign-in requests. Please wait a few minutes and try again.", role = "PATIENT", route = "/login",
    mfaBlocked = role === "ADMIN", profileComplete = true } = {}) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.clock.install();
    let outcome = { status, headers, details, message };
    let verified = !mfaBlocked;
    let gate = null;
    let release = () => {};
    const calls = [];
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await context.route("**/*", async routeRequest => {
      const request = routeRequest.request();
      const url = new URL(request.url());
      assert.equal(url.hostname, "127.0.0.1", "Never contact a live identity service.");
      if (!url.pathname.startsWith("/api/")) return routeRequest.continue();
      calls.push({ path: url.pathname, token: request.headers().authorization });
      if (url.pathname === "/api/auth/supabase/sync") {
        if (gate) await gate;
        if (outcome.status !== 200) return routeRequest.fulfill({ status: outcome.status, headers: outcome.headers,
          json: { message: outcome.message, details: outcome.details } });
        return routeRequest.fulfill({ json: { user: { id: "local-user", role, email: "user@example.test", profileComplete,
          mfa: { enrolled: true, accessBlocked: !verified } } } });
      }
      if (url.pathname === "/api/auth/sessions") return routeRequest.fulfill({ json: { sessions: [] } });
      if (["/api/auth/session/revoke", "/api/auth/mfa/revoke"].includes(url.pathname)) return routeRequest.fulfill({ json: { revoked: true } });
      if (url.pathname === "/api/auth/mfa/status") return routeRequest.fulfill({ json: { enrolled: true, required: true, sessionVerified: verified } });
      if (url.pathname === "/api/auth/mfa/verify") {
        verified = true;
        return routeRequest.fulfill({ json: { verified: true } });
      }
      throw new Error(`Unexpected API request: ${url.pathname}`);
    });
    await page.goto(`${origin}${route}`);
    return { page, calls, errors, syncCount: () => calls.filter(call => call.path === "/api/auth/supabase/sync").length,
      succeed() { outcome = { status: 200 }; },
      block() { gate = new Promise(resolve => { release = resolve; }); },
      release() { release(); gate = null; }, close: () => context.close() };
  }
  const limited = await fixture({ headers: { "Retry-After": "60" }, details: { code: "AUTH_SYNC_LIMIT", retryAfterSeconds: 900 } });
  try {
    const { page } = limited;
    await expect(page.getByRole("alert")).toContainText("We couldn't sign you in.");
    await expect(page.getByRole("status")).toHaveText("Try again in 1:00.");
    await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeDisabled();
    await expect(page.getByRole("link", { name: "Finish patient registration" })).toHaveCount(0);
    assert.equal(limited.syncCount(), 1);
    await page.evaluate(() => { for (let repeat = 0; repeat < 60; repeat++) window.fixtureIdentity.emit("SIGNED_IN"); });
    await page.clock.runFor(10);
    await page.evaluate(() => Promise.allSettled(Array.from({ length: 30 }, () => window.fixtureAuth.retryAuthSync())));
    assert.equal(limited.syncCount(), 1, "Focus and direct manual retries must honor the existing cooldown.");
    await expect(page.getByRole("status")).toHaveText("Try again in 1:00.");
    await page.clock.runFor(59_000);
    await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeDisabled();
    limited.succeed();
    await page.clock.runFor(1_000);
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Patient dashboard" })).toBeVisible();
    assert.equal(limited.syncCount(), 2);
    assert.deepEqual(limited.errors, []);
  } finally { await limited.close(); }

  const changedIdentity = await fixture();
  try {
    const { page } = changedIdentity;
    await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeDisabled();
    changedIdentity.succeed();
    await page.evaluate(() => window.fixtureIdentity.emit("SIGNED_IN", "identity-b"));
    await page.clock.runFor(1);
    await expect(page.getByRole("heading", { name: "Patient dashboard" })).toBeVisible();
    assert.equal(changedIdentity.calls.at(-1).token, "Bearer identity-b");
    await page.evaluate(() => { window.fixtureIdentity.emit("SIGNED_OUT"); window.fixtureIdentity.emit("SIGNED_IN", "identity-a"); });
    await page.clock.runFor(1);
    await expect.poll(changedIdentity.syncCount).toBe(3);
    await expect(page.getByRole("heading", { name: "Patient dashboard" })).toBeVisible();
    assert.equal(changedIdentity.calls.at(-1).token, "Bearer identity-a");
    assert.deepEqual(changedIdentity.errors, []);
  } finally { await changedIdentity.close(); }

  const overlapping = await fixture({ status: 503, message: "Sign-in is temporarily unavailable." });
  try {
    const { page } = overlapping;
    await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeEnabled();
    await expect(page.getByRole("link", { name: "Finish patient registration" })).toHaveCount(0);
    overlapping.succeed(); overlapping.block();
    await page.evaluate(() => { window.fixtureRetries = Promise.all([window.fixtureAuth.retryAuthSync(), window.fixtureAuth.retryAuthSync()]); });
    await expect.poll(overlapping.syncCount).toBe(2);
    overlapping.release();
    await page.evaluate(() => window.fixtureRetries);
    await expect(page.getByRole("heading", { name: "Patient dashboard" })).toBeVisible();
    assert.equal(overlapping.syncCount(), 2, "Concurrent explicit retries must share one request.");
    assert.deepEqual(overlapping.errors, []);
  } finally { overlapping.release(); await overlapping.close(); }

  const callback = await fixture({ status: 503, message: "Sign-in is temporarily unavailable.",
    route: "/auth/complete?code=fixture-oauth&mode=sign-in" });
  try {
    const { page } = callback;
    await expect(page.getByRole("alert")).toHaveText("Sign-in is temporarily unavailable.");
    await expect(page).toHaveURL(/\/auth\/complete\?mode=sign-in$/u);
    await page.reload();
    await expect(page.getByRole("alert")).toContainText("This sign-in link is incomplete or expired.");
    assert.equal(callback.syncCount(), 1, "Reloading the callback must not use a restored session.");
    assert.equal(await page.evaluate(() => window.sessionStorage.getItem("fixtureCodeExchanges")), "1");
    callback.succeed();
    await page.getByRole("link", { name: "Return to sign in" }).click();
    await expect(page.getByRole("heading", { name: "Patient dashboard" })).toBeVisible();
    assert.equal(callback.syncCount(), 2);
    assert.equal(await page.evaluate(() => window.sessionStorage.getItem("fixtureCodeExchanges")), "1");
    assert.deepEqual(callback.errors, []);
  } finally { await callback.close(); }

  const staleCallback = await fixture({ status: 200, route: "/auth/complete?code=missing-verifier&mode=sign-in" });
  try {
    const { page } = staleCallback;
    await expect(page.getByRole("alert")).toContainText("Return to sign in and try again in this browser.");
    await expect(page).toHaveURL(/\/auth\/complete\?mode=sign-in$/u);
    await expect(page.getByRole("link", { name: "Return to sign in" })).toBeVisible();
    assert.equal(staleCallback.syncCount(), 0, "A missing verifier must not authenticate a restored identity.");
    assert.deepEqual(staleCallback.errors, []);
  } finally { await staleCallback.close(); }

  const registration = await fixture({ status: 403, details: { code: "PATIENT_REGISTRATION_REQUIRED" }, message: "Create a patient account first or contact the hospital administrator." });
  try {
    await expect(registration.page.getByRole("link", { name: "Finish patient registration" })).toBeVisible();
    assert.deepEqual(registration.errors, []);
  } finally { await registration.close(); }

  // Previously enrolled patients ignore stale MFA state throughout routing and security settings.
  for (const [route, profileComplete, heading] of [
    ["/login", true, "Patient dashboard"],
    ["/patient/dashboard", true, "Patient dashboard"],
    ["/account/mfa-enrollment", true, "Patient dashboard"],
    ["/account/mfa-enrollment", false, "Patient profile setup"],
    ["/account/security", true, "Password and Security"],
  ]) {
    const patient = await fixture({ status: 200, route, profileComplete, mfaBlocked: true });
    try {
      await expect(patient.page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
      await expect(patient.page.getByRole("heading", { name: "Authenticator app", exact: true })).toHaveCount(0);
      await expect(patient.page.getByRole("link", { name: "Manage authenticator", exact: true })).toHaveCount(0);
      if (route === "/account/security") {
        await expect(patient.page.getByRole("heading", { name: "Password", exact: true })).toBeVisible();
        await expect(patient.page.getByRole("heading", { name: "Active sessions", exact: true })).toBeVisible();
        await Promise.all([
          patient.page.waitForEvent("load"),
          patient.page.getByRole("button", { name: "Sign out", exact: true }).click(),
        ]);
        await expect(patient.page.getByRole("button", { name: "Sign in with password", exact: true })).toBeVisible();
        assert.equal(patient.calls.filter(call => call.path === "/api/auth/session/revoke").length, 1);
        assert.equal(await patient.page.evaluate(() => window.sessionStorage.getItem("fixtureSignOutScope")), "local");
      }
      assert.equal(patient.calls.filter(call => call.path.startsWith("/api/auth/mfa/")).length, 0,
        "Patient navigation must not request authenticator status, enrollment or verification.");
      assert.deepEqual(patient.errors, []);
    } finally { await patient.close(); }
  }

  const personnelSecurity = await fixture({ status: 200, role: "ADMIN", route: "/account/security", mfaBlocked: false });
  try {
    await expect(personnelSecurity.page.getByRole("heading", { name: "Password and Security", exact: true })).toBeVisible();
    await expect(personnelSecurity.page.getByRole("heading", { name: "Authenticator app", exact: true })).toBeVisible();
    await expect(personnelSecurity.page.getByRole("link", { name: "Manage authenticator", exact: true })).toHaveAttribute("href", "/account/mfa-enrollment");
    await Promise.all([
      personnelSecurity.page.waitForEvent("load"),
      personnelSecurity.page.getByRole("button", { name: "Sign out", exact: true }).click(),
    ]);
    await expect(personnelSecurity.page.getByRole("button", { name: "Sign in with password", exact: true })).toBeVisible();
    assert.equal(personnelSecurity.calls.filter(call => call.path === "/api/auth/mfa/revoke").length, 1);
    assert.equal(personnelSecurity.calls.filter(call => call.path === "/api/auth/session/revoke").length, 1);
    assert.equal(await personnelSecurity.page.evaluate(() => window.sessionStorage.getItem("fixtureSignOutScope")), "local");
    assert.deepEqual(personnelSecurity.errors, []);
  } finally { await personnelSecurity.close(); }

  const mfa = await fixture({ status: 200, role: "ADMIN" });
  try {
    const { page } = mfa;
    await expect(page.getByRole("heading", { name: "Authenticator security" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Admin dashboard" })).toHaveCount(0);
    await page.getByLabel("Six-digit authenticator code").fill("123456");
    await page.getByRole("button", { name: "Verify", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Admin dashboard" })).toBeVisible();
    assert.equal(mfa.syncCount(), 2, "Verification must fetch fresh MFA state for the unchanged token.");
    assert.ok(mfa.calls.every(call => call.token === "Bearer identity-a"));
    assert.deepEqual(mfa.errors, []);
  } finally { await mfa.close(); }
  console.log("PASS: auth sync cooldown, retry and identity changes, single-use callback recovery, registration guidance, patient routing, and personnel MFA verification.");
} finally { await browser?.close(); await server.close(); }
