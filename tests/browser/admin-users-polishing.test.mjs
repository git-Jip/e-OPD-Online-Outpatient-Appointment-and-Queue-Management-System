import { nativeSelect, selectDropdown } from "../helpers/searchableSelect.js";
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
    licenseNumber: "DEMO-MD-1", specialization: "General Medicine", subSpecialization: "LEGACY",
    position: "General Medicine", roomNumber: "DEMO-1",
  };
  const currentAdmin = {
    id: "admin", name: "Current Administrator", email: "admin@demo.eopd.test",
    role: "ADMIN", status: "ACTIVE", createdAt: "2026-10-21",
  };
  const archived = {
    id: "archived", name: "Archived Patient", email: "archived@demo.eopd.test",
    role: "PATIENT", status: "ARCHIVED", createdAt: "2026-10-21",
  };
  const secondDoctor = {
    ...doctor, id: "second-doctor", name: "Ramon Santos", firstName: "Ramon", lastName: "Santos",
    email: "ramon@demo.eopd.test", doctorProfileId: "second-doctor-profile", licenseNumber: "DEMO-MD-2",
  };
  const secretary = {
    id: "secretary", name: "Ana Reyes", firstName: "Ana", lastName: "Reyes", middleName: "", suffix: "",
    email: "secretary@demo.eopd.test", role: "DOCTOR_SECRETARY", status: "ACTIVE",
    contactNumber: "09171234567", employeeNumber: "SECRETARY-001", createdAt: "2026-10-21",
    assignedDoctor: { id: doctor.doctorProfileId, name: doctor.name, specialization: doctor.specialization },
  };
  const records = [doctor, currentAdmin, secondDoctor, secretary, ...Array.from({ length: 12 }, (_, index) => ({
    id: `patient-${index}`, name: index === 0 ? "Jose Reyes" : `Patient ${index}`, email: `patient-${index}@demo.eopd.test`,
    firstName: index === 0 ? "Jose" : "Patient", lastName: "Reyes", contactNumber: "09171234567",
    role: "PATIENT", status: index === 0 ? "SUSPENDED" : "ACTIVE", createdAt: "2026-10-21",
  })), archived];
  let slowRole = "";
  let failRoleSave = false;
  let failStatusSave = false;
  let statusDelay = 0;
  let failCreate = false;
  let failEmployeeNumber = false;
  let holdCreate = false;
  let releaseCreate;
  const choices = ["INTERNAL MEDICINE", "SURGEON", "OB-GYNECOLOGIST", "PEDIATRICIAN", "ENT"];
  const subSpecializations = { "INTERNAL MEDICINE": ["I.M", "GASTRO", "NEURO", "PULMO", "ENDO", "ONCO", "CARDIO"] };
  await page.route("**/api/doctors/specializations", (route) => route.fulfill({ json: { specializations: choices, subSpecializations } }));
  await page.route("**/api/admin/specializations/**", (route) => {
    const request = route.request();
    const segments = new URL(request.url()).pathname.split("/").map(decodeURIComponent);
    assert.equal(segments[5], "sub-specializations");
    const parent = segments[4];
    const name = request.postDataJSON().name.trim().toUpperCase();
    subSpecializations[parent] = [...(subSpecializations[parent] ?? []), name];
    return route.fulfill({ json: { specializations: choices, subSpecializations } });
  });
  await page.route("**/api/admin/users**", async (route) => {
    const req = route.request();
    if (req.method() !== "GET") {
      const input = req.postDataJSON();
      if (req.method() === "POST" && new URL(req.url()).pathname === "/api/admin/users") {
        assert.equal(Object.hasOwn(input, "position"), false, "Personnel creation must derive position from the selected role.");
        writes.push({ action: "create", input });
        if (failEmployeeNumber) return route.fulfill({ status: 409, json: {
          message: "This employee number is already in use. Enter a different employee number.",
          details: { field: "employeeNumber", code: "EMPLOYEE_NUMBER_IN_USE" },
        } });
        if (holdCreate) await new Promise((resolve) => { releaseCreate = resolve; });
        return failCreate
          ? route.fulfill({ status: 409, json: { message: "An account already uses this email address." } })
          : route.fulfill({ json: { user: { ...input, invitationSent: true } } });
      }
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
      assert.equal(Object.hasOwn(input, "position"), false, "Role assignment must derive position from the selected role.");
      if (failEmployeeNumber) return route.fulfill({ status: 409, json: {
        message: "This employee number is already in use. Enter a different employee number.",
        details: { field: "employeeNumber", code: "EMPLOYEE_NUMBER_IN_USE" },
      } });
      if (failRoleSave) return route.fulfill({ status: 403, json: { message: "Role update denied for this account." } });
      Object.assign(record, input, { position: input.role === "DOCTOR" ? input.specialization
        : input.role === "DOCTOR_SECRETARY" ? "Secretary" : "OPD Staff" });
      if (input.role === "DOCTOR_SECRETARY") {
        const assignedDoctor = records.find((candidate) => candidate.doctorProfileId === input.assignedDoctorId);
        assert.ok(assignedDoctor, "Secretary updates must reference an existing doctor profile.");
        record.assignedDoctor = {
          id: assignedDoctor.doctorProfileId, name: assignedDoctor.name, specialization: assignedDoctor.specialization,
        };
      }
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
  await selectDropdown(role, "DOCTOR");
  await expect(page.getByText("Page 1 of 1", { exact: true })).toBeVisible();
  await expect(table.getByText(doctor.name, { exact: true })).toBeVisible();
  await expect(table.getByText("Jose Reyes", { exact: true })).toHaveCount(0);
  await selectDropdown(status, "SUSPENDED");
  await expect(page.getByText("No users match the selected filters.")).toBeVisible();
  await selectDropdown(role, "");
  await expect(table.getByText("Jose Reyes", { exact: true })).toBeVisible();
  await selectDropdown(status, "");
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
  await selectDropdown(role, "DOCTOR");
  await expect.poll(() => queries.at(-1)?.role).toBe("DOCTOR");
  await selectDropdown(role, "PATIENT");
  await expect(table.getByText("Jose Reyes", { exact: true })).toBeVisible();
  await delay(700);
  await expect(table.getByText(doctor.name, { exact: true })).toHaveCount(0);
  slowRole = "";
  await selectDropdown(role, "DOCTOR");
  await selectDropdown(status, "ACTIVE");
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
  await expect(nativeSelect(accountStatus)).toHaveValue("ACTIVE");
  await page.screenshot({ path: path.join(screenshots, "manage-user.png"), fullPage: true });
  failStatusSave = true;
  await selectDropdown(accountStatus, "INACTIVE");
  await expect(manageDialog.getByRole("alert")).toHaveText("Status update denied for this account.");
  await expect(nativeSelect(accountStatus)).toHaveValue("ACTIVE");
  failStatusSave = false;
  statusDelay = 700;
  await selectDropdown(accountStatus, "INACTIVE");
  await expect(accountStatus).toBeDisabled();
  await expect(manageDialog.getByRole("button", { name: "Change role", exact: true })).toBeDisabled();
  await expect(manageDialog.getByRole("button", { name: "Done", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await manageDialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(manageDialog).toBeVisible();
  await expect(accountStatus).toBeEnabled();
  await expect(nativeSelect(accountStatus)).toHaveValue("INACTIVE");
  await expect(doctorRow).toHaveCount(0);
  statusDelay = 0;
  await selectDropdown(accountStatus, "ACTIVE");
  await expect(nativeSelect(accountStatus)).toHaveValue("ACTIVE");
  await expect(accountStatus).toBeEnabled();
  await expect(doctorRow.getByText("ACTIVE", { exact: true })).toBeVisible();
  page.once("dialog", (prompt) => prompt.dismiss());
  const writesBeforeCancel = writes.length;
  await manageDialog.getByRole("button", { name: "Archive account", exact: true }).click();
  await expect(manageDialog).toBeVisible();
  assert.equal(writes.length, writesBeforeCancel, "Cancelling archive must preserve the account.");
  const nativeMfaDialogs = [];
  const dismissUnexpectedMfaDialog = (dialog) => {
    nativeMfaDialogs.push(dialog.type());
    void dialog.dismiss();
  };
  page.on("dialog", dismissUnexpectedMfaDialog);
  const writesBeforeMfaReset = writes.length;
  await manageDialog.getByRole("button", { name: "Reset MFA", exact: true }).click();
  const mfaResetDialog = page.getByRole("dialog", { name: "Reset MFA", exact: true });
  await expect(mfaResetDialog).toBeVisible();
  assert.deepEqual(nativeMfaDialogs, [], "Reset MFA must not open a native browser prompt.");
  assert.equal(writes.length, writesBeforeMfaReset, "Opening Reset MFA must not change the account.");
  const verificationReason = mfaResetDialog.getByRole("textbox", { name: "Identity verification", exact: true });
  const verifierEmail = mfaResetDialog.getByRole("textbox", { name: "Verifier work email", exact: true });
  const resetMfa = mfaResetDialog.getByRole("button", { name: "Reset MFA", exact: true });
  await expect(verificationReason).toBeVisible();
  await expect(verifierEmail).toBeVisible();
  await verificationReason.fill("Verified hospital ID");
  await verifierEmail.fill("invalid-email");
  if (await resetMfa.isEnabled()) await resetMfa.click();
  assert.equal(writes.length, writesBeforeMfaReset, "An invalid verifier email must not reset MFA.");
  await verifierEmail.fill("verifier@demo.eopd.test");
  await resetMfa.click();
  await expect(manageDialog.getByRole("status")).toHaveText(/MFA methods were reset/);
  page.off("dialog", dismissUnexpectedMfaDialog);
  assert.deepEqual(nativeMfaDialogs, [], "Reset MFA must not open a native browser prompt.");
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
  await expect(nativeSelect(dialog.getByRole("combobox", { name: "Role", exact: true }))).toHaveValue("DOCTOR");
  const specialty = dialog.getByRole("combobox", { name: "Specialization", exact: true });
  const childSpecialty = dialog.getByRole("combobox", { name: "Sub-specialization", exact: true });
  await expect(nativeSelect(specialty)).toHaveValue("General Medicine");
  await expect(nativeSelect(specialty).locator("option:not([disabled])")).toHaveText(["Select specialization", ...choices]);
  await expect(nativeSelect(childSpecialty)).toHaveValue("LEGACY");
  await expect(nativeSelect(childSpecialty).locator('option[value="LEGACY"]')).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Manage specializations", exact: true })).toHaveCount(1);
  await expect(dialog.getByRole("button", { name: "Manage sub-specializations", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Manage specializations", exact: true }).click();
  const catalogDialog = page.getByRole("dialog", { name: "Manage specializations", exact: true });
  await catalogDialog.getByRole("button", { name: "Sub-specializations", exact: true }).click();
  await expect(nativeSelect(catalogDialog.getByRole("combobox", { name: "Specialization", exact: true }))).toHaveValue(choices[0]);
  await catalogDialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(nativeSelect(specialty)).toHaveValue("General Medicine");
  await expect(nativeSelect(childSpecialty)).toHaveValue("LEGACY");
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
  await selectDropdown(specialty, "INTERNAL MEDICINE");
  await expect(nativeSelect(childSpecialty)).toHaveValue("");
  await expect(nativeSelect(childSpecialty).getByRole("option", { name: /LEGACY/, includeHidden: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Manage specializations", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await catalogDialog.getByRole("button", { name: "Sub-specializations", exact: true }).click();
  await expect(nativeSelect(catalogDialog.getByRole("combobox", { name: "Specialization", exact: true }))).toHaveValue("INTERNAL MEDICINE");
  await expect(catalogDialog.getByRole("button", { name: "Remove GASTRO", exact: true })).toBeVisible();
  await catalogDialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(nativeSelect(specialty)).toHaveValue("INTERNAL MEDICINE");
  await selectDropdown(childSpecialty, "GASTRO");
  failRoleSave = true;
  await dialog.getByRole("button", { name: "Save role", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Role update denied for this account.");
  await expect(nativeSelect(specialty)).toHaveValue("INTERNAL MEDICINE");
  await expect(nativeSelect(childSpecialty)).toHaveValue("GASTRO");
  failRoleSave = false;
  const beforeSave = queries.length;
  await dialog.getByRole("button", { name: "Save role", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(`${doctor.email} is now assigned to DOCTOR.`, { exact: true })).toBeVisible();
  assert.equal(writes.at(-1).userId, doctor.id);
  assert.equal(writes.at(-1).input.specialization, "INTERNAL MEDICINE");
  assert.equal(writes.at(-1).input.subSpecialization, "GASTRO");
  await expect.poll(() => queries.slice(beforeSave).some((query) => query.pageSize === "10" && query.role === "DOCTOR")).toBe(true);
  await openRoleFromRow(doctorRow);
  await expect(nativeSelect(specialty)).toHaveValue("INTERNAL MEDICINE");
  await expect(nativeSelect(childSpecialty)).toHaveValue("GASTRO");
  await selectDropdown(specialty, "OB-GYNECOLOGIST");
  await expect(childSpecialty).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await selectDropdown(status, "");
  await selectDropdown(role, "PATIENT");
  const patientRow = table.getByRole("row").filter({ hasText: "patient-0@demo.eopd.test" });
  await patientRow.getByRole("button", { name: "Manage", exact: true }).click();
  await expect(manageDialog.getByRole("button", { name: "Reset MFA", exact: true })).toHaveCount(0);
  await manageDialog.getByRole("button", { name: "Change role", exact: true }).click();
  await expect(dialog.getByText("patient-0@demo.eopd.test", { exact: true })).toBeVisible();
  await expect(dialog.getByLabel("First name", { exact: true })).toHaveValue("Jose");
  for (const selectedRole of ["DOCTOR_SECRETARY", "OPD_STAFF"]) {
    await selectDropdown(dialog.getByRole("combobox", { name: "Role", exact: true }), selectedRole);
    await expect(dialog.getByLabel("Position", { exact: true })).toHaveCount(0);
    await expect(dialog.locator('[name="position"]')).toHaveCount(0);
  }
  await dialog.getByLabel("Employee number", { exact: true }).fill("OPD-001");
  failEmployeeNumber = true;
  await dialog.getByRole("button", { name: "Save role", exact: true }).click();
  await expect(dialog.locator('input[name="employeeNumber"]')).toHaveAttribute("aria-invalid", "true");
  await expect(dialog.getByRole("alert")).toHaveText("This employee number is already in use. Enter a different employee number.");
  await expect(nativeSelect(dialog.getByRole("combobox", { name: "Role", exact: true }))).toHaveValue("OPD_STAFF");
  await dialog.locator('input[name="employeeNumber"]').fill("OPD-002");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(dialog.locator('input[name="employeeNumber"]')).not.toHaveAttribute("aria-invalid", "true");
  failEmployeeNumber = false;
  await dialog.getByRole("button", { name: "Save role", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(patientRow).toHaveCount(0);
  assert.equal(writes.at(-1).userId, "patient-0");
  assert.equal(writes.at(-1).input.role, "OPD_STAFF");
  await selectDropdown(role, "OPD_STAFF");
  await expect(patientRow).toBeVisible();
  await openRoleFromRow(patientRow);
  await expect(nativeSelect(dialog.getByRole("combobox", { name: "Role", exact: true }))).toHaveValue("OPD_STAFF");
  await expect(dialog.getByLabel("Employee number", { exact: true })).toHaveValue("OPD-002");
  await expect(dialog.getByLabel("Position", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await selectDropdown(role, "DOCTOR_SECRETARY");
  const secretaryRow = table.getByRole("row").filter({ hasText: secretary.email });
  await openRoleFromRow(secretaryRow);
  const assignedDoctor = dialog.getByRole("combobox", { name: "Assigned doctor", exact: true });
  await expect(nativeSelect(assignedDoctor)).toHaveValue(doctor.doctorProfileId);
  await selectDropdown(assignedDoctor, secondDoctor.doctorProfileId);
  const beforeReassignment = queries.length;
  await dialog.getByRole("button", { name: "Save role", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  assert.equal(writes.at(-1).userId, secretary.id);
  assert.equal(writes.at(-1).input.role, "DOCTOR_SECRETARY");
  assert.equal(writes.at(-1).input.assignedDoctorId, secondDoctor.doctorProfileId);
  await expect.poll(() => queries.slice(beforeReassignment).some((query) => query.role === "DOCTOR_SECRETARY" && query.pageSize === "10")).toBe(true);
  await page.reload();
  await selectDropdown(role, "DOCTOR_SECRETARY");
  await openRoleFromRow(secretaryRow);
  await expect(nativeSelect(assignedDoctor)).toHaveValue(secondDoctor.doctorProfileId);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await selectDropdown(role, "");
  await selectDropdown(status, "ARCHIVED");
  const archivedRow = table.getByRole("row").filter({ hasText: archived.email });
  await expect(archivedRow.getByText("Manage in Archives", { exact: true })).toBeVisible();
  await expect(archivedRow.getByRole("button", { name: "Manage", exact: true })).toHaveCount(0);
  await selectDropdown(status, "");
  await selectDropdown(role, "PATIENT");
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
  await selectDropdown(role, "");
  const addPersonnel = page.getByRole("button", { name: "Add personnel", exact: true });
  const creationDialog = page.getByRole("dialog", { name: "New personnel account", exact: true });
  const creationForm = page.locator("#new-personnel-form");
  const creationInput = (name) => creationDialog.locator(`input[name="${name}"]`);
  const createAccount = creationDialog.getByRole("button", { name: "Create account", exact: true });
  await addPersonnel.click();
  await expect(creationDialog).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Close form", exact: true })).toHaveCount(0);
  await expect(page.locator("body")).toHaveCSS("overflow", "hidden");
  await expect(createAccount).toHaveAttribute("form", "new-personnel-form");
  await expect(creationDialog.getByText("Patients create their own accounts from the registration page.", { exact: true })).toBeVisible();
  await creationInput("firstName").focus();
  await creationInput("lastName").focus();
  await expect(creationDialog.getByRole("alert")).toHaveCount(0);
  await expect(creationInput("firstName")).not.toHaveAttribute("aria-invalid", "true");
  await creationInput("firstName").fill("F");
  await expect(creationDialog.getByRole("alert")).toHaveCount(0);
  await creationInput("firstName").fill("Fictional2");
  await expect(creationInput("firstName")).toBeFocused();
  await expect(creationInput("firstName")).toHaveAttribute("aria-invalid", "true");
  await expect(creationDialog.getByText(/First name.*Numbers are not allowed\./)).toBeVisible();
  await creationInput("firstName").clear();
  await expect(creationInput("firstName")).not.toHaveAttribute("aria-invalid", "true");
  await expect(creationDialog.getByRole("alert")).toHaveCount(0);
  for (const name of ["middleName", "lastName", "suffix"]) {
    await creationInput(name).fill("Test2");
    await expect(creationInput(name)).toBeFocused();
    await expect(creationInput(name)).toHaveAttribute("aria-invalid", "true");
    await creationInput(name).clear();
    await expect(creationInput(name)).not.toHaveAttribute("aria-invalid", "true");
  }
  await creationInput("email").fill("invalid-email");
  await expect(creationInput("email")).toHaveAttribute("aria-invalid", "true");
  await creationInput("email").clear();
  await creationInput("contactNumber").fill("091712345678");
  await expect(creationInput("contactNumber")).toHaveValue("09171234567");
  await expect(creationInput("contactNumber")).not.toHaveAttribute("aria-invalid", "true");
  await creationInput("contactNumber").fill("0917abc4567");
  await expect(creationDialog.getByText("Use digits only in the contact number.", { exact: true })).toBeVisible();
  await creationInput("contactNumber").fill("0917");
  await expect(creationDialog.getByRole("alert")).toHaveCount(0);
  const beforeEmptySubmit = writes.filter((write) => write.action === "create").length;
  await createAccount.click();
  await expect(creationDialog.getByText("First name is required.", { exact: true })).toBeVisible();
  await expect(creationInput("firstName")).toHaveAttribute("aria-invalid", "true");
  await expect(creationInput("contactNumber")).toHaveAttribute("aria-invalid", "true");
  assert.equal(writes.filter((write) => write.action === "create").length, beforeEmptySubmit,
    "An empty personnel form must remain blocked at submission.");
  await creationDialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(creationDialog).toHaveCount(0);
  await expect(addPersonnel).toBeFocused();
  await expect(page.locator("body")).not.toHaveCSS("overflow", "hidden");
  await addPersonnel.click();
  await page.keyboard.press("Escape");
  await expect(creationDialog).toHaveCount(0);
  await expect(addPersonnel).toBeFocused();
  await addPersonnel.click();
  await creationDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(creationDialog).toHaveCount(0);
  await expect(addPersonnel).toBeFocused();
  await addPersonnel.click();
  for (const selectedRole of ["DOCTOR_SECRETARY", "OPD_STAFF", "ADMIN", "DOCTOR"]) {
    await selectDropdown(creationDialog.getByRole("combobox", { name: "Role", exact: true }), selectedRole);
    await expect(creationDialog.getByLabel("Position", { exact: true })).toHaveCount(0);
    await expect(creationInput("position")).toHaveCount(0);
  }
  const creationSpecialty = creationDialog.getByRole("combobox", { name: "Specialization", exact: true });
  const creationChild = creationDialog.getByRole("combobox", { name: "Sub-specialization", exact: true });
  await expect(nativeSelect(creationSpecialty).locator("option")).toHaveText(["Select specialization", ...choices]);
  for (const [name, value] of Object.entries({ firstName: "Fictional", middleName: "Test", lastName: "Doctor",
    contactNumber: "09171234567", email: "personnel@demo.eopd.test", licenseNumber: "TEST-MD", roomNumber: "OPD-10" })) {
    await creationInput(name).fill(value);
  }
  await creationSpecialty.fill("internal");
  await page.getByRole("option", { name: "INTERNAL MEDICINE", exact: true }).click();
  await selectDropdown(creationChild, "GASTRO");
  await creationDialog.getByRole("button", { name: "Manage specializations", exact: true }).click();
  await expect(creationDialog).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await catalogDialog.getByRole("button", { name: "Sub-specializations", exact: true }).click();
  await expect(nativeSelect(catalogDialog.getByRole("combobox", { name: "Specialization", exact: true }))).toHaveValue("INTERNAL MEDICINE");
  await catalogDialog.getByLabel("New sub-specialization", { exact: true }).fill("Rheuma");
  await catalogDialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(catalogDialog.getByRole("button", { name: "Remove RHEUMA", exact: true })).toBeVisible();
  await catalogDialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(creationDialog).toBeVisible();
  await expect(creationInput("firstName")).toHaveValue("Fictional");
  await expect(creationInput("email")).toHaveValue("personnel@demo.eopd.test");
  await expect(nativeSelect(creationSpecialty)).toHaveValue("INTERNAL MEDICINE");
  await expect(nativeSelect(creationChild)).toHaveValue("GASTRO");
  await selectDropdown(creationChild, "RHEUMA");
  const beforeInvalidCreate = writes.filter((write) => write.action === "create").length;
  await creationInput("firstName").fill("Fictional2");
  await createAccount.click();
  await expect(creationInput("firstName")).toHaveAttribute("aria-invalid", "true");
  assert.equal(writes.filter((write) => write.action === "create").length, beforeInvalidCreate, "Invalid creation fields must not submit.");
  await creationInput("firstName").fill("Fictional");
  failCreate = true;
  await createAccount.click();
  await expect(creationDialog.getByRole("alert")).toHaveText("An account already uses this email address.");
  await expect(creationInput("firstName")).toHaveValue("Fictional");
  await expect(creationInput("email")).toHaveValue("personnel@demo.eopd.test");
  await expect(nativeSelect(creationChild)).toHaveValue("RHEUMA");
  await expect(creationForm).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  const creationBounds = await creationDialog.boundingBox();
  assert.ok(creationBounds && creationBounds.x >= 0 && creationBounds.x + creationBounds.width <= 390
    && creationBounds.y >= 0 && creationBounds.y + creationBounds.height <= 844, "Creation dialog must fit a narrow screen.");
  await expect(createAccount).toBeInViewport();
  await expect(creationDialog.getByRole("button", { name: "Cancel", exact: true })).toBeInViewport();
  const scrollBody = creationDialog.locator("div.overflow-y-auto");
  assert.equal(await scrollBody.evaluate((element) => element.scrollHeight > element.clientHeight), true, "Creation fields must scroll within the dialog.");
  await creationInput("roomNumber").scrollIntoViewIfNeeded();
  await expect(creationInput("roomNumber")).toBeInViewport();
  await expect(createAccount).toBeInViewport();
  await page.screenshot({ path: path.join(screenshots, "add-personnel-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  failCreate = false;
  await selectDropdown(creationDialog.getByRole("combobox", { name: "Role", exact: true }), "DOCTOR_SECRETARY");
  await creationInput("employeeNumber").fill("EMPLOYEE-EXISTS");
  await selectDropdown(creationDialog.getByRole("combobox", { name: "Assigned doctor", exact: true }), "doctor-profile");
  failEmployeeNumber = true;
  await createAccount.click();
  await expect(creationInput("employeeNumber")).toHaveAttribute("aria-invalid", "true");
  await expect(creationDialog.getByRole("alert")).toHaveText("This employee number is already in use. Enter a different employee number.");
  await expect(creationInput("email")).toHaveValue("personnel@demo.eopd.test");
  await expect(creationInput("firstName")).toHaveValue("Fictional");
  await creationInput("employeeNumber").fill("EMPLOYEE-NEW");
  await expect(creationDialog.getByRole("alert")).toHaveCount(0);
  assert.equal(await creationInput("employeeNumber").evaluate((input) => input.validity.valid), true);
  failEmployeeNumber = false;
  await selectDropdown(creationDialog.getByRole("combobox", { name: "Role", exact: true }), "DOCTOR");
  holdCreate = true;
  const beforeCreate = writes.filter((write) => write.action === "create").length;
  await createAccount.click();
  const creatingAccount = creationDialog.getByRole("button", { name: "Creating account...", exact: true });
  await expect(creatingAccount).toBeDisabled();
  await expect(creationInput("firstName")).toBeDisabled();
  await expect(creationSpecialty).toBeDisabled();
  await expect(creationDialog.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
  await creationForm.evaluate((element) => element.requestSubmit());
  await page.keyboard.press("Escape");
  await creationDialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(creationDialog).toBeVisible();
  assert.equal(writes.filter((write) => write.action === "create").length, beforeCreate + 1, "An in-flight create must not submit twice.");
  holdCreate = false;
  releaseCreate();
  await expect(creationDialog).toHaveCount(0);
  await expect(addPersonnel).toBeFocused();
  assert.equal(writes.filter((write) => write.action === "create").length, beforeCreate + 1, "An in-flight create must not submit twice.");
  assert.equal(writes.at(-1).input.subSpecialization, "RHEUMA");
  await addPersonnel.click();
  for (const name of ["firstName", "middleName", "lastName", "email", "contactNumber", "licenseNumber", "roomNumber"]) {
    await expect(creationInput(name)).toHaveValue("");
  }
  await expect(nativeSelect(creationSpecialty)).toHaveValue("");
  await expect(creationDialog.getByRole("alert")).toHaveCount(0);
  await page.screenshot({ path: path.join(screenshots, "add-personnel-specialization.png"), fullPage: true });
  await creationDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  for (const selectedRole of ["DOCTOR_SECRETARY", "OPD_STAFF", "ADMIN"]) {
    await addPersonnel.click();
    await selectDropdown(creationDialog.getByRole("combobox", { name: "Role", exact: true }), selectedRole);
    for (const [name, value] of Object.entries({ firstName: "Fictional", lastName: "Personnel",
      contactNumber: "09171234567", email: `${selectedRole.toLowerCase()}@demo.eopd.test`, employeeNumber: `EMP-${selectedRole}` })) {
      await creationInput(name).fill(value);
    }
    if (selectedRole === "DOCTOR_SECRETARY") {
      await selectDropdown(creationDialog.getByRole("combobox", { name: "Assigned doctor", exact: true }), "doctor-profile");
    }
    await createAccount.click();
    await expect(creationDialog).toHaveCount(0);
    assert.equal(writes.at(-1).action, "create");
    assert.equal(writes.at(-1).input.role, selectedRole);
    assert.equal(Object.hasOwn(writes.at(-1).input, "position"), false);
  }
  let savedProfile;
  let profileWriteCount = 0;
  doctor.subSpecialization = "RETIRED OPTION";
  await page.route("**/api/doctor/profile", (route) => {
    if (route.request().method() === "PUT") {
      profileWriteCount += 1;
      savedProfile = route.request().postDataJSON();
      Object.assign(doctor, savedProfile);
    }
    return route.fulfill({ json: { profile: { ...doctor, isAcceptingAppointments: true } } });
  });
  await page.goto(`${baseUrl}/doctor/profile`);
  await page.getByRole("button", { name: "Edit profile", exact: true }).click();
  const profileSpecialty = page.getByRole("combobox", { name: "Specialization", exact: true });
  const profileChildSpecialty = page.getByRole("combobox", { name: "Sub-specialization", exact: true });
  await expect(nativeSelect(profileSpecialty)).toHaveValue("INTERNAL MEDICINE");
  await expect(nativeSelect(profileChildSpecialty)).toHaveValue("RETIRED OPTION");
  await expect(nativeSelect(profileChildSpecialty).locator('option[value="RETIRED OPTION"]')).toBeDisabled();
  await expect(page.getByRole("button", { name: "Manage specializations", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Manage sub-specializations", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  await expect.poll(() => savedProfile?.subSpecialization).toBe("RETIRED OPTION");
  await page.getByRole("button", { name: "Edit profile", exact: true }).click();
  await selectDropdown(profileChildSpecialty, "NEURO");
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  await expect.poll(() => savedProfile?.subSpecialization).toBe("NEURO");
  assert.equal(savedProfile.specialization, "INTERNAL MEDICINE");
  await page.getByRole("button", { name: "Edit profile", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  for (const select of [profileSpecialty, profileChildSpecialty]) {
    const childBounds = await select.boundingBox();
    assert.ok(childBounds && childBounds.x >= 0 && childBounds.x + childBounds.width <= 390, "Specialization fields must fit a narrow profile form.");
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await selectDropdown(profileSpecialty, "ENT");
  await expect(profileChildSpecialty).toHaveCount(0);
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  await expect.poll(() => savedProfile?.specialization).toBe("ENT");
  assert.equal(savedProfile.subSpecialization, "");
  await page.getByRole("button", { name: "Edit profile", exact: true }).click();
  await selectDropdown(profileSpecialty, "INTERNAL MEDICINE");
  await expect(nativeSelect(profileChildSpecialty)).toHaveValue("");
  await expect(nativeSelect(profileChildSpecialty).getByRole("option", { name: /RETIRED OPTION/, includeHidden: true })).toHaveCount(0);
  const profileSave = page.getByRole("button", { name: "Save profile", exact: true });
  const profileForm = page.locator("form").filter({ has: profileSave });
  const profileInput = (name) => profileForm.locator(`[name="${name}"]`);
  const expectedTextLimits = { firstName: 100, middleName: 100, lastName: 100, suffix: 20,
    email: 254, roomNumber: 50, secretaryName: 150, bio: 1000 };
  for (const [name, maximum] of Object.entries(expectedTextLimits)) {
    await expect(profileInput(name)).toHaveAttribute("maxlength", String(maximum));
  }
  for (const [name, invalid, valid, errorText] of [
    ["firstName", "Maria2", "María-José", "First name must use letters"],
    ["middleName", "Middle4", "", "Middle name must use letters"],
    ["lastName", "Reyes3", "O’Connor", "Last name must use letters"],
    ["suffix", "Jr2", "", "Suffix must use letters"],
    ["email", "invalid-email", "maria.sirikit+doctor@demo.eopd.test", "Enter a valid email address."],
    ["contactNumber", "0917123456", "09171234567", "Enter exactly 11 digits for the contact number."],
    ["contactNumber", "091712345678", "09171234567", "Enter exactly 11 digits for the contact number."],
    ["contactNumber", "0917abc4567", "09171234567", "Enter exactly 11 digits for the contact number."],
    ["roomNumber", "Clinic", "OPD-10", "Enter a room label containing a number"],
    ["secretaryName", "Secretary2", "", "Secretary name must use letters"],
    ["secretaryContactNumber", "0917123456", "", "Enter exactly 11 digits for the secretary contact number."],
    ["secretaryContactNumber", "0917abc4567", "09171234567", "Enter exactly 11 digits for the secretary contact number."],
  ]) {
    const beforeInvalidSave = profileWriteCount;
    const field = profileInput(name);
    await field.fill(invalid);
    await field.blur();
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(profileForm).toContainText(errorText);
    await profileSave.click();
    assert.equal(profileWriteCount, beforeInvalidSave, `Invalid ${name} must not save the profile.`);
    await field.fill(valid);
    await field.blur();
    await expect(field).not.toHaveAttribute("aria-invalid", "true");
  }
  const bio = profileInput("bio");
  await bio.evaluate((element) => element.removeAttribute("maxlength"));
  await bio.fill("x".repeat(1001));
  await bio.blur();
  await expect(bio).toHaveAttribute("aria-invalid", "true");
  await expect(profileForm).toContainText("Short bio must contain 1000 characters or fewer.");
  const beforeOverlongBio = profileWriteCount;
  await profileSave.click();
  assert.equal(profileWriteCount, beforeOverlongBio, "An overlong bio must not save the profile.");
  await bio.fill("Fictional profile for browser validation.");
  await bio.blur();
  await profileSave.click();
  await expect.poll(() => profileWriteCount).toBe(beforeOverlongBio + 1);
  assert.equal(savedProfile.firstName, "María-José");
  assert.equal(savedProfile.middleName, "");
  assert.equal(savedProfile.suffix, "");
  assert.equal(savedProfile.email, "maria.sirikit+doctor@demo.eopd.test");
  assert.equal(savedProfile.contactNumber, "09171234567");
  assert.equal(savedProfile.roomNumber, "OPD-10");
  assert.equal(savedProfile.secretaryName, "");
  assert.equal(savedProfile.secretaryContactNumber, "09171234567");
  assert.equal(savedProfile.bio, "Fictional profile for browser validation.");
  assert.deepEqual(errors, []);
  console.log("Compact Manage rows, account actions, role and personnel dialogs, validation, error retention, busy saves, mobile scrolling, filters, cascading specializations, historical preservation, and profile saves passed.");
} catch (error) {
  console.error(error);
  throw error;
} finally {
  await browser.close();
  await server.close();
}
