import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { installSyntheticVault, loadDashboardFixture, loadVaultFixture, syntheticOfflineFixture } from "./support/offline-fixture.js";

async function loadBuiltAppStyles(page) {
  const html = await readFile(new URL("../../client/dist/index.html", import.meta.url), "utf8");
  const stylesheet = html.match(/<link rel="stylesheet"[^>]+href="([^"]+)"/)?.[1];
  expect(stylesheet).toBeTruthy();
  const css = await readFile(new URL(`../../client/dist${stylesheet}`, import.meta.url), "utf8");
  await page.addStyleTag({ content: css.replace(/^@import\s+"[^"]+";/, "") });
}

async function openPreparedDashboard(page, context, fixture, pathname) {
  await page.route("**/__offline_dashboard_fixture__", (route) => route.fulfill({
    contentType: "text/html", body: "<!doctype html><html><body></body></html>",
  }));
  await page.goto("/__offline_dashboard_fixture__");
  await loadVaultFixture(page);
  await loadDashboardFixture(page);
  const partition = await installSyntheticVault(page, fixture);
  await page.evaluate(async ({ partition: key, phrase, role, pathname: path }) => {
    const session = await globalThis.OfflineFixture.vault.unlockOfflineVault(key, phrase);
    const snapshot = await session.snapshot();
    const root = globalThis.document.createElement("div");
    root.id = "synthetic-open-dashboard";
    globalThis.document.body.appendChild(root);
    const mount = ["/staff/walk-ins", "/doctor/appointments"].includes(path)
      ? globalThis.OfflineDashboardFixture.mountRolePage
      : globalThis.OfflineDashboardFixture.mount;
    mount(root, { role, pathname: path,
      session, snapshot, state: { status: "ready", detail: "" }, syncStatus: null });
  }, { partition, phrase: fixture.phrase, role: fixture.prepared.dataset.manifest.identity.role, pathname });
  await context.setOffline(true);
  const dashboard = page.locator("#synthetic-open-dashboard");
  return { dashboard, partition };
}

async function openOutageRolePage(page, pathname, fixture = null) {
  await page.route("**/__offline_dashboard_fixture__", (route) => route.fulfill({
    contentType: "text/html", body: "<!doctype html><html><body></body></html>",
  }));
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = path.endsWith("/staff/doctors") ? { doctors: [] }
      : path.endsWith("/doctor/profile") ? { profile: { assignedDoctor: null } }
        : path.includes("/patients") ? { patients: [] } : {};
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.goto("/__offline_dashboard_fixture__");
  if (fixture) await loadVaultFixture(page);
  await loadDashboardFixture(page);
  const partition = fixture ? await installSyntheticVault(page, fixture) : null;
  await page.evaluate(async ({ key, phrase, path }) => {
    const session = key ? await globalThis.OfflineFixture.vault.unlockOfflineVault(key, phrase) : null;
    const snapshot = session ? await session.snapshot() : null;
    const root = globalThis.document.createElement("div");
    root.id = "outage-role-page";
    globalThis.document.body.appendChild(root);
    globalThis.OfflineDashboardFixture.mountOutagePage(root, { pathname: path, session, snapshot });
  }, { key: partition, phrase: fixture?.phrase, path: pathname });
  return page.locator("#outage-role-page");
}

test("the open staff dashboard saves the prepared action on its normal walk-ins page", async ({ page, context }) => {
  const fixture = syntheticOfflineFixture("OPD_STAFF");
  const { dashboard, partition } = await openPreparedDashboard(page, context, fixture, "/staff/walk-ins");
  await expect(dashboard.locator("h1").filter({ hasText: "Walk-in registration" })).toBeVisible();
  await expect(dashboard.getByRole("heading", { name: "Patient registration drafts", exact: true })).toBeVisible();
  await dashboard.getByLabel("First name *").fill("Open");
  await dashboard.getByLabel("Last name *").fill("Dashboard");
  await dashboard.getByLabel("Contact number *").fill("+639171234567");
  await dashboard.getByLabel("Street address *").fill("1 Main Street");
  await dashboard.getByLabel("Date of birth *").fill("1990-04-05");
  await dashboard.getByRole("button", { name: "Save registration draft" }).click();
  await expect(dashboard.getByText("Open Dashboard")).toBeVisible();
  const pending = await page.evaluate(async (key) => {
    const rows = await globalThis.OfflineFixture.database.vaultRows("records", key);
    return rows.filter((row) => row.type === "capture").length;
  }, partition);
  expect(pending).toBe(1);
});

test("a prepared secretary sees a compact outage toast with a link to the designated module", async ({ page, context }) => {
  const fixture = syntheticOfflineFixture("DOCTOR_SECRETARY", { withOfficialEntry: true, withRate: true });
  const { dashboard } = await openPreparedDashboard(page, context, fixture, "/secretary/priorities");
  await loadBuiltAppStyles(page);
  const toast = dashboard.locator("#offline-status");
  await expect(toast).toHaveClass(/status-warning/);
  await expect(toast).toHaveCSS("position", "fixed");
  await expect(toast.getByText("Clinic connection unavailable")).toBeVisible();
  await expect(toast.locator('a[href="/secretary/queue"]')).toHaveCount(1);
  await expect(dashboard.getByRole("heading", { name: "Secretary local queue" })).toHaveCount(0);
  await expect(toast).toBeHidden({ timeout: 7000 });
});

test("an unprepared secretary walk-in page remains visible and retains its search during an outage", async ({ page }) => {
  const dashboard = await openOutageRolePage(page, "/secretary/walk-ins");
  const search = dashboard.locator('input[placeholder="Patient name or contact number"]');
  await expect(dashboard.getByRole("heading", { name: "Existing patient walk-in" })).toBeVisible();
  await search.fill("Maria Santos");

  await dashboard.getByRole("button", { name: "Simulate clinic outage" }).click();
  await expect(dashboard.locator("h1").filter({ hasText: "Existing patient walk-in" })).toBeVisible();
  await expect(search).toBeVisible();
  await expect(search).toHaveValue("Maria Santos");
  expect(await search.evaluate((element) => Boolean(element.closest("[inert]")))).toBe(true);
  await expect(dashboard.getByRole("heading", { name: "Secretary local queue" })).toHaveCount(0);

  await dashboard.getByRole("button", { name: "Restore clinic connection" }).click();
  await expect(search).toHaveValue("Maria Santos");
  expect(await search.evaluate((element) => Boolean(element.closest("[inert]")))).toBe(false);
});

test("a prepared staff walk-in page retains an unfinished form while offline actions open", async ({ page }) => {
  const dashboard = await openOutageRolePage(page, "/staff/walk-ins", syntheticOfflineFixture("OPD_STAFF"));
  await dashboard.getByRole("button", { name: "New patient" }).click();
  const firstName = dashboard.locator('input[name="firstName"]:not([id^="offline-"])');
  await firstName.fill("Unfinished");

  await dashboard.getByRole("button", { name: "Simulate clinic outage" }).click();
  await expect(dashboard.getByRole("heading", { name: "Patient registration drafts" })).toBeVisible();
  await expect(firstName).toBeVisible();
  await expect(firstName).toHaveValue("Unfinished");
  expect(await firstName.evaluate((element) => Boolean(element.closest("[inert]")))).toBe(true);

  await dashboard.getByRole("button", { name: "Restore clinic connection" }).click();
  await expect(firstName).toHaveValue("Unfinished");
  expect(await firstName.evaluate((element) => Boolean(element.closest("[inert]")))).toBe(false);
});

test("oversized secretary patient directories can use a bounded online selection", async ({ page }) => {
  const patientId = "11111111-1111-4111-8111-111111111111";
  const requestMethods = [];
  await page.route("**/__offline_dashboard_fixture__", (route) => route.fulfill({
    contentType: "text/html", body: "<!doctype html><html><body></body></html>",
  }));
  await page.route("**/api/offline/patients/search", (route) => {
    requestMethods.push(route.request().method());
    const headers = { "access-control-allow-origin": "*", "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "content-type", "content-type": "application/json" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    return route.fulfill({ status: 200, headers, body: JSON.stringify({ patients: [{ id: patientId,
      name: "Maria Santos", dateOfBirth: "1990-04-05T00:00:00.000Z", contactNumberSuffix: "1234",
      seenByYourDoctor: false }] }) });
  });
  await page.goto("/__offline_dashboard_fixture__");
  await loadDashboardFixture(page);
  await page.evaluate(() => {
    const root = globalThis.document.createElement("div");
    root.id = "secretary-preparation";
    globalThis.document.body.appendChild(root);
    globalThis.OfflineDashboardFixture.mountSecretaryPreparation(root);
  });
  const preparation = page.locator("#secretary-preparation");
  const prepareButton = preparation.getByRole("button", { name: "Prepare selected patients for offline work" });
  await expect(prepareButton).toBeDisabled();
  expect(await page.evaluate(() => globalThis.secretaryPreparationCalls)).toEqual([]);
  await preparation.getByRole("searchbox", { name: "Find an existing patient" }).fill("Maria");
  await preparation.getByRole("button", { name: "Search patients" }).click();
  await expect(preparation.getByRole("list", { name: "Matching active patients" }).getByText(/Maria Santos/)).toBeVisible();
  await preparation.getByRole("button", { name: "Add patient" }).click();
  await expect(preparation.getByText("1 of 100 patients selected")).toBeVisible();
  await expect(prepareButton).toBeEnabled();
  await prepareButton.click();
  expect(await page.evaluate(() => globalThis.secretaryPreparationCalls)).toEqual([[patientId]]);
  expect(requestMethods).toContain("POST");
  expect(requestMethods).not.toContain("GET");
});

