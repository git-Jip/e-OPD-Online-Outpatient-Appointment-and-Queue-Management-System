// Run from the repository root: node tests/browser/admin-users-polishing.test.mjs
import assert from "node:assert/strict";
import console from "node:console";
import fs from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {AdminUsersPage} from '/src/pages/administrator/AdminUsersPage.jsx';
  import {PersonnelProfilePage} from '/src/pages/common/PersonnelProfilePage.jsx';
  import {api} from '/src/services/api.js';
  api.defaults.baseURL=location.origin+'/api';
  const loadProfile=async()=> (await api.get('/doctor/profile')).data.profile;
  const saveProfile=async(input)=> (await api.put('/doctor/profile', input)).data.profile;
  createRoot(document.getElementById('root')).render(location.pathname==='/doctor/profile'
    ? <PersonnelProfilePage roleLabel="Doctor" loadProfile={loadProfile} saveProfile={saveProfile}/>
    : <AdminUsersPage/>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/admin-users-browser"),
  plugins: [{
    name: "isolated-admin-users", enforce: "pre",
    resolveId(id) { if (id === "/admin-fixture.jsx") return "/__admin-fixture.jsx"; },
    load(id) {
      if (id === "/__admin-fixture.jsx") return entry;
      const normalized = id.replaceAll("\\", "/");
      if (normalized.endsWith("/contexts/AuthContext.jsx")) return "export function useAuth(){return {user:{id:'admin'},refreshUser:async()=>{}}}";
      if (normalized.endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(){}";
      if (normalized.endsWith("/hooks/useReverifiedAction.js")) return "export function useReverifiedAction(action){return action}; export function getSensitiveActionError(error){return error.message}";
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!["/admin/users", "/doctor/profile"].includes(req.url)) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><body><div id="root"></div><script type="module" src="/admin-fixture.jsx"></script></body></html>'));
      });
    },
  }, react()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "axios"] },
});
await server.listen();
console.log("Admin users browser fixture ready.");
const browser = await chromium.launch({ headless: true, channel: "chrome" });
try {
  const page = await browser.newPage();
  const errors = [];
  const queries = [];
  const writes = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const doctor = {
    id: "doctor", name: "Maria Sirikit Macatangay", firstName: "Maria Sirikit", middleName: "",
    lastName: "Macatangay", suffix: "", email: "maria.sirikit@demo.eopd.test",
    role: "DOCTOR", status: "ACTIVE", contactNumber: "00000000001", createdAt: "2026-10-21",
    doctorProfileId: "doctor-profile", hasDoctorProfile: true,
    licenseNumber: "DEMO-MD-1", specialization: "General Medicine", position: "General Medicine", roomNumber: "DEMO-1",
  };
  const records = [doctor, ...Array.from({ length: 12 }, (_, index) => ({
    id: `patient-${index}`, name: `Patient ${index}`, email: `patient-${index}@demo.eopd.test`,
    role: "PATIENT", status: index === 0 ? "SUSPENDED" : "ACTIVE", createdAt: "2026-10-21",
  }))];
  let slowRole = "";
  await page.route("**/api/admin/users**", async (route) => {
    const req = route.request();
    if (req.method() === "PATCH") {
      const input = req.postDataJSON();
      writes.push(input);
      Object.assign(doctor, { specialization: input.specialization, position: input.specialization });
      return route.fulfill({ json: { user: doctor } });
    }
    const params = new URL(req.url()).searchParams;
    queries.push(Object.fromEntries(params));
    const filtered = records.filter((record) =>
      (!params.get("role") || params.get("role") === record.role) &&
      (!params.get("status") || params.get("status") === record.status) &&
      (!params.get("search") || `${record.name} ${record.email}`.toLowerCase().includes(params.get("search").toLowerCase())),
    );
    const number = Number(params.get("page"));
    const pageSize = Number(params.get("pageSize"));
    if (params.get("role") === slowRole && pageSize === 10) await delay(600);
    return route.fulfill({ json: {
      users: filtered.slice((number - 1) * pageSize, number * pageSize),
      pageInfo: { page: number, pageCount: Math.max(1, Math.ceil(filtered.length / pageSize)) },
    } });
  });
  const baseUrl = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(`${baseUrl}/admin/users`);
  const role = page.getByRole("combobox", { name: "Filter users by role" });
  const status = page.getByRole("combobox", { name: "Filter users by status" });
  const search = page.getByRole("textbox", { name: "Filter users by name or email" });
  const table = page.getByRole("table");
  await expect(table.getByText(doctor.name, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Next page of users" }).click();
  await expect(page.getByText("Page 2 of 2", { exact: true })).toBeVisible();
  await role.selectOption("DOCTOR");
  await expect(page.getByText("Page 1 of 1", { exact: true })).toBeVisible();
  await expect(table.getByText(doctor.name, { exact: true })).toBeVisible();
  await expect(table.getByText("Patient 0", { exact: true })).toHaveCount(0);
  await status.selectOption("SUSPENDED");
  await expect(page.getByText("No users match the selected filters.")).toBeVisible();
  await role.selectOption("");
  await expect(table.getByText("Patient 0", { exact: true })).toBeVisible();
  await status.selectOption("");
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  const beforeTyping = queries.length;
  await search.fill("Maria");
  await search.fill("Macatangay");
  await expect(table.getByText(doctor.name, { exact: true })).toBeVisible();
  await expect.poll(() => queries.at(-1)?.search).toBe("Macatangay");
  assert.equal(queries.slice(beforeTyping).filter((query) => query.search).length, 1);
  await search.fill("nobody");
  await expect(page.getByText("No users match the selected filters.")).toBeVisible();
  await search.fill("");
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  slowRole = "DOCTOR";
  await role.selectOption("DOCTOR");
  await expect.poll(() => queries.at(-1)?.role).toBe("DOCTOR");
  await role.selectOption("PATIENT");
  await expect(table.getByText("Patient 0", { exact: true })).toBeVisible();
  await delay(700);
  await expect(table.getByText(doctor.name, { exact: true })).toHaveCount(0);
  slowRole = "";
  await role.selectOption("DOCTOR");
  await page.getByPlaceholder("Search by email, e.g. tproto128@gmail.com").fill(doctor.email);
  await page.getByRole("button", { name: "Find account", exact: true }).click();
  await expect(page.getByLabel("First name", { exact: true })).toHaveValue("Maria Sirikit");
  const specialty = page.getByRole("combobox", { name: "Specialization", exact: true });
  await expect(specialty).toHaveValue("General Medicine");
  const choices = ["INTERNAL MEDICINE", "SURGEON", "OB-GYNECOLOGIST", "PEDIATRICIAN", "ENT"];
  assert.deepEqual(await specialty.locator("option:not([disabled])").allTextContents(), ["Select specialization", ...choices]);
  await specialty.selectOption("OB-GYNECOLOGIST");
  await page.getByRole("button", { name: "Assign Role", exact: true }).click();
  await expect(page.getByText(`${doctor.email} is now assigned to DOCTOR.`, { exact: true })).toBeVisible();
  assert.equal(writes.at(-1).specialization, "OB-GYNECOLOGIST");
  await page.getByRole("button", { name: "Find account", exact: true }).click();
  await expect(specialty).toHaveValue("OB-GYNECOLOGIST");
  await page.getByRole("button", { name: "Add personnel", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Specialization", exact: true })).toHaveCount(2);
  assert.deepEqual(await page.getByRole("combobox", { name: "Specialization", exact: true }).last().locator("option").allTextContents(), ["Select specialization", ...choices]);
  let savedProfile;
  await page.route("**/api/doctor/profile", (route) => {
    if (route.request().method() === "PUT") {
      savedProfile = route.request().postDataJSON();
      Object.assign(doctor, savedProfile);
    }
    return route.fulfill({ json: { profile: { ...doctor, isAcceptingAppointments: true } } });
  });
  await page.goto(`${baseUrl}/doctor/profile`);
  await expect(page.getByRole("combobox", { name: "Specialization", exact: true })).toHaveValue("OB-GYNECOLOGIST");
  await page.getByRole("combobox", { name: "Specialization", exact: true }).selectOption("ENT");
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  await expect.poll(() => savedProfile?.specialization).toBe("ENT");
  assert.deepEqual(errors, []);
  console.log("Automatic filters, debounce, pagination reset, stale responses, all specialty dropdowns, existing doctor defaults, and specialty submission passed.");
} catch (error) {
  console.error(error);
  throw error;
} finally {
  await browser.close();
  await server.close();
}
