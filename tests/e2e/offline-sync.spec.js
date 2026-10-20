import { test, expect } from "@playwright/test";
import { loadVaultFixture, syntheticOfflineFixture, installSyntheticVault } from "./support/offline-fixture.js";

test.beforeEach(async ({ page }) => {
  await page.route((url) => url.origin !== "http://127.0.0.1:4178", (route) => route.abort());
  await page.goto("/offline");
  await loadVaultFixture(page);
});

test("the installed workspace waits for an actual API health response before mounting online sync", async ({ page }) => {
  let healthChecks = 0;
  await page.route((url) => url.pathname.endsWith("/api/health"), async (route) => {
    healthChecks += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ok", service: "e-OPD API" }) });
  });
  const fixture = syntheticOfflineFixture("OPD_STAFF");
  await installSyntheticVault(page, fixture);
  await page.reload();
  await page.getByLabel("Offline passphrase", { exact: true }).fill(fixture.phrase);
  await page.getByRole("button", { name: "Unlock workspace" }).click();
  await expect(page.getByText(/Last API check/)).toBeVisible();
  await expect(page.getByText("Waiting for connection")).toHaveCount(0);
  expect(healthChecks).toBeGreaterThan(0);
});

test("stable capture identity survives a committed request whose response was lost", async ({ page }) => {
  const fixture = syntheticOfflineFixture("OPD_STAFF");
  const partition = await installSyntheticVault(page, fixture);
  const outcome = await page.evaluate(async ({ partition, phrase, fixture }) => {
    const { vault, actionQueue, syncEngine, database } = globalThis.OfflineFixture;
    const session = await vault.unlockOfflineVault(partition, phrase);
    const capturedAt = new Date().toISOString();
    const queued = await actionQueue.enqueueOfflineAction(session, { kind: "patient.registration", capturedAt,
      payload: { patient: { firstName: "Private", lastName: "Capture" } } });
    const before = await database.vaultRows("records", partition);
    let committed;
    const requests = [];
    const service = {
      async receiveAction(input) {
        requests.push(input);
        if (!committed) {
          committed = { actionId: input.actionId, deviceId: input.deviceId, grantId: input.grantId,
            payloadHash: await actionQueue.offlinePayloadDigest(input.payload), state: "APPLIED", terminal: true };
          throw new Error("Simulated response loss after server commit");
        }
        return committed;
      },
      async actionStatus() { throw new Error("A response-lost local action retries with the same idempotent POST."); },
    };
    const onlineUser = { id: fixture.identity.ownerUserId, role: "OPD_STAFF", status: "ACTIVE",
      mfa: { accessBlocked: false, sessionVerified: true } };
    const now = Date.now();
    const first = await syncEngine.runOfflineSync({ session, onlineUser, service, random: () => 0, now: () => now });
    const second = await syncEngine.runOfflineSync({ session, onlineUser, service, random: () => 0, now: () => now + 30_000 });
    const after = await database.vaultRows("records", partition);
    const stored = await session.syncRecords();
    return { queued, first: first.state, second: second.state, requests: requests.map((request) => request.actionId),
      sameAction: JSON.stringify(requests[0] && { ...requests[0], signature: undefined }) === JSON.stringify(requests[1] && { ...requests[1], signature: undefined }),
      ciphertextRetained: JSON.stringify(before) === JSON.stringify(after), ack: stored[0].acknowledgement?.state,
      syncedCount: second.counts.synced };
  }, { partition, phrase: fixture.phrase, fixture });
  expect(outcome.queued.saved).toBe(true);
  expect(outcome.first).toBe("offline");
  expect(outcome.second).toBe("synced");
  expect(outcome.requests).toEqual([outcome.queued.actionId, outcome.queued.actionId]);
  expect(outcome.sameAction).toBe(true);
  expect(outcome.ciphertextRetained).toBe(true);
  expect(outcome.ack).toBe("APPLIED");
  expect(outcome.syncedCount).toBe(1);
});

