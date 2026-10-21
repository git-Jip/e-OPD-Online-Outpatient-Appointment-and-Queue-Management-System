import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { createQueueFixture } from "./support/lan-queue-fixture.js";
import { syncFixture, syncHttp } from "./support/lan-sync-fixture.js";
import { createSyncSender } from "../../src/lan/sync/sender.js";
import { canonical, hash, decryptStorage } from "../../src/lan/security/envelopes.js";
import { oldEvidence } from "./support/lan-fixtures.js";

const capture = async (x, action = "SESSION_STATUS", fields = { status: "PAUSED" }, actor = "secretary") => x.command(actor,
  { operationId: randomUUID(), expectedRevision: (await x.snapshot(actor)).revision, action, ...fields });

test("server-only transport recovers a lost committed HTTP reply and durable local acknowledgment without canonical effects", async () => {
  const x = await createQueueFixture(); let http, sender;
  try {
    await capture(x, "ARRIVE", { appointmentId: x.arrivalIds[0] }); await capture(x);
    const before = await oldEvidence(x.cloud.client), f = syncFixture(x); http = await syncHttp(f.service);
    x.cloudOnline(true); await x.tick();
    assert.equal((await x.lifecycle.status(x.expected)).state, "SEALED");
    let lose = true, mono = 0, localWrites = 0;
    const local = x.local.prisma.$extends({ query: { localSyncAck: { create({ args, query }) {
      if (++localWrites === 2) throw new Error("Synthetic crash during local acknowledgment storage"); return query(args);
    } } } });
    const options = { ...x.queueOptions, database: local, wall: () => x.at, monotonic: () => mono, exchange: async (...args) => {
      const response = await http.exchange(...args);
      if (lose) { lose = false; throw new Error("Synthetic lost committed reply"); } return response;
    } };
    sender = createSyncSender(options);
    assert.deepEqual(await sender.tick(x.expected), { paused: true });
    const receipts = await x.cloud.prisma.lanOperationReceipt.findMany({ orderBy: { sequence: "asc" }, include: { work: true } });
    assert.equal(receipts.length, 2); assert.ok(receipts.every(row => row.work.state === "RECEIVED"));
    assert.equal(await x.local.prisma.localSyncAck.count(), 0);
    await sender.tick(x.expected); assert.equal(await x.local.prisma.localSyncAck.count(), 0); // Backoff, no new identity.
    await sender.close(); mono += 3000; sender = createSyncSender(options);
    assert.deepEqual(await sender.tick(x.expected), { paused: true });
    assert.equal(await x.local.prisma.localSyncAck.count(), 1);
    await sender.close(); mono += 3000; sender = createSyncSender(options);
    assert.deepEqual(await sender.tick(x.expected), { received: 1, action: "submit" });
    assert.equal(await x.cloud.prisma.lanOperationReceipt.count(), 2); assert.equal(await x.local.prisma.localSyncAck.count(), 2);
    const evidence = JSON.parse(decryptStorage(receipts[1].encryptedEnvelope, f.storage.keys.get(receipts[1].keyId), `LAN_RECEIPT:${receipts[1].id}`));
    assert.equal(evidence.dependsOn[0], receipts[0].operationId); assert.equal(evidence.payload.command.action, "SESSION_STATUS");
    assert.equal(Buffer.from(receipts[1].encryptedEnvelope).includes(Buffer.from("SESSION_STATUS")), false);
    await x.cloud.prisma.lanApplicationWork.update({ where: { receiptId: receipts[0].id }, data: { state: "WAITING", updatedAt: new Date() } });
    assert.deepEqual(await sender.tick(x.expected), { received: 2, action: "status" });
    assert.equal((await x.local.prisma.localSyncAck.findUniqueOrThrow({ where: { operationId: receipts[0].operationId } })).state, "WAITING");
    assert.deepEqual(await oldEvidence(x.cloud.client), before);
    assert.equal((await x.lifecycle.status(x.expected)).state, "SEALED");
    assert.equal((await x.cloud.prisma.lanClinicScope.findUniqueOrThrow({ where: { id: x.f.scopeId } })).state, "RECONCILING");
  } finally { await sender?.close(); await http?.close(); await x.close(); }
});

