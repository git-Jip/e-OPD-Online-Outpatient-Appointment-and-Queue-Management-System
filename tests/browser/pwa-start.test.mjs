// Installed launch uses the real AuthProvider and role redirect with fictional identity/API boundaries.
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
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-pwa-start-"));
const entry = `
  import React from 'react'; import {createRoot} from 'react-dom/client';
  import {BrowserRouter,Routes,Route,useLocation} from 'react-router-dom';
  import {AuthProvider} from '/src/contexts/AuthContext.jsx';
  import {PwaStartPage} from '/src/pages/PwaStartPage.jsx';
  import {api} from '/src/services/api.js'; api.defaults.baseURL=location.origin+'/api';
  function Destination(){const {pathname}=useLocation();return <h1>{pathname}</h1>}
  createRoot(document.getElementById('root')).render(<React.StrictMode><BrowserRouter><AuthProvider><Routes>
    <Route path="/" element={<PwaStartPage/>}/>
    <Route path="*" element={<Destination/>}/>
  </Routes></AuthProvider></BrowserRouter></React.StrictMode>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{
    name: "isolated-pwa-start", enforce: "pre",
    resolveId(id) { if (id === "/pwa-start-fixture.jsx") return "/__pwa-start-fixture.jsx"; },
    load(id) {
      if (id === "/__pwa-start-fixture.jsx") return entry;
      const normalized = id.replaceAll("\\", "/").split("?")[0];
      if (normalized.endsWith("/pages/LandingPage.jsx")) return `
        import React from 'react';
        export function LandingPage(){return <h1>Public hospital website</h1>}
      `;
      if (normalized.endsWith("/config/supabase.js")) return `
        const session=window.fixtureSignedOut?null:{access_token:'fixture-access',refresh_token:'fixture-refresh',
          user:{id:'fixture-identity',email:'patient@example.test'}};
        const readiness=window.fixtureDelaySession?new Promise(resolve=>{window.fixtureResumeRestore=resolve}):Promise.resolve();
        export const isSupabaseConfigured=true;
        export const supabase={auth:{
          getSession:async()=>{await readiness;return {data:{session}}},
          onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}}}
        }};
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (new URL(req.url, "http://fixture.test").pathname !== "/") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><body><div id="root"></div><script type="module" src="/pwa-start-fixture.jsx"></script></body></html>'));
      });
    },
  }, react()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, hmr: false,
    fs: { allow: [root, temporaryDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  async function fixture({ standalone = true, appleStandalone = false, signedOut = false, delay = false,
    user = { id: "local-patient", role: "PATIENT", profileComplete: true } } = {}) {
    const context = await browser.newContext();
    await context.addInitScript(({ standalone, appleStandalone, signedOut, delay }) => {
      const matchMedia = globalThis.matchMedia.bind(globalThis);
      globalThis.matchMedia = (query) => {
        const result = matchMedia(query);
        if (query === "(display-mode: standalone)") Object.defineProperty(result, "matches", { value: standalone });
        return result;
      };
      Object.defineProperty(globalThis.navigator, "standalone", { value: appleStandalone });
      globalThis.fixtureSignedOut = signedOut;
      globalThis.fixtureDelaySession = delay;
    }, { standalone, appleStandalone, signedOut, delay });
    const calls = [], errors = [];
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      assert.equal(url.origin, origin, "The fixture never contacts a live identity or API service.");
      if (!url.pathname.startsWith("/api/")) return route.continue();
      calls.push({ path: url.pathname, method: request.method(), authorization: request.headers().authorization });
      assert.equal(url.pathname, "/api/auth/supabase/sync");
      return route.fulfill({ json: { user } });
    });
    await page.goto(origin);
    return { page, calls, errors, close: () => context.close() };
  }

  // Browser visits preserve the public landing, regardless of a restored account.
  for (const signedOut of [true, false]) {
    const test = await fixture({ standalone: false, signedOut });
    try {
      await expect(test.page.getByRole("heading", { name: "Public hospital website" })).toBeVisible();
      assert.equal(new URL(test.page.url()).pathname, "/");
      assert.deepEqual(test.errors, []);
    } finally { await test.close(); }
  }

  // No sign-in or dashboard redirect happens before the existing provider finishes restoration.
  const restoring = await fixture({ delay: true });
  try {
    await expect(restoring.page.getByText("Loading e-OPD…", { exact: true })).toBeVisible();
    assert.equal(new URL(restoring.page.url()).pathname, "/");
    await expect(restoring.page.getByRole("heading")).toHaveCount(0);
    assert.deepEqual(restoring.calls, []);
    await restoring.page.evaluate(() => globalThis.fixtureResumeRestore());
    await expect(restoring.page).toHaveURL(`${origin}/patient/dashboard`);
    assert.ok(restoring.calls.length > 0);
    assert.ok(restoring.calls.every(call => call.authorization === "Bearer fixture-access"));
    assert.deepEqual(restoring.errors, []);
  } finally { await restoring.close(); }

  const cases = [
    [{ signedOut: true }, "/login"],
    [{}, "/patient/dashboard"],
    [{ user: { id: "doctor", role: "DOCTOR" } }, "/doctor/dashboard"],
    [{ user: { id: "secretary", role: "DOCTOR_SECRETARY" } }, "/secretary/dashboard"],
    [{ user: { id: "staff", role: "OPD_STAFF" } }, "/staff/dashboard"],
    [{ user: { id: "admin", role: "ADMIN" } }, "/admin/dashboard"],
    [{ user: { id: "patient", role: "PATIENT", profileComplete: false } }, "/patient/profile"],
    [{ user: { id: "staff", role: "OPD_STAFF", mfa: { accessBlocked: true } } }, "/account/mfa-enrollment"],
    [{ user: { id: "staff", role: "OPD_STAFF", personnelPasswordSetupRequired: true } }, "/personnel/setup-password"],
    [{ standalone: false, appleStandalone: true }, "/patient/dashboard"],
  ];
  for (const [options, destination] of cases) {
    const test = await fixture(options);
    try {
      await expect(test.page).toHaveURL(`${origin}${destination}`);
      await expect(test.page.getByRole("heading", { name: destination, exact: true })).toBeVisible();
      await expect(test.page.getByRole("heading", { name: "Public hospital website" })).toHaveCount(0);
      assert.deepEqual(test.errors, []);
    } finally { await test.close(); }
  }
  console.log("PWA launch checks passed: delayed auth restoration, signed-out login, all role dashboards, profile/password/MFA gates, iOS standalone, unchanged browser landing.");
} finally {
  await browser?.close();
  await server.close();
  assert.equal(path.dirname(path.resolve(temporaryDirectory)), path.resolve(os.tmpdir()));
  assert.ok(path.basename(temporaryDirectory).startsWith("eopd-pwa-start-"));
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
