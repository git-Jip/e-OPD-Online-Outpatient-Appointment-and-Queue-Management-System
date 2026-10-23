import test from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomUUID, sign } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { createQueueFixture } from "./support/lan-queue-fixture.js";
import { syncFixture } from "./support/lan-sync-fixture.js";
import { billInput, financialCommand } from "./support/lan-billing-fixture.js";
import { oldEvidence } from "./support/lan-fixtures.js";
import { canonical, hash } from "../../src/lan/security/envelopes.js";
import { createLocalAuthorityLifecycle } from "../../src/lan/authority/lifecycle.js";
import { createCloudControl } from "../../src/clinic-outage/control.js";
import { createCloudApplication } from "../../src/clinic-outage/application/coordinator.js";
import { signedControl } from "../../src/clinic-outage/authorityProtocol.js";
import { createSyncSender } from "../../src/lan/sync/sender.js";
import { createRegistrationReview } from "../../src/clinic-outage/application/registrationReview.js";
import { createReconciliation } from "../../src/clinic-outage/reconciliation/service.js";
import { createCloudHandover } from "../../src/clinic-outage/handover.js";
import { createLocalHandover } from "../../src/lan/authority/handover.js";

async function arrival(x) {
  return { action: "ARRIVE", operationId: randomUUID(), expectedRevision: (await x.snapshot()).revision, appointmentId: x.arrivalIds[0] };
}
const storedEvidence = async x => (await x.local.prisma.localOperation.findMany({ orderBy: { sequence: "asc" } }))
  .map(row => ({ id: row.id, sequence: String(row.sequence), hash: row.payloadHash, ciphertext: Buffer.from(row.encryptedPayload).toString("hex") }));
const combinedStorage = (x, f) => ({ ...f.storage, keys: new Map([...f.storage.keys, ...x.queueOptions.storage.keys]) });
async function unrelatedEvidence(x) {
  const rows = await oldEvidence(x.cloud.client);
  return Object.fromEntries(["User", "PatientProfile", "DoctorProfile", "Payment", "OfflineDevice"].map(name => [name, rows[name]]));
}

async function crashAfterSave(x, command) {
  const proof = await x.proof("secretary", "/api/lan/v1/queue/command", command);
  const worker = fork(fileURLToPath(new URL("./support/lan-qualification-worker.js", import.meta.url)), [], {
    cwd: fileURLToPath(new URL("../../", import.meta.url)), execArgv: ["--import", "tsx"],
    stdio: ["ignore", "ignore", "ignore", "ipc"], env: { ...process.env, DATABASE_URL: "", LAN_DATABASE_URL: "" },
  });
  let timer;
  try {
    const ready = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Qualification worker did not commit within the bounded test window.")), 15000);
      worker.once("error", reject);
      worker.once("exit", () => reject(new Error("Qualification worker exited before its committed save.")));
      worker.once("message", result => result.state === "COMMITTED" ? resolve() : reject(new Error(result.message)));
    });
    worker.send({ url: x.local.url, at: x.at, identity: { id: x.f.serverId, origin: x.origin },
      bootId: x.queueOptions.bootId, coverageHash: x.queueOptions.coverageHash,
      cloudKeys: [...x.queueOptions.cloudKeys].map(([id, key]) => [id, { notBefore: key.notBefore, notAfter: key.notAfter,
        publicKey: key.publicKey.export({ type: "spki", format: "pem" }) }]),
      activeKeyId: x.queueOptions.storage.activeKeyId, storageKeys: [...x.queueOptions.storage.keys].map(([id, key]) => [id, key.toString("base64")]),
      proof, command });
    await ready;
  } finally {
    clearTimeout(timer);
    if (worker.exitCode === null && worker.signalCode === null) {
      const exited = once(worker, "exit"); worker.kill("SIGKILL"); await exited;
    }
  }
}

