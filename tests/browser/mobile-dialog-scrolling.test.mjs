// Run from the repository root: node tests/browser/mobile-dialog-scrolling.test.mjs
import assert from "node:assert/strict";
import console from "node:console";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, webkit, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const output = path.join(root, "output/mobile-dialog-scrolling");
const entry = `
  import React, {useState} from 'react';
  import {createRoot} from 'react-dom/client';
  import {BrowserRouter, Link} from 'react-router-dom';
  import {PatientLegalConsent, LegalDocumentModalHost} from '/src/pages/legal/LegalPages.jsx';
  import {FormDialog} from '/src/components/common/FormDialog.jsx';
  import {ConfirmDialog} from '/src/components/common/ConfirmDialog.jsx';
  import {PatientRecordModal} from '/src/components/patient/PatientRecordModal.jsx';
  import '/src/styles.css';
  function Fixture() {
    const [accepted,setAccepted]=useState(false);
    const [formOpen,setFormOpen]=useState(false);
    const [confirmOpen,setConfirmOpen]=useState(false);
    const [recordOpen,setRecordOpen]=useState(false);
    const mode=new URLSearchParams(location.search).get('mode');
    return <main className="min-h-screen p-6">
      <h1 className="text-3xl">{mode==='invitation'?'Create your password':'Create your account'}</h1>
      <div className="my-8"><PatientLegalConsent accepted={accepted} onChange={setAccepted}
        autoOpen={mode==='invitation'}/></div>
      <p role="status">{accepted?'Consent accepted':'Consent pending'}</p>
      <nav className="my-6 flex gap-4"><Link to="/terms">Read terms</Link><Link to="/privacy">Read privacy</Link></nav>
      <button type="button" onClick={()=>setFormOpen(true)}>Open long form</button>
      <button type="button" onClick={()=>setConfirmOpen(true)}>Open confirmation</button>
      <button type="button" onClick={()=>setRecordOpen(true)}>Open patient record</button>
      <FormDialog open={formOpen} onClose={()=>setFormOpen(false)} title="Scrollable form" scrollBody
        footer={<button type="button" onClick={()=>setFormOpen(false)}>Finish form</button>}>
        {Array.from({length:40},(_,i)=><p className="mb-6" key={i}>Form paragraph {i+1}: the contents must scroll while the title and footer stay visible.</p>)}
        <p>End of form</p>
      </FormDialog>
      <ConfirmDialog open={confirmOpen} title="Confirm action" description="Review this action before continuing."
        onCancel={()=>setConfirmOpen(false)} onConfirm={()=>setConfirmOpen(false)}/>
      <PatientRecordModal patient={recordOpen?{name:'Fictional patient',dateOfBirth:'1990-01-01'}:null}
        mode="OPD_STAFF" onClose={()=>setRecordOpen(false)}
        accountConnection={<div>{Array.from({length:40},(_,i)=><p className="mb-6" key={i}>Record detail {i+1}: long patient information must remain readable in its dialog.</p>)}</div>}/>
      <LegalDocumentModalHost/>
    </main>;
  }
  createRoot(document.getElementById('root')).render(<BrowserRouter><Fixture/></BrowserRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/mobile-dialog-scrolling"),
  plugins: [{
    name: "mobile-dialog-scrolling-fixture", enforce: "pre",
    resolveId(id) { if (id === "/mobile-dialog-fixture.jsx") return "/__mobile-dialog-fixture.jsx"; },
    load(id) { if (id === "/__mobile-dialog-fixture.jsx") return entry; },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!req.url.startsWith("/__mobile-dialog-test")) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url,
          '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"></head><body><div id="root"></div><script type="module" src="/mobile-dialog-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, hmr: false,
    fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

async function assertReadingSpace(dialog, region, viewport, label) {
  const box = await dialog.boundingBox();
  const reading = await region.boundingBox();
  assert.ok(box && reading, `${label}: dialog and reading area must be visible`);
  assert.ok(box.y >= -1 && box.y + box.height <= viewport.height + 1,
    `${label}: dialog must stay inside the visible viewport: ${JSON.stringify(box)}`);
  assert.ok(box.x >= -1 && box.x + box.width <= viewport.width + 1,
    `${label}: dialog must not overflow horizontally`);
  assert.ok(reading.height >= Math.min(240, viewport.height * 0.3),
    `${label}: reading area collapsed to ${reading.height}px`);
  assert.equal(await region.evaluate(el => el.scrollHeight > el.clientHeight), true,
    `${label}: long content must have a usable internal scrollbar`);
  return box;
}

let browser;
try {
  await fs.mkdir(output, { recursive: true });
  await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  for (const [engine, browserType, launch] of [["webkit", webkit, {}], ["chromium", chromium, { channel: "chrome" }]]) {
    browser = await browserType.launch({ headless: true, ...launch });
    // Exercise percentage/content sizing and a zero-length numeric flex basis.
    // The reader must remain usable with either shorthand interpretation.
    for (const flexBasis of ["default", "zero"]) {
      for (const viewport of [{width:390,height:664}, {width:375,height:640}, {width:320,height:568},
        {width:844,height:390}, {width:1280,height:720}]) {
        const context = await browser.newContext({ viewport,
          ...(viewport.width < 1024 ? { isMobile: true, hasTouch: true } : {}) });
        await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
          ? route.continue() : route.abort());
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        for (const mode of ["invitation", "signup"]) {
          await page.goto(`${base}/__mobile-dialog-test?mode=${mode}`);
          if (flexBasis === "zero") await page.addStyleTag({ content: ".flex-1 { flex-basis: 0px; }" });
          if (mode === "signup") await page.getByRole("checkbox").click();
          const dialog = page.getByRole("dialog", { name: "Terms and Conditions and Privacy Notice", exact: true });
          const region = dialog.getByRole("region", { name: "Legal documents", exact: true });
          const accept = dialog.getByRole("button", { name: "I have read the Terms and Conditions and Privacy Notice", exact: true });
          await expect(dialog).toBeVisible();
          await expect(accept).toBeDisabled();
          await page.screenshot({ path: path.join(output, `${engine}-${flexBasis}-${mode}-${viewport.width}x${viewport.height}.png`) });
          const before = await assertReadingSpace(dialog, region, viewport, `${engine} ${mode}`);
          await region.evaluate(el => { el.scrollTop = el.scrollHeight / 2; });
          await expect(accept).toBeDisabled();
          const after = await dialog.boundingBox();
          assert.ok(Math.abs(after.y - before.y) <= 1 && Math.abs(after.height - before.height) <= 1,
            "Scrolling the legal text must not move or collapse the dialog");
          await region.evaluate(el => { el.scrollTop = el.scrollHeight; });
          await expect(accept).toBeEnabled();
          await accept.click();
          await expect(dialog).toHaveCount(0);
          await expect(page.getByRole("checkbox")).not.toBeChecked();
          await expect(page.getByRole("status")).toHaveText("Consent pending");
          await page.getByRole("checkbox").check();
          await expect(page.getByRole("checkbox")).toBeChecked();
          assert.equal(await page.evaluate(() => globalThis.document.body.style.overflow), "");
        }
        for (const document of ["terms", "privacy"]) {
          await page.getByRole("link", { name: `Read ${document}`, exact: true }).click();
          const title = document === "terms" ? "Terms and Conditions" : "Privacy Notice";
          const dialog = page.getByRole("dialog", { name: title, exact: true });
          await expect(dialog).toBeVisible();
          const region = dialog.locator("div.overflow-y-auto");
          await assertReadingSpace(dialog, region, viewport, `${engine} ${document}`);
          await region.evaluate(el => { el.scrollTop = el.scrollHeight; });
          const close = dialog.getByRole("button", { name: `Close ${title}`, exact: true });
          await expect(close).toBeInViewport();
          await close.click();
          await expect(dialog).toHaveCount(0);
        }
        await page.getByRole("button", { name: "Open long form" }).click();
        const form = page.getByRole("dialog", { name: "Scrollable form", exact: true });
        const formBody = form.locator("div.overflow-y-auto");
        await assertReadingSpace(form, formBody, viewport, `${engine} shared form`);
        await formBody.evaluate(el => { el.scrollTop = el.scrollHeight; });
        await expect(form.getByRole("button", { name: "Finish form" })).toBeInViewport();
        await form.getByRole("button", { name: "Finish form" }).click();
        await page.getByRole("button", { name: "Open confirmation", exact: true }).click();
        const confirmation = page.getByRole("alertdialog", { name: "Confirm action" });
        const confirmationBox = await confirmation.boundingBox();
        assert.ok(confirmationBox.x >= 15 && confirmationBox.x + confirmationBox.width <= viewport.width - 15,
          "Confirmation dialogs must keep their mobile side padding");
        await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
        await page.getByRole("button", { name: "Open patient record", exact: true }).click();
        const record = page.locator("section").filter({ has: page.getByRole("button", { name: "Close patient record", exact: true }) });
        const recordBody = record.locator("div.overflow-y-auto");
        await assertReadingSpace(record, recordBody, viewport, `${engine} patient record`);
        await recordBody.evaluate(el => { el.scrollTop = el.scrollHeight; });
        await expect(record.getByRole("button", { name: "Close patient record", exact: true })).toBeInViewport();
        await record.getByRole("button", { name: "Close patient record", exact: true }).click();
        assert.deepEqual(errors, []);
        console.log(`${engine} ${flexBasis}: legal readers, forms, confirmations and patient records passed at ${viewport.width}x${viewport.height}`);
        await context.close();
      }
    }
    await browser.close();
    browser = null;
  }
} finally {
  await browser?.close();
  await server.close();
}
