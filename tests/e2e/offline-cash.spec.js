import { test, expect } from "@playwright/test";
import { installSyntheticVault, loadVaultFixture, syntheticOfflineFixture } from "./support/offline-fixture.js";

test.beforeEach(async ({ page }) => {
  await page.route((url) => url.origin !== "http://127.0.0.1:4178", (route) => route.abort());
  await page.goto("/offline");
  await loadVaultFixture(page);
});

async function unlock(page, fixture) {
  await installSyntheticVault(page, fixture);
  await page.reload();
  await page.getByLabel("Offline passphrase").fill(fixture.phrase);
  await page.getByRole("button", { name: "Unlock workspace" }).click();
  await expect(page.getByRole("heading", { name: "Offline consultation billing and onsite cash" })).toBeVisible();
}

test("new bill and physical cash survive a cold reopen as provisional evidence", async ({ page }) => {
  const fixture = syntheticOfflineFixture("DOCTOR_SECRETARY", { withOfficialEntry: true, withRate: true });
  await unlock(page, fixture);
  const turn = page.getByRole("list", { name: "Secretary local queue" }).getByRole("listitem").first();
  await turn.getByRole("button", { name: "Call" }).click();
  await turn.getByRole("button", { name: "Serve" }).click();
  await turn.getByRole("button", { name: "Complete local turn" }).click();
  await expect(page.getByRole("heading", { name: "New consultation bill" })).toBeVisible();
  await page.getByRole("button", { name: "Add service" }).click();
  await page.getByLabel("Additional service 1").fill("Procedure");
  await page.getByLabel("Amount (PHP)").fill("200.50");
  await page.getByLabel("Discount (PHP)").fill("40.25");
  await expect(page.getByText(/Due ₱860\.25/)).toBeVisible();
  await page.getByRole("button", { name: "Save provisional bill" }).click();
  await expect(page.getByRole("heading", { name: "Exact saved bill snapshot" })).toBeVisible();
  await page.getByLabel("Cash collected (PHP)").fill("800.00");
  await page.getByLabel("Paper receipt reference").fill("PAPER-1401");
  await page.getByRole("button", { name: "Confirm onsite cash captured" }).click();
  await expect(page.getByRole("alert")).toContainText("full amount due");
  await page.getByLabel("Cash collected (PHP)").fill("900.00");
  await page.getByRole("button", { name: "Confirm onsite cash captured" }).click();
  await expect(page.getByText(/Provisional cash pending: 1 capture · ₱900\.00/)).toBeVisible();
  await expect(page.getByText(/Overpayment ₱39\.75/)).toBeVisible();
  await expect(page.getByText("Paper receipt PAPER-1401", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm onsite cash captured" })).toHaveCount(0);
  await expect(page.getByText(/official receipt/i)).toHaveCount(0);

  await page.reload();
  await page.getByLabel("Offline passphrase").fill(fixture.phrase);
  await page.getByRole("button", { name: "Unlock workspace" }).click();
  await expect(page.getByText(/Provisional cash pending: 1 capture · ₱900\.00/)).toBeVisible();
  await expect(page.getByText(/Overpayment ₱39\.75/)).toBeVisible();
  await expect(page.getByText(/Paper receipt PAPER-1401/)).toBeVisible();
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.document.documentElement.clientWidth)).toBe(true);
});

