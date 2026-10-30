// Run from the repository root: node tests/browser/view-tab-colors.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-view-tab-colors-"));
const entry = `
  import React,{useState} from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter} from 'react-router-dom';
  import {SecretaryPatientsPage} from '/src/pages/doctor-secretary/SecretaryPatientsPage.jsx';
  import {SecretaryAppointmentsPage} from '/src/pages/doctor-secretary/SecretaryAppointmentsPage.jsx';
  import {AppointmentListPage} from '/src/pages/patient/AppointmentListPage.jsx';
  import {CertificateRecords} from '/src/components/medical/CertificateRecords.jsx';
  import {PasswordField} from '/src/components/common/PasswordField.jsx';
  import {DashboardTabBar} from '/src/components/navigation/DashboardTabBar.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  function CertificateFixture(){const[status,setStatus]=useState('READY_FOR_RELEASE');return <CertificateRecords revision={0} status={status} onStatusChange={setStatus} workspaceBusy={false} onResume={()=>{}}/>;}
  function ScopeControls(){const[visible,setVisible]=useState(false);return <section aria-label="Other controls" className="mt-8 space-y-4 rounded-xl border border-hairline p-4"><h2>Other controls</h2><PasswordField name="fixture-password" label="Password" value="example" readOnly visible={visible} onToggleVisibility={()=>setVisible(!visible)}/><button type="button" aria-pressed="true" className="block w-full rounded-xl bg-brand-50 p-4 text-left text-brand-900">Selected payment record</button><button type="button" className="primary-action">Continue action</button><DashboardTabBar pathname="/secretary/patients" navigation={[{to:'/secretary/patients',label:'Patients',icon:'users'},{to:'/secretary/appointments',label:'Appointments',icon:'calendar'}]}/></section>;}
  const Page=location.pathname==='/secretary/patients'?SecretaryPatientsPage:location.pathname==='/secretary/appointments'?SecretaryAppointmentsPage:location.pathname==='/patient/appointments'?AppointmentListPage:CertificateFixture;
  createRoot(document.getElementById('root')).render(<MemoryRouter><main className="mx-auto max-w-7xl p-4 sm:p-6"><Page/><ScopeControls/></main></MemoryRouter>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), cacheDir: temporaryDirectory, logLevel: "error",
  plugins: [{
    name: "isolated-view-tab-colors", enforce: "pre",
    resolveId(id) { if (["/view-tab-colors-fixture.jsx", "/__view-tab-colors-fixture.jsx"].includes(id)) return "/__view-tab-colors-fixture.jsx"; },
    load(id) {
      if (id === "/__view-tab-colors-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(){}";
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!["/secretary/patients", "/secretary/appointments", "/patient/appointments", "/doctor/certificates"].includes(req.url)) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/view-tab-colors-fixture.jsx"></script></body></html>'));
      });
    },
  }, react({ exclude: /__view-tab-colors-fixture\.jsx$/u }), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, temporaryDirectory, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Manila" });
  const errors = [];
  const unexpected = [];
  const certificateReads = [];
  let releaseDocument;
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname === "/api/doctor/patients") return route.fulfill({ json: { patients: [], pageInfo: { nextCursor: null } } });
    if (request.method() === "GET" && ["/api/doctor/appointments", "/api/patient/appointments"].includes(url.pathname)) return route.fulfill({ json: { appointments: [], summary: { total: 0 }, nextCursor: null } });
    if (request.method() === "GET" && url.pathname === "/api/doctor/certificates") {
      certificateReads.push(url.searchParams.get("status"));
      const status = url.searchParams.get("status");
      return route.fulfill({ json: { certificates: status === "READY_FOR_RELEASE" ? [{ id: "certificate-style", status, patient: { name: "Amelia Example" }, purpose: "School requirement", deliveryMethod: "HOSPITAL_PICKUP", createdAt: "2026-10-30T01:00:00Z", canDeleteDraft: false, payment: { status: "UNPAID" } }] : [], counts: { DRAFT: 0, READY_FOR_RELEASE: 1, ISSUED: 0 } } });
    }
    if (request.method() === "GET" && url.pathname === "/api/doctor/certificates/certificate-style/document") {
      await new Promise((resolve) => { releaseDocument = resolve; });
      return route.fulfill({ status: 409, json: { message: "Document is no longer available." } });
    }
    unexpected.push(`${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 500, json: { message: "Unexpected fixture request." } });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const green = "rgb(5, 80, 31)";
  const white = "rgb(255, 255, 255)";
  const color = (locator, property) => locator.evaluate((element, key) => globalThis.getComputedStyle(element)[key], property);
  const expectGreen = async (locator) => {
    await expect.poll(() => color(locator, "backgroundColor")).toBe(green);
    await expect.poll(() => color(locator, "color")).toBe(white);
  };
  const moveAway = () => page.mouse.move(2, 2);
  async function checkViews(selected, other, selectedAttribute = "aria-pressed") {
    await expect(selected).toHaveAttribute("data-view-tab", /.*/u);
    await expect(other).toHaveAttribute("data-view-tab", /.*/u);
    await expect(selected).toHaveAttribute(selectedAttribute, "true");
    await moveAway();
    await expectGreen(selected);
    await selected.hover();
    await expectGreen(selected);
    await moveAway();
    const neutral = await color(other, "backgroundColor");
    assert.notEqual(neutral, green, "An unselected view returns to its normal surface.");
    await other.hover();
    await expect.poll(() => color(other, "backgroundColor")).not.toBe(green);
    await expect(other).toHaveAttribute(selectedAttribute, "false");
    await moveAway();
    await expect.poll(() => color(other, "backgroundColor")).toBe(neutral);
    await expectGreen(selected);
    await other.focus();
    await page.keyboard.press("Enter");
    await moveAway();
    await expect(other).toHaveAttribute(selectedAttribute, "true");
    await expectGreen(other);
    await expect(selected).toHaveAttribute(selectedAttribute, "false");
    await expect.poll(() => color(selected, "backgroundColor")).not.toBe(green);
    await page.keyboard.press("Tab");
  }

  await page.goto(`${origin}/secretary/patients`);
  const active = page.getByRole("button", { name: "Active", exact: true });
  const archived = page.getByRole("button", { name: "Archived", exact: true });
  await checkViews(active, archived);
  await page.screenshot({ path: path.join(temporaryDirectory, "secretary-patient-tabs-desktop.png"), fullPage: true });

  // Pressed controls outside the explicit view marker keep their established appearance.
  const paymentRow = page.getByRole("button", { name: "Selected payment record", exact: true });
  await expect(paymentRow).not.toHaveAttribute("data-view-tab", /.*/u);
  const paymentNormal = await color(paymentRow, "backgroundColor");
  assert.notEqual(paymentNormal, green);
  await paymentRow.hover();
  assert.notEqual(await color(paymentRow, "backgroundColor"), green);
  const passwordToggle = page.getByRole("button", { name: "Show password", exact: true });
  await passwordToggle.click();
  const shownPassword = page.getByRole("button", { name: "Hide password", exact: true });
  await expect(shownPassword).toHaveAttribute("aria-pressed", "true");
  await expect(shownPassword).not.toHaveAttribute("data-view-tab", /.*/u);
  await shownPassword.hover();
  assert.notEqual(await color(shownPassword, "backgroundColor"), green);
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "text");
  await shownPassword.click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "password");
  const action = page.getByRole("button", { name: "Continue action", exact: true });
  await moveAway();
  await expect.poll(() => color(action, "backgroundColor")).toBe("rgb(194, 84, 0)");
  await action.hover();
  await expect.poll(() => color(action, "backgroundColor")).toBe("rgb(179, 77, 8)");
  await page.setViewportSize({ width: 390, height: 844 });
  const activeNavigationPill = page.getByRole("navigation", { name: "Primary navigation", exact: true }).getByRole("link", { name: "Patients", exact: true }).locator("span").first();
  await expect.poll(() => color(activeNavigationPill, "backgroundColor")).toBe("rgb(194, 84, 0)");
  await moveAway();
  await expectGreen(archived);
  assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true);
  await page.screenshot({ path: path.join(temporaryDirectory, "secretary-patient-tabs-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.goto(`${origin}/secretary/appointments`);
  const today = page.getByRole("button", { name: "Today's appointments", exact: true });
  const otherDate = page.getByRole("button", { name: "Other date", exact: true });
  await checkViews(today, otherDate);
  await page.screenshot({ path: path.join(temporaryDirectory, "secretary-appointment-tabs.png"), fullPage: true });

  await page.goto(`${origin}/patient/appointments`);
  await checkViews(page.getByRole("button", { name: "Active (0)", exact: true }), page.getByRole("button", { name: "Past (0)", exact: true }));

  // The real certificate list uses aria-selected and disables view changes during a document operation.
  await page.goto(`${origin}/doctor/certificates`);
  const withSecretary = page.getByRole("tab", { name: "With secretary 1", exact: true });
  const drafts = page.getByRole("tab", { name: "Drafts 0", exact: true });
  await expect(withSecretary).toBeVisible();
  await checkViews(withSecretary, drafts, "aria-selected");
  await withSecretary.click();
  await expect(page.getByRole("button", { name: "View PDF", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "View PDF", exact: true }).click();
  await expect(drafts).toBeDisabled();
  const normalDisabled = await color(drafts, "backgroundColor");
  await drafts.hover({ force: true });
  await expect(drafts).toBeDisabled();
  await expect.poll(() => color(drafts, "backgroundColor")).not.toBe(green);
  assert.notEqual(normalDisabled, green);
  await expectGreen(withSecretary);
  await expect.poll(() => typeof releaseDocument).toBe("function");
  releaseDocument();
  await expect(drafts).toBeEnabled();
  await moveAway();
  await expectGreen(withSecretary);
  await page.screenshot({ path: path.join(temporaryDirectory, "doctor-certificate-tabs.png"), fullPage: true });
  assert.deepEqual(certificateReads.filter(Boolean), ["READY_FOR_RELEASE", "DRAFT", "READY_FOR_RELEASE"]);
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  process.stdout.write(`View-tab colors passed: actual secretary patient/appointment, patient visit and doctor certificate views keep dark-green/white selection without green hover on inactive tabs, preserve disabled choices, and leave password/payment/action/navigation controls unchanged. Screenshots: ${temporaryDirectory}\n`);
} finally {
  await browser?.close();
  await server.close();
}
