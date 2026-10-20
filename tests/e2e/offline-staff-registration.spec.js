import { test, expect } from "@playwright/test";
import { installSyntheticVault, loadVaultFixture, syntheticOfflineFixture } from "./support/offline-fixture.js";

test.beforeEach(async ({ page }) => {
  await page.route((url) => url.origin !== "http://127.0.0.1:4178", (route) => route.abort());
  await page.goto("/offline");
  await loadVaultFixture(page);
});

async function installAndUnlock(page, fixture) {
  const partition = await installSyntheticVault(page, fixture);
  await page.reload();
  await page.getByLabel("Offline passphrase").fill(fixture.phrase);
  await page.getByRole("button", { name: "Unlock workspace" }).click();
  await expect(page.getByRole("heading", { name: "Patient registration drafts" })).toBeVisible();
  return partition;
}

async function completePatientForm(page, firstName = "Avery") {
  await page.getByLabel("First name *").fill(firstName);
  await page.getByLabel("Last name *").fill("Example");
  await page.getByLabel("Contact number *").fill("+639171234567");
  await page.getByLabel("Street address *").fill("1 Main Street");
  await page.getByLabel("Date of birth *").fill("1990-04-05");
}

test("saves a patient-only draft and lists it again after restart and unlock", async ({ page }) => {
  const fixture = syntheticOfflineFixture();
  await installAndUnlock(page, fixture);
  await completePatientForm(page);
  await page.getByLabel("Date of birth *").fill(fixture.prepared.dataset.manifest.identity.clinicDate);
  await page.getByRole("button", { name: "Save registration draft" }).click();
  await expect(page.getByText("Date of birth must be before the prepared clinic date.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Saved patient registration drafts" }).getByRole("listitem")).toHaveCount(0);
  await page.getByLabel("Date of birth *").fill("1990-04-05");
  await page.getByRole("button", { name: "Save registration draft" }).click();

  await expect(page.getByRole("status")).toContainText("Pending registration saved on this device");
  const savedDrafts = page.getByRole("list", { name: "Saved patient registration drafts" });
  await expect(savedDrafts.getByText("Avery Example")).toBeVisible();
  await expect(savedDrafts.getByText("Pending registration")).toBeVisible();
  await expect(page.getByText(/hospital number, visit or queue place has been issued/i)).toBeVisible();
  await expect(page.getByText(/invitation|account link|pairing code/i)).toHaveCount(0);

  await page.reload();
  await page.getByLabel("Offline passphrase").fill(fixture.phrase);
  await page.getByRole("button", { name: "Unlock workspace" }).click();
  const restoredDrafts = page.getByRole("list", { name: "Saved patient registration drafts" });
  await expect(restoredDrafts.getByText("Avery Example")).toBeVisible();
  await expect(restoredDrafts.getByText(/Pending registration|Received by server · registration pending/)).toBeVisible();
});

test("failed local storage keeps the entered details and never reports a saved draft", async ({ page }) => {
  const fixture = syntheticOfflineFixture();
  await installAndUnlock(page, fixture);
  await page.evaluate(() => {
    const add = globalThis.IDBObjectStore.prototype.add;
    globalThis.IDBObjectStore.prototype.add = function failCapture(value, ...args) {
      if (value?.type === "capture") throw new globalThis.DOMException("Synthetic storage full", "QuotaExceededError");
      return add.call(this, value, ...args);
    };
  });
  await completePatientForm(page, "Morgan");
  await page.getByRole("button", { name: "Save registration draft" }).click();

  await expect(page.getByRole("alert")).toContainText("Could not save this registration draft");
  await expect(page.getByLabel("First name *")).toHaveValue("Morgan");
  await expect(page.getByRole("status")).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Saved patient registration drafts" }).getByRole("listitem")).toHaveCount(0);
});
