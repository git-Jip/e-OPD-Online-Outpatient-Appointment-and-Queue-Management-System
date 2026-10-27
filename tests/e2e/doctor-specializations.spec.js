import { nativeSelect, selectDropdown } from "../helpers/searchableSelect.js";
import { expect, test } from "@playwright/test";
import { mkdir, unlink, writeFile } from "node:fs/promises";

const fixture = new URL("../../client/.tmp/doctor-specializations.html", import.meta.url);

test.beforeAll(async () => {
  await mkdir(new URL("../../client/.tmp/", import.meta.url), { recursive: true });
  await writeFile(fixture, `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
    <body><div id="root"></div><script type="module">
      import React from "react";
      import { createRoot } from "react-dom/client";
      import { MemoryRouter } from "react-router-dom";
      import "/src/styles.css";
      import { AdminUsersPage } from "/src/pages/administrator/AdminUsersPage.jsx";
      createRoot(document.getElementById("root")).render(
        React.createElement(MemoryRouter, null, React.createElement(AdminUsersPage))
      );
    </script></body></html>`, { flag: "wx" });
});

test.afterAll(async () => { await unlink(fixture); });

test.beforeEach(async ({ page }) => {
  let specializations = ["ENT", "INTERNAL MEDICINE", "SURGEON"];
  const subSpecializations = {
    "INTERNAL MEDICINE": ["I.M", "GASTRO", "NEURO", "PULMO", "ENDO", "ONCO", "CARDIO"],
    SURGEON: ["GENERAL"],
  };
  const catalog = () => ({ specializations, subSpecializations });
  const headers = { "access-control-allow-origin": "*" };
  await page.route("**/src/contexts/AuthContext.jsx*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: 'export function useAuth(){return {user:{id:"catalog-test-admin",role:"ADMIN"}};}',
  }));
  await page.route("**/src/hooks/useRealtimeRefresh.js*", (route) => route.fulfill({
    contentType: "application/javascript", body: "export function useRealtimeRefresh() {}",
  }));
  await page.route("**/api/admin/users?*", (route) => route.fulfill({
    json: { users: [], pageInfo: { pageCount: 1 } }, headers,
  }));
  await page.route("**/api/doctors/specializations", (route) => route.fulfill({ json: catalog(), headers }));
  await page.route("**/api/admin/specializations**", (route) => {
    const request = route.request();
    const segments = new URL(request.url()).pathname.split("/").map(decodeURIComponent);
    if (segments[5] === "sub-specializations") {
      const parent = segments[4];
      const options = subSpecializations[parent] ?? [];
      const name = request.method() === "POST" ? request.postDataJSON().name.trim().toUpperCase() : segments[6];
      if (request.method() === "POST" && options.includes(name)) {
        return route.fulfill({ status: 409, json: { message: "This sub-specialization already exists." }, headers });
      }
      subSpecializations[parent] = request.method() === "POST"
        ? [...options, name].sort()
        : options.filter((item) => item !== name);
      return route.fulfill({ json: catalog(), headers });
    }
    if (request.method() === "POST") {
      const name = request.postDataJSON().name.trim().toUpperCase();
      if (specializations.includes(name)) {
        return route.fulfill({ status: 409, json: { message: "This specialization already exists." }, headers });
      }
      specializations = [...specializations, name].sort();
    } else if (request.method() === "DELETE") {
      const name = decodeURIComponent(new URL(request.url()).pathname.split("/").at(-1));
      specializations = specializations.filter((item) => item !== name);
      delete subSpecializations[name];
    }
    return route.fulfill({ json: catalog(), headers });
  });
  await page.goto("/.tmp/doctor-specializations.html");
  await page.getByRole("button", { name: "Add personnel", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "New personnel account", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(nativeSelect(page.getByRole("combobox", { name: "Specialization", exact: true })).getByRole("option", { name: "SURGEON", exact: true, includeHidden: true })).toHaveCount(1);
});

