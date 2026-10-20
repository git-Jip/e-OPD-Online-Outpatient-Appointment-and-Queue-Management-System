import { test, expect } from "@playwright/test";
import { loadVaultFixture, syntheticOfflineFixture, installSyntheticVault } from "./support/offline-fixture.js";

test.beforeEach(async ({ page }) => {
  await page.route((url) => url.origin !== "http://127.0.0.1:4178", (route) => route.abort());
  await page.goto("/offline");
  await loadVaultFixture(page);
});

test("prepared secretary turn and outbox commit together and survive a cold reopen", async ({ page }) => {
  const fixture = syntheticOfflineFixture("DOCTOR_SECRETARY");
  const partition = await installSyntheticVault(page, fixture);
  const saved = await page.evaluate(async ({ partition, phrase }) => {
    const { vault, localQueue, queueWriter } = globalThis.OfflineFixture;
    const session = await vault.unlockOfflineVault(partition, phrase);
    const snapshot = await session.snapshot();
    const writer = await queueWriter.acquireQueueWriter(session);
    const blocked = await queueWriter.acquireQueueWriter(session);
    const patientId = snapshot.sections.patients[0].id;
    const result = await localQueue.commitLocalQueueAction(session, snapshot, writer, { type: "REGISTER", patientId });
    const localConsultationId = result.state.turns[0].localConsultationId;
    for (const type of ["CALL", "SERVE", "FINISH"]) {
      await localQueue.commitLocalQueueAction(session, snapshot, writer, { type, localConsultationId });
    }
    return { blocked, result, durable: await session.readQueueState(), pending: await session.pending() };
  }, { partition, phrase: fixture.phrase });
  expect(saved.blocked).toBeNull();
  expect(saved.result.saved).toBe(true);
  expect(saved.durable.revision).toBe(4);
  expect(saved.durable.turns[0].provisionalLabel).toBe("Temporary 1");
  expect(saved.durable.turns[0].officialNumber).toBeNull();
  expect(saved.durable.turns[0].status).toBe("FINISHED");
  expect(saved.pending).toHaveLength(4);
  const revisions = saved.pending.sort((a, b) => a.payload.revision - b.payload.revision);
  expect(revisions.map((action) => action.payload.revision)).toEqual([1, 2, 3, 4]);
  expect(revisions.map((action) => action.payload.events.at(-1).type)).toEqual(["REGISTERED", "CALLED", "SERVING", "FINISHED"]);
  expect(revisions[1].payload.baseHistoryHash).toMatch(/^[0-9a-f]{64}$/);
  expect(revisions[1].payload.events.slice(0, 1)).toEqual(revisions[0].payload.events);
  await page.reload();
  await loadVaultFixture(page);
  const reopened = await page.evaluate(async ({ partition, phrase }) => {
    const session = await globalThis.OfflineFixture.vault.unlockOfflineVault(partition, phrase);
    return { state: await session.readQueueState(), pending: await session.pending() };
  }, { partition, phrase: fixture.phrase });
  expect(reopened.state).toEqual(saved.durable);
  expect(reopened.pending.sort((a, b) => a.payload.revision - b.payload.revision)).toEqual(revisions);
});

test("another tab cannot write and lock loss aborts a turn without an outbox action", async ({ page, context }) => {
  const fixture = syntheticOfflineFixture("DOCTOR_SECRETARY");
  const partition = await installSyntheticVault(page, fixture);
  const first = await page.evaluate(async ({ partition, phrase }) => {
    const session = await globalThis.OfflineFixture.vault.unlockOfflineVault(partition, phrase);
    const snapshot = await session.snapshot();
    const writer = await globalThis.OfflineFixture.queueWriter.acquireQueueWriter(session);
    const patientId = snapshot.sections.patients[0].id;
    const registered = await globalThis.OfflineFixture.localQueue.commitLocalQueueAction(session, snapshot, writer,
      { type: "REGISTER", patientId });
    globalThis.queueSession = session;
    globalThis.queueSnapshot = snapshot;
    globalThis.queueWriter = writer;
    return { localConsultationId: registered.state.turns[0].localConsultationId, writerKey: writer.key };
  }, { partition, phrase: fixture.phrase });
  const other = await context.newPage();
  await other.route((url) => url.origin !== "http://127.0.0.1:4178", (route) => route.abort());
  await other.goto("/offline");
  await loadVaultFixture(other);
  const second = await other.evaluate(async ({ partition, phrase, writerKey }) => {
    const session = await globalThis.OfflineFixture.vault.unlockOfflineVault(partition, phrase);
    const blocked = await globalThis.OfflineFixture.queueWriter.acquireQueueWriter(session);
    await globalThis.OfflineFixture.database.vaultTransaction(["probes"], "readwrite", ({ probes }) => {
      probes.put({ key: writerKey, owner: crypto.randomUUID(), expiresAt: Date.now() + 30_000 });
    });
    return blocked;
  }, { partition, phrase: fixture.phrase, writerKey: first.writerKey });
  expect(second).toBeNull();
  const afterLoss = await page.evaluate(async ({ localConsultationId }) => {
    let rejected = false;
    try {
      await globalThis.OfflineFixture.localQueue.commitLocalQueueAction(globalThis.queueSession, globalThis.queueSnapshot,
        globalThis.queueWriter, { type: "CALL", localConsultationId });
    } catch { rejected = true; }
    return { rejected, durable: await globalThis.queueSession.readQueueState(), pending: await globalThis.queueSession.pending() };
  }, { localConsultationId: first.localConsultationId });
  expect(afterLoss.rejected).toBe(true);
  expect(afterLoss.durable.revision).toBe(1);
  expect(afterLoss.durable.turns[0].status).toBe("WAITING");
  expect(afterLoss.pending).toHaveLength(1);
  await other.close();
});
