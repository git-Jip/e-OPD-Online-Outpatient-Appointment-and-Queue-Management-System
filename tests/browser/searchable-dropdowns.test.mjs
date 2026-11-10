// Run from the repository root: node tests/browser/searchable-dropdowns.test.mjs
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
  import React, {useState} from 'react';
  import {createRoot} from 'react-dom/client';
  import {SearchableSelect} from '/src/components/common/SearchableSelect.jsx';
  import {DoctorSpecializationSelect} from '/src/components/common/DoctorSpecializationSelect.jsx';
  import {FormDialog} from '/src/components/common/FormDialog.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  const baseOptions=[['im','Internal Medicine'],['gastro','Gastroenterology'],['neuro','Neurology'],['pulmo','Pulmonology']];
  function Fixture(){
    const [specialty,setSpecialty]=useState('');
    const [eventDetails,setEventDetails]=useState(null);
    const [submitted,setSubmitted]=useState(null);
    const [doctor,setDoctor]=useState('all');
    const [mutable,setMutable]=useState('gastro');
    const [options,setOptions]=useState(baseOptions);
    const [boundaryCount,setBoundaryCount]=useState(4);
    const [modal,setModal]=useState(false);
    const [draft,setDraft]=useState('Unsaved clinic note');
    const [modalValue,setModalValue]=useState('');
    const [parent,setParent]=useState('INTERNAL MEDICINE');
    const [child,setChild]=useState('');
    return <main className="mx-auto max-w-3xl p-4 text-sm">
      <h1 className="mb-4 text-xl font-semibold">Searchable selection proof</h1>
      <form data-testid="native-form" className="grid gap-4" onSubmit={e=>{e.preventDefault();setSubmitted(Object.fromEntries(new FormData(e.currentTarget)));}}>
        <label htmlFor="specialty">Clinic specialty</label>
        <SearchableSelect id="specialty" name="specialty" required value={specialty} className="aesthetic-input" onChange={e=>{setSpecialty(e.target.value);setEventDetails({name:e.target.name,value:e.target.value});}}>
          <option value="">Select specialty</option>
          <optgroup label="Available clinics">{baseOptions.map(([value,label])=><option key={value} value={value}>{label}</option>)}</optgroup>
          <option value="closed" disabled>Closed clinic</option>
        </SearchableSelect>
        <label htmlFor="doctor">Doctor</label>
        <SearchableSelect id="doctor" name="doctor" value={doctor} className="aesthetic-input" onChange={e=>setDoctor(e.target.value)}>
          <option value="all">All doctors</option><option value="amelia">Amelia Reyes</option><option value="gabriel">Gabriel Santos</option>
        </SearchableSelect>
        <label htmlFor="historical">Historical specialty</label>
        <SearchableSelect id="historical" name="historical" value="retired" className="aesthetic-input" onChange={()=>{}}>
          <option value="retired" disabled>Retired clinic (current)</option><option value="ent">ENT</option>
        </SearchableSelect>
        <label htmlFor="disabled">Locked role</label>
        <SearchableSelect id="disabled" name="locked" disabled value="doctor" className="aesthetic-input"><option value="doctor">Doctor</option></SearchableSelect>
        <fieldset disabled><label htmlFor="fieldset-disabled">Inherited locked role</label>
          <SearchableSelect id="fieldset-disabled" name="inheritedLocked" value="admin" className="aesthetic-input"><option value="admin">Admin</option></SearchableSelect>
        </fieldset>
        <label htmlFor="mutable">Live choices</label>
        <SearchableSelect id="mutable" name="mutable" value={mutable} className="aesthetic-input" onChange={e=>setMutable(e.target.value)}>
          <option value="">Select live choice</option>{options.map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </SearchableSelect>
        <button type="button" onClick={()=>setOptions([['gastro','Digestive clinic'],['cardio','Cardiology']])}>Update choices</button>
        <button type="button" onClick={()=>{setOptions([['cardio','Cardiology']]);setMutable('');}}>Remove selected choice</button>
        <label htmlFor="boundary">Boundary choices</label>
        <SearchableSelect id="boundary" name="boundary" required defaultValue="alpha" className="aesthetic-input">
          <option value="alpha">Alpha</option>
          <optgroup label="Other choices">
            <option value="beta" disabled>Beta</option>
            <option value="gamma">Gamma</option>
            <option value="delta">Delta</option>
            {boundaryCount===5?<option value="epsilon">Epsilon</option>:null}
            <option value="hidden" hidden>Hidden choice</option>
          </optgroup>
        </SearchableSelect>
        <button type="button" onClick={()=>setBoundaryCount(4)}>Use four choices</button>
        <button type="button" onClick={()=>setBoundaryCount(5)}>Use five choices</button>
        <button type="submit" className="btn-primary">Save selection</button>
      </form>
      <output className="block break-all" data-testid="event-details">{JSON.stringify(eventDetails)}</output>
      <output className="block break-all" data-testid="submitted">{JSON.stringify(submitted)}</output>
      <section className="mt-6 grid gap-4 sm:grid-cols-2" aria-label="Doctor specialty dependency">
        <DoctorSpecializationSelect value={parent} subSpecialization={child} onChange={e=>setParent(e.target.value)} onSubSpecializationChange={e=>setChild(e.target.value)} />
      </section>
      <button type="button" className="btn-secondary mt-6" onClick={()=>setModal(true)}>Edit clinic note</button>
      <FormDialog open={modal} onClose={()=>setModal(false)} title="Clinic draft" scrollBody>
        <label htmlFor="draft">Draft note</label>
        <input id="draft" className="aesthetic-input mb-4" value={draft} onChange={e=>setDraft(e.target.value)} />
        <div data-testid="clipping-container" className="h-28 overflow-hidden border border-hairline p-2">
          <label htmlFor="modal-specialty">Modal specialty</label>
          <SearchableSelect id="modal-specialty" name="modal-specialty" value={modalValue} className="aesthetic-input mt-1" onChange={e=>setModalValue(e.target.value)}>
            <option value="">Select clinic</option>{Array.from({length:30},(_,index)=><option key={index} value={'clinic-'+index}>{'Clinic '+String(index+1).padStart(2,'0')}</option>)}
          </SearchableSelect>
        </div>
        <p className="mt-4">Keep the clinic note while choosing a clinic.</p>
        <button type="button" className="btn-primary mt-4" onClick={()=>setModal(false)}>Keep draft</button>
      </FormDialog>
    </main>;
  }
  createRoot(document.getElementById('root')).render(<Fixture/>);
`;

const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/searchable-dropdowns-browser"),
  plugins: [{
    name: "isolated-searchable-dropdowns", enforce: "pre",
    resolveId(id) { if (id === "/searchable-dropdowns-fixture.jsx" || id === "/__searchable-dropdowns-fixture.jsx") return "/__searchable-dropdowns-fixture.jsx"; },
    load(id) { if (id === "/__searchable-dropdowns-fixture.jsx") return entry; },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/searchable-dropdowns") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/searchable-dropdowns-fixture.jsx"></script></body></html>'));
      });
    },
  }, react({ exclude: /__searchable-dropdowns-fixture\.jsx/ }), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "axios"] },
});

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1100 } });
  const errors = [];
  const requests = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/**", route => {
    requests.push({ method: route.request().method(), path: new URL(route.request().url()).pathname });
    assert.equal(route.request().method(), "GET");
    assert.equal(new URL(route.request().url()).pathname, "/api/doctors/specializations");
    return route.fulfill({ json: { specializations: ["INTERNAL MEDICINE", "ENT"], subSpecializations: { "INTERNAL MEDICINE": ["GASTRO", "NEURO", "PULMO"] } } });
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/searchable-dropdowns`);
  const specialty = page.getByRole("combobox", { name: "Clinic specialty", exact: true });
  const doctor = page.getByRole("combobox", { name: "Doctor", exact: true });
  const live = page.getByRole("combobox", { name: "Live choices", exact: true });
  const save = page.getByRole("button", { name: "Save selection", exact: true });
  const options = page.getByRole("listbox").getByRole("option");

  // Required selection uses the form's validity and focuses the visible control.
  await save.click();
  await expect(page.getByTestId("submitted")).toHaveText("null");
  await expect(specialty).toBeFocused();
  await specialty.fill("  nEuRo  ");
  await expect(options).toHaveCount(1);
  await expect(options).toHaveText("Neurology");
  await options.click();
  await expect(specialty).toHaveValue("Neurology");
  await expect(page.getByTestId("event-details")).toHaveText('{"name":"specialty","value":"neuro"}');
  await save.click();
  await expect(page.getByTestId("submitted")).toContainText('"specialty":"neuro"');

  // Four visible rows stay simple; five become searchable, including disabled rows.
  const boundary = page.getByRole("combobox", { name: "Boundary choices", exact: true });
  await expect(boundary).toHaveAttribute("readonly", "");
  await expect(boundary).toHaveAttribute("aria-autocomplete", "none");
  await boundary.click();
  await expect(boundary).toHaveValue("Alpha");
  await expect(boundary).not.toHaveAttribute("placeholder", "Type to search...");
  await expect(options).toHaveText(["Alpha", "Beta", "Gamma", "Delta"]);
  await expect(options.filter({ hasText: "Beta" })).toHaveAttribute("aria-disabled", "true");
  await boundary.press("ArrowDown");
  await boundary.press("Space");
  await expect(boundary).toHaveValue("Gamma");
  await expect(boundary).toHaveAttribute("aria-expanded", "false");
  await save.click();
  await expect(page.getByTestId("submitted")).toContainText('"boundary":"gamma"');
  await page.getByRole("button", { name: "Use five choices", exact: true }).click();
  await expect(boundary).toBeEditable();
  await expect(boundary).toHaveAttribute("aria-autocomplete", "list");
  await boundary.fill("eps");
  await expect(options).toHaveText("Epsilon");
  await expect(boundary).toBeEditable();
  // Change the catalog without blurring so a stale query cannot hide the small list.
  await page.getByRole("button", { name: "Use four choices", exact: true }).dispatchEvent("click");
  await expect(boundary).toHaveAttribute("readonly", "");
  await expect(boundary).toHaveAttribute("aria-autocomplete", "none");
  await expect(boundary).toHaveValue("Gamma");
  await expect(options).toHaveText(["Alpha", "Beta", "Gamma", "Delta"]);
  await boundary.press("Escape");
  await boundary.press("Space");
  await expect(boundary).toHaveAttribute("aria-expanded", "true");
  await boundary.press("Tab");
  await expect(boundary).toHaveAttribute("aria-expanded", "false");
  await expect(boundary).toHaveValue("Gamma");
  await page.getByRole("button", { name: "Use five choices", exact: true }).click();
  await boundary.fill("EPSILON");
  await boundary.press("Enter");
  await save.click();
  await expect(page.getByTestId("submitted")).toContainText('"boundary":"epsilon"');

  // Typing never saves a made-up value; leaving returns to the committed choice.
  await specialty.fill("No imaginary clinic");
  await expect(options).toHaveCount(0);
  await doctor.click();
  await expect(specialty).toHaveValue("Neurology");
  await expect(doctor).toHaveAttribute("readonly", "");
  await expect(options).toHaveText(["All doctors", "Amelia Reyes", "Gabriel Santos"]);
  await options.getByText("Amelia Reyes", { exact: true }).click();
  await expect(doctor).toHaveValue("Amelia Reyes");
  await expect(specialty).toHaveValue("Neurology");

  // Arrow keys skip disabled choices, Enter selects, and Escape/Tab only dismiss.
  await specialty.fill("pul");
  await specialty.press("ArrowDown");
  await specialty.press("Enter");
  await expect(specialty).toHaveValue("Pulmonology");
  await specialty.fill("closed");
  await expect(options).toHaveCount(1);
  await expect(options).toHaveAttribute("aria-disabled", "true");
  await specialty.press("ArrowDown");
  await specialty.press("Enter");
  await specialty.press("Escape");
  await expect(specialty).toHaveValue("Pulmonology");
  await specialty.fill("gastro");
  await specialty.press("Tab");
  await expect(specialty).toHaveValue("Pulmonology");
  await expect(specialty).toHaveAttribute("aria-expanded", "false");
  await expect(doctor).toBeFocused();

  // All/empty choices remain available and native disabled/current values display.
  await doctor.click();
  await options.getByText("All doctors", { exact: true }).click();
  await expect(doctor).toHaveValue("All doctors");
  const historical = page.getByRole("combobox", { name: "Historical specialty", exact: true });
  await expect(historical).toHaveValue("Retired clinic (current)");
  await historical.click();
  await expect(historical).toHaveAttribute("readonly", "");
  await expect(options.getByText("Retired clinic (current)", { exact: true })).toHaveAttribute("aria-disabled", "true");
  await historical.press("Escape");
  await expect(page.getByRole("combobox", { name: "Locked role", exact: true })).toBeDisabled();
  await expect(page.getByRole("combobox", { name: "Inherited locked role", exact: true })).toBeDisabled();
  await live.fill("Select live choice");
  await options.click();
  await save.click();
  await expect(page.getByTestId("submitted")).toContainText('"mutable":""');

  // Rendering changed catalog labels and removing choices never leaves stale options.
  await live.fill("gastro");
  await options.click();
  await page.getByRole("button", { name: "Update choices", exact: true }).click();
  await expect(live).toHaveValue("Digestive clinic");
  await live.click();
  await expect(live).toHaveAttribute("readonly", "");
  await expect(options).toHaveText(["Select live choice", "Digestive clinic", "Cardiology"]);
  await live.press("Escape");
  await page.getByRole("button", { name: "Remove selected choice", exact: true }).click();
  await expect(live).toHaveValue("Select live choice");
  await live.click();
  await options.getByText("Cardiology", { exact: true }).click();
  await save.click();
  await expect(page.getByTestId("submitted")).toContainText('"mutable":"cardio"');

  // A popup escapes a clipping container while remaining inside the active dialog.
  await page.getByRole("button", { name: "Edit clinic note", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Clinic draft", exact: true });
  const draft = dialog.getByLabel("Draft note", { exact: true });
  await draft.fill("Draft survives selection and Escape");
  const modalSpecialty = dialog.getByRole("combobox", { name: "Modal specialty", exact: true });
  await modalSpecialty.click();
  const listbox = page.getByRole("listbox");
  await expect(listbox).toBeVisible();
  const popupBounds = await listbox.boundingBox();
  const clipBounds = await page.getByTestId("clipping-container").boundingBox();
  assert.ok(popupBounds.y + popupBounds.height > clipBounds.y + clipBounds.height || popupBounds.y < clipBounds.y, "Popup must escape the clipped field container.");
  await modalSpecialty.fill("clinic 19");
  await expect(options).toHaveText("Clinic 19");
  await modalSpecialty.press("Escape");
  await expect(listbox).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(draft).toHaveValue("Draft survives selection and Escape");
  await modalSpecialty.click();
  await modalSpecialty.fill("clinic 19");
  await options.click();
  await expect(modalSpecialty).toHaveValue("Clinic 19");
  await expect(dialog).toBeVisible();

  // At 320px both the field and popup fit; choosing near the bottom scrolls safely.
  await page.setViewportSize({ width: 320, height: 700 });
  await modalSpecialty.click();
  await modalSpecialty.fill("clinic 30");
  const mobilePopup = await listbox.boundingBox();
  assert.ok(mobilePopup.x >= 0 && mobilePopup.x + mobilePopup.width <= 320, "Popup must fit the mobile viewport.");
  await options.click();
  await expect(modalSpecialty).toHaveValue("Clinic 30");
  await expect(draft).toHaveValue("Draft survives selection and Escape");
  assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), "Searchable dropdowns must not cause horizontal page overflow.");
  const output = path.join(root, ".tmp/searchable-dropdowns");
  await fs.mkdir(output, { recursive: true });
  await page.screenshot({ path: path.join(output, "mobile-modal.png"), fullPage: true, animations: "disabled" });
  await modalSpecialty.press("Escape");
  await expect(dialog).toHaveCount(0);
  // Actual dependent specialty controls reuse their loaded catalog while typing.
  const child = page.getByRole("combobox", { name: "Sub-specialization", exact: true });
  await expect(child).toBeVisible();
  await child.click();
  const beforeTyping = requests.length;
  await expect(child).toHaveAttribute("readonly", "");
  await expect(options).toHaveText(["Select sub-specialization (optional)", "GASTRO", "NEURO", "PULMO"]);
  await options.getByText("PULMO", { exact: true }).click();
  assert.equal(requests.length, beforeTyping, "Selecting loaded choices must not add catalog requests.");
  await expect(child).toHaveValue("PULMO");

  assert.deepEqual(errors, []);
  console.log("PASS: four/five visible-choice threshold, hidden/disabled rows, dynamic mode changes, simple-picker keyboard controls, controlled/uncontrolled native form values, required/disabled behavior, catalog reuse, modal drafts, clipping, and 320px layout.");
} finally {
  await browser?.close();
  await server.close();
}