test("signed transport rejects tampering, forged provenance, sequence/dependency gaps, unsupported versions and oversize atomically", async () => {
  const x = await createQueueFixture();
  try {
    await capture(x); await capture(x, "SESSION_STATUS", { status: "OPEN" });
    const f = syncFixture(x), rows = await f.rows(), before = await oldEvidence(x.cloud.client);
    const mutate = change => { const row = structuredClone(rows[0]); change(row); row.payloadHash = hash(canonical(row.payload)); return row; };
    const invalid = [
      mutate(row => { row.payload.userId = randomUUID(); }), mutate(row => { row.payload.deviceId = randomUUID(); }),
      mutate(row => { row.payload.doctorId = randomUUID(); }), mutate(row => { row.payload.scopeId = randomUUID(); }),
      mutate(row => { row.grantId = randomUUID(); }), mutate(row => { row.sequence = "2"; }),
      mutate(row => { row.dependsOn = [randomUUID()]; }), mutate(row => { row.dependsOn = [row.operationId]; }),
      mutate(row => { row.schemaVersion = 2; }), mutate(row => { row.payload.protocolVersion = 2; }),
      mutate(row => { row.payload.command.operationId = randomUUID(); }), mutate(row => { row.kind = "LOCAL_CASH_CAPTURED"; }),
      mutate(row => { row.capturedAt = new Date(x.at - 10000).toISOString(); }),
      mutate(row => { row.payload.result.oversized = "x".repeat(1048576); }),
    ];
    for (const row of invalid) await assert.rejects(f.service.submit(f.request([row])));
    await assert.rejects(f.service.submit(f.request(rows, "submit", { audience: "eopd-cloud" })));
    await assert.rejects(f.service.submit(f.request(rows, "submit", { schemaVersion: 2 })));
    const unsigned = f.request(rows); unsigned.proof.signature = "forged"; await assert.rejects(f.service.submit(unsigned));
    const wrongHash = f.request(rows); wrongHash.operations[0] = { ...rows[0], payloadHash: "f".repeat(64) }; await assert.rejects(f.service.submit(wrongHash));
    await assert.rejects(f.service.submit(f.request([rows[0], { ...rows[1], sequence: "3" }])));
    assert.equal(await x.cloud.prisma.lanOperationReceipt.count(), 0); assert.equal(await x.cloud.prisma.lanApplicationWork.count(), 0);
    await f.service.submit(f.request([rows[0]]));
    await assert.rejects(f.service.submit(f.request([mutate(row => { row.payload.result.altered = true; })])));
    await assert.rejects(f.service.submit(f.request([{ ...rows[0], dependsOn: [randomUUID()] }])));
    assert.equal(await x.cloud.prisma.lanOperationReceipt.count(), 1);
    assert.deepEqual(await oldEvidence(x.cloud.client), before);
  } finally { await x.close(); }
});

test("expired operational access and remote revocation retain previously captured evidence for review without a browser", async () => {
  const x = await createQueueFixture(); let sender;
  try {
    x.time(x.at + 10000);
    await capture(x, "SAVE_REGISTRATION_DRAFT", { expectedDraftVersion: "0", patient: { firstName: "Synthetic", lastName: "RetainedDraft",
      dateOfBirth: "1990-01-01", contactNumber: "09179999999", addressLine: "Synthetic registration evidence" } }, "staff");
    const operation = await x.local.prisma.localOperation.findFirstOrThrow();
    await x.cloud.prisma.lanPreparation.update({ where: { id: operation.grantId }, data: { revokedAt: new Date(x.at + 5000) } });
    const prep = await x.cloud.prisma.lanPreparation.findUniqueOrThrow({ where: { id: operation.grantId } }), late = +prep.expiresAt + 1000;
    x.time(late); await assert.rejects(capture(x)); await x.lifecycle.seal(x.expected);
    const before = await oldEvidence(x.cloud.client), f = syncFixture(x, { now: () => late });
    sender = createSyncSender({ ...x.queueOptions, wall: () => late, exchange: (action, input) => f.service[action](input) });
    sender.start(); const deadline = Date.now() + 15000;
    while (!await x.local.prisma.localSyncAck.count()) { assert.ok(Date.now() < deadline, "Automatic sender did not retain the receipt"); await delay(50); }
    const receipt = await x.cloud.prisma.lanOperationReceipt.findFirstOrThrow({ include: { work: true } });
    assert.equal(receipt.work.state, "REVIEW"); assert.equal(receipt.work.lastErrorCode, "CAPTURE_ACTOR_REQUIRES_REVIEW");
    assert.equal(receipt.operationId, operation.id); assert.equal(receipt.payloadHash, operation.payloadHash);
    assert.equal(await x.local.prisma.localOperation.count(), 1); assert.equal(await x.cloud.prisma.lanApplicationMapping.count(), 0);
    assert.deepEqual(await oldEvidence(x.cloud.client), before);
  } finally { await sender?.close(); await x.close(); }
});

test("cloud storage failure cannot leave received evidence without its application work record", async () => {
  const x = await createQueueFixture();
  try {
    await capture(x);
    let attempted = false;
    const db = x.cloud.prisma.$extends({ query: { lanOperationReceipt: { async create({ args, query }) { attempted = true; await query(args); throw new Error("Synthetic durable storage failure"); } } } });
    const f = syncFixture(x, { database: db }); await assert.rejects(f.service.submit(f.request(await f.rows())));
    assert.equal(attempted, true);
    assert.equal(await x.cloud.prisma.lanOperationReceipt.count(), 0); assert.equal(await x.cloud.prisma.lanApplicationWork.count(), 0);
  } finally { await x.close(); }
});
