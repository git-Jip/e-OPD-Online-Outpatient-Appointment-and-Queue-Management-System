/* global document, window, Event, getComputedStyle */
// Isolated browser checks using real pages and fictional API responses.
// Run: node tests/browser/profile-and-certificate-layout.test.mjs
import assert from "node:assert/strict";
import console from "node:console";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { build } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const entryId = path.join(root, "client/profile-layout-fixture.jsx").replaceAll("\\", "/");
const entry = `
  import React from 'react';import {createRoot} from 'react-dom/client';
  import {DoctorProfilePage} from '/src/pages/doctor/DoctorProfilePage.jsx';
  import {SecretaryProfilePage} from '/src/pages/doctor-secretary/SecretaryProfilePage.jsx';
  import {StaffProfilePage} from '/src/pages/opd-staff/StaffProfilePage.jsx';
  import {CertificateWorkspace} from '/src/components/medical/CertificateWorkspace.jsx';
  import {api} from '/src/services/api.js';import '/src/styles.css';
  const role=location.pathname.startsWith('/secretary/')?'DOCTOR_SECRETARY':location.pathname.startsWith('/staff/')?'OPD_STAFF':'DOCTOR';
  window.fixtureWrites=[];window.fixtureRefreshes=0;window.fixtureReads=0;
  window.fixtureProfile={role,firstName:'Camila',middleName:'Mae',lastName:'Reyes',suffix:'',
    email:'camila.reyes@example.test',contactNumber:'09171234567',employeeNumber:'EMP-001',position:'OPD personnel',
    licenseNumber:'MD-2026',specialization:'INTERNAL MEDICINE',subSpecialization:'GASTRO',roomNumber:'101',
    secretaryName:'Ana Cruz',secretaryContactNumber:'09179876543',bio:'Outpatient physician.',isAcceptingAppointments:true,
    ...(role==='DOCTOR_SECRETARY'?{assignedDoctor:{name:'Dr. Elena Santos',specialization:'ENT',roomNumber:'201'}}:{})};
  api.defaults.adapter=async config=>{
    let data;
    if(config.url.endsWith('/profile')){
      if(config.method==='put'){
        const payload=typeof config.data==='string'?JSON.parse(config.data):config.data;
        window.fixtureWrites.push(payload);
        if(window.fixtureFailSave)throw Object.assign(new Error('Fixture save unavailable'),{config,response:{status:503,data:{message:'Profile save is temporarily unavailable.'}}});
        if(window.fixtureHoldSave)await new Promise(resolve=>{window.fixtureReleaseSave=resolve;});
        window.fixtureProfile={...window.fixtureProfile,...payload};
      }else window.fixtureReads++;
      data={profile:{...window.fixtureProfile}};
    }else if(config.url==='/doctors/specializations'){
      data={specializations:['INTERNAL MEDICINE','ENT'],subSpecializations:{'INTERNAL MEDICINE':['GASTRO','NEURO']}};
    }else if(config.url==='/doctor/certificates/patients'){
      data={patients:[{id:'fixture-patient',name:'Maya Patient',dateOfBirth:'2000-01-24',hasOnlineAccount:true,visits:[]}],
        pagination:{page:1,totalPages:1},doctor:{name:'Camila Mae Reyes',licenseNumber:'MD-2026',specialization:'INTERNAL MEDICINE'},signature:null};
    }else throw new Error('Unexpected fixture request: '+config.url);
    return {data,status:200,statusText:'OK',headers:{},config};
  };
  const Page=location.pathname==='/doctor/medical-requests'?CertificateWorkspace:role==='DOCTOR_SECRETARY'?SecretaryProfilePage:role==='OPD_STAFF'?StaffProfilePage:DoctorProfilePage;
  createRoot(document.getElementById('root')).render(<main className="mx-auto max-w-7xl px-4 py-6 sm:px-6"><Page/></main>);
`;
const built = await build({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [{ name: "profile-layout-fixture", enforce: "pre",
    resolveId(id) { if (id.replaceAll("\\", "/") === entryId) return entryId; },
    load(id) {
      const normalized = id.replaceAll("\\", "/");
      if (normalized === entryId) return entry;
      if (normalized.endsWith("/contexts/AuthContext.jsx")) return `export function useAuth(){return {refreshUser:async()=>{window.fixtureRefreshes++}}}`;
      if (normalized.endsWith("/hooks/useRealtimeRefresh.js")) return `
        import {useEffect,useRef} from 'react';
        export function useRealtimeRefresh(callback){const ref=useRef(callback);ref.current=callback;
          useEffect(()=>{const run=()=>ref.current();window.addEventListener('fixture-refresh',run);
            return()=>window.removeEventListener('fixture-refresh',run)},[])}
      `;
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  build: { write: false, minify: false, lib: { entry: entryId, formats: ["iife"], name: "ProfileLayoutFixture" } },
});
const outputs = (Array.isArray(built) ? built : [built]).flatMap(result => result.output);
const script = outputs.filter(output => output.type === "chunk").map(output => output.code).join("\n");
const css = outputs.filter(output => output.type === "asset" && output.fileName.endsWith(".css"))
  .map(output => output.source).join("\n").replace(/@import[^;]+;/gu, "");
const origin = "http://localhost";
const screenshots = path.join(root, "node_modules/.cache/eopd-profile-layout");
await fs.mkdir(screenshots, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const context = await browser.newContext({ viewport: { width: 1280, height: 960 }, timezoneId: "Asia/Singapore" });
await context.route("**/*", route => {
  const url = new URL(route.request().url());
  assert.equal(url.origin, origin, "No live app or API is contacted.");
  return route.fulfill(url.pathname === "/fixture.js" ? { contentType: "application/javascript", body: script }
    : url.pathname === "/fixture.css" ? { contentType: "text/css", body: css }
      : { contentType: "text/html", body: '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>' });
});
const page = await context.newPage();
const errors = [];
page.on("pageerror", error => errors.push(error.message));
try {
  for (const [route, title, identifier] of [["doctor", "Doctor", "MD-2026"], ["secretary", "Secretary", "EMP-001"], ["staff", "OPD staff", "EMP-001"]]) {
    await page.setViewportSize({ width: 1280, height: 960 });
    await page.goto(`${origin}/${route}/profile`);
    await expect(page.getByRole("heading", { name: `${title} profile`, exact: true })).toBeVisible();
    const details = page.getByRole("region", { name: "Your details", exact: true });
    await expect(details).toContainText("Camila Mae Reyes");
    await expect(details).toContainText(identifier);
    if (route === "secretary") await expect(details).toContainText("Dr. Elena Santos");
    assert.equal(await page.locator("input").count(), 0, "Profiles open in read-only view.");
    assert.equal(await details.locator("dl").evaluate(node => getComputedStyle(node).gridTemplateColumns.split(" ").length), 2);
    await page.screenshot({ path: path.join(screenshots, `${route}-profile.png`) });
    await page.getByRole("button", { name: "Edit profile", exact: true }).click();
    const firstName = page.locator('input[name="firstName"]');
    await expect(firstName).toBeFocused();
    await expect(page.locator('[name="licenseNumber"], [name="employeeNumber"], [name="assignedDoctorId"]')).toHaveCount(0);
    await firstName.fill("Discarded");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(details).toContainText("Camila Mae Reyes");
    assert.equal(await page.evaluate(() => window.fixtureWrites.length), 0);
    await expect(page.getByRole("button", { name: "Edit profile", exact: true })).toBeFocused();

    await page.getByRole("button", { name: "Edit profile", exact: true }).click();
    await firstName.fill("Ana2");
    await page.getByRole("button", { name: "Save profile", exact: true }).click();
    await expect(firstName).toHaveAttribute("aria-invalid", "true");
    assert.equal(await page.evaluate(() => window.fixtureWrites.length), 0);
    await firstName.fill("Ana");
    const reads = await page.evaluate(() => window.fixtureReads);
    await page.evaluate(() => window.dispatchEvent(new Event("fixture-refresh")));
    assert.equal(await page.evaluate(() => window.fixtureReads), reads, "Live refresh leaves dirty edits alone.");
    await expect(firstName).toHaveValue("Ana");
    await page.evaluate(() => { window.fixtureFailSave = true; });
    await page.getByRole("button", { name: "Save profile", exact: true }).click();
    await expect(page.locator(".status-error")).toHaveText("Profile save is temporarily unavailable.");
    await expect(firstName).toHaveValue("Ana");
    await page.evaluate(() => { window.fixtureFailSave = false; window.fixtureHoldSave = true; });
    await page.getByRole("button", { name: "Save profile", exact: true }).click();
    await expect(page.getByRole("button", { name: "Saving...", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
    await expect.poll(() => page.evaluate(() => Boolean(window.fixtureReleaseSave))).toBe(true);
    await page.evaluate(() => window.fixtureReleaseSave());
    await expect(details).toContainText("Ana Mae Reyes");
    assert.equal(await page.evaluate(() => window.fixtureRefreshes), 1);
    const payload = await page.evaluate(() => window.fixtureWrites.at(-1));
    for (const key of ["licenseNumber", "employeeNumber", "assignedDoctorId"]) assert.equal(Object.hasOwn(payload, key), false);
    assert.equal(payload.contactNumber, "09171234567");
    if (route === "doctor") assert.equal(payload.subSpecialization, "GASTRO");
    else assert.equal(payload.position, "OPD personnel");

    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await details.locator("dl").evaluate(node => getComputedStyle(node).gridTemplateColumns.split(" ").length), 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
    await page.getByRole("button", { name: "Edit profile", exact: true }).click();
    await expect(firstName).toBeInViewport();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.screenshot({ path: path.join(screenshots, `${route}-profile-mobile.png`) });
  }

  await page.setViewportSize({ width: 1280, height: 960 });
  await page.goto(`${origin}/doctor/medical-requests`);
  const workspace = page.getByRole("region", { name: "Certificate workspace", exact: true });
  const patient = page.getByRole("combobox", { name: "Patient name", exact: true });
  await patient.click();
  await page.getByRole("option").filter({ hasText: "Maya Patient" }).click();
  await expect(patient).toHaveValue("Maya Patient");
  await expect(page.getByText(/^Selected:/u)).toHaveCount(0);
  await expect(page.getByText("Filled in automatically.", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Doctor", exact: true })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Doctor's specialization", exact: true })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Date issued", exact: true })).toHaveAttribute("readonly", "");
  await page.getByRole("textbox", { name: "Scope / remarks" }).fill("qwe");
  const height = await workspace.evaluate(node => node.offsetHeight);
  const preview = page.getByRole("button", { name: "Preview PDF", exact: true });
  await preview.click();
  const toast = page.locator(".status-error");
  await expect(toast).toHaveText("Enter scope or remarks of at least 10 characters.");
  await expect(toast).toHaveCSS("position", "fixed");
  await expect(toast).toHaveCSS("top", "96px");
  await expect(toast).toBeInViewport();
  assert.equal(await workspace.evaluate(node => node.offsetHeight), height, "The toast does not move the certificate form.");
  await page.screenshot({ path: path.join(screenshots, "certificate-toast.png") });
  await expect(toast).toHaveCSS("visibility", "hidden", { timeout: 8000 });
  await preview.click();
  await expect(toast).toHaveCSS("visibility", "visible");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(toast).toBeInViewport();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  assert.deepEqual(errors, []);
  console.log("PASS doctor/secretary/staff details layouts, edit/cancel/save/failure/validation, protected identifiers, live refresh, mobile fit, and certificate toast/retry/automatic-field cleanup.");
} finally {
  await browser.close();
}