test("sub-specializations follow their parent and submit as a separate optional field", async ({ page }) => {
  const submissions = [];
  await page.route("**/api/admin/users", (route) => {
    submissions.push(route.request().postDataJSON());
    return route.fulfill({ json: { user: { email: "doctor@test.invalid" } } });
  });
  const specialization = page.getByRole("combobox", { name: "Specialization", exact: true });
  const subSpecialization = page.getByRole("combobox", { name: "Sub-specialization", exact: true });
  await expect(subSpecialization).toHaveCount(0);
  await selectDropdown(specialization, "INTERNAL MEDICINE");
  await expect(subSpecialization).toBeVisible();
  await expect(nativeSelect(subSpecialization).getByRole("option", { name: "GASTRO", exact: true, includeHidden: true })).toHaveCount(1);
  await selectDropdown(subSpecialization, "GASTRO");
  await selectDropdown(specialization, "SURGEON");
  await expect(nativeSelect(subSpecialization)).toHaveValue("");
  await expect(nativeSelect(subSpecialization).getByRole("option", { name: "GASTRO", exact: true, includeHidden: true })).toHaveCount(0);
  await expect(nativeSelect(subSpecialization).getByRole("option", { name: "GENERAL", exact: true, includeHidden: true })).toHaveCount(1);
  await selectDropdown(specialization, "ENT");
  await expect(subSpecialization).toHaveCount(0);
  await selectDropdown(specialization, "INTERNAL MEDICINE");
  await expect(nativeSelect(subSpecialization)).toHaveValue("");
  await selectDropdown(subSpecialization, "NEURO");
  for (const [name, value] of Object.entries({ firstName: "Maria", lastName: "Reyes",
    email: "doctor@test.invalid", contactNumber: "09171234567", licenseNumber: "TEST-MD", roomNumber: "OPD-10" })) {
    await page.locator(`input[name="${name}"]`).fill(value);
  }
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect.poll(() => submissions.length).toBe(1);
  expect(submissions[0]).toMatchObject({ specialization: "INTERNAL MEDICINE", subSpecialization: "NEURO" });
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("admin maintains child choices independently and clears a removed unsaved selection", async ({ page }) => {
  const specialization = page.getByRole("combobox", { name: "Specialization", exact: true });
  const subSpecialization = page.getByRole("combobox", { name: "Sub-specialization", exact: true });
  await selectDropdown(specialization, "INTERNAL MEDICINE");
  await expect(page.getByRole("button", { name: "Manage specializations", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Manage sub-specializations", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Manage specializations", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Manage specializations" });
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page.getByRole("dialog", { name: "New personnel account", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Sub-specializations", exact: true }).click();
  const parent = dialog.getByRole("combobox", { name: "Specialization", exact: true });
  await expect(nativeSelect(parent)).toHaveValue("INTERNAL MEDICINE");
  await dialog.getByLabel("New sub-specialization", { exact: true }).fill("Rheuma");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Remove RHEUMA", exact: true })).toBeVisible();
  await dialog.getByLabel("New sub-specialization", { exact: true }).fill("gastro");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("This sub-specialization already exists.");
  await selectDropdown(parent, "SURGEON");
  await expect(dialog.getByRole("button", { name: "Remove GENERAL", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Remove RHEUMA", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "New personnel account", exact: true })).toBeVisible();
  await selectDropdown(subSpecialization, "RHEUMA");
  await page.getByRole("button", { name: "Manage specializations", exact: true }).click();
  await dialog.getByRole("button", { name: "Sub-specializations", exact: true }).click();
  await expect(nativeSelect(parent)).toHaveValue("INTERNAL MEDICINE");
  await dialog.getByRole("button", { name: "Remove RHEUMA", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Remove RHEUMA", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(nativeSelect(subSpecialization)).toHaveValue("");
  await expect(nativeSelect(subSpecialization).getByRole("option", { name: /RHEUMA/, includeHidden: true })).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Add personnel", exact: true }).click();
  await selectDropdown(specialization, "INTERNAL MEDICINE");
  await expect(nativeSelect(subSpecialization).getByRole("option", { name: /RHEUMA/, includeHidden: true })).toHaveCount(0);
  await expect(nativeSelect(subSpecialization).getByRole("option", { name: "GASTRO", exact: true, includeHidden: true })).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const select of [specialization, subSpecialization]) {
    const bounds = await select.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  }
  await page.getByRole("button", { name: "Manage specializations", exact: true }).click();
  await dialog.getByRole("button", { name: "Sub-specializations", exact: true }).click();
  const bounds = await dialog.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
});

test("one manager adds and removes the first child for an empty specialty", async ({ page }) => {
  const specialization = page.getByRole("combobox", { name: "Specialization", exact: true });
  const subSpecialization = page.getByRole("combobox", { name: "Sub-specialization", exact: true });
  await selectDropdown(specialization, "ENT");
  await expect(subSpecialization).toHaveCount(0);
  await page.getByRole("button", { name: "Manage specializations", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Manage specializations" });
  await dialog.getByRole("button", { name: "Sub-specializations", exact: true }).click();
  await expect(nativeSelect(dialog.getByRole("combobox", { name: "Specialization", exact: true }))).toHaveValue("ENT");
  await expect(dialog.getByText("No sub-specializations for this specialty yet.", { exact: true })).toBeVisible();
  await dialog.getByLabel("New sub-specialization", { exact: true }).fill("Otology");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Remove OTOLOGY", exact: true })).toHaveText("X");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await selectDropdown(subSpecialization, "OTOLOGY");
  await page.getByRole("button", { name: "Manage specializations", exact: true }).click();
  await dialog.getByRole("button", { name: "Sub-specializations", exact: true }).click();
  await expect(nativeSelect(dialog.getByRole("combobox", { name: "Specialization", exact: true }))).toHaveValue("ENT");
  await dialog.getByRole("button", { name: "Remove OTOLOGY", exact: true }).click();
  await expect(dialog.getByText("No sub-specializations for this specialty yet.", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(subSpecialization).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Manage specializations", exact: true })).toBeEnabled();
});

test("adding and removing specializations updates the personnel form and survives reload", async ({ page }) => {
  await page.getByRole("button", { name: "Manage specializations", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "Manage specializations" });
  await dialog.getByLabel("New specialization").fill("Cardiology");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Remove CARDIOLOGY", exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  const select = page.getByRole("combobox", { name: "Specialization", exact: true });
  await selectDropdown(select, "CARDIOLOGY");
  await page.getByRole("button", { name: "Manage specializations", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Manage specializations" });
  await dialog.getByRole("button", { name: "Remove CARDIOLOGY", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Remove CARDIOLOGY", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(nativeSelect(select)).toHaveValue("");
  await expect(nativeSelect(select).getByRole("option", { name: /CARDIOLOGY/, includeHidden: true })).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Add personnel", exact: true }).click();
  await expect(nativeSelect(page.getByRole("combobox", { name: "Specialization", exact: true })).getByRole("option", { name: /CARDIOLOGY/, includeHidden: true })).toHaveCount(0);
});

test("duplicates leave the list intact and the manager usable on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Manage specializations", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Manage specializations" });
  await dialog.getByLabel("New specialization").fill("ent");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("This specialization already exists.");
  await expect(dialog.getByRole("button", { name: /^Remove / })).toHaveCount(3);
  await expect(dialog).toBeInViewport();
  const bounds = await dialog.boundingBox();
  expect(bounds.width).toBeLessThanOrEqual(390);
});

test("personnel names, contact length, and room labels block invalid submissions", async ({ page }) => {
  const submissions = [];
  await page.route("**/api/admin/users", (route) => {
    submissions.push(route.request().postDataJSON());
    return route.fulfill({ json: { user: { email: "personnel@test.invalid" } },
      headers: { "access-control-allow-origin": "*" } });
  });
  const input = (name) => page.locator(`input[name="${name}"]`);
  await input("firstName").fill("María-José");
  await input("lastName").fill("O’Connor");
  await input("email").fill("personnel@test.invalid");
  await input("contactNumber").fill("09171234567");
  await input("licenseNumber").fill("TEST-MD");
  await selectDropdown(page.getByRole("combobox", { name: "Specialization", exact: true }), "ENT");
  const submit = page.getByRole("button", { name: "Create account", exact: true });
  const form = page.locator("#new-personnel-form");
  await expect(submit).toHaveAttribute("form", "new-personnel-form");
  for (const [name, invalid, valid, error] of [
    ["firstName", "Maria2", "María-José", "First name must use letters"],
    ["middleName", "Name_", "Ma.", "Middle name must use letters"],
    ["lastName", "Doctor3", "O’Connor", "Last name must use letters"],
    ["suffix", "Jr2", "III", "Suffix must use letters"],
    ["contactNumber", "0917123456", "09171234567", "Enter exactly 11 digits"],
    ["contactNumber", "091712345678", "09171234567", "Enter exactly 11 digits"],
    ["contactNumber", "0917abc4567", "09171234567", "Enter exactly 11 digits"],
    ["roomNumber", "Room!", "OPD-10", "Enter a room label containing a number"],
  ]) {
    await input(name).fill(invalid);
    await submit.click();
    await expect(form.getByRole("alert")).toContainText(error);
    await expect(input(name)).toHaveAttribute("aria-invalid", "true");
    expect(await form.evaluate((element) => element.checkValidity())).toBe(false);
    expect(submissions).toHaveLength(0);
    await input(name).fill(valid);
    await expect(input(name)).not.toHaveAttribute("aria-invalid", "true");
  }
  expect(await form.evaluate((element) => element.checkValidity())).toBe(true);
  await submit.click();
  await expect.poll(() => submissions.length).toBe(1);
  expect(submissions[0]).toMatchObject({ firstName: "María-José", middleName: "Ma.", lastName: "O’Connor",
    suffix: "III", contactNumber: "09171234567", roomNumber: "OPD-10" });
});