test("prepared completed bill keeps canonical amounts and revision for cash capture", async ({ page }) => {
  const fixture = syntheticOfflineFixture("DOCTOR_SECRETARY", { withPreparedBill: true });
  await unlock(page, fixture);
  await expect(page.getByText(/Prepared existing bill · Revision 2/)).toBeVisible();
  await expect(page.getByText(/Due ₱850\.00/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Save provisional bill" })).toHaveCount(0);
  await page.getByLabel("Cash collected (PHP)").fill("850.00");
  await page.getByLabel("Paper receipt reference").fill("PAPER-1402");
  await page.getByRole("button", { name: "Confirm onsite cash captured" }).click();
  await expect(page.getByText(/Provisional cash pending: 1 capture · ₱850\.00/)).toBeVisible();
  await loadVaultFixture(page);
  const records = await page.evaluate(async () => {
    const vault = (await globalThis.OfflineFixture.vault.listOfflineVaults())[0];
    const session = await globalThis.OfflineFixture.vault.unlockOfflineVault(vault.key, "four unrelated words for clinic");
    return session.syncRecords();
  });
  const cash = records.find((row) => row.action.kind === "cash.capture");
  expect(cash.action.payload.existingPaymentId).toBe(fixture.prepared.dataset.sections.visits[0].bill.id);
  expect(cash.action.payload.billRevision).toBe(2);
  expect(cash.action.payload.snapshot.amountDueCentavos).toBe(85000);
  expect(cash.action.payload.collectedAt).toBe(cash.action.capturedAt);
  const duplicate = await page.evaluate(async (payload) => {
    const vault = (await globalThis.OfflineFixture.vault.listOfflineVaults())[0];
    const session = await globalThis.OfflineFixture.vault.unlockOfflineVault(vault.key, "four unrelated words for clinic");
    try { await globalThis.OfflineFixture.actionQueue.enqueueOfflineAction(session, { kind: "cash.capture", payload }); return "saved"; }
    catch { return "rejected"; }
  }, cash.action.payload);
  expect(duplicate).toBe("rejected");
  await expect(page.getByText(/Provisional cash pending: 1 capture · ₱850\.00/)).toBeVisible();
});

test("failed encrypted bill save keeps the form and does not claim a saved bill", async ({ page }) => {
  const fixture = syntheticOfflineFixture("DOCTOR_SECRETARY", { withOfficialEntry: true, withRate: true });
  await unlock(page, fixture);
  const turn = page.getByRole("list", { name: "Secretary local queue" }).getByRole("listitem").first();
  await turn.getByRole("button", { name: "Call" }).click();
  await turn.getByRole("button", { name: "Serve" }).click();
  await turn.getByRole("button", { name: "Complete local turn" }).click();
  await expect(page.getByRole("heading", { name: "New consultation bill" })).toBeVisible();
  await page.evaluate(() => {
    const original = globalThis.IDBObjectStore.prototype.add;
    globalThis.IDBObjectStore.prototype.add = function failFinancialCapture(value, ...args) {
      if (value?.type === "capture") throw new globalThis.DOMException("Synthetic storage full", "QuotaExceededError");
      return original.call(this, value, ...args);
    };
  });
  await page.getByLabel("Discount (PHP)").fill("25.00");
  await page.getByRole("button", { name: "Save provisional bill" }).click();
  await expect(page.getByRole("alert")).toContainText("No new capture was confirmed");
  await expect(page.getByLabel("Discount (PHP)")).toHaveValue("25.00");
  await expect(page.getByRole("heading", { name: "Exact saved bill snapshot" })).toHaveCount(0);
  await expect(page.getByText(/Provisional cash pending: 0 captures/)).toBeVisible();
});

test("failed encrypted cash save preserves the paper receipt details and pending total", async ({ page }) => {
  const fixture = syntheticOfflineFixture("DOCTOR_SECRETARY", { withPreparedBill: true });
  await unlock(page, fixture);
  await page.evaluate(() => {
    const original = globalThis.IDBObjectStore.prototype.add;
    globalThis.IDBObjectStore.prototype.add = function failCashCapture(value, ...args) {
      if (value?.type === "capture") throw new globalThis.DOMException("Synthetic storage full", "QuotaExceededError");
      return original.call(this, value, ...args);
    };
  });
  await page.getByLabel("Cash collected (PHP)").fill("850.00");
  await page.getByLabel("Paper receipt reference").fill("PAPER-FAILED-CASH");
  await page.getByRole("button", { name: "Confirm onsite cash captured" }).click();
  await expect(page.getByRole("alert")).toContainText("No new capture was confirmed");
  await expect(page.getByLabel("Cash collected (PHP)")).toHaveValue("850.00");
  await expect(page.getByLabel("Paper receipt reference")).toHaveValue("PAPER-FAILED-CASH");
  await expect(page.getByText(/Provisional cash pending: 0 captures/)).toBeVisible();
  await expect(page.getByText(/Cash captured offline - provisional, pending sync\/checks/)).toHaveCount(0);
});
