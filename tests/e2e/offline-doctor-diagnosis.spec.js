import { test, expect } from "@playwright/test";
import { installSyntheticVault, loadVaultFixture, syntheticOfflineFixture } from "./support/offline-fixture.js";

test.beforeEach(async ({ page }) => {
  await page.route((url) => url.origin !== "http://127.0.0.1:4178", (route) => route.abort());
  await page.goto("/offline");
  await loadVaultFixture(page);
});

async function unlock(page, fixture) {
  const partition = await installSyntheticVault(page, fixture);
  await page.reload();
  await page.getByLabel("Offline passphrase").fill(fixture.phrase);
  await page.getByRole("button", { name: "Unlock workspace" }).click();
  await expect(page.getByRole("heading", { name: "Doctor diagnosis drafts" })).toBeVisible();
  return partition;
}

test("doctor saves exact prepared diagnosis, revises immutably, and reopens it offline", async ({ page }) => {
  const fixture = syntheticOfflineFixture("DOCTOR");
  const partition = await unlock(page, fixture);
  const appointmentId = fixture.prepared.dataset.sections.visits[0].id;
  await page.getByLabel("Prepared appointment").selectOption(appointmentId);
  await page.getByRole("textbox", { name: "Diagnosis draft" }).fill("Initial clinical impression");
  await page.getByRole("checkbox", { name: /I saw this patient/ }).check();
  await page.getByRole("button", { name: "Save diagnosis draft" }).click();
  await expect(page.getByRole("list", { name: "Saved diagnosis drafts" }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByText("Pending sync on this device")).toBeVisible();
  await page.getByLabel("Prepared appointment").selectOption(appointmentId);
  await page.getByRole("textbox", { name: "Diagnosis draft" }).fill("Revised clinical impression");
  await page.getByRole("checkbox", { name: /I saw this patient/ }).check();
  await page.getByRole("button", { name: "Save diagnosis draft" }).click();
  await expect(page.getByRole("list", { name: "Saved diagnosis drafts" }).getByRole("listitem")).toHaveCount(2);
  await loadVaultFixture(page);
  const before = await page.evaluate(async ({ partition, phrase }) => {
    const session = await globalThis.OfflineFixture.vault.unlockOfflineVault(partition, phrase);
    return (await session.pending()).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  }, { partition, phrase: fixture.phrase });
  expect(before).toHaveLength(2);
  expect(before.map((action) => action.payload.appointmentId)).toEqual([appointmentId, appointmentId]);
  expect(before.map((action) => action.payload.diagnosis).sort()).toEqual(["Initial clinical impression", "Revised clinical impression"]);
  expect(before[0].actionId).not.toBe(before[1].actionId);
  await page.reload();
  await page.getByLabel("Offline passphrase").fill(fixture.phrase);
  await page.getByRole("button", { name: "Unlock workspace" }).click();
  await expect(page.getByRole("list", { name: "Saved diagnosis drafts" }).getByRole("listitem")).toHaveCount(2);
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.document.documentElement.clientWidth)).toBe(true);
});

test("storage failure retains the text and an expired grant cannot create a draft", async ({ page }) => {
  const fixture = syntheticOfflineFixture("DOCTOR");
  await unlock(page, fixture);
  await page.evaluate(() => {
    const add = globalThis.IDBObjectStore.prototype.add;
    globalThis.IDBObjectStore.prototype.add = function failCapture(value, ...args) {
      if (value?.type === "capture") throw new globalThis.DOMException("Synthetic storage full", "QuotaExceededError");
      return add.call(this, value, ...args);
    };
  });
  await page.getByLabel("Prepared appointment").selectOption(fixture.prepared.dataset.sections.visits[0].id);
  await page.getByRole("textbox", { name: "Diagnosis draft" }).fill("Do not lose this text");
  await page.getByRole("checkbox", { name: /I saw this patient/ }).check();
  await page.getByRole("button", { name: "Save diagnosis draft" }).click();
  await expect(page.getByRole("alert")).toContainText("Diagnosis draft was not saved");
  await expect(page.getByRole("textbox", { name: "Diagnosis draft" })).toHaveValue("Do not lose this text");
  await expect(page.getByRole("list", { name: "Saved diagnosis drafts" }).getByRole("listitem")).toHaveCount(0);
  const expired = syntheticOfflineFixture("DOCTOR", { expired: true });
  await page.reload();
  await loadVaultFixture(page);
  const partition = await installSyntheticVault(page, expired);
  await expect(page.evaluate(async ({ partition, phrase }) => {
    const session = await globalThis.OfflineFixture.vault.unlockOfflineVault(partition, phrase);
    const snapshot = await session.snapshot();
    return globalThis.OfflineFixture.doctorDraft.saveDoctorDiagnosisDraft(session, snapshot,
      snapshot.sections.visits[0].id, "Expired diagnosis");
  }, { partition, phrase: expired.phrase })).rejects.toThrow();
});

test("doctor helper refuses an unprepared or foreign appointment", async ({ page }) => {
  const fixture = syntheticOfflineFixture("DOCTOR");
  const partition = await installSyntheticVault(page, fixture);
  const result = await page.evaluate(async ({ partition, phrase }) => {
    const session = await globalThis.OfflineFixture.vault.unlockOfflineVault(partition, phrase);
    const snapshot = await session.snapshot();
    const helper = globalThis.OfflineFixture.doctorDraft;
    let foreign = false; let unprepared = false;
    try { await helper.saveDoctorDiagnosisDraft(session, snapshot, crypto.randomUUID(), "A valid note"); }
    catch { foreign = true; }
    const altered = structuredClone(snapshot);
    altered.sections.visits[0].canDraftDiagnosis = false;
    try { await helper.saveDoctorDiagnosisDraft(session, altered, altered.sections.visits[0].id, "A valid note"); }
    catch { unprepared = true; }
    return { foreign, unprepared, pending: await session.pending() };
  }, { partition, phrase: fixture.phrase });
  expect(result.foreign).toBe(true);
  expect(result.unprepared).toBe(true);
  expect(result.pending).toHaveLength(0);
});
