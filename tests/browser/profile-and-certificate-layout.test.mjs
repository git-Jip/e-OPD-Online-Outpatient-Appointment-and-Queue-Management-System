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
    }else if(config.url==='/doctor/profile/picture'){
      data={picture:null,revision:0,storageConfigured:true};
    }else if(config.url==='/doctors/specializations'){
      data={specializations:['INTERNAL MEDICINE','ENT'],subSpecializations:{'INTERNAL MEDICINE':['GASTRO','NEURO']}};
    }else if(config.url==='/doctor/certificates/patients'){
      data={patients:[{id:'fixture-patient',name:'Maya Patient',dateOfBirth:'2000-01-24',hasOnlineAccount:true,visits:[]}],
        pagination:{page:1,totalPages:1},doctor:{name:'Camila Mae Reyes',licenseNumber:'MD-2026',specialization:'INTERNAL MEDICINE'},signature:null};
    }else if(config.url==='/doctor/certificates/preview'){
      window.fixturePreview=JSON.parse(config.data);
      data=new Blob(['%PDF-1.4'],{type:'application/pdf'});
    }else if(config.url==='/doctor/certificates/legacy-fixture'){
      data={context:{patientId:'fixture-patient',patientName:'Maya Patient',hasOnlineAccount:true,doctorName:'Camila Mae Reyes',
        licenseNumber:'MD-2026',specialization:'INTERNAL MEDICINE',purpose:'Medical certificate',deliveryMethod:'ONLINE',canEdit:true},
        draft:{template:'PATIENT_SCOPE_V1',statement:'',recommendations:'',signature:[]},signature:null,status:'DRAFT',revision:0,versions:[]};
    }else throw new Error('Unexpected fixture request: '+config.url);
    return {data,status:200,statusText:'OK',headers:{},config};
  };
  const Page=location.pathname==='/doctor/medical-requests'?CertificateWorkspace:role==='DOCTOR_SECRETARY'?SecretaryProfilePage:role==='OPD_STAFF'?StaffProfilePage:DoctorProfilePage;
  const certificateRef=React.createRef();
  window.fixtureOpenLegacyCertificate=()=>certificateRef.current.openCertificate('legacy-fixture');
  createRoot(document.getElementById('root')).render(<main className="mx-auto max-w-7xl px-4 py-6 sm:px-6"><Page ref={Page===CertificateWorkspace?certificateRef:undefined}/></main>);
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
  .map(output => output.source).join("\n").replace(/@import\s+(?:url\()?["']https:\/\/fonts\.googleapis\.com\/[^"']+["']\)?\s*;/gu, "");