test("the open doctor dashboard saves a diagnosis draft for a prepared visit", async ({ page, context }) => {
  const fixture = syntheticOfflineFixture("DOCTOR");
  const { dashboard, partition } = await openPreparedDashboard(page, context, fixture, "/doctor/appointments");
  await expect(dashboard.locator("h1").filter({ hasText: "Appointment monitoring" })).toBeVisible();
  await expect(dashboard.getByRole("heading", { name: "Doctor diagnosis drafts" })).toBeVisible();
  await dashboard.getByLabel("Prepared appointment").selectOption(fixture.prepared.dataset.sections.visits[0].id);
  await dashboard.getByRole("textbox", { name: "Diagnosis draft" }).fill("Offline dashboard impression");
  await dashboard.getByRole("checkbox", { name: /I saw this patient/ }).check();
  await dashboard.getByRole("button", { name: "Save diagnosis draft" }).click();
  await expect(dashboard.getByRole("list", { name: "Saved diagnosis drafts" }).getByText("Offline dashboard impression")).toBeVisible();
  const pending = await page.evaluate(async ({ key, phrase }) => (await globalThis.OfflineFixture.vault.unlockOfflineVault(key,
    phrase)).pending(), { key: partition, phrase: fixture.phrase });
  expect(pending).toHaveLength(1);
  expect(pending[0].kind).toBe("diagnosis.draft");
});