test("abrupt worker loss after a queue commit retains one exact receipt, seals on restart and applies after access expiry", async () => {
  const x = await createQueueFixture(); let sender;
  try {
    const command = await arrival(x), legacy = await unrelatedEvidence(x);
    await crashAfterSave(x, command);
    const retained = await storedEvidence(x);
    assert.equal(retained.length, 1); assert.equal(retained[0].id, command.operationId);
    assert.equal((await x.local.prisma.localQueueCommand.findUniqueOrThrow({ where: { operationId: command.operationId } })).result.queueNumber, 2);
    assert.equal(await x.local.prisma.localQueueEntry.count(), 2);
    const bootId = randomUUID(), restarted = createLocalAuthorityLifecycle({ ...x.queueOptions, bootId });
    await restarted.initialize();
    const status = await restarted.status(x.expected); assert.equal(status.state, "SEALED"); assert.equal(status.sealedSequence, "1");
    await assert.rejects(x.lifecycle.ensure(x.expected), /Stale local process/);
    await assert.rejects(x.command("secretary", { ...command, operationId: randomUUID(), expectedRevision: "1" }));
    const receipt = await x.operation("secretary", { operationId: command.operationId, payloadHash: hash(canonical(command)) });
    assert.equal(receipt.state, "COMMITTED"); assert.equal(receipt.result.queueNumber, 2);
    const late = x.actors.secretary.bound.expiresAt + 1000; x.time(late);
    await assert.rejects(x.snapshot());
    const { sealed } = await restarted.seal(x.expected);
    const control = createCloudControl({ database: x.cloud.prisma, signer: x.f.signer, coverageHash: x.queueOptions.coverageHash,
      qualify: async () => x.queueOptions.coverageHash, now: () => late });
    await control.seal({ proof: signedControl({ kind: "LOCAL_SEAL", issuer: x.f.serverId, audience: "eopd-cloud", serverId: x.f.serverId,
      scopeId: x.expected.scopeId, epoch: "1", checkpoint: "0", bootId, requestNonce: Buffer.alloc(32, 1).toString("base64url"), sealed }, x.f.appliance, late) });
    const f = syncFixture(x, { now: () => late });
    sender = createSyncSender({ ...x.queueOptions, bootId, wall: () => late, exchange: (action, input) => f.service[action](input) });
    assert.deepEqual(await sender.tick(x.expected), { received: 1, action: "submit" });
    const apply = createCloudApplication({ database: x.cloud.prisma, storage: combinedStorage(x, f) });
    await apply(x.expected); await apply(x.expected);
    assert.deepEqual(await sender.tick(x.expected), { received: 1, action: "status" });
    assert.equal((await x.local.prisma.localSyncAck.findUniqueOrThrow({ where: { operationId: command.operationId } })).state, "APPLIED");
    const official = await x.cloud.prisma.appointment.findUniqueOrThrow({ where: { id: command.appointmentId }, include: { queue: true } });
    assert.equal(official.status, "IN_QUEUE"); assert.equal(official.queue.queueNumber, 2);
    assert.equal(await x.cloud.prisma.queue.count({ where: { appointmentId: command.appointmentId } }), 1);
    assert.equal(await x.cloud.prisma.lanOperationReceipt.count(), 1);
    assert.deepEqual(await storedEvidence(x), retained); assert.deepEqual(await unrelatedEvidence(x), legacy);
  } finally { await sender?.close(); await x.close(); }
});

test("database disk-full rejection after the receipt write rolls back every queue and journal fact and permits an exact retry", async () => {
  const x = await createQueueFixture();
  try {
    const initial = await x.snapshot(), visitsBefore = await x.local.prisma.localClinicVisit.count();
    const command = await arrival(x), proof = await x.proof("secretary", "/api/lan/v1/queue/command", command);
    // SQLSTATE 53100 is PostgreSQL's disk_full condition. This injects its
    // transactional failure path; it does not claim a physical full-disk drill.
    await x.local.client.query(`CREATE FUNCTION "Qualification_disk_full"() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Synthetic qualification disk full' USING ERRCODE = '53100'; END $$;
      CREATE TRIGGER "Qualification_disk_full" AFTER INSERT ON "LocalQueueCommand" FOR EACH ROW EXECUTE FUNCTION "Qualification_disk_full"()`);
    try { await assert.rejects(x.queue.command(proof, command), /Synthetic qualification disk full/); }
    finally { await x.local.client.query('DROP TRIGGER "Qualification_disk_full" ON "LocalQueueCommand"; DROP FUNCTION "Qualification_disk_full"()'); }
    assert.equal(await x.local.prisma.localOperation.count(), 0); assert.equal(await x.local.prisma.localQueueCommand.count(), 0);
    assert.equal(await x.local.prisma.localClinicVisit.count(), visitsBefore); assert.equal(await x.local.prisma.localQueueEntry.count(), 1);
    assert.equal((await x.local.prisma.localScope.findFirstOrThrow()).journalSequence, 0n);
    assert.equal((await x.local.prisma.localQueueState.findFirstOrThrow()).revision, 0n);
    assert.equal((await x.local.prisma.localRequestNonce.findUniqueOrThrow({ where: { id: proof.nonceId } })).usedAt, null);
    assert.equal((await x.snapshot()).revision, initial.revision);
    const saved = await x.queue.command(proof, command); assert.equal(saved.state, "COMMITTED");
    assert.deepEqual(await x.command("secretary", command), saved);
    assert.equal(await x.local.prisma.localOperation.count(), 1); assert.equal(await x.local.prisma.localQueueCommand.count(), 1);
    assert.equal(await x.local.prisma.localQueueEntry.count(), 2);
  } finally { await x.close(); }
});