const origin = "http://localhost";
const screenshots = path.join(root, "node_modules/.cache/eopd-profile-layout");
await fs.mkdir(screenshots, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const context = await browser.newContext({ viewport: { width: 1280, height: 960 }, timezoneId: "Asia/Singapore" });
await context.route(/^https?:\/\//u, route => {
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
    await expect(details.getByText(route === "doctor" ? "Camila Mae Reyes, MD" : "Camila Mae Reyes", { exact: true })).toBeVisible();
    await expect(details).toContainText(identifier);
    if (route === "secretary") await expect(details).toContainText("Elena Santos, MD");
    // The doctor's picture control is a file input inside the identity band; no other form input may appear in the read-only view.
    assert.equal(await page.locator("input:not([type='file'])").count(), 0, "Profiles open in read-only view.");
    const desktopColumns = await details.locator("dl").evaluateAll(nodes => nodes.map(node => getComputedStyle(node).gridTemplateColumns.split(" ").length));
    assert.ok(desktopColumns.length > 0 && desktopColumns.every(count => count === 2), "Each detail group uses two columns on larger screens.");
    await page.screenshot({ path: path.join(screenshots, `${route}-profile.png`) });
    await page.getByRole("button", { name: "Edit profile", exact: true }).click();
    const firstName = page.locator('input[name="firstName"]');
    await expect(firstName).toBeFocused();
    await expect(page.locator('[name="licenseNumber"], [name="employeeNumber"], [name="assignedDoctorId"], [name="position"], [name="specialization"], [name="subSpecialization"]')).toHaveCount(0);
    if (route === "doctor") {
      const professional = page.getByRole("group", { name: "Professional", exact: true });
      await expect(professional).toContainText("INTERNAL MEDICINE");
      await expect(professional).toContainText("GASTRO");
      await expect(professional.getByText("Locked", { exact: true })).toHaveCount(2);
      await expect(professional).toContainText("Only an administrator can change your specialization and sub-specialization.");
    }
    if (route !== "doctor") await expect(page.getByRole("group", { name: "Work", exact: true })).toContainText("OPD personnel");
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
    for (const key of ["licenseNumber", "employeeNumber", "assignedDoctorId", "position", "specialization", "subSpecialization"]) assert.equal(Object.hasOwn(payload, key), false);
    assert.equal(payload.contactNumber, "09171234567");
    if (route === "doctor") {
      assert.equal(await page.evaluate(() => window.fixtureProfile.specialization), "INTERNAL MEDICINE");
      assert.equal(await page.evaluate(() => window.fixtureProfile.subSpecialization), "GASTRO");
    }
    assert.equal(await page.evaluate(() => window.fixtureProfile.position), "OPD personnel");

    await page.setViewportSize({ width: 390, height: 844 });
    const mobileColumns = await details.locator("dl").evaluateAll(nodes => nodes.map(node => getComputedStyle(node).gridTemplateColumns.split(" ").length));
    assert.ok(mobileColumns.length > 0 && mobileColumns.every(count => count === 1), "Each detail group uses one column on small screens.");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
    await page.getByRole("button", { name: "Edit profile", exact: true }).click();
    await expect(firstName).toBeInViewport();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.screenshot({ path: path.join(screenshots, `${route}-profile-mobile.png`) });
  }

  await page.clock.setFixedTime(new Date("2026-11-11T16:30:00Z"));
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
  await expect(workspace.getByLabel("Birthdate", { exact: true })).toHaveCount(0);
  await expect(workspace.getByRole("textbox", { name: "Age (years)", exact: true })).toHaveCount(0);
  await expect(workspace.getByRole("textbox", { name: "Address", exact: true })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Date issued", exact: true })).toHaveAttribute("readonly", "");
  const layout = workspace.getByRole("group", { name: "Certificate layout", exact: true });
  assert.ok((await layout.boundingBox()).y < (await patient.boundingBox()).y, "Layout precedes patient details.");
  await expect(layout.getByRole("radio", { name: "Predefined", exact: true })).toBeChecked();
  const scopeRemarks = workspace.getByRole("textbox", { name: "Findings and diagnosis" });
  await expect(workspace.getByRole("textbox", { name: "Scope / remarks" })).toHaveCount(0);
  const scopeBullets = workspace.getByText("•", { exact: true });
  await expect(scopeRemarks).toHaveValue("");
  await expect(scopeBullets).toBeVisible();
  const emptyField = await scopeRemarks.boundingBox();
  const emptyBullet = await scopeBullets.boundingBox();
  const firstLineInsets = await scopeRemarks.evaluate((node) => {
    const style = getComputedStyle(node);
    return { left: Number.parseFloat(style.paddingLeft), top: Number.parseFloat(style.paddingTop) };
  });
  assert.ok(emptyBullet.x > emptyField.x && emptyBullet.x + emptyBullet.width <= emptyField.x + firstLineInsets.left,
    `The first bullet sits inside the textarea's left gutter. ${JSON.stringify({ emptyField, emptyBullet, firstLineInsets })}`);
  assert.ok(Math.abs(emptyBullet.y - emptyField.y - firstLineInsets.top) <= 1,
    "The first bullet sits beside the first line.");
  await layout.getByRole("radio", { name: "Blank", exact: true }).check();
  await expect(workspace.getByRole("textbox", { name: "Certificate body", exact: true })).toHaveText("");
  await expect(scopeBullets).toHaveCount(0);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  }
  await workspace.getByRole("region", { name: "Certificate details", exact: true }).screenshot({ path: path.join(screenshots, "certificate-body-mobile.png") });
  await page.setViewportSize({ width: 1280, height: 960 });
  await page.evaluate(() => window.fixtureOpenLegacyCertificate());
  await page.getByRole("textbox", { name: "Findings and diagnosis" }).fill("qwe");
  const height = await workspace.evaluate(node => node.offsetHeight);
  const preview = page.getByRole("button", { name: "Preview PDF", exact: true });
  await preview.click();
  const toast = page.locator(".status-error");
  await expect(toast).toHaveText("Enter findings and diagnosis of at least 10 characters.");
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
  const restMode = workspace.getByRole("combobox", { name: "Recommended rest", exact: true });
  await restMode.selectOption("DURATION");
  await workspace.getByRole("spinbutton", { name: "Rest duration", exact: true }).fill("12");
  await workspace.getByRole("combobox", { name: "Rest unit", exact: true }).selectOption("MONTH");
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  }
  await workspace.getByRole("region", { name: "Certificate details", exact: true }).screenshot({ path: path.join(screenshots, "certificate-rest-duration-mobile.png") });
  await restMode.selectOption("DATE_RANGE");
  const restStart = workspace.getByLabel("Rest Start", { exact: true });
  const restEnd = workspace.getByLabel("Rest End", { exact: true });
  await expect(restStart).toHaveValue("2026-11-12");
  await expect(restStart).toHaveAttribute("readonly", "");
  await expect(restEnd).toHaveAttribute("min", "2026-11-12");
  await expect(restEnd).toBeEditable();
  await restEnd.fill("2026-11-18");
  await expect(workspace.getByRole("spinbutton", { name: "Rest duration", exact: true })).toHaveCount(0);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  }
  await workspace.getByRole("region", { name: "Certificate details", exact: true }).screenshot({ path: path.join(screenshots, "certificate-rest-dates-mobile.png") });
  const firstRemark = "Bring a copy of the current medication list and any recent test results to the next appointment.";
  await scopeRemarks.fill(firstRemark);
  await expect(scopeBullets).toBeVisible();
  await scopeRemarks.press("Control+End");
  await scopeRemarks.press("Enter");
  await expect(scopeBullets).toHaveCount(2);
  await expect(scopeBullets.nth(1)).toBeVisible();
  await scopeRemarks.pressSequentially("Follow-up as discussed.");
  await expect(scopeRemarks).toHaveValue(`${firstRemark}\nFollow-up as discussed.`);
  const firstBullet = await scopeBullets.first().boundingBox();
  const secondBullet = await scopeBullets.nth(1).boundingBox();
  const lineHeight = await scopeRemarks.evaluate(node => Number.parseFloat(getComputedStyle(node).lineHeight));
  assert.ok(secondBullet.y - firstBullet.y > lineHeight, "The second bullet follows the wrapped first remark.");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  const manyRemarks = Array.from({ length: 18 }, (_, index) => `Observation ${index + 1}.`).join("\n");
  await scopeRemarks.fill(manyRemarks);
  await scopeRemarks.press("Control+End");
  await scopeRemarks.press("Enter");
  await scopeRemarks.pressSequentially("Final observation.");
  await expect(scopeRemarks).toHaveValue(`${manyRemarks}\nFinal observation.`);
  await expect(scopeBullets).toHaveCount(19);
  assert.ok(await scopeRemarks.evaluate(node => node.scrollTop > 0), "The editor scrolls to the new line.");
  const editorBounds = await scopeRemarks.boundingBox();
  const finalBullet = await scopeBullets.last().boundingBox();
  const bulletCenter = finalBullet.y + finalBullet.height / 2;
  assert.ok(bulletCenter >= editorBounds.y && bulletCenter < editorBounds.y + editorBounds.height,
    "The latest bullet scrolls into view within the editor.");
  await page.goto(`${origin}/doctor/medical-requests`);
  await workspace.getByRole("checkbox", { name: "Patient has no hospital record in the system" }).check();
  const recipient = workspace.getByRole("textbox", { name: "Patient name", exact: true });
  await recipient.fill("  Lina Test Recipient  ");
  const birthdate = workspace.getByLabel("Birthdate", { exact: true });
  const address = workspace.getByRole("textbox", { name: "Address", exact: true });
  await expect(birthdate).toBeEditable();
  await expect(birthdate).toHaveAttribute("max", "2026-11-12");
  await expect(workspace.getByRole("textbox", { name: "Age (years)", exact: true })).toHaveCount(0);
  await expect(address).toBeEditable();
  await expect(address).toHaveAttribute("maxlength", "500");
  await expect(address).toHaveValue("");
  await address.fill("10 Sample Street, Balayan, Batangas");
  await birthdate.fill("2000-11-13");
  await layout.getByRole("radio", { name: "Blank", exact: true }).check();
  await expect(birthdate).toHaveValue("2000-11-13");
  await expect(address).toHaveValue("10 Sample Street, Balayan, Batangas");
  await layout.getByRole("radio", { name: "Predefined", exact: true }).check();
  await expect(birthdate).toHaveValue("2000-11-13");
  await expect(address).toHaveValue("10 Sample Street, Balayan, Batangas");
  await expect(workspace.getByText("Pick it up at the hospital", { exact: true })).toBeVisible();
  await expect(workspace.getByRole("radio", { name: "Send it online" })).toHaveCount(0);
  await scopeRemarks.fill("Sample outpatient assessment.");
  await birthdate.fill("2026-11-13");
  await preview.click();
  await expect(toast).toHaveText("Enter a valid birthdate on or before the issue date.");
  await expect(page.getByRole("dialog", { name: "Certificate PDF preview" })).toHaveCount(0);
  await birthdate.fill("2000-11-13");
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 960 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
    await workspace.getByRole("region", { name: "Patient details", exact: true }).screenshot({ path: path.join(screenshots, `certificate-recipient-details-${width}.png`) });
  }
  await preview.click();
  await expect(page.getByRole("dialog", { name: "Certificate PDF preview" })).toBeVisible();
  const guestPreview = await page.evaluate(() => window.fixturePreview);
  assert.equal(guestPreview.recipientName, "Lina Test Recipient");
  assert.equal(guestPreview.deliveryMethod, "HOSPITAL_PICKUP");
  assert.equal(guestPreview.draft.recipientDateOfBirth, "2000-11-13");
  assert.equal(guestPreview.draft.recipientAddress, "10 Sample Street, Balayan, Batangas");
  assert.equal(Object.hasOwn(guestPreview, "patientId"), false);
  assert.deepEqual(errors, []);
  console.log("PASS profile layouts, certificate validation, mobile rest controls and bullets, and birthdate, address and preview for a recipient without a hospital record.");
} finally {
  await browser.close();
}