test("one failed clinic probe keeps online pages visible and a recovered API restores them", async ({ page }) => {
  let healthy = true;
  await page.route("**/__offline_dashboard_fixture__", (route) => route.fulfill({
    contentType: "text/html", body: "<!doctype html><html><body></body></html>",
  }));
  await page.route("**/api/health", (route) => route.fulfill({ status: healthy ? 200 : 503,
    contentType: "application/json", body: JSON.stringify(healthy
      ? { status: "ok", service: "e-OPD API" } : { status: "unavailable" }) }));
  await page.goto("/__offline_dashboard_fixture__");
  await loadDashboardFixture(page);
  await page.evaluate(() => {
    const root = globalThis.document.createElement("div");
    globalThis.document.body.appendChild(root);
    globalThis.OfflineDashboardFixture.mountReachability(root);
  });
  const probe = page.getByTestId("reachability");
  await expect(probe).toHaveAttribute("data-reachable", "true");
  healthy = false;
  await probe.getByRole("button", { name: "Check clinic connection now" }).click();
  await expect(probe).toHaveAttribute("data-failures", "1");
  await expect(probe).toHaveAttribute("data-offline", "false");
  await probe.getByRole("button", { name: "Check clinic connection now" }).click();
  await expect(probe).toHaveAttribute("data-offline", "true");
  healthy = true;
  await probe.getByRole("button", { name: "Check clinic connection now" }).click();
  await expect(probe).toHaveAttribute("data-reachable", "true");
  await expect(probe).toHaveAttribute("data-offline", "false");
  healthy = false;
  await page.evaluate(() => globalThis.window.dispatchEvent(new Event("offline")));
  await expect(probe).toHaveAttribute("data-offline", "true");
  healthy = true;
  await probe.getByRole("button", { name: "Check clinic connection now" }).click();
  await expect(probe).toHaveAttribute("data-reachable", "true");
  await expect(probe).toHaveAttribute("data-offline", "false");
});

test("online clinic writes are blocked during an outage while offline sync remains allowed", async ({ page }) => {
  await page.route("**/__offline_dashboard_fixture__", (route) => route.fulfill({
    contentType: "text/html", body: "<!doctype html><html><body></body></html>",
  }));
  await page.goto("/__offline_dashboard_fixture__");
  await loadDashboardFixture(page);
  const result = await page.evaluate(() => globalThis.OfflineDashboardFixture.probeClinicWriteGuard());
  expect(result).toEqual({ blocked: "CLINIC_OFFLINE", attempted: ["/offline/captures", "/staff/walk-ins"] });
});

test("an open online dialog cannot be used offline and keeps its draft for reconnection", async ({ page }) => {
  await page.route("**/__offline_dashboard_fixture__", (route) => route.fulfill({
    contentType: "text/html", body: "<!doctype html><html><body></body></html>",
  }));
  await page.goto("/__offline_dashboard_fixture__");
  await loadDashboardFixture(page);
  await page.evaluate(() => {
    const root = globalThis.document.createElement("div");
    root.id = "outage-dialog";
    globalThis.document.body.appendChild(root);
    globalThis.OfflineDashboardFixture.mountDialogOutage(root);
  });
  const note = page.getByRole("textbox", { name: "Unfinished online note" });
  await note.fill("Keep this draft");
  await page.evaluate(() => globalThis.document.querySelector("#outage-dialog button").click());
  await expect(page.getByRole("dialog", { name: "Online edit" })).toHaveCount(0);
  await expect(page.locator('input[aria-label="Unfinished online note"]')).toHaveValue("Keep this draft");
  await page.getByRole("button", { name: "Restore clinic connection" }).click();
  await expect(page.getByRole("dialog", { name: "Online edit" })).toBeVisible();
  await expect(note).toHaveValue("Keep this draft");
});