test("a waiting receipt is polled and re-posted unchanged for bounded reevaluation", async ({ page }) => {
  const fixture = syntheticOfflineFixture("OPD_STAFF");
  const partition = await installSyntheticVault(page, fixture);
  const result = await page.evaluate(async ({ partition, phrase, fixture }) => {
    const { vault, actionQueue, syncEngine } = globalThis.OfflineFixture;
    const session = await vault.unlockOfflineVault(partition, phrase);
    await actionQueue.enqueueOfflineAction(session, { kind: "patient.registration", payload: { patient: { firstName: "A", lastName: "B" } } });
    const calls = [];
    const pending = { actionId: null, deviceId: fixture.identity.deviceId, grantId: fixture.prepared.grantId,
      payloadHash: null, state: "WAITING_DEPENDENCY", terminal: false, reasonCode: "OFFLINE_DEPENDENCY_MISSING" };
    const applied = { ...pending, state: "APPLIED", terminal: true, reasonCode: null };
    const service = { async receiveAction(input) { calls.push(["post", input.actionId]); pending.actionId = input.actionId;
      pending.payloadHash = await actionQueue.offlinePayloadDigest(input.payload); return pending.state === "APPLIED" ? applied : pending; },
      async actionStatus(_deviceId, actionId) { calls.push(["get", actionId]); return pending; } };
    const user = { id: fixture.identity.ownerUserId, role: "OPD_STAFF", status: "ACTIVE", mfa: { accessBlocked: false, sessionVerified: true } };
    const first = await syncEngine.runOfflineSync({ session, onlineUser: user, service, random: () => 0 });
    const second = await syncEngine.runOfflineSync({ session, onlineUser: user, service, random: () => 0,
      now: () => Date.now() + 30_000 });
    return { first: first.state, second: second.state, calls, count: second.counts.synced };
  }, { partition, phrase: fixture.phrase, fixture });
  expect(result.first).toBe("pending");
  expect(result.second).toBe("pending");
  expect(result.calls.map(([method]) => method)).toEqual(["post", "get", "post"]);
  expect(new Set(result.calls.map(([, id]) => id)).size).toBe(1);
  expect(result.count).toBe(0);
});

test("a cross-account or changed-role session is rejected before any sync request", async ({ page }) => {
  const fixture = syntheticOfflineFixture("OPD_STAFF");
  const partition = await installSyntheticVault(page, fixture);
  const result = await page.evaluate(async ({ partition, phrase, fixture }) => {
    const { vault, actionQueue, syncEngine, database } = globalThis.OfflineFixture;
    const session = await vault.unlockOfflineVault(partition, phrase);
    await actionQueue.enqueueOfflineAction(session, { kind: "patient.registration", payload: { patient: { firstName: "Sealed", lastName: "Draft" } } });
    const before = await database.vaultRows("records", partition);
    let requests = 0;
    const service = { receiveAction: async () => { requests += 1; }, actionStatus: async () => { requests += 1; } };
    const mismatch = await syncEngine.runOfflineSync({ session, onlineUser: { id: crypto.randomUUID(), role: "OPD_STAFF", status: "ACTIVE" }, service }).catch((error) => error.code);
    const changedRole = await syncEngine.runOfflineSync({ session, onlineUser: { id: fixture.identity.ownerUserId, role: "DOCTOR", status: "ACTIVE" }, service }).catch((error) => error.code);
    return { mismatch, changedRole, requests, unchanged: JSON.stringify(before) === JSON.stringify(await database.vaultRows("records", partition)) };
  }, { partition, phrase: fixture.phrase, fixture });
  expect(result).toEqual({ mismatch: "OFFLINE_SYNC_ACCOUNT_MISMATCH", changedRole: "OFFLINE_SYNC_AUTHORITY_CHANGED", requests: 0, unchanged: true });
});

