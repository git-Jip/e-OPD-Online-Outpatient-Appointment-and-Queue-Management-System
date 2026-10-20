import { test, expect } from "@playwright/test";
import { installSyntheticVault, loadVaultFixture, syntheticOfflineFixture } from "./support/offline-fixture.js";

test.beforeEach(async ({ page }) => {
  await page.route((url) => url.origin !== "http://127.0.0.1:4178", (route) => route.abort());
  await page.goto("/offline");
  await loadVaultFixture(page);
});

async function unlockSecretary(page, fixture) {
  await installSyntheticVault(page, fixture);
  await page.reload();
  await page.getByLabel("Offline passphrase").fill(fixture.phrase);
  await page.getByRole("button", { name: "Unlock workspace" }).click();
  await expect(page.getByRole("heading", { name: "Secretary local queue" })).toBeVisible();
}

test("secretary registers only a prepared patient, serves and finishes a local turn, then reopens it", async ({ page }) => {
  const fixture = syntheticOfflineFixture("DOCTOR_SECRETARY", { withOfficialEntry: true });
  await unlockSecretary(page, fixture);
  await expect(page.getByText(/Remote arrivals, cancellations and live changes are unavailable/)).toBeVisible();
  const board = page.getByRole("list", { name: "Secretary local queue" });
  await expect(board.getByText("Official #7")).toBeVisible();
  await page.getByLabel("Patient", { exact: true }).selectOption(fixture.prepared.dataset.sections.patients[1].id);
  await page.getByRole("button", { name: "Save temporary queue turn" }).click();
  await expect(board.getByRole("listitem")).toHaveCount(2);
  await expect(board.getByText("Temporary 1")).toBeVisible();
  const temporary = board.getByRole("listitem").filter({ hasText: "Temporary 1" });
  await expect(temporary.getByText(/Local waiting/)).toBeVisible();
  await temporary.getByRole("button", { name: "Call" }).click();
  await expect(temporary.getByText(/Local called/)).toBeVisible();
  await temporary.getByRole("button", { name: "Serve" }).click();
  await expect(temporary.getByText(/Local serving/)).toBeVisible();
  await temporary.getByRole("button", { name: "Complete local turn" }).click();
  await expect(temporary.getByText(/Local finished/)).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Official completion waits for the doctor's diagnosis and sync");
  await expect(page.getByText(/1 locally finished visit/)).toBeVisible();

  await page.reload();
  await page.getByLabel("Offline passphrase").fill(fixture.phrase);
  await page.getByRole("button", { name: "Unlock workspace" }).click();
  await expect(page.getByRole("list", { name: "Secretary local queue" }).getByText(/Local finished/)).toBeVisible();
  await expect(page.getByRole("list", { name: "Secretary local queue" }).getByText("Official #7")).toBeVisible();
  await expect(page.getByText(/4 queue changes pending sync/)).toBeVisible();
  await page.getByLabel("Patient", { exact: true }).selectOption(fixture.prepared.dataset.sections.patients[1].id);
  await expect(page.getByRole("button", { name: "Save temporary queue turn" })).toBeEnabled();
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.document.documentElement.clientWidth)).toBe(true);
});

test("failed encrypted save leaves the patient available and does not show a temporary turn", async ({ page }) => {
  const fixture = syntheticOfflineFixture("DOCTOR_SECRETARY");
  await unlockSecretary(page, fixture);
  await page.evaluate(() => {
    const add = globalThis.IDBObjectStore.prototype.add;
    globalThis.IDBObjectStore.prototype.add = function failCapture(value, ...args) {
      if (value?.type === "capture") throw new globalThis.DOMException("Synthetic storage full", "QuotaExceededError");
      return add.call(this, value, ...args);
    };
  });
  await page.getByLabel("Patient", { exact: true }).selectOption(fixture.prepared.dataset.sections.patients[0].id);
  await page.getByRole("button", { name: "Save temporary queue turn" }).click();
  await expect(page.getByRole("alert")).toContainText("The local queue change was not confirmed");
  await expect(page.getByRole("list", { name: "Secretary local queue" }).getByRole("listitem")).toHaveCount(0);
  await expect(page.getByLabel("Patient", { exact: true })).toHaveValue(fixture.prepared.dataset.sections.patients[0].id);
});
