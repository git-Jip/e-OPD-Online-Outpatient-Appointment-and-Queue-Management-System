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
  await page.route("**/api/doctors/specializations", (route) => route.fulfill({ json: { specializations }, headers }));
  await page.route("**/api/admin/specializations**", (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      const name = request.postDataJSON().name.trim().toUpperCase();
      if (specializations.includes(name)) {
        return route.fulfill({ status: 409, json: { message: "This specialization already exists." }, headers });
      }
      specializations = [...specializations, name].sort();
    } else if (request.method() === "DELETE") {
      const name = decodeURIComponent(new URL(request.url()).pathname.split("/").at(-1));
      specializations = specializations.filter((item) => item !== name);
    }
    return route.fulfill({ json: { specializations }, headers });
  });
  await page.goto("/.tmp/doctor-specializations.html");
  await page.getByRole("button", { name: "Add personnel", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Specialization", exact: true }).getByRole("option", { name: "SURGEON", exact: true })).toHaveCount(1);
});

test("adding and removing specializations updates the personnel form and survives reload", async ({ page }) => {
  await page.getByRole("button", { name: "Manage specializations", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "Manage specializations" });
  await dialog.getByLabel("New specialization").fill("Cardiology");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Remove CARDIOLOGY", exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  const select = page.getByRole("combobox", { name: "Specialization", exact: true });
  await select.selectOption("CARDIOLOGY");
  await page.getByRole("button", { name: "Manage specializations", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Manage specializations" });
  await dialog.getByRole("button", { name: "Remove CARDIOLOGY", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Remove CARDIOLOGY", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(select).toHaveValue("");
  await expect(select.getByRole("option", { name: /CARDIOLOGY/ })).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Add personnel", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Specialization", exact: true }).getByRole("option", { name: /CARDIOLOGY/ })).toHaveCount(0);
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
  await page.getByRole("combobox", { name: "Specialization", exact: true }).selectOption("ENT");
  const submit = page.getByRole("button", { name: "Create account", exact: true });
  const form = page.locator("form").filter({ has: submit });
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
