import { test, expect } from "@playwright/test";
import { loadVaultFixture, syntheticOfflineFixture, installSyntheticVault } from "./support/offline-fixture.js";

test.beforeEach(async ({ page }) => {
  await page.route((url) => url.origin !== "http://127.0.0.1:4178", (route) => route.abort());
  await page.goto("/offline");
  await loadVaultFixture(page);
});

test("IndexedDB stores ciphertext, commits capture/state together and preserves them across lock/reload", async ({ page }) => {
  const fixture = syntheticOfflineFixture();
  const partition = await installSyntheticVault(page, fixture);
  const result = await page.evaluate(async ({ partition, phrase, identity, grantId }) => {
    const { vault, database, locks } = globalThis.OfflineFixture;
    const session = await vault.unlockOfflineVault(partition, phrase);
    const action = { actionId: crypto.randomUUID(), deviceId: identity.deviceId, grantId, kind: "patient.registration",
      formatVersion: 1, capturedAt: new Date().toISOString(), payload: { patient: { firstName: "Synthetic", lastName: "Secret", addressLine: "PRIVATE ADDRESS" } } };
    const saved = await session.saveCapture(action);
    const rows = await database.vaultRows("records", partition);
    const states = await database.vaultRows("states", partition);
    locks.lockOfflineVaults();
    let locked = false;
    try { await session.pending(); } catch { locked = true; }
    return { saved, states: states.length, rows: JSON.stringify(rows), locked, actionId: action.actionId };
  }, { partition, phrase: fixture.phrase, identity: fixture.identity, grantId: fixture.prepared.grantId });
  expect(result.saved.saved).toBe(true);
  expect(result.states).toBe(1);
  expect(result.rows).not.toContain("PRIVATE ADDRESS");
  expect(result.rows).not.toContain(fixture.phrase);
  expect(result.locked).toBe(true);
  await page.reload();
  await loadVaultFixture(page);
  const pending = await page.evaluate(async ({ partition, phrase }) => {
    const session = await globalThis.OfflineFixture.vault.unlockOfflineVault(partition, phrase);
    return session.pending();
  }, { partition, phrase: fixture.phrase });
  expect(pending).toHaveLength(1);
  expect(pending[0].actionId).toBe(result.actionId);
});

test("request success followed by transaction abort never reports a committed save", async ({ page }) => {
  const outcome = await page.evaluate(async () => {
    const { database } = globalThis.OfflineFixture;
    const key = crypto.randomUUID();
    let requestSucceeded = false;
    let rejected = false;
    try {
      await database.vaultTransaction(["probes"], "readwrite", ({ probes }, _result, transaction) => {
        const request = probes.add({ key, value: "never committed" });
        request.onsuccess = () => { requestSucceeded = true; transaction.abort(); };
      });
    } catch { rejected = true; }
    return { requestSucceeded, rejected, after: await database.vaultGet("probes", key) };
  });
  expect(outcome).toEqual({ requestSucceeded: true, rejected: true, after: null });
});

test("wrong phrase and cross-user records fail; received acknowledgement retains pending ciphertext", async ({ page }) => {
  const fixture = syntheticOfflineFixture();
  const partition = await installSyntheticVault(page, fixture);
  const result = await page.evaluate(async ({ partition, fixture }) => {
    const { vault, database, actionQueue } = globalThis.OfflineFixture;
    let rejected = false;
    try { await vault.unlockOfflineVault(partition, "an incorrect separate passphrase"); } catch { rejected = true; }
    const session = await vault.unlockOfflineVault(partition, fixture.phrase);
    const action = { actionId: crypto.randomUUID(), deviceId: fixture.identity.deviceId, grantId: fixture.prepared.grantId,
      kind: "patient.registration", formatVersion: 1, capturedAt: new Date().toISOString(), payload: { patient: { firstName: "Private", lastName: "Patient" } } };
    await session.saveCapture(action);
    const before = JSON.stringify(await database.vaultRows("records", partition));
    await session.acknowledge(action.actionId, { actionId: action.actionId, deviceId: action.deviceId, grantId: action.grantId,
      payloadHash: await actionQueue.offlinePayloadDigest(action.payload), state: "RECEIVED", terminal: false });
    const after = JSON.stringify(await database.vaultRows("records", partition));
    return { rejected, unchanged: before === after, count: (await session.pending()).length };
  }, { partition, fixture });
  expect(result).toEqual({ rejected: true, unchanged: true, count: 1 });
});