test("day-boundary access refusal and an authenticated incompatible cloud response retain pending encrypted work for compatible recovery", async () => {
  const x = await createQueueFixture(); let sender;
  try {
    const command = await arrival(x); await x.command("secretary", command);
    const retained = await storedEvidence(x), legacy = await unrelatedEvidence(x);
    x.cloudOnline(true); await x.tick();
    const scope = await x.local.prisma.localScope.findFirstOrThrow(), midnight = Date.parse(`${scope.clinicDate.toISOString().slice(0, 10)}T00:00:00+08:00`) + 86400000;
    assert.ok(+scope.expiresAt <= midnight); assert.ok(+scope.expiresAt <= +scope.preparedAt + 43200000);
    x.time(midnight); await assert.rejects(x.snapshot()); await assert.rejects(x.command("secretary", { ...command, operationId: randomUUID(), expectedRevision: "1" }));
    const f = syncFixture(x, { now: () => midnight }); let incompatible = true, mono = 0;
    sender = createSyncSender({ ...x.queueOptions, wall: () => midnight, monotonic: () => mono, exchange: async (action, input) => {
      const response = await f.service[action](input);
      if (!incompatible) return response;
      // A genuine cloud signature with a future protocol still cannot be
      // treated as a durable acknowledgment by the older appliance.
      const payload = { ...response.head.payload, protocolVersion: 2 };
      return { ...response, head: { payload, signature: sign(null, Buffer.from(canonical(payload)), x.f.signer.privateKey).toString("base64url") } };
    } });
    assert.deepEqual(await sender.tick(x.expected), { paused: true });
    assert.equal(await x.local.prisma.localSyncAck.count(), 0);
    const cloudReceipt = await x.cloud.prisma.lanOperationReceipt.findFirstOrThrow();
    assert.equal(cloudReceipt.operationId, command.operationId); assert.deepEqual(await storedEvidence(x), retained);
    incompatible = false; mono += 3000;
    assert.deepEqual(await sender.tick(x.expected), { received: 1, action: "submit" });
    assert.equal((await x.local.prisma.localSyncAck.findFirstOrThrow()).receiptId, cloudReceipt.id);
    assert.equal(await x.cloud.prisma.lanOperationReceipt.count(), 1);
    await createCloudApplication({ database: x.cloud.prisma, storage: combinedStorage(x, f) })(x.expected);
    assert.equal((await x.cloud.prisma.lanApplicationWork.findUniqueOrThrow({ where: { receiptId: cloudReceipt.id } })).state, "APPLIED");
    assert.deepEqual(await storedEvidence(x), retained); assert.deepEqual(await unrelatedEvidence(x), legacy);
  } finally { await sender?.close(); await x.close(); }
});

