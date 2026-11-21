// Run from the repository root: node tests/browser/patient-signup-email-code.test.mjs
import assert from "node:assert/strict";
import console from "node:console";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const previewDirectory = path.join(root, "output/password-checklist");
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter, Route, Routes} from 'react-router-dom';
  import {SignUpPage} from '/src/pages/auth/SignUpPage.jsx';
  import {LegalDocumentModalHost} from '/src/pages/legal/LegalPages.jsx';
  import '/src/styles.css';
  window.authActions=[];
  createRoot(document.getElementById('root')).render(
    <MemoryRouter initialEntries={['/signup']}>
      <Routes>
        <Route path="/signup" element={<main className="mx-auto max-w-xl p-5"><SignUpPage/></main>}/>
        <Route path="/patient/profile" element={<h1>Patient information setup</h1>}/>
        <Route path="/patient/dashboard" element={<h1>Patient workspace</h1>}/>
      </Routes>
      <LegalDocumentModalHost/>
    </MemoryRouter>
  );
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/patient-signup-email-code-browser"),
  plugins: [{
    name: "isolated-patient-signup-email-code", enforce: "pre",
    resolveId(id) { if (id === "/patient-signup-fixture.jsx") return "/__patient-signup-fixture.jsx"; },
    load(id) {
      if (id === "/__patient-signup-fixture.jsx") return entry;
      const normalized = id.replaceAll("\\", "/");
      if (normalized.endsWith("/contexts/AuthContext.jsx")) return `
        export function rememberAuthMode(mode,termsAccepted) { window.authActions.push({type:'mode',mode,termsAccepted}); }
        export function useAuth() { return {
          user:null, loading:false, authError:null, authenticationConfigured:true,
          supabaseSignedIn:new URLSearchParams(location.search).get('scenario')==='invite',
          completeSupabaseSession:async(mode)=>{
            window.authActions.push({type:'complete',mode});
            if(window.syncFailures>0) {
              window.syncFailures-=1;
              throw new Error('Account setup is temporarily unavailable. Please try again.');
            }
            return {user:{id:'fixture-patient',role:'PATIENT',profileComplete:false}};
          }
        }; }
      `;
      if (normalized.endsWith("/config/supabase.js")) return `
        export const supabase={auth:{
          signUp:async(input)=>{
            window.authActions.push({type:'signup',input});
            if(window.signupResult) return window.signupResult;
            if(window.signupError) return {data:{user:null,session:null},error:window.signupError};
            return {data:{user:{id:'fixture-patient',identities:[{provider:'email'}]},session:null},error:null};
          },
          verifyOtp:async(input)=>{
            const mode = window.authActions.at(-1);
            const pending = JSON.parse(sessionStorage.getItem('eopd_patient_signup_verification'));
            if(mode?.type!=='mode'||mode.mode!=='sign-up'||pending?.email!==input.email||pending.termsAccepted!==true) {
              throw new Error('Signup intent and consent must be restored before email verification.');
            }
            window.authActions.push({type:'verify',input});
            if(!['123456','00123456','1234567890'].includes(input.token)) return {data:{user:null,session:null},error:{message:'The verification code is invalid or has expired.'}};
            return {data:{user:{id:'fixture-patient'},session:{access_token:'fixture-access',refresh_token:'fixture-refresh'}},error:null};
          },
          resend:async(input)=>{
            window.authActions.push({type:'resend',input});
            return window.resendLimited
              ? {error:{status:429,message:'For security purposes, please try again in 60 seconds.'}}
              : {error:null};
          },
          updateUser:async(input)=>{
            window.authActions.push({type:'updateUser',input});
            return {data:{user:{id:'fixture-patient'}},error:null};
          },
          signInWithOAuth:async(input)=>{
            window.authActions.push({type:'google',input});
            return {data:{},error:null};
          }
        }};
      `;
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (new URL(req.url, "http://fixture.test").pathname !== "/signup") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><body><div id="root"></div><script type="module" src="/patient-signup-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

const reader = (page) => page.getByRole("dialog", {name: "Terms and Conditions and Privacy Notice", exact: true});
const documents = (page) => reader(page).getByRole("region", {name: "Legal documents", exact: true});
const accept = (page) => reader(page).getByRole("button", {
  name: "I have read the Terms and Conditions and Privacy Notice", exact: true,
});
const consent = (page) => page.getByRole("checkbox", {
  name: "I accept the Terms and Conditions and Privacy Notice.",
});

async function acceptTerms(page) {
  await expect(reader(page)).toBeVisible();
  await documents(page).evaluate((area) => { area.scrollTop = area.scrollHeight; });
  await expect(accept(page)).toBeEnabled();
  await accept(page).click();
  await expect(reader(page)).toHaveCount(0);
  await expect(consent(page)).not.toBeChecked();
  await consent(page).check();
  await expect(consent(page)).toBeChecked();
}

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const context = await browser.newContext();
  const errors = [];
  await context.addInitScript(() => {
    if (!globalThis.sessionStorage.getItem("fixture-draft-initialized")) {
      globalThis.sessionStorage.setItem("fixture-draft-initialized", "true");
      if (new URL(globalThis.location.href).searchParams.get("scenario") !== "fresh") {
        globalThis.sessionStorage.setItem("eopd_patient_signup_draft", JSON.stringify({
          choice: "new", details: {firstName: "Fixture", lastName: "Patient"},
          createdAt: Date.now(), boundUserId: null,
        }));
      }
    }
    globalThis.open = () => { throw new Error("Email-code signup must stay in its existing tab."); };
  });
  await context.route("**/*", async (route) => {
    assert.equal(new URL(route.request().url()).hostname, "127.0.0.1", "The fixture must never contact a live auth or email service.");
    await route.continue();
  });
  await context.route("https://fonts.googleapis.com/**", (route) => route.abort());
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.install();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/signup`;
  const actions = (type) => page.evaluate((wanted) => globalThis.authActions.filter((action) => action.type === wanted), type);
  const storage = () => page.evaluate(() => ({
    local: {...globalThis.localStorage}, session: {...globalThis.sessionStorage},
  }));
  const pending = () => page.evaluate(() => JSON.parse(globalThis.sessionStorage.getItem("eopd_patient_signup_verification")));
  await page.goto(`${url}?scenario=fresh`);
  // The same patient rules used at the counter must still gate signup.
  await page.getByRole("button", {name: /^New patient/}).click();
  await page.getByRole("link", {name: "Privacy Notice", exact: true}).click();
  const privacyDialog = page.getByRole("dialog", {name: "Privacy Notice", exact: true});
  await expect(privacyDialog).toBeVisible();
  await privacyDialog.getByRole("button", {name: "Close Privacy Notice", exact: true}).click();
  await page.locator('input[name="firstName"]').fill("Fixture2");
  await page.locator('input[name="lastName"]').fill("Patient");
  const contactNumber = page.locator('input[name="contactNumber"]');
  await contactNumber.fill("1");
  await expect(contactNumber).not.toHaveAttribute("aria-invalid", "true");
  await contactNumber.fill("1a");
  await expect(page.getByText("Use digits only in the contact number.", {exact: true})).toBeVisible();
  await contactNumber.fill("1");
  await expect(contactNumber).not.toHaveAttribute("aria-invalid", "true");
  await page.getByRole("button", {name: "Continue", exact: true}).click();
  await expect(page.getByText("First name cannot contain numbers.", {exact: true})).toBeVisible();
  await expect(page.getByText("Enter an 11-digit contact number.", {exact: true})).toBeVisible();
  await expect(page.getByText("Enter a birth date before today.", {exact: true})).toBeVisible();
  await expect(page.getByText("Address must contain at least 5 characters.", {exact: true})).toBeVisible();
  await expect(reader(page)).toHaveCount(0);
  assert.equal((await actions("signup")).length, 0);
  await page.locator('input[name="firstName"]').fill("Fixture");
  await contactNumber.fill("09123456789");
  await page.locator('input[name="dateOfBirth"]').fill("2000-02-29");
  await page.locator('input[name="addressLine"]').fill("Fixture Street");
  await page.getByRole("button", {name: "Continue", exact: true}).click();
  await expect(reader(page)).toBeVisible();
  await expect(reader(page).getByRole("heading", {name: "1. About e-OPD", exact: true})).toBeVisible();
  await expect(reader(page).getByRole("heading", {name: "1. Who is responsible for your information", exact: true})).toBeAttached();
  await expect(accept(page)).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", {name: "Create your account", exact: true})).toBeVisible();
  await expect(consent(page)).not.toBeChecked();
  const password = page.getByLabel("Password", {exact: true});
  const confirmation = page.getByLabel("Confirm password", {exact: true});
  const checklist = page.getByRole("group", {name: "Password requirements", exact: true});
  const passwordFields = page.getByRole("group", {name: "Choose a password", exact: true});
  await expect(checklist).toBeVisible();
  await expect(checklist.getByRole("listitem")).toHaveCount(6);
  await expect(checklist.getByText("0/6 met", {exact: true})).toBeVisible();
  const confirmationBox = await confirmation.boundingBox();
  const checklistBox = await checklist.boundingBox();
  assert.ok(checklistBox.y >= confirmationBox.y + confirmationBox.height,
    "The checklist must appear immediately after Confirm password.");
  await expect(password).toHaveAttribute("aria-describedby", "signup-password-requirements");
  for (const [value, newlyMet] of [
    ["A", "uppercase"], ["Aa", "lowercase"], ["Aa1", "number"],
    ["Aa1!", "special"], ["Abcdef1!", "length"],
  ]) {
    await password.fill(value);
    await expect(checklist.locator('[data-requirement="' + newlyMet + '"]')).toHaveAttribute("data-state", "met");
  }
  await password.fill("abcdef1!");
  await expect(checklist.locator('[data-requirement="uppercase"]')).toHaveAttribute("data-state", "unmet");
  await confirmation.fill("abcdef1!");
  await expect(checklist.locator('[data-requirement="match"]')).toHaveAttribute("data-state", "met");
  await fs.mkdir(previewDirectory, {recursive: true});
  await page.setViewportSize({width: 1000, height: 1000});
  await passwordFields.screenshot({path: path.join(previewDirectory, "desktop-in-progress.png"), animations: "disabled"});
  await password.fill("Abcdef1!");
  await expect(checklist.locator('[data-requirement="match"]')).toHaveAttribute("data-state", "unmet");
  await confirmation.fill("Abcdef1!");
  await expect(checklist.getByText("6/6 met", {exact: true})).toBeVisible();
  await confirmation.blur();
  await passwordFields.screenshot({path: path.join(previewDirectory, "desktop-complete.png"), animations: "disabled"});
  await page.setViewportSize({width: 320, height: 900});
  assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth));
  await passwordFields.screenshot({path: path.join(previewDirectory, "mobile-complete.png"), animations: "disabled"});
  await page.setViewportSize({width: 1000, height: 1000});
  await page.getByLabel("Email address", {exact: true}).fill("Patient@Example.test");
  await password.fill("Fixture-password-for-signup1!");
  await confirmation.fill("Fixture-password-for-signup1!");
  await page.getByRole("button", {name: "Show password", exact: true}).click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(confirmation).toHaveAttribute("type", "password");
  await page.getByRole("button", {name: "Show confirm password", exact: true}).click();
  await expect(confirmation).toHaveAttribute("type", "text");
  await page.getByRole("button", {name: "Hide password", exact: true}).click();
  await expect(password).toHaveAttribute("type", "password");
  const sendCode = page.getByRole("button", {name: "Send verification code", exact: true});
  const googleSignup = page.getByRole("button", {name: "Create account with Google", exact: true});
  await expect(sendCode).toBeDisabled();
  await expect(googleSignup).toBeDisabled();
  const termsLink = page.getByRole("link", {name: "Terms and Conditions", exact: true});
  await termsLink.click();
  await expect(reader(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(termsLink).toBeFocused();
  await expect(page.getByLabel("Email address", {exact: true})).toHaveValue("Patient@Example.test");
  await expect(password).toHaveValue("Fixture-password-for-signup1!");
  await expect(confirmation).toHaveValue("Fixture-password-for-signup1!");
  await expect(consent(page)).not.toBeChecked();
  await consent(page).press("Space");
  await expect(accept(page)).toBeDisabled();
  await documents(page).focus();
  await page.keyboard.press("End");
  await expect(accept(page)).toBeEnabled();
  await accept(page).click();
  await expect(reader(page)).toHaveCount(0);
  await expect(consent(page)).not.toBeChecked();
  await expect(sendCode).toBeDisabled();
  await expect(googleSignup).toBeDisabled();
  await expect(page.getByText("Documents reviewed. Tick the checkbox to accept.")).toBeVisible();
  await consent(page).check();
  await expect(consent(page)).toBeChecked();
  await expect(sendCode).toBeEnabled();
  await expect(googleSignup).toBeEnabled();
  await consent(page).uncheck();
  await expect(sendCode).toBeDisabled();
  await expect(googleSignup).toBeDisabled();
  await consent(page).click();
  await expect(consent(page)).toBeChecked();
  await expect(reader(page)).toHaveCount(0);
  for (const weakPassword of ["abcdef1!", "ABCDEF1!", "Abcdefg!", "Abcdef12"]) {
    await password.fill(weakPassword);
    await confirmation.fill(weakPassword);
    await expect(sendCode).toBeDisabled();
    assert.equal((await actions("signup")).length, 0);
  }
  await password.fill("Fixture-password-for-signup1!");
  await confirmation.fill("Fixture-password-for-signup1!");
  await sendCode.click();
  await expect(page.getByRole("heading", {name: "Verify your email", exact: true})).toBeVisible();
  await expect(page.getByRole("button", {name: "Resend code in 60s", exact: true})).toBeDisabled();
  await page.clock.fastForward(1000);
  await expect(page.getByRole("button", {name: "Resend code in 59s", exact: true})).toBeDisabled();
  assert.equal((await actions("resend")).length, 0);
  await page.screenshot({path: path.join(previewDirectory, "verification-code.png"), animations: "disabled"});
  assert.equal((await actions("signup")).length, 1);
  assert.equal((await actions("complete")).length, 0, "No patient sync before email verification.");
  assert.equal((await pending()).email, "patient@example.test");
  assert.equal((await pending()).termsAccepted, true);
  assert.equal(await password.count(), 0);
  assert.equal(JSON.stringify(await storage()).includes("Fixture-password-for-signup1!"), false);
  assert.equal(context.pages().length, 1);

  const code = page.getByLabel("Verification code", {exact: true});
  const verify = page.getByRole("button", {name: "Create Account", exact: true});
  await code.fill("00123456");
  await expect(code).toHaveValue("00123456");
  await expect(verify).toBeEnabled();
  await code.fill("12345");
  await expect(verify).toBeDisabled();
  await code.fill("111111");
  await verify.click();
  await expect(page.getByRole("alert")).toContainText("invalid or has expired");
  assert.equal((await actions("complete")).length, 0);
  assert.ok((await storage()).session.eopd_patient_signup_draft);
  assert.equal(JSON.stringify(await storage()).includes("111111"), false);
  await code.fill("00123456");
  await page.reload();
  await expect(page.getByRole("heading", {name: "Verify your email", exact: true})).toBeVisible();
  await expect(reader(page)).toHaveCount(0);
  await expect(code).toHaveValue("");
  assert.equal((await actions("signup")).length, 0, "Reload must not send another email.");
  assert.equal((await actions("complete")).length, 0);
  assert.equal(JSON.stringify(await storage()).includes("00123456"), false);
  await expect(page.getByRole("button", {name: /Resend code in \d+s/})).toBeDisabled();

  await page.clock.fastForward(60_001);
  await page.evaluate(() => { globalThis.resendLimited = true; });
  await page.getByRole("button", {name: "Resend code", exact: true}).click();
  await expect(page.getByRole("alert")).toContainText("Too many attempts. Wait a moment before trying again.");
  const resendInputs = (await actions("resend")).map((action) => action.input);
  assert.equal(resendInputs.length, 1);
  assert.equal(resendInputs[0].type, "signup");
  assert.equal(resendInputs[0].email, "patient@example.test");
  assert.equal((await actions("complete")).length, 0);
  await page.clock.fastForward(60_001);
  await page.evaluate(() => { globalThis.resendLimited = false; });
  await page.getByRole("button", {name: "Resend code", exact: true}).click();
  await expect(page.getByRole("button", {name: /Resend code in \d+s/})).toBeDisabled();
  assert.equal((await actions("resend")).length, 2);
  await page.getByRole("button", {name: "Change email", exact: true}).click();
  await expect(reader(page)).toBeVisible();
  await acceptTerms(page);
  await expect(page.getByRole("heading", {name: "Create your account", exact: true})).toBeVisible();
  assert.equal(await pending(), null);
  await expect(password).toHaveValue("");
  await expect(confirmation).toHaveValue("");
  await page.getByLabel("Email address", {exact: true}).fill("second@example.test");
  await password.fill("Fixture-password-for-signup1!");
  await confirmation.fill("Fixture-password-for-signup1!");
  await sendCode.click();
  await page.evaluate(() => {
    const key = "eopd_patient_signup_verification";
    const verification = JSON.parse(globalThis.sessionStorage.getItem(key));
    delete verification.termsAccepted;
    globalThis.sessionStorage.setItem(key, JSON.stringify(verification));
    globalThis.sessionStorage.setItem("eopd_signup_terms_accepted", "true");
  });
  await page.reload();
  await expect(reader(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(consent(page)).not.toBeChecked();
  await code.fill("00123456");
  await expect(code).toHaveValue("00123456");
  await expect(verify).toBeDisabled();
  assert.equal((await actions("verify")).length, 0);
  await consent(page).click();
  await acceptTerms(page);
  await expect(code).toHaveValue("00123456");
  assert.equal((await pending()).termsAccepted, true);
  await page.evaluate(() => { globalThis.syncFailures = 1; });
  await verify.click();
  await expect(page.getByRole("alert")).toContainText("Account setup is temporarily unavailable.");
  await expect(code).toHaveCount(0);
  await page.getByRole("button", {name: "Continue account setup", exact: true}).click();
  await expect(page.getByRole("heading", {name: "Patient information setup", exact: true})).toBeVisible();
  assert.deepEqual((await actions("verify")).map((action) => action.input), [{email: "second@example.test", token: "00123456", type: "email"}]);
  assert.deepEqual(await actions("complete"), [{type: "complete", mode: "sign-up"}, {type: "complete", mode: "sign-up"}]);
  assert.equal(await pending(), null);
  assert.equal(context.pages().length, 1);

  // Email OTP length is configurable: preserve both supported boundaries without truncation.
  for (const token of ["123456", "1234567890"]) {
    const boundary = await context.newPage();
    boundary.on("pageerror", (error) => errors.push(error.message));
    await boundary.setViewportSize({width: 390, height: 740});
    await boundary.goto(url);
    await expect(reader(boundary)).toBeVisible();
    const dialogBox = await reader(boundary).boundingBox();
    assert.ok(dialogBox && dialogBox.x >= 0 && dialogBox.x + dialogBox.width <= 390,
      "The consent dialog must fit a mobile viewport.");
    await acceptTerms(boundary);
    const boundaryEmail = `length-${token.length}@example.test`;
    await boundary.getByLabel("Email address", {exact: true}).fill(boundaryEmail);
    await boundary.getByLabel("Password", {exact: true}).fill("Fixture-boundary-password1!");
    await boundary.getByLabel("Confirm password", {exact: true}).fill("Fixture-boundary-password1!");
    await boundary.getByRole("button", {name: "Send verification code", exact: true}).click();
    const boundaryCode = boundary.getByLabel("Verification code", {exact: true});
    await boundaryCode.fill(token);
    await expect(boundaryCode).toHaveValue(token);
    await boundary.getByRole("button", {name: "Create Account", exact: true}).click();
    await expect(boundary.getByRole("heading", {name: "Patient information setup", exact: true})).toBeVisible();
    assert.deepEqual(await boundary.evaluate(() => globalThis.authActions.filter((action) => action.type === "verify").map((action) => action.input)), [
      {email: boundaryEmail, token, type: "email"},
    ]);
    await boundary.close();
  }

  // An existing invitation session still sets its password without sending a new signup code.
  const invite = await context.newPage();
  invite.on("pageerror", (error) => errors.push(error.message));
  await invite.goto(`${url}?scenario=invite`);
  await acceptTerms(invite);
  await invite.getByLabel("Password", {exact: true}).fill("Fixture-invitation-password1!");
  await invite.getByLabel("Confirm password", {exact: true}).fill("Fixture-invitation-password1!");
  await invite.getByRole("button", {name: "Finish account setup", exact: true}).click();
  await expect(invite.getByRole("heading", {name: "Patient information setup", exact: true})).toBeVisible();
  assert.deepEqual(await invite.evaluate(() => globalThis.authActions.filter((action) => ["signup", "verify", "updateUser", "complete"].includes(action.type))), [
    {type: "updateUser", input: {password: "Fixture-invitation-password1!"}},
    {type: "complete", mode: "sign-up"},
  ]);
  await invite.close();

  // Google retains its OAuth handoff and does not create an email-code request.
  const google = await context.newPage();
  google.on("pageerror", (error) => errors.push(error.message));
  await google.goto(url);
  await acceptTerms(google);
  await google.getByRole("button", {name: "Create account with Google", exact: true}).click();
  const googleActions = await google.evaluate(() => globalThis.authActions);
  assert.equal(googleActions.filter((action) => action.type === "google").length, 1);
  assert.equal(googleActions.find((action) => action.type === "google").input.provider, "google");
  assert.equal(googleActions.filter((action) => ["signup", "verify", "complete"].includes(action.type)).length, 0);
  await google.close();
  const policyPage = await context.newPage();
  policyPage.on("pageerror", (error) => errors.push(error.message));
  await policyPage.goto(url);
  await acceptTerms(policyPage);
  await policyPage.getByLabel("Email address", {exact: true}).fill("patient@example.test");
  const policyChecklist = policyPage.getByRole("group", {name: "Password requirements", exact: true});
  const providerErrors = [
    {error: {code: "weak_password", name: "AuthWeakPasswordError",
      message: "Password should contain at least one character of each: abcdefghijklmnopqrstuvwxyz, ABCDEFGHIJKLMNOPQRSTUVWXYZ, 0123456789, !@#"},
    expected: "This password wasn't accepted. Try a different password."},
    {error: {message: "Password should contain at least one character of each: abcdefghijklmnopqrstuvwxyz"},
      expected: "This password wasn't accepted. Try a different password."},
    {error: {code: "weak_password", reasons: ["pwned"], message: "Password was compromised in a breach."},
      expected: "This password is too common. Choose a different password."},
    {error: {code: "weak_password", reasons: ["length"], message: "Password should be at least 12 characters."},
      expected: "Choose a longer password and follow the requirements above."},
  ];
  for (const [index, scenario] of providerErrors.entries()) {
    await policyPage.getByLabel("Password", {exact: true}).fill("Fixture-password-" + index + "!");
    await policyPage.getByLabel("Confirm password", {exact: true}).fill("Fixture-password-" + index + "!");
    await policyPage.evaluate(error => { globalThis.signupError = error; }, scenario.error);
    await policyPage.getByRole("button", {name: "Send verification code", exact: true}).click();
    await expect(policyChecklist.getByRole("alert")).toHaveText(scenario.expected);
    await expect(policyPage.getByRole("alert")).toHaveCount(1);
    await expect(policyPage.getByLabel("Password", {exact: true})).toHaveAttribute("aria-invalid", "true");
    assert.equal((await policyPage.locator("body").innerText()).includes("abcdefghijklmnopqrstuvwxyz"), false);
    if (index === 0) {
      await policyPage.getByRole("group", {name: "Choose a password", exact: true})
        .screenshot({path: path.join(previewDirectory, "provider-error.png"), animations: "disabled"});
    }
    await policyPage.getByLabel("Password", {exact: true}).fill("Fixture-new-password-" + index + "!");
    await expect(policyChecklist.getByRole("alert")).toHaveCount(0);
  }
  await policyPage.getByLabel("Confirm password", {exact: true}).fill("Fixture-new-password-3!");
  await policyPage.evaluate(() => {
    globalThis.signupError = {code: "over_email_send_rate_limit", message: "Please wait before requesting another email."};
  });
  await policyPage.getByRole("button", {name: "Send verification code", exact: true}).click();
  await expect(policyPage.getByRole("alert")).toHaveText("Please wait before requesting another email.");
  await expect(policyChecklist.getByRole("alert")).toHaveCount(0);
  const duplicateResults = [
    {data: {user: null, session: null}, error: {code: "user_already_exists", message: "User already registered"}},
    {data: {user: null, session: null}, error: {message: "User already registered"}},
    {data: {user: {id: "masked", role: "", identities: []}, session: null}, error: null},
  ];
  for (const result of duplicateResults) {
    await policyPage.evaluate(result => { globalThis.signupResult = result; }, result);
    await policyPage.getByRole("button", {name: "Send verification code", exact: true}).click();
    await expect(policyPage.getByRole("alert")).toContainText("This account is already in use.");
    await expect(policyPage.getByRole("link", {name: "Sign in instead", exact: true})).toHaveAttribute("href", "/login");
    await expect(policyPage.getByLabel("Email address", {exact: true})).toHaveAttribute("aria-invalid", "true");
    await expect(policyPage.getByLabel("Verification code", {exact: true})).toHaveCount(0);
    assert.equal(await policyPage.evaluate(() => globalThis.sessionStorage.getItem("eopd_patient_signup_verification")), null);
    assert.equal(await policyPage.evaluate(() => globalThis.authActions.filter(action => action.type === "complete").length), 0);
    await policyPage.getByLabel("Email address", {exact: true}).fill("another@example.test");
    await expect(policyPage.getByRole("alert")).toHaveCount(0);
    await policyPage.getByLabel("Email address", {exact: true}).fill("patient@example.test");
  }
  // An unfinished invitation is allowed to receive its signup verification code.
  await policyPage.evaluate(() => {
    globalThis.signupResult = {data: {user: {
      id: "invited", identities: [], role: "authenticated", invited_at: "2026-11-01T00:00:00Z",
    }, session: null}, error: null};
  });
  await policyPage.getByRole("button", {name: "Send verification code", exact: true}).click();
  await expect(policyPage.getByLabel("Verification code", {exact: true})).toBeVisible();
  await policyPage.close();
  assert.deepEqual(errors, []);
  console.log("Patient email-code signup browser checks passed: consent review and dismissal, keyboard and mobile reading, acceptance on reload and retry, 6/8/10-digit codes, resend, changed email, invitations, and Google.");
} finally {
  await browser?.close();
  await server.close();
}
