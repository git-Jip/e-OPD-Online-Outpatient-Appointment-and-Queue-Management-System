/* global window, localStorage, sessionStorage */
// Run from the repository root: node tests/browser/personnel-session-expiry.test.mjs
import assert from "node:assert/strict";
import console from "node:console";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { build } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const entryId = path.join(root, "client/personnel-session-fixture.jsx").replaceAll("\\", "/");
const entry = `
  import React from 'react'; import {createRoot} from 'react-dom/client';
  import {AuthProvider,useAuth} from '/src/contexts/AuthContext.jsx';
  import {api} from '/src/services/api.js';
  window.fixtureLog = event => {
    const log = JSON.parse(sessionStorage.getItem('fixture-log') || '[]');
    log.push(event); sessionStorage.setItem('fixture-log', JSON.stringify(log));
  };
  const scenario = JSON.parse(sessionStorage.getItem('fixture-scenario'));
  window.fixtureScenario = scenario;
  api.defaults.adapter = async config => {
    window.fixtureLog({type:'api',path:config.url});
    if ((scenario.syncUnavailable && config.url === '/auth/supabase/sync') ||
        (scenario.accountUnavailable && config.url === '/protected')) {
      throw Object.assign(new Error('Fixture account inactive'),{config,response:{
        status:scenario.syncUnavailable?403:401,data:{message:scenario.syncUnavailable
          ?'Your account is not active yet. Please contact the hospital administrator or OPD staff.'
          :'Your account is unavailable or has not been linked to e-OPD.'}}});
    }
    if (config.url === '/auth/supabase/sync') return {
      config,status:200,data:{user:{id:'local-person',role:scenario.role,profileComplete:true,
        mfa:{enrolled:true,required:scenario.role!=='PATIENT',sessionVerified:scenario.verified,
          sessionExpired:scenario.expired,accessBlocked:!scenario.verified}}}
    };
    if (config.url === '/auth/mfa/revoke' && window.fixtureHoldRevocation) {
      await new Promise(resolve => { window.fixtureReleaseRevocation = resolve; });
    }
    const blocked = config.url === '/protected' && scenario.protectedBlocked;
    const failedRevoke = scenario.failRevocation && ['/auth/mfa/revoke','/auth/session/revoke'].includes(config.url);
    if (blocked || failedRevoke) {
      const expired = config.url === '/auth/session/revoke';
      throw Object.assign(new Error('Fixture access denied'),{config,response:{status:expired?401:403,
        data:{message:expired?'Your session is invalid or expired.':'Complete authenticator verification.',
          details:{code:'PERSONNEL_MFA_REQUIRED'}}}});
    }
    return {config,status:200,data:{revoked:true}};
  };
  window.fixtureRequest = () => api.get('/protected').catch(() => null);
  function Probe(){
    const auth=useAuth(); window.fixtureAuth=auth;
    const title=auth.loading?'Loading':!auth.supabaseSignedIn
      ?location.pathname==='/secretary/queue-display'?'Display unavailable':'Signed out'
      :auth.user?.mfa?.accessBlocked?'Authenticator verification':'Personnel workspace';
    return <h1>{title}</h1>;
  }
  createRoot(document.getElementById('root')).render(<React.StrictMode><AuthProvider><Probe/></AuthProvider></React.StrictMode>);
`;

const built = await build({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [{ name: "isolated-personnel-session", enforce: "pre",
    resolveId(id) { if (id.replaceAll("\\", "/") === entryId) return entryId; },
    load(id) {
      const normalized = id.replaceAll("\\", "/");
      if (normalized === entryId) return entry;
      if (normalized.endsWith("/config/supabase.js")) return `
        let session=JSON.parse(localStorage.getItem('fixture-provider-session')||'null');
        const listeners=new Set();
        window.fixtureEmitSignIn=()=>listeners.forEach(callback=>callback('SIGNED_IN',session));
        export const isSupabaseConfigured=true;
        export const supabase={auth:{
          getSession:async()=>({data:{session}}),
          onAuthStateChange(callback){listeners.add(callback);return{data:{subscription:{unsubscribe(){listeners.delete(callback)}}}}},
          signOut:async options=>{
            window.fixtureLog({type:'signout',scope:options.scope});
            session=null;localStorage.removeItem('fixture-provider-session');
            listeners.forEach(callback=>callback('SIGNED_OUT',null));
            if(window.fixtureScenario.signOutThrows)throw new Error('Fixture provider unreachable after local cleanup');
            return{error:null};
          }
        }};
      `;
    },
  }, react()],
  resolve: { dedupe: ["react", "react-dom"] },
  build: { write: false, minify: false,
    lib: { entry: entryId, formats: ["iife"], name: "PersonnelSessionFixture" } },
});
const script = (Array.isArray(built) ? built : [built]).flatMap(result => result.output)
  .filter(output => output.type === "chunk").map(output => output.code).join("\n");
const origin = "http://personnel.fixture.test";
const browser = await chromium.launch({ headless: true, channel: "chrome" });
let passed = 0;