test("prepared staff share diagnosis, draft, consultation and full-cash work through reconciliation and one automatic cloud handover", async () => {
  const x = await createQueueFixture({ beforePrepare: async ({ cloud, f }) => cloud.prisma.paymentRecord.deleteMany({ where: { appointmentId: f.ids.appointment } }) });
  try {
    const run = async (actor, action, fields = {}) => x.command(actor,
      { action, operationId: randomUUID(), expectedRevision: (await x.snapshot(actor)).revision, ...fields });
    const patientCount = await x.cloud.prisma.patient.count();
    await run("staff", "SAVE_REGISTRATION_DRAFT", { expectedDraftVersion: "0", patient: { firstName: "Synthetic", lastName: "Queue0",
      dateOfBirth: "1990-01-01", contactNumber: "09170000100", addressLine: "Synthetic duplicate for qualification" } });
    await run("staff", "ARRIVE", { appointmentId: x.arrivalIds[0] });
    const visitId = x.f.ids.appointment;
    let entry = (await x.snapshot("doctor")).entries.find(row => row.appointmentId === visitId);
    for (const status of ["CALLED", "SERVING"]) await run("secretary2", "QUEUE_STATUS", { entryId: entry.id, status });
    entry = (await x.snapshot("doctor")).entries.find(row => row.id === entry.id);
    await run("doctor", "SAVE_DIAGNOSIS", { visitId, expectedEntryVersion: entry.version, expectedDiagnosisVersion: entry.diagnosisVersion, diagnosis: "Synthetic qualification diagnosis" });
    entry = (await x.snapshot()).entries.find(row => row.id === entry.id);
    await run("secretary", "COMPLETE_VISIT", { entryId: entry.id, expectedEntryVersion: entry.version, expectedDiagnosisVersion: entry.diagnosisVersion });
    let snapshot = await x.snapshot(), bill = snapshot.billing.visits.find(row => row.visitId === visitId);
    await x.command("secretary", financialCommand(snapshot, bill, "SAVE_BILL", { ...billInput(bill),
      lineItems: [{ label: "Synthetic qualification service", amount: "25.25" }], totalDiscount: "5.00" }));
    snapshot = await x.snapshot(); bill = snapshot.billing.visits.find(row => row.visitId === visitId);
    assert.equal(bill.snapshot.amountDue, "120.25");
    const cash = await x.command("secretary", financialCommand(snapshot, bill, "RECORD_CASH", { method: "CASH", amountPaid: "120.25",
      receiptSeries: "QUALIFICATION BOOK", receiptNumber: "000001" }));
    assert.equal(await x.cloud.prisma.patient.count(), patientCount); assert.equal(await x.cloud.prisma.paymentRecord.count(), 0);
    const retained = await storedEvidence(x), f = syncFixture(x), storage = combinedStorage(x, f);
    x.cloudOnline(true); await x.tick();
    await assert.rejects(x.snapshot()); await f.service.submit(f.request(await f.rows()));
    const apply = createCloudApplication({ database: x.cloud.prisma, storage }); await apply(x.expected);
    const actor = name => ({ userId: x.actors[name].userId, clerkSessionId: x.actors[name].clerkSessionId });
    const review = createReconciliation({ database: x.cloud.prisma, storage, now: () => x.at });
    let summary = await review.summary(actor("secretary"), x.expected);
    assert.equal(summary.ready, false); assert.equal(summary.counts.review, 1); assert.equal(summary.counts.applied, 7);
    assert.equal(summary.totals.length, 1); assert.equal(summary.totals[0].observed, "120.25"); assert.equal(summary.totals[0].applied, "120.25");
    assert.equal(summary.totals[0].unresolved, "0.00");
    const draft = await x.cloud.prisma.lanOperationReceipt.findFirstOrThrow({ where: { kind: "LOCAL_REGISTRATION_DRAFT_SAVED" } });
    const registrations = createRegistrationReview({ database: x.cloud.prisma, storage, now: () => x.at });
    const detail = await registrations.detail(actor("staff"), draft.id);
    await registrations.decide(actor("staff"), draft.id, { decisionId: randomUUID(), evidenceHash: detail.evidenceHash, candidatesHash: detail.candidatesHash,
      decision: "CLOSE_WITHOUT_IMPORT", confirmed: true, reason: "Synthetic duplicate retained without an official new patient." });
    await apply(x.expected); summary = await review.summary(actor("secretary"), x.expected);
    assert.equal(summary.ready, true); assert.equal(summary.counts.resolved, 1); assert.equal(summary.counts.applied, 7);
    const cloudHandover = createCloudHandover({ database: x.cloud.prisma, signer: x.f.signer, storage, coverageHash: x.queueOptions.coverageHash,
      qualify: async () => x.queueOptions.coverageHash, now: () => x.at });
    const localHandover = createLocalHandover({ ...x.queueOptions, wall: () => x.at, exchange: (path, input) => cloudHandover[path.split("/").at(-1)](input) });
    await localHandover.advance(x.expected); await localHandover.advance(x.expected);
    assert.equal((await localHandover.status(x.expected)).state, "CLOUD");
    assert.equal((await x.cloud.prisma.lanClinicScope.findUniqueOrThrow({ where: { id: x.f.scopeId } })).epoch, 2n);
    const official = await x.cloud.prisma.appointment.findUniqueOrThrow({ where: { id: visitId } });
    assert.equal(official.status, "COMPLETED"); assert.equal(official.diagnosis, "Synthetic qualification diagnosis");
    const payment = await x.cloud.prisma.paymentRecord.findUniqueOrThrow({ where: { appointmentId: visitId } });
    assert.equal(payment.status, "VERIFIED"); assert.equal(String(payment.amountPaid), "120.25"); assert.equal(payment.verifiedById, x.actors.secretary.userId);
    assert.equal(await x.cloud.prisma.lanCashSettlement.count(), 1);
    assert.equal((await x.cloud.prisma.lanCashSettlement.findFirstOrThrow()).id, cash.result.cashId);
    assert.equal(await x.cloud.prisma.patient.count(), patientCount); assert.equal(await x.cloud.prisma.lanHandover.count(), 1);
    assert.deepEqual(await storedEvidence(x), retained);
  } finally { await x.close(); }
});