test("failure to persist an acknowledgement preserves the encrypted capture for an idempotent retry", async ({ page }) => {
  const fixture = syntheticOfflineFixture("OPD_STAFF");
  const partition = await installSyntheticVault(page, fixture);
  const result = await page.evaluate(async ({ partition, phrase, fixture }) => {
    const { vault, actionQueue, syncEngine, database } = globalThis.OfflineFixture;
    const session = await vault.unlockOfflineVault(partition, phrase);
    const queued = await actionQueue.enqueueOfflineAction(session, { kind: "patient.registration", payload: { patient: { firstName: "Saved", lastName: "Locally" } } });
    const before = await database.vaultRows("records", partition);
    session.saveSyncProgress = async () => { throw new Error("Simulated storage quota failure"); };
    let requests = 0;
    const service = { receiveAction: async (input) => { requests += 1; return { actionId: input.actionId, deviceId: input.deviceId,
      grantId: input.grantId, payloadHash: await globalThis.OfflineFixture.actionQueue.offlinePayloadDigest(input.payload), state: "APPLIED", terminal: true }; }, actionStatus: async () => { throw new Error("Unexpected status lookup"); } };
    const onlineUser = { id: fixture.identity.ownerUserId, role: "OPD_STAFF", status: "ACTIVE", mfa: { accessBlocked: false, sessionVerified: true } };
    const outcome = await syncEngine.runOfflineSync({ session, onlineUser, service, random: () => 0 });
    const after = await database.vaultRows("records", partition);
    return { actionId: queued.actionId, state: outcome.state, requests, unchanged: JSON.stringify(before) === JSON.stringify(after),
      ack: (await session.syncRecords())[0].acknowledgement };
  }, { partition, phrase: fixture.phrase, fixture });
  expect(result.actionId).toMatch(/^[0-9a-f-]{36}$/i);
  expect(result.state).toBe("offline");
  expect(result.requests).toBe(1);
  expect(result.unchanged).toBe(true);
  expect(result.ack).toBeNull();
});

test("two tabs cannot acquire the same sync lease and stale lease owners cannot renew or release another tab's claim", async ({ page, context }) => {
  const fixture = syntheticOfflineFixture("OPD_STAFF");
  const partition = await installSyntheticVault(page, fixture);
  const other = await context.newPage();
  await other.goto("/offline");
  await loadVaultFixture(other);
  const simultaneous = await Promise.all([
    page.evaluate((key) => globalThis.OfflineFixture.lease.acquireOfflineSyncLease(key), partition),
    other.evaluate((key) => globalThis.OfflineFixture.lease.acquireOfflineSyncLease(key), partition),
  ]);
  expect(simultaneous.filter(Boolean)).toHaveLength(1);
  await page.evaluate(async ({ key }) => {
    const { lease, database } = globalThis.OfflineFixture;
    const stale = { key: `offline-sync-lease:${key}`, owner: "stale-owner" };
    await database.vaultTransaction(["probes"], "readwrite", ({ probes }) => probes.put({ key: stale.key, owner: stale.owner, expiresAt: 100 }));
    const current = await lease.acquireOfflineSyncLease(key, { now: 101, owner: "new-owner" });
    const renewStale = await lease.renewOfflineSyncLease(stale, { now: 102 });
    await lease.releaseOfflineSyncLease(stale);
    const stillCurrent = await database.vaultGet("probes", stale.key);
    await lease.releaseOfflineSyncLease(current);
    return { renewStale, owner: stillCurrent.owner };
  }, { key: partition }).then((value) => expect(value).toEqual({ renewStale: false, owner: "new-owner" }));
  for (const lease of simultaneous.filter(Boolean)) {
    await page.evaluate((claimed) => globalThis.OfflineFixture.lease.releaseOfflineSyncLease(claimed), lease);
  }
});

test("a normal session whose grant expires sends nothing and leaves the original vault data intact", async ({ page }) => {
  const fixture = syntheticOfflineFixture("OPD_STAFF");
  const partition = await installSyntheticVault(page, fixture);
  const before = await page.evaluate((key) => globalThis.OfflineFixture.database.vaultRows("records", key), partition);
  const state = await page.evaluate(async ({ partition, phrase, fixture }) => {
    const { syncEngine, vault } = globalThis.OfflineFixture;
    const session = await vault.unlockOfflineVault(partition, phrase);
    let requests = 0;
    const service = { receiveAction: async () => { requests += 1; }, actionStatus: async () => { requests += 1; } };
    const user = { id: fixture.identity.ownerUserId, role: "OPD_STAFF", status: "ACTIVE", mfa: { accessBlocked: false, sessionVerified: true } };
    const result = await syncEngine.runOfflineSync({ session, onlineUser: user, service, now: () => Date.parse(session.expiresAt) + 1 });
    return { state: result.state, requests };
  }, { partition, phrase: fixture.phrase, fixture });
  const after = await page.evaluate((key) => globalThis.OfflineFixture.database.vaultRows("records", key), partition);
  expect(state).toEqual({ state: "grant-expired", requests: 0 });
  expect(after).toEqual(before);
});