test("readiness reports best-effort storage without bypassing quota or committed-save checks", async ({ page }) => {
  const results = await page.evaluate(async () => {
    const output = [];
    const ready = () => globalThis.OfflineFixture.database.checkVaultReadiness();
    Object.defineProperty(navigator.storage, "estimate", { configurable: true,
      value: async () => ({ quota: 64 * 1024 * 1024, usage: 0 }) });
    Object.defineProperty(navigator.storage, "persisted", { configurable: true, value: async () => false });
    Object.defineProperty(navigator.storage, "persist", { configurable: true, value: async () => false });
    output.push((await ready()).persistent);
    Object.defineProperty(navigator.storage, "persist", { configurable: true, value: async () => { throw new Error("Storage denied"); } });
    output.push((await ready()).persistent);
    Object.defineProperty(navigator.storage, "persist", { configurable: true, value: async () => true });
    Object.defineProperty(navigator.storage, "persisted", { configurable: true, value: async () => { throw new Error("Storage status unavailable"); } });
    output.push((await ready()).persistent);
    Object.defineProperty(navigator.storage, "persisted", { configurable: true, value: async () => true });
    output.push((await ready()).persistent);
    Object.defineProperty(navigator.storage, "persist", { configurable: true, value: async () => false });
    output.push((await ready()).persistent);
    Object.defineProperty(navigator.storage, "estimate", { configurable: true, value: async () => ({ quota: 100, usage: 99 }) });
    try { await ready(); } catch (e) { output.push(e.message); }
    return output;
  });
  expect(results.slice(0, 5)).toEqual([false, false, false, true, true]);
  expect(results[5]).toContain("not enough");
});

test("cleared device storage cannot restore an unsent capture from a passphrase", async ({ page }) => {
  const fixture = syntheticOfflineFixture();
  const partition = await installSyntheticVault(page, fixture);
  const actionId = await page.evaluate(async ({ partition, fixture }) => {
    const session = await globalThis.OfflineFixture.vault.unlockOfflineVault(partition, fixture.phrase);
    const action = { actionId: crypto.randomUUID(), deviceId: fixture.identity.deviceId,
      grantId: fixture.prepared.grantId, kind: "patient.registration", formatVersion: 1,
      capturedAt: new Date().toISOString(), payload: { patient: { firstName: "Unsent", lastName: "Patient" } } };
    await session.saveCapture(action);
    session.lock();
    return action.actionId;
  }, { partition, fixture });
  expect((await page.evaluate(async (key) => globalThis.OfflineFixture.database.vaultRows("records", key), partition)).length).toBeGreaterThan(0);
  await page.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const request = globalThis.indexedDB.deleteDatabase(globalThis.OfflineFixture.database.VAULT_DATABASE);
      request.onsuccess = resolve;
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("Vault deletion was blocked"));
    });
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Unlock offline workspace" })).toBeVisible();
  await expect(page.getByText("No earlier passphrase workspace is saved here.", { exact: false })).toBeVisible();
  await expect(page.getByText(/work that never reached the server cannot be recovered/)).toBeVisible();
  await loadVaultFixture(page);
  expect(await page.evaluate(() => globalThis.OfflineFixture.vault.listOfflineVaults())).toEqual([]);
  expect(await page.evaluate((key) => globalThis.OfflineFixture.database.vaultRows("records", key), partition)).toEqual([]);
  expect(await page.evaluate((key) => globalThis.OfflineFixture.database.vaultGet("deviceKeys", key), partition)).toBeNull();
  expect(actionId).toBeTruthy();
});
