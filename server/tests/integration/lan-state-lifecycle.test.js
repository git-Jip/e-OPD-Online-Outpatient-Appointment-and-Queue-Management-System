import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createLocalTestDatabase, localFixture } from "./support/lan-local-database.js";
import { createLocalAuthorityLifecycle } from "../../src/lan/authority/lifecycle.js";
import { appendJournal } from "../../src/lan/journal.js";

test("restart blocks retained standby proof, drains and seals LOCAL journals, rejects stale process and rolls back on lease loss", async () => {
  const db = await createLocalTestDatabase();
  try {
    const f = await localFixture(db.client), scope = await db.prisma.localScope.findUnique({ where: { id_epoch: { id: f.scopeId, epoch: 1n } } });
    const expected = { scopeId: f.scopeId, epoch: "1" }, identity = { id: scope.serverId };
    let alive = true;
    const one = createLocalAuthorityLifecycle({ database: db.prisma, identity, bootId: randomUUID(), isAlive: () => alive });
    await db.prisma.localScope.update({ where: { id_epoch: { id: f.scopeId, epoch: 1n } }, data: { state: "READY" } });
    await one.initialize(); assert.equal((await one.status(expected)).state, "BLOCKED");
    await assert.rejects(one.initialize(), /already initialized/);
    const two = createLocalAuthorityLifecycle({ database: db.prisma, identity, bootId: randomUUID(), isAlive: () => alive });
    await two.initialize(); await assert.rejects(one.ensure(expected), /Stale local process/);
    await db.prisma.localScope.update({ where: { id_epoch: { id: f.scopeId, epoch: 1n } }, data: { state: "LOCAL" } });
    const grant = await db.prisma.localGrant.findUnique({ where: { id: f.grantId } });
    const input = { id: randomUUID(), scopeId: f.scopeId, epoch: 1n, grantId: f.grantId, userId: grant.userId, deviceId: grant.deviceId,
      kind: "SYNTHETIC", payloadHash: "a".repeat(64), encryptedPayload: Buffer.alloc(28), keyId: "synthetic-key", capturedAt: f.preparedAt };
    await appendJournal(db.prisma, input, async () => {});
    const race = await Promise.allSettled([appendJournal(db.prisma, { ...input, id: randomUUID() }, async () => {}), two.seal(expected)]);
    assert.equal(race[1].status, "fulfilled");
    const retained = race[0].status === "fulfilled" ? 2 : 1;
    assert.equal(await db.prisma.localOperation.count(), retained);
    const three = createLocalAuthorityLifecycle({ database: db.prisma, identity, bootId: randomUUID(), isAlive: () => alive });
    await three.initialize(); const sealed = await three.seal(expected);
    assert.equal(sealed.state, "SEALED"); assert.equal(sealed.sealed.journalSequence, String(retained));
    assert.equal(await db.prisma.localOperation.count(), retained);
    await assert.rejects(two.seal(expected), /Stale local process/);
    await assert.rejects(appendJournal(db.prisma, { ...input, id: randomUUID() }, async () => {}), /outside prepared authority/);
    const four = createLocalAuthorityLifecycle({ database: db.prisma, identity, bootId: randomUUID(), isAlive: () => alive });
    await four.initialize(); assert.deepEqual((await four.seal(expected)).sealed, sealed.sealed);
    alive = false; await assert.rejects(four.status(expected), /process ownership/);
    assert.equal(await db.prisma.localOperation.count(), retained);
    alive = true;
    const latest = await four.ensure(expected);
    let calls = 0;
    const failsAfterLock = createLocalAuthorityLifecycle({ database: db.prisma, identity, bootId: latest.authority.bootId, isAlive: () => ++calls < 2 });
    await assert.rejects(failsAfterLock.pause(expected, "MUST_ROLL_BACK"), /process ownership/);
    assert.notEqual((await db.prisma.localAuthority.findUnique({ where: { scopeId_epoch: { scopeId: f.scopeId, epoch: 1n } } })).armedEvidence.pausedReason, "MUST_ROLL_BACK");
  } finally { await db.close(); }
});