async function fixture(scenario) {
  const context = await browser.newContext();
  const errors = [];
  await context.addInitScript(value => {
    if (sessionStorage.getItem("fixture-ready")) return;
    sessionStorage.setItem("fixture-ready", "true");
    sessionStorage.setItem("fixture-scenario", JSON.stringify(value));
    localStorage.setItem("fixture-provider-session", JSON.stringify({
      access_token: "isolated-personnel-token", user: {id: "identity-user", email: "staff@example.test"},
    }));
  }, scenario);
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    assert.equal(url.origin, origin, "The fixture never contacts a real auth or API service.");
    return route.fulfill(url.pathname === "/fixture.js"
      ? {contentType: "application/javascript", body: script}
      : {contentType: "text/html", body: '<!doctype html><html><body><div id="root"></div><script src="/fixture.js"></script></body></html>'});
  });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.clock.install();
  await page.goto(origin + (scenario.monitor ? "/secretary/queue-display" : "/admin/dashboard"));
  return {context,page,errors};
}

async function verifySignedOut(test, monitor = false) {
  await expect(test.page).toHaveURL(origin + (monitor ? "/secretary/queue-display" : "/login"));
  await expect(test.page.getByRole("heading", {name: monitor ? "Display unavailable" : "Signed out", exact: true})).toBeVisible();
  const state = await test.page.evaluate(() => ({
    identity: localStorage.getItem("fixture-provider-session"),
    log: JSON.parse(sessionStorage.getItem("fixture-log")),
  }));
  assert.equal(state.identity, null);
  assert.deepEqual(state.log.filter(event => event.type === "signout"), [{type: "signout",scope: "local"}]);
  for (const path of ["/auth/mfa/revoke", "/auth/session/revoke"]) {
    assert.equal(state.log.filter(event => event.path === path).length, 1);
  }
  assert.deepEqual(test.errors, []);
  passed++;
}

try {
  for (const role of ["ADMIN", "DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF"]) {
    const fresh = await fixture({role,verified:false,expired:false});
    try {
      await expect(fresh.page.getByRole("heading", {name:"Authenticator verification",exact:true})).toBeVisible();
      await fresh.page.clock.fastForward(16 * 60_000);
      await expect(fresh.page.getByRole("heading", {name:"Authenticator verification",exact:true})).toBeVisible();
      assert.equal(await fresh.page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-log")).some(event=>event.type==="signout")),false);
      passed++;
    } finally { await fresh.context.close(); }

    const restored = await fixture({role,verified:false,expired:true});
    try { await verifySignedOut(restored); } finally { await restored.context.close(); }

    const active = await fixture({role,verified:true,expired:false,protectedBlocked:true});
    try {
      await expect(active.page.getByRole("heading", {name:"Personnel workspace",exact:true})).toBeVisible();
      await active.page.clock.fastForward(16 * 60_000);
      await expect(active.page.getByRole("heading", {name:"Personnel workspace",exact:true})).toBeVisible();
      await active.page.evaluate(() => Promise.all([window.fixtureRequest(),window.fixtureRequest(),window.fixtureRequest()]));
      await verifySignedOut(active);
    } finally { await active.context.close(); }
  }

  const patient = await fixture({role:"PATIENT",verified:false,expired:true});
  try {
    await expect(patient.page.getByRole("heading", {name:"Authenticator verification",exact:true})).toBeVisible();
    assert.equal(await patient.page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-log")).some(event=>event.type==="signout")),false);
    passed++;
  } finally { await patient.context.close(); }

  for (const restored of [true, false]) {
    const inactive = await fixture({role:"DOCTOR",verified:true,expired:false,
      syncUnavailable:restored,accountUnavailable:!restored});
    try {
      if (!restored) {
        await expect(inactive.page.getByRole("heading", {name:"Personnel workspace",exact:true})).toBeVisible();
        await inactive.page.evaluate(() => window.fixtureRequest());
      }
      await verifySignedOut(inactive);
    } finally { await inactive.context.close(); }
  }

  const monitor = await fixture({role:"DOCTOR_SECRETARY",verified:false,expired:true,monitor:true});
  try { await verifySignedOut(monitor,true); } finally { await monitor.context.close(); }

  const failed = await fixture({role:"DOCTOR",verified:true,expired:false,protectedBlocked:true,
    failRevocation:true,signOutThrows:true});
  try {
    await expect(failed.page.getByRole("heading", {name:"Personnel workspace",exact:true})).toBeVisible();
    await failed.page.evaluate(() => window.fixtureRequest());
    await verifySignedOut(failed);
  } finally { await failed.context.close(); }

  const racing = await fixture({role:"OPD_STAFF",verified:true,expired:false,protectedBlocked:true});
  try {
    await expect(racing.page.getByRole("heading", {name:"Personnel workspace",exact:true})).toBeVisible();
    await racing.page.evaluate(() => { window.fixtureHoldRevocation=true;void window.fixtureRequest(); });
    await expect.poll(() => racing.page.evaluate(() => typeof window.fixtureReleaseRevocation)).toBe("function");
    await racing.page.evaluate(() => window.fixtureEmitSignIn());
    await expect(racing.page.getByRole("heading", {name:"Signed out",exact:true})).toBeVisible();
    assert.equal(await racing.page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-log")).filter(event=>event.path==="/auth/supabase/sync").length),1);
    await racing.page.evaluate(() => window.fixtureReleaseRevocation());
    await verifySignedOut(racing);
  } finally { await racing.context.close(); }

  console.log(`PASS ${passed} personnel-session scenarios: all roles, restored expiry, live expiry, fresh MFA, no idle timer, patient behavior, monitor privacy, failed revocation, and concurrent auth events.`);
} finally {
  await browser.close();
}
