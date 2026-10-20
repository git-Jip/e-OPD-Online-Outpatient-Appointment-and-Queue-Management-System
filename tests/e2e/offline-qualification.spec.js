import { test, expect } from "@playwright/test";
import { installSyntheticVault, loadVaultFixture, syntheticOfflineFixture } from "./support/offline-fixture.js";

test("an already-open app stays mounted through an outage, while a cold offline reload stays locked", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  const landing = page.getByRole("heading", { name: /Balayan Bayview Hospital and Medical Center Online OPD/ });
  await expect(landing).toBeVisible();

  await context.setOffline(true);
  await expect(landing).toBeVisible();
  await expect(page.getByRole("heading", { name: "You're offline" })).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
});

for (const role of ["OPD_STAFF", "DOCTOR_SECRETARY", "DOCTOR"]) test(`${role} open-dashboard session never offers a passphrase unlock after restart`, async ({ page, context }) => {
  await page.goto("/offline");
  await loadVaultFixture(page);
  const fixture = syntheticOfflineFixture(role);
  fixture.accessStyle = "open-session";
  await installSyntheticVault(page, fixture);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(/open-dashboard session cannot be reopened during an outage/i)).toBeVisible();
  await expect(page.getByLabel("Offline passphrase")).toHaveCount(0);
});

test("the generated worker serves a cold offline navigation but never substitutes the app for an API response", async ({ page, context }) => {
  await page.route((url) => url.origin !== "http://127.0.0.1:4178", (route) => route.abort());
  await page.goto("/offline");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  const worker = await page.evaluate(() => navigator.serviceWorker.controller.scriptURL);
  expect(worker).toMatch(/\/sw\.js$/);
  await loadVaultFixture(page);
  const fixture = syntheticOfflineFixture("DOCTOR");
  const partition = await installSyntheticVault(page, fixture);
  const saved = await page.evaluate(async ({ key, phrase, identity, grantId }) => {
    const session = await globalThis.OfflineFixture.vault.unlockOfflineVault(key, phrase);
    const action = { actionId: crypto.randomUUID(), deviceId: identity.deviceId, grantId,
      kind: "diagnosis.draft", formatVersion: 1, capturedAt: new Date().toISOString(),
      payload: { diagnosis: "Synthetic pending diagnosis after restart" } };
    await session.saveCapture(action);
    session.lock();
    return { actionId: action.actionId, before: await globalThis.OfflineFixture.database.vaultRows("records", key) };
  }, { key: partition, phrase: fixture.phrase, identity: fixture.identity, grantId: fixture.prepared.grantId });
  expect(JSON.stringify(saved.before)).not.toContain("Synthetic pending diagnosis after restart");

  await context.setOffline(true);
  await page.goto(`/offline?qualification=${encodeURIComponent(saved.actionId)}`);
  await expect(page.getByRole("heading", { name: "Unlock offline workspace" })).toBeVisible();
  const api = await page.evaluate(async () => {
    try {
      const response = await fetch("/api/health", { cache: "no-store" });
      return { status: response.status, type: response.headers.get("content-type"), body: await response.text() };
    } catch { return null; }
  });
  expect(api === null || (!api.type?.includes("text/html") && !api.body.includes("<div id=\"root\""))).toBe(true);
  await loadVaultFixture(page);
  await page.getByLabel("Offline passphrase", { exact: true }).fill(fixture.phrase);
  await page.getByRole("button", { name: "Unlock workspace" }).click();
  await expect(page.getByRole("heading", { name: "Prepared clinic workspace" })).toBeVisible();
  const retained = await page.evaluate(async ({ key, phrase }) => {
    const session = await globalThis.OfflineFixture.vault.unlockOfflineVault(key, phrase);
    return { pending: await session.pending(), rows: await globalThis.OfflineFixture.database.vaultRows("records", key) };
  }, { key: partition, phrase: fixture.phrase });
  expect(retained.pending.map((action) => action.actionId)).toContain(saved.actionId);
  expect(retained.rows).toEqual(saved.before);
});

test("independent synthetic staff, secretary and doctor devices keep their saved work separate through offline reloads", async ({ browser }) => {
  const devices = [];
  try {
    for (const role of ["OPD_STAFF", "DOCTOR_SECRETARY", "DOCTOR"]) {
      const context = await browser.newContext({ serviceWorkers: "allow" });
      devices.push({ role, context });
      await context.route((url) => url.origin !== "http://127.0.0.1:4178", (route) => route.abort());
      const page = await context.newPage();
      await page.goto("http://127.0.0.1:4178/offline");
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.reload();
      await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
      await loadVaultFixture(page);
      const fixture = syntheticOfflineFixture(role, { withOfficialEntry: role === "DOCTOR_SECRETARY" });
      const partition = await installSyntheticVault(page, fixture);
      await context.setOffline(true);
      await page.reload();
      await page.getByLabel("Offline passphrase", { exact: true }).fill(fixture.phrase);
      await page.getByRole("button", { name: "Unlock workspace" }).click();
      devices.at(-1).page = page;
      devices.at(-1).fixture = fixture;
      devices.at(-1).partition = partition;
    }
    const [staff, secretary, doctor] = devices;
    await staff.page.getByLabel("First name *").fill("Independent Staff");
    await staff.page.getByLabel("Last name *").fill("Example");
    await staff.page.getByLabel("Contact number *").fill("+639171234567");
    await staff.page.getByLabel("Street address *").fill("1 Main Street");
    await staff.page.getByLabel("Date of birth *").fill("1990-04-05");
    await staff.page.getByRole("button", { name: "Save registration draft" }).click();
    await expect(staff.page.getByText("Independent Staff Example")).toBeVisible();
    await secretary.page.getByRole("list", { name: "Secretary local queue" }).getByRole("button", { name: "Call" }).click();
    await expect(secretary.page.getByText(/Local called/)).toBeVisible();
    await expect(secretary.page.getByText("Independent Staff Example")).toHaveCount(0);
    await doctor.page.getByLabel("Prepared appointment").selectOption(doctor.fixture.prepared.dataset.sections.visits[0].id);
    await doctor.page.getByRole("textbox", { name: "Diagnosis draft" }).fill("Independent doctor note");
    await doctor.page.getByRole("checkbox", { name: /I saw this patient/ }).check();
    await doctor.page.getByRole("button", { name: "Save diagnosis draft" }).click();
    await expect(doctor.page.getByRole("list", { name: "Saved diagnosis drafts" }).getByRole("listitem")).toHaveCount(1);

    for (const device of devices) {
      await device.page.reload();
      await device.page.getByLabel("Offline passphrase", { exact: true }).fill(device.fixture.phrase);
      await device.page.getByRole("button", { name: "Unlock workspace" }).click();
      await loadVaultFixture(device.page);
      const saved = await device.page.evaluate(async ({ key, phrase }) => {
        const session = await globalThis.OfflineFixture.vault.unlockOfflineVault(key, phrase);
        return { kinds: (await session.pending()).map((action) => action.kind),
          ciphertext: JSON.stringify(await globalThis.OfflineFixture.database.vaultRows("records", key)) };
      }, { key: device.partition, phrase: device.fixture.phrase });
      const expected = { OPD_STAFF: "patient.registration", DOCTOR_SECRETARY: "queue.history",
        DOCTOR: "diagnosis.draft" }[device.role];
      expect(saved.kinds).toEqual([expected]);
      expect(saved.ciphertext).not.toContain("Independent Staff");
      expect(saved.ciphertext).not.toContain("Independent doctor note");
    }
  } finally {
    await Promise.all(devices.map(({ context }) => context.close()));
  }
});
