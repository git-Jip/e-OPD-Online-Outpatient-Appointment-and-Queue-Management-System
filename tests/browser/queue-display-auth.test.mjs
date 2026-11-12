/* global window */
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
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-queue-display-auth-"));
const entry = `
  import React from 'react'; import {createRoot} from 'react-dom/client';
  import {BrowserRouter,Routes,Route} from 'react-router-dom';
  import {AuthProvider,useAuth} from '/src/contexts/AuthContext.jsx';
  import {QueueDisplayPage} from '/src/pages/doctor-secretary/QueueDisplayPage.jsx';
  import {api} from '/src/services/api.js'; api.defaults.baseURL=location.origin+'/api';
  sessionStorage.setItem('fixture-document-loads',String(Number(sessionStorage.getItem('fixture-document-loads')||'0')+1));
  function Workspace(){const {user,loading}=useAuth();return !loading&&user?<main><h1>Secretary workspace</h1><button onClick={()=>api.get('/doctor/queue-display').catch(()=>{})}>Load clinic</button></main>:null}
  createRoot(document.getElementById('root')).render(<React.StrictMode><BrowserRouter><AuthProvider><Routes>
    <Route path="/secretary/queue-display" element={<QueueDisplayPage/>}/>
    <Route path="/secretary/queue" element={<Workspace/>}/>
    <Route path="*" element={<h1>Private account screen must not open on the monitor</h1>}/>
  </Routes></AuthProvider></BrowserRouter></React.StrictMode>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") },
  plugins: [{ name: "isolated-queue-display-auth", enforce: "pre",
    resolveId(id) { if (id === "/queue-display-auth-fixture.jsx") return "/__queue-display-auth-fixture.jsx"; },
    load(id) {
      if (id === "/__queue-display-auth-fixture.jsx") return entry;
      // Keep the real provider, API interceptor, display and realtime hook.
      // Only the identity-service boundary is replaced; no live account is used.
      if (id.replaceAll("\\", "/").split("?")[0].endsWith("/config/supabase.js")) return `
        const listeners=new Set();
        let session=window.fixtureSignedOut||sessionStorage.getItem('fixture-signed-out')==='true'?null:{access_token:'display-auth-token',refresh_token:'fixture-refresh',user:{id:'identity-user',email:'secretary@example.test'}};
        const notify=event=>listeners.forEach(callback=>callback(event,session));
        window.fixtureIdentity={signOut(){session=null;sessionStorage.setItem('fixture-signed-out','true');notify('SIGNED_OUT')}};
        export const isSupabaseConfigured=true;
        export const supabase={auth:{
          getSession:async()=>({data:{session}}),
          onAuthStateChange(callback){listeners.add(callback);return {data:{subscription:{unsubscribe(){listeners.delete(callback)}}}}},
          signOut:async()=>{session=null;sessionStorage.setItem('fixture-signed-out','true');notify('SIGNED_OUT');return {error:null}}
        }};
      `;
    },
    configureServer(instance) { instance.middlewares.use(async (req, res, next) => {
      if (!/^\/(secretary\/queue-display|secretary\/queue|account\/mfa-enrollment|login|patient\/dashboard|admin\/dashboard|doctor\/dashboard)$/.test(new URL(req.url, "http://fixture.test").pathname)) return next();
      res.setHeader("Content-Type", "text/html");
      res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><body><div id="root"></div><script type="module" src="/queue-display-auth-fixture.jsx"></script></body></html>'));
    }); },
  }, react()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, hmr: false,
    fs: { allow: [root, temporaryDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios", "socket.io-client"] },
});

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  async function fixture({ role = "DOCTOR_SECRETARY", blocked = false, passwordSetup = false, signedOut = false,
    syncDenied = false, routePath = "/secretary/queue-display" } = {}) {
    const context = await browser.newContext({ timezoneId: "Asia/Manila" });
    const page = await context.newPage();
    await page.clock.install();
    if (signedOut) await page.addInitScript(() => { window.fixtureSignedOut = true; });
    const calls = [], errors = [], navigations = [];
    let requireMfa = blocked;
    page.on("pageerror", error => errors.push(error.message));
    page.on("framenavigated", frame => { if (frame === page.mainFrame()) navigations.push(new URL(frame.url()).pathname); });
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      assert.equal(url.origin, origin, "The auth fixture never contacts a live service.");
      if (url.pathname.startsWith("/socket.io/")) return route.fulfill({ status: 503, body: "Realtime unavailable in isolated fixture" });
      if (!url.pathname.startsWith("/api/")) return route.continue();
      calls.push({ path: url.pathname, token: request.headers().authorization });
      if (["/api/auth/mfa/revoke","/api/auth/session/revoke"].includes(url.pathname)) {
        return route.fulfill({ json: { revoked: true } });
      }
      if (url.pathname === "/api/auth/supabase/sync") {
        if (syncDenied) return route.fulfill({ status: 403, json: { message: "Access unavailable" } });
        return route.fulfill({ json: { user: { id: "local-user", role, profileComplete: true,
          personnelPasswordSetupRequired: passwordSetup, mfa: { accessBlocked: requireMfa } } } });
      }
      if (url.pathname === "/api/doctor/queue-display") {
        if (requireMfa) return route.fulfill({ status: 403,
          json: { message: "Authenticator verification is required.", details: { code: "PERSONNEL_MFA_REQUIRED" } } });
        const queueDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
        return route.fulfill({ json: { display: { queueDate, roomNumber: "104", status: "OPEN",
          current: { queueNumber: 7, status: "CALLED" }, consultationInProgress: false, nextQueueNumbers: [2, 8, 10] } } });
      }
      throw new Error(`Unexpected API request: ${url.pathname}`);
    });
    await page.goto(`${origin}${routePath}`);
    return { page, calls, errors, navigations, close: () => context.close(), requireMfa: () => { requireMfa = true; } };
  }
  async function assertSafeMonitor(test, heading = "Display unavailable") {
    const { page } = test;
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await expect(page.locator(".queue-display-number")).toHaveText("—");
    assert.deepEqual(await page.getByRole("list", { name: "Next queue numbers", exact: true }).getByRole("listitem").allTextContents(), ["—", "—", "—"]);
    assert.equal(new URL(page.url()).pathname, "/secretary/queue-display");
    assert.ok(test.navigations.length > 0 && test.navigations.every(pathname => pathname === "/secretary/queue-display"),
      "Account, authenticator and sign-in pages must never replace the display.");
    await expect(page.getByRole("textbox")).toHaveCount(0);
    await expect(page.getByRole("link")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Private account screen must not open on the monitor" })).toHaveCount(0);
    assert.deepEqual(test.errors, []);
  }

  const reset = await fixture();
  try {
    await expect(reset.page.locator(".queue-display-number")).toHaveText("7");
    const initialSyncCount = reset.calls.filter(call => call.path === "/api/auth/supabase/sync").length;
    reset.requireMfa();
    await reset.page.clock.runFor(5001);
    await expect.poll(() => reset.page.evaluate(() => Number(window.sessionStorage.getItem("fixture-document-loads"))).catch(() => 0)).toBe(2);
    await assertSafeMonitor(reset);
    assert.equal(reset.calls.filter(call => call.path === "/api/auth/supabase/sync").length,initialSyncCount,
      "An expired personnel session must sign out instead of restoring the same identity.");
    for (const path of ["/api/auth/mfa/revoke","/api/auth/session/revoke"]) {
      assert.equal(reset.calls.filter(call=>call.path===path).length,1,path);
    }
    assert.ok(reset.calls.every(call => call.token === "Bearer display-auth-token"));
  } finally { await reset.close(); }

  for (const options of [{ role: "PATIENT" }, { role: "DOCTOR" }, { role: "ADMIN" },
    { blocked: true }, { passwordSetup: true }, { signedOut: true }, { syncDenied: true }]) {
    const unauthorized = await fixture(options);
    try {
      await assertSafeMonitor(unauthorized);
      assert.equal(unauthorized.calls.filter(call => call.path === "/api/doctor/queue-display").length, 0,
        `Unauthorized restoration must not fetch queue numbers: ${JSON.stringify(options)}`);
    } finally { await unauthorized.close(); }
  }

  const signedOut = await fixture();
  try {
    await expect(signedOut.page.locator(".queue-display-number")).toHaveText("7");
    await signedOut.page.evaluate(() => window.fixtureIdentity.signOut());
    await assertSafeMonitor(signedOut);
  } finally { await signedOut.close(); }

  const workspace = await fixture({ routePath: "/secretary/queue" });
  try {
    await expect(workspace.page.getByRole("heading", { name: "Secretary workspace", exact: true })).toBeVisible();
    workspace.requireMfa();
    await workspace.page.getByRole("button", { name: "Load clinic", exact: true }).click();
    await expect(workspace.page).toHaveURL(`${origin}/login`);
    await expect(workspace.page.getByRole("heading", { name: "Private account screen must not open on the monitor" })).toBeVisible();
    assert.deepEqual(workspace.errors, []);
  } finally { await workspace.close(); }
  console.log("PASS: real AuthProvider and API interceptor keep expired personnel sessions, sign-out, wrong roles, blocked setup and unauthorized restoration on an empty monitor; the secretary workspace returns to sign-in.");
} finally {
  await browser?.close();
  await server.close();
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
