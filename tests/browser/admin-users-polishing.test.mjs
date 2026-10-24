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
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {AdminUsersPage} from '/src/pages/administrator/AdminUsersPage.jsx';
  import {PersonnelProfilePage} from '/src/pages/common/PersonnelProfilePage.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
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
      if (normalized.endsWith("/hooks/useReverifiedAction.js")) return "export function useReverifiedAction(action){return action}; export function getSensitiveActionError(error){return error.response?.data?.message || error.message}";
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (!["/admin/users", "/doctor/profile"].includes(req.url)) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><body><div id="root"></div><script type="module" src="/admin-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "axios"] },
});
await server.listen();
console.log("Admin users browser fixture ready.");
const browser = await chromium.launch({ headless: true, channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  const queries = [];
  const writes = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const doctor = {
    id: "doctor", name: "Maria Sirikit Macatangay", firstName: "Maria Sirikit", middleName: "",
    lastName: "Macatangay", suffix: "", email: "maria.sirikit@demo.eopd.test",
    role: "DOCTOR", status: "ACTIVE", contactNumber: "00000000001", createdAt: "2026-10-21",
    clerkLinked: true,
    doctorProfileId: "doctor-profile", hasDoctorProfile: true,
    licenseNumber: "DEMO-MD-1", specialization: "General Medicine", position: "General Medicine", roomNumber: "DEMO-1",
  };
  const currentAdmin = {
    id: "admin", name: "Current Administrator", email: "admin@demo.eopd.test",
    role: "ADMIN", status: "ACTIVE", createdAt: "2026-10-21",
  };
  const archived = {
    id: "archived", name: "Archived Patient", email: "archived@demo.eopd.test",
    role: "PATIENT", status: "ARCHIVED", createdAt: "2026-10-21",
  };
  const records = [doctor, currentAdmin, ...Array.from({ length: 12 }, (_, index) => ({
    id: `patient-${index}`, name: index === 0 ? "Jose Reyes" : `Patient ${index}`, email: `patient-${index}@demo.eopd.test`,
    firstName: index === 0 ? "Jose" : "Patient", lastName: "Reyes", contactNumber: "09171234567",
    role: "PATIENT", status: index === 0 ? "SUSPENDED" : "ACTIVE", createdAt: "2026-10-21",
  })), archived];
  let slowRole = "";
  let failRoleSave = false;
  let failStatusSave = false;
  let statusDelay = 0;
  const choices = ["INTERNAL MEDICINE", "SURGEON", "OB-GYNECOLOGIST", "PEDIATRICIAN", "ENT"];
  await page.route("**/api/doctors/specializations", (route) => route.fulfill({ json: { specializations: choices } }));
  await page.route("**/api/admin/users**", async (route) => {
    const req = route.request();
    if (req.method() !== "GET") {
      const input = req.postDataJSON();
      const userId = new URL(req.url()).pathname.split("/").at(-2);
      const action = new URL(req.url()).pathname.split("/").at(-1);
      writes.push({ userId, action, input });
      const record = records.find((user) => user.id === userId);
      assert.ok(record, "Account updates must target a listed user.");
      if (action === "status") {
        if (statusDelay) await delay(statusDelay);
        if (failStatusSave) return route.fulfill({ status: 403, json: { message: "Status update denied for this account." } });
        Object.assign(record, input);
        return route.fulfill({ json: { user: record } });
      }
      if (action === "archive") {
        record.status = "ARCHIVED";
        return route.fulfill({ json: { archive: { id: `archive-${userId}` } } });
      }
      if (action === "mfa-recovery") return route.fulfill({ json: { success: true } });
      assert.equal(action, "role");
      if (failRoleSave) return route.fulfill({ status: 403, json: { message: "Role update denied for this account." } });
      Object.assign(record, input, { position: input.role === "DOCTOR" ? input.specialization : input.position });
      return route.fulfill({ json: { user: record } });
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
  await expect(search).toHaveCount(1);
  await expect(page.getByRole("textbox")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Find account", exact: true })).toHaveCount(0);
  await expect(page.getByText("Grant access", { exact: true })).toHaveCount(0);
  await expect(table.getByRole("combobox")).toHaveCount(0);
  await expect(table.getByRole("button", { name: /^Change role|^Archive|^Reset MFA/ })).toHaveCount(0);
  const ownRow = table.getByRole("row").filter({ hasText: currentAdmin.email });
  await expect(ownRow.getByText("Current account", { exact: true })).toBeVisible();
  await expect(ownRow.getByRole("button", { name: "Manage", exact: true })).toHaveCount(0);
  const screenshots = path.join(root, ".tmp/admin-users-simplified");
  await fs.mkdir(screenshots, { recursive: true });
  await page.screenshot({ path: path.join(screenshots, "users-table.png"), fullPage: true });
  await page.getByRole("button", { name: "Next page of users" }).click();
  await expect(page.getByText("Page 2 of 2", { exact: true })).toBeVisible();
  await role.selectOption("DOCTOR");
  await expect(page.getByText("Page 1 of 1", { exact: true })).toBeVisible();
  await expect(table.getByText(doctor.name, { exact: true })).toBeVisible();
  await expect(table.getByText("Jose Reyes", { exact: true })).toHaveCount(0);
  await status.selectOption("SUSPENDED");
  await expect(page.getByText("No users match the selected filters.")).toBeVisible();
  await role.selectOption("");
  await expect(table.getByText("Jose Reyes", { exact: true })).toBeVisible();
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
  await expect(table.getByText("Jose Reyes", { exact: true })).toBeVisible();
  await delay(700);
  await expect(table.getByText(doctor.name, { exact: true })).toHaveCount(0);
  slowRole = "";
  await role.selectOption("DOCTOR");
  await status.selectOption("ACTIVE");
  const doctorRow = table.getByRole("row").filter({ hasText: doctor.email });
  const doctorManageButton = doctorRow.getByRole("button", { name: "Manage", exact: true });
  const manageDialog = page.getByRole("dialog", { name: "Manage user", exact: true });
  const dialog = page.getByRole("dialog", { name: "Change role", exact: true });
  async function openRoleFromRow(row) {
    await row.getByRole("button", { name: "Manage", exact: true }).click();
    await manageDialog.getByRole("button", { name: "Change role", exact: true }).click();
    await expect(manageDialog).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(1);
  }
  await doctorManageButton.click();
  await expect(manageDialog.getByText(doctor.email, { exact: true })).toBeVisible();
  await expect(manageDialog.getByRole("button", { name: "Reset MFA", exact: true })).toBeEnabled();
  const accountStatus = manageDialog.getByRole("combobox", { name: `Status for ${doctor.name}`, exact: true });
  await expect(accountStatus).toHaveValue("ACTIVE");
  await page.screenshot({ path: path.join(screenshots, "manage-user.png"), fullPage: true });
  failStatusSave = true;
  await accountStatus.selectOption("INACTIVE");
  await expect(manageDialog.getByRole("alert")).toHaveText("Status update denied for this account.");
  await expect(accountStatus).toHaveValue("ACTIVE");
  failStatusSave = false;
  statusDelay = 700;
  await accountStatus.selectOption("INACTIVE");
  await expect(accountStatus).toBeDisabled();
  await expect(manageDialog.getByRole("button", { name: "Change role", exact: true })).toBeDisabled();
  await expect(manageDialog.getByRole("button", { name: "Done", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await manageDialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(manageDialog).toBeVisible();
  await expect(accountStatus).toBeEnabled();
  await expect(accountStatus).toHaveValue("INACTIVE");
  await expect(doctorRow).toHaveCount(0);
  statusDelay = 0;
  await accountStatus.selectOption("ACTIVE");
  await expect(accountStatus).toHaveValue("ACTIVE");
  await expect(accountStatus).toBeEnabled();
  await expect(doctorRow.getByText("ACTIVE", { exact: true })).toBeVisible();
  page.once("dialog", (prompt) => prompt.dismiss());
  const writesBeforeCancel = writes.length;
  await manageDialog.getByRole("button", { name: "Archive account", exact: true }).click();
  await expect(manageDialog).toBeVisible();
  assert.equal(writes.length, writesBeforeCancel, "Cancelling archive must preserve the account.");
  const mfaAnswers = ["Verified hospital ID", "verifier@demo.eopd.test"];
  const acceptMfaPrompt = (prompt) => prompt.accept(mfaAnswers.shift());
  page.on("dialog", acceptMfaPrompt);
  await manageDialog.getByRole("button", { name: "Reset MFA", exact: true }).click();
  await expect(manageDialog.getByRole("status")).toHaveText(/MFA methods were reset/);
  page.off("dialog", acceptMfaPrompt);
  assert.equal(writes.at(-1).action, "mfa-recovery");
  assert.deepEqual(writes.at(-1).input, { reason: "Verified hospital ID", verifierEmail: "verifier@demo.eopd.test" });
  await page.setViewportSize({ width: 390, height: 844 });
  const manageBounds = await manageDialog.boundingBox();
  assert.ok(manageBounds && manageBounds.x >= 0 && manageBounds.x + manageBounds.width <= 390, "Manage dialog must fit a narrow screen.");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await manageDialog.getByRole("button", { name: "Change role", exact: true }).click();
  await expect(manageDialog).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(dialog.getByText(doctor.email, { exact: true })).toBeVisible();
  await expect(dialog.getByLabel("First name", { exact: true })).toHaveValue("Maria Sirikit");
  await expect(dialog.getByLabel("Last name", { exact: true })).toHaveValue("Macatangay");
  await expect(dialog.getByLabel("Contact number", { exact: true })).toHaveValue("00000000001");
  await expect(dialog.getByLabel("License number", { exact: true })).toHaveValue("DEMO-MD-1");
  await expect(dialog.getByLabel("Room number", { exact: true })).toHaveValue("DEMO-1");
  await expect(dialog.getByRole("combobox", { name: "Role", exact: true })).toHaveValue("DOCTOR");
  const specialty = dialog.getByRole("combobox", { name: "Specialization", exact: true });
  await expect(specialty).toHaveValue("General Medicine");
  await expect(specialty.locator("option:not([disabled])")).toHaveText(["Select specialization", ...choices]);
  await dialog.getByLabel("First name", { exact: true }).fill("Discarded");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  assert.equal(writes.filter((write) => write.action === "role").length, 0, "Cancelling must not save a role or profile.");
  await expect(doctorManageButton).toBeFocused();
  await openRoleFromRow(doctorRow);
  await expect(dialog.getByLabel("First name", { exact: true })).toHaveValue("Maria Sirikit");
  await page.setViewportSize({ width: 390, height: 844 });
  const bounds = await dialog.boundingBox();
  assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390, "Role dialog must fit a narrow screen.");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await specialty.selectOption("OB-GYNECOLOGIST");
  failRoleSave = true;
  await dialog.getByRole("button", { name: "Save role", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Role update denied for this account.");
  await expect(specialty).toHaveValue("OB-GYNECOLOGIST");
  failRoleSave = false;
  const beforeSave = queries.length;
  await dialog.getByRole("button", { name: "Save role", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(`${doctor.email} is now assigned to DOCTOR.`, { exact: true })).toBeVisible();
  assert.equal(writes.at(-1).userId, doctor.id);
  assert.equal(writes.at(-1).input.specialization, "OB-GYNECOLOGIST");
  await expect.poll(() => queries.slice(beforeSave).some((query) => query.pageSize === "10" && query.role === "DOCTOR")).toBe(true);
  await openRoleFromRow(doctorRow);
  await expect(specialty).toHaveValue("OB-GYNECOLOGIST");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await status.selectOption("");
  await role.selectOption("PATIENT");
  const patientRow = table.getByRole("row").filter({ hasText: "patient-0@demo.eopd.test" });
  await patientRow.getByRole("button", { name: "Manage", exact: true }).click();
  await expect(manageDialog.getByRole("button", { name: "Reset MFA", exact: true })).toBeDisabled();
  await manageDialog.getByRole("button", { name: "Change role", exact: true }).click();
  await expect(dialog.getByText("patient-0@demo.eopd.test", { exact: true })).toBeVisible();
  await expect(dialog.getByLabel("First name", { exact: true })).toHaveValue("Jose");
  await dialog.getByRole("combobox", { name: "Role", exact: true }).selectOption("OPD_STAFF");
  await dialog.getByLabel("Employee number", { exact: true }).fill("OPD-001");
  await dialog.getByLabel("Position", { exact: true }).fill("OPD Clerk");
  await dialog.getByRole("button", { name: "Save role", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(patientRow).toHaveCount(0);
  assert.equal(writes.at(-1).userId, "patient-0");
  assert.equal(writes.at(-1).input.role, "OPD_STAFF");
  await role.selectOption("OPD_STAFF");
  await expect(patientRow).toBeVisible();
  await openRoleFromRow(patientRow);
  await expect(dialog.getByRole("combobox", { name: "Role", exact: true })).toHaveValue("OPD_STAFF");
  await expect(dialog.getByLabel("Employee number", { exact: true })).toHaveValue("OPD-001");
  await expect(dialog.getByLabel("Position", { exact: true })).toHaveValue("OPD Clerk");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await role.selectOption("");
  await status.selectOption("ARCHIVED");
  const archivedRow = table.getByRole("row").filter({ hasText: archived.email });
  await expect(archivedRow.getByText("Manage in Archives", { exact: true })).toBeVisible();
  await expect(archivedRow.getByRole("button", { name: "Manage", exact: true })).toHaveCount(0);
  await status.selectOption("");
  await role.selectOption("PATIENT");
  const archiveTarget = table.getByRole("row").filter({ hasText: "patient-1@demo.eopd.test" });
  await archiveTarget.getByRole("button", { name: "Manage", exact: true }).click();
  page.once("dialog", (prompt) => prompt.accept("Duplicate demo account"));
  await manageDialog.getByRole("button", { name: "Archive account", exact: true }).click();
  await expect(manageDialog).toHaveCount(0);
  await expect(archiveTarget.getByText("Manage in Archives", { exact: true })).toBeVisible();
  await expect(archiveTarget.getByRole("button", { name: "Manage", exact: true })).toHaveCount(0);
  await expect(search).toBeFocused();
  assert.equal(writes.at(-1).action, "archive");
  assert.equal(writes.at(-1).userId, "patient-1");
  await role.selectOption("");
  await page.getByRole("button", { name: "Add personnel", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Specialization", exact: true })).toHaveCount(1);
  await expect(page.getByRole("combobox", { name: "Specialization", exact: true }).locator("option")).toHaveText(["Select specialization", ...choices]);
  await page.screenshot({ path: path.join(screenshots, "add-personnel-specialization.png"), fullPage: true });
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
  console.log("Compact Manage rows, account status, MFA reset, archive, exclusive role dialog, cancellation, scoped errors, busy state, profile defaults, filters, pagination, and specialty submission passed.");
} catch (error) {
  console.error(error);
  throw error;
} finally {
  await browser.close();
  await server.close();
}
