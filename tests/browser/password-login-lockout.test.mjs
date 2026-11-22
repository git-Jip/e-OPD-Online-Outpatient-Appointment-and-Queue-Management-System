// Run from the repository root: node tests/browser/password-login-lockout.test.mjs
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
const previews = path.join(root, "output/password-recovery");
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter, Route, Routes} from 'react-router-dom';
  import {LoginPage} from '/src/pages/auth/LoginPage.jsx';
  import {ForgotPasswordPage} from '/src/pages/auth/ForgotPasswordPage.jsx';
  import {AuthLayout} from '/src/layouts/AuthLayout.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  window.authActions=[];
  createRoot(document.getElementById('root')).render(
    <MemoryRouter initialEntries={['/login']}>
      <Routes>
        <Route element={<AuthLayout/>}>
        <Route path="/login" element={<LoginPage/>}/>
        <Route path="/forgot-password" element={<ForgotPasswordPage/>}/>
        </Route>
        <Route path="/patient/dashboard" element={<h1>Patient workspace</h1>}/>
        <Route path="/account/mfa-enrollment" element={<h1>Authenticator verification</h1>}/>
      </Routes>
    </MemoryRouter>
  );
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/password-login-browser"),
  plugins: [{
    name: "isolated-password-login", enforce: "pre",
    resolveId(id) { if (id === "/password-login-fixture.jsx") return "/__password-login-fixture.jsx"; },
    load(id) {
      if (id === "/__password-login-fixture.jsx") return entry;
      const normalized = id.replaceAll("\\", "/");
      if (normalized.endsWith("/contexts/AuthContext.jsx")) return `
        export function rememberAuthMode(mode) { window.authActions.push({type:'mode',mode}); }
        export function useAuth() { return {
          user:null, loading:false, authenticationConfigured:true, supabaseSignedIn:false,
          completeSupabaseSession:async(mode)=>{
            window.authActions.push({type:'complete',mode});
            return {user:{id:'fixture-patient',role:'PATIENT',profileComplete:true,mfa:{accessBlocked:!!window.mfaBlocked}}};
          }
        }; }
      `;
      if (normalized.endsWith("/config/supabase.js")) return `
        export const supabase={auth:{
          getSession:async()=>({data:{session:null}}),
          signInWithPassword:async()=>{throw new Error('Password sign-in must use the server attempt check.');},
          setSession:async(session)=>{window.authActions.push({type:'setSession',session});return {error:null};},
          resetPasswordForEmail:async(email,options)=>{
            window.authActions.push({type:'reset',email,options});
            if(window.holdReset) await new Promise(resolve=>{window.releaseReset=resolve;});
            if(window.resetThrows) throw new Error('Email service is temporarily unavailable.');
            return {error:window.resetError||null};
          },
          signInWithOAuth:async(input)=>{
            window.authActions.push({type:'google',input});
            if(window.googleThrows) throw new Error('Google could not be reached.');
            return {error:window.googleError||null};
          }
        }};
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/login") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><body><div id="root"></div><script type="module" src="/password-login-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

let browser;
try {
  await fs.mkdir(previews, {recursive:true});
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage();
  await page.clock.install();
  const errors = [];
  const requests = [];
  const session = { access_token: "fixture-access", refresh_token: "fixture-refresh" };
  let outcome = "invalid";
  let blockedUntil;
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://fonts.googleapis.com/**", route => route.abort());
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    assert.equal(new URL(request.url()).pathname, "/api/auth/password-login");
    assert.equal(request.method(), "POST");
    const input = request.postDataJSON();
    requests.push(input);
    assert.equal(input.email, "patient@example.test");
    if (outcome === "success") return route.fulfill({ json: { session } });
    if (outcome === "provider-limit") return route.fulfill({ status: 429, json: {
      message: "Sign-in is temporarily busy. Try again shortly.", details: { code: "PASSWORD_PROVIDER_LIMIT" },
    } });
    if (requests.length <= 4) return route.fulfill({ status: 401, json: {
      message: "Invalid email or password.", details: { code: "INVALID_CREDENTIALS", attemptsRemaining: 5 - requests.length },
    } });
    blockedUntil ??= await page.evaluate(() => new Date(Date.now() + 900_000).toISOString());
    return route.fulfill({ status: 429, json: {
      message: "Too many incorrect passwords. Try again in 15 minutes.",
      details: { code: "PASSWORD_LOGIN_BLOCKED", blockedUntil, retryAfterSeconds: 900 },
    } });
  });
  const url = `http://127.0.0.1:${server.httpServer.address().port}/login`;
  await page.goto(url);
  const email = page.getByLabel("Email address", { exact: true });
  const password = page.getByLabel("Password", { exact: true });
  const signIn = page.getByRole("button", { name: "Sign in", exact: true });
  await email.fill("Patient@Example.test");
  await password.fill("fixture-incorrect-password");
  for (let remaining = 4; remaining >= 1; remaining -= 1) {
    await signIn.click();
    await expect(page.getByRole("alert")).toHaveText(`Invalid email or password. ${remaining} ${remaining === 1 ? "attempt" : "attempts"} remaining.`);
  }
  await signIn.click();
  const cooldown = page.getByRole("button", { name: "Try again after cooldown", exact: true });
  await expect(cooldown).toBeDisabled();
  await expect(page.getByRole("alert")).toContainText("Try again in 15 minutes.");
  await expect(page.getByRole("status")).toContainText("Password sign-in available in 15:00.");
  assert.equal(requests.length, 5);
  assert.equal(await page.evaluate(() => globalThis.authActions.filter((action) => action.type === "setSession").length), 0);

  // The lock belongs to this normalized email; it does not block recovery or Google.
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page.getByRole("heading", { name: "Choose a way to continue", exact: true })).toBeVisible();
  assert.equal(await page.evaluate(() => globalThis.authActions.filter(action => action.type === "reset").length), 0);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Check your email", exact: true })).toBeVisible();
  assert.deepEqual(await page.evaluate(() => globalThis.authActions.find(action => action.type === "reset")), {
    type: "reset", email: "patient@example.test", options: {redirectTo: new URL("/reset-password", url).href},
  });
  await page.getByRole("link", { name: "Back to sign in", exact: true }).click();
  await expect(email).toHaveValue("patient@example.test");
  // Returning from recovery cannot bypass the server's password lock.
  await password.fill("fixture-incorrect-password");
  await signIn.click();
  await expect(cooldown).toBeDisabled();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
  await email.fill("other@example.test");
  await expect(signIn).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await email.fill("PATIENT@example.test");
  await expect(cooldown).toBeDisabled();
  await page.getByRole("button", { name: "Continue with Google" }).click();
  assert.deepEqual(await page.evaluate(() => globalThis.authActions.filter((action) => ["google", "reset"].includes(action.type)).map((action) => action.type)), ["reset", "google"]);

  // Refreshing cannot bypass the server lock; its response restores the countdown.
  await page.reload();
  await email.fill("patient@example.test");
  await password.fill("fixture-incorrect-password");
  await signIn.click();
  await expect(cooldown).toBeDisabled();
  assert.equal(requests.length, 7);
  await page.clock.fastForward(900_001);
  await expect(signIn).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  assert.equal(requests.length, 7, "Expiry must never submit a stored password automatically.");

  outcome = "provider-limit";
  await signIn.click();
  await expect(page.getByRole("alert")).toHaveText("Sign-in is temporarily busy. Try again shortly.");
  await expect(signIn).toBeEnabled();
  await expect(page.getByText(/attempts? remaining/)).toHaveCount(0);
  outcome = "success";
  await password.fill("fixture-correct-password");
  await page.evaluate(() => { globalThis.mfaBlocked = true; });
  await signIn.click();
  await expect(page.getByRole("heading", { name: "Patient workspace" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Authenticator verification" })).toHaveCount(0);
  assert.deepEqual(requests.at(-1), { email: "patient@example.test", password: "fixture-correct-password" });
  assert.deepEqual(await page.evaluate(() => globalThis.authActions.filter((action) => ["setSession", "complete"].includes(action.type))), [
    { type: "setSession", session }, { type: "complete", mode: "sign-in" },
  ]);

  // Recovery choices do not send email or look up accounts before Continue.
  await page.goto(url);
  await page.getByRole("button", {name:"Forgot password?",exact:true}).click();
  const choices = page.getByRole("group", {name:"Account recovery options",exact:true});
  const emailOption = choices.getByRole("radio", {name:"Send a reset link by email",exact:true});
  const googleOption = choices.getByRole("radio", {name:"Continue with Google",exact:true});
  const passwordOption = choices.getByRole("radio", {name:"Continue with password",exact:true});
  await expect(emailOption).toBeChecked();
  assert.equal(await page.evaluate(() => globalThis.authActions.length), 0);
  await page.getByRole("button", {name:"Continue",exact:true}).click();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Enter your email address.", {exact:true})).toBeVisible();
  await email.fill("invalid-address");
  await page.getByRole("button", {name:"Continue",exact:true}).click();
  await expect(page.getByText("Enter a valid email address.", {exact:true})).toBeVisible();
  assert.equal(await page.evaluate(() => globalThis.authActions.length), 0);
  await email.fill("Patient@Example.test");
  await page.getByRole("heading", {name:"Choose a way to continue",exact:true}).click();
  await page.screenshot({path:path.join(previews,"desktop.png"),animations:"disabled"});
  for (const width of [390,320]) {
    await page.setViewportSize({width,height:844});
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
    await page.screenshot({path:path.join(previews,"mobile-"+width+".png"),fullPage:true,animations:"disabled"});
  }
  await page.setViewportSize({width:1440,height:1000});
  await passwordOption.check();
  await page.getByRole("button", {name:"Continue",exact:true}).click();
  await expect(page.getByRole("heading", {name:"Sign in to e-OPD",exact:true})).toBeVisible();
  await expect(email).toHaveValue("patient@example.test");
  assert.equal(await page.evaluate(() => globalThis.authActions.length), 0);
  await page.getByRole("button", {name:"Forgot password?",exact:true}).click();
  await googleOption.check();
  await page.evaluate(() => {globalThis.googleThrows=true;});
  await page.getByRole("button", {name:"Continue with Google",exact:true}).click();
  await expect(page.getByRole("alert")).toHaveText("Google could not be reached.");
  await expect(emailOption).toBeEnabled();
  await page.evaluate(() => {globalThis.googleThrows=false;globalThis.googleError={message:"Google sign-in unavailable."};});
  await page.getByRole("button", {name:"Continue with Google",exact:true}).click();
  await expect(page.getByRole("alert")).toHaveText("Google sign-in unavailable.");
  const googleInput = await page.evaluate(() => globalThis.authActions.filter(action=>action.type==="google").at(-1).input);
  assert.equal(googleInput.provider, "google");
  assert.equal(googleInput.options.redirectTo, new URL("/auth/complete?mode=sign-in",url).href);
  assert.equal(googleInput.options.queryParams.prompt, "select_account");
  await emailOption.check();
  await page.evaluate(() => {globalThis.resetThrows=true;});
  await page.getByRole("button", {name:"Continue",exact:true}).click();
  await expect(page.getByRole("alert")).toHaveText("Email service is temporarily unavailable.");
  await expect(page.getByRole("button", {name:"Continue",exact:true})).toBeEnabled();
  await page.evaluate(() => {globalThis.resetThrows=false;globalThis.holdReset=true;});
  const resetsBefore = await page.evaluate(() => globalThis.authActions.filter(action=>action.type==="reset").length);
  await page.evaluate(() => {
    const form=globalThis.document.querySelector("form");
    form.requestSubmit();form.requestSubmit();
  });
  await expect(page.getByRole("button", {name:"Sending...",exact:true})).toBeDisabled();
  await expect(googleOption).toBeDisabled();
  await expect(email).toBeDisabled();
  await expect.poll(() => page.evaluate(() => typeof globalThis.releaseReset)).toBe("function");
  await page.evaluate(() => {globalThis.holdReset=false;globalThis.releaseReset();});
  await expect(page.getByRole("heading", {name:"Check your email",exact:true})).toBeVisible();
  assert.equal(await page.evaluate(() => globalThis.authActions.filter(action=>action.type==="reset").length), resetsBefore+1);
  await expect(page.getByRole("status")).toContainText("If an account uses patient@example.test, a password reset link has been sent.");
  await expect(page.getByRole("button", {name:/Resend link in/})).toBeDisabled();
  await page.screenshot({path:path.join(previews,"sent.png"),animations:"disabled"});
  await page.getByRole("button", {name:"Try another way",exact:true}).click();
  await expect(page.getByRole("button", {name:/Send again in/})).toBeDisabled();
  await page.clock.fastForward(60_001);
  await page.getByRole("button", {name:"Continue",exact:true}).click();
  await page.clock.fastForward(60_001);
  await page.evaluate(() => {globalThis.resetError={status:429,message:"Please wait before requesting another email."};});
  await page.getByRole("button", {name:"Resend link",exact:true}).click();
  await expect(page.getByRole("alert")).toHaveText("Please wait before requesting another email.");
  await page.evaluate(() => {globalThis.resetError=null;});
  await page.getByRole("button", {name:"Resend link",exact:true}).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("button", {name:/Resend link in/})).toBeDisabled();
  assert.equal((await page.locator("body").innerText()).includes("WhatsApp"), false);
  assert.deepEqual(errors, []);
  console.log("Password login/recovery checks passed: server cooldown, recovery choices, email privacy and validation, send/resend, busy guards, Google retry, password return, mobile layouts and existing patient access.");
} finally {
  await browser?.close();
  await server.close();
}
