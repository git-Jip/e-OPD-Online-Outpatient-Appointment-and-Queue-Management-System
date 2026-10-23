import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createQueueFixture } from "./support/lan-queue-fixture.js";
import { createLocalQueue } from "../../src/lan/queue/service.js";
import { canonical, hash } from "../../src/lan/security/envelopes.js";
import { preparationActor } from "../../src/clinic-outage/actor.js";

const conflict = error => error.statusCode === 409;
const cmd = (snapshot, action, fields) => ({ operationId: randomUUID(), expectedRevision: snapshot.revision, action, ...fields });
async function serve(x) {
  const entry = (await x.snapshot()).entries[0];
  for (const status of ["CALLED", "SERVING"]) await x.command("secretary", cmd(await x.snapshot(), "QUEUE_STATUS", { entryId: entry.id, status }));
  return (await x.snapshot()).entries.find(row => row.id === entry.id);
}
const versions = entry => ({ expectedEntryVersion: entry.version, expectedDiagnosisVersion: entry.diagnosisVersion });

test("doctor diagnosis survives service recovery and gates a different device's completion and billing eligibility", async () => {
  const x = await createQueueFixture();
  try {
    let entry = await serve(x), snapshot = await x.snapshot();
    await assert.rejects(x.command("secretary", cmd(snapshot, "COMPLETE_VISIT", { entryId: entry.id, ...versions(entry) })), conflict);
    assert.equal(await x.local.prisma.localVisitCompletion.count(), 0);
    const content = "SYNTHETIC PRIVATE DIAGNOSIS ONLY";
    const diagnosis = cmd(snapshot, "SAVE_DIAGNOSIS", { visitId: entry.appointmentId, ...versions(entry), diagnosis: content });
    for (const actor of ["secretary", "staff"]) await assert.rejects(x.command(actor, diagnosis), error => error.statusCode === 403);
    const receipt = await x.command("doctor", diagnosis);
    assert.equal(receipt.result.diagnosisVersion, "1");
    assert.deepEqual(await x.command("doctor", diagnosis), receipt);
    assert.deepEqual(await x.operation("doctor", { operationId: diagnosis.operationId, payloadHash: hash(canonical(diagnosis)) }), receipt);
    assert.equal(await x.local.prisma.localVisitCompletion.count(), 0);
    const row = await x.local.prisma.localDiagnosisRevision.findUniqueOrThrow({ where: { id: diagnosis.operationId } });
    assert.equal(row.authorUserId, x.actors.doctor.userId); assert.equal(row.deviceId, x.actors.doctor.deviceId);
    assert.equal(Buffer.from(row.encryptedContent).includes(Buffer.from(content)), false);
    assert.equal(JSON.stringify(await x.snapshot("staff")).includes(content), false);
    const recovered = createLocalQueue(x.queueOptions);
    snapshot = await recovered.snapshot(await x.proof("secretary2", "/api/lan/v1/queue/snapshot"));
    entry = snapshot.entries.find(value => value.id === entry.id);
    assert.equal(entry.diagnosis, content); assert.equal(entry.billingEligible, false);
    await x.command("secretary", cmd(snapshot, "SESSION_STATUS", { status: "PAUSED" }));
    snapshot = await x.snapshot();
    const completion = cmd(snapshot, "COMPLETE_VISIT", { entryId: entry.id, ...versions(entry) });
    await assert.rejects(x.command("doctor", completion), error => error.statusCode === 403);
    const results = await Promise.allSettled([x.command("secretary", completion),
      x.command("secretary2", { ...completion, operationId: randomUUID() })]);
    assert.equal(results.filter(value => value.status === "fulfilled").length, 1);
    assert.equal(results.filter(value => value.status === "rejected" && conflict(value.reason)).length, 1);
    const saved = await x.local.prisma.localVisitCompletion.findFirstOrThrow();
    assert.equal(saved.diagnosisRevisionId, diagnosis.operationId); assert.equal(saved.diagnosisHash, hash(content));
    assert.equal(await x.local.prisma.localDependency.count({ where: { operationId: saved.operationId, dependsOnId: diagnosis.operationId } }), 1);
    entry = (await x.snapshot()).entries.find(value => value.id === entry.id);
    assert.equal(entry.status, "COMPLETED"); assert.equal(entry.billingEligible, true); assert.equal(entry.completionPendingCloud, true);
    await assert.rejects(x.command("doctor", cmd(await x.snapshot(), "SAVE_DIAGNOSIS", {
      visitId: entry.appointmentId, ...versions(entry), diagnosis: "Forbidden edit after completion" })), conflict);
    await assert.rejects(x.local.prisma.localDiagnosisRevision.update({ where: { id: diagnosis.operationId }, data: { encryptedContent: Buffer.from("replacement") } }));
  } finally { await x.close(); }
});

test("clinical refusals preserve original revisions and leave no failed-operation journal evidence", async () => {
  const x = await createQueueFixture();
  try {
    let snapshot = await x.snapshot(), entry = snapshot.entries[0];
    const input = { visitId: entry.appointmentId, ...versions(entry), diagnosis: "Synthetic first diagnosis" };
    await assert.rejects(x.command("doctor", cmd(snapshot, "SAVE_DIAGNOSIS", input)), conflict);
    entry = await serve(x); snapshot = await x.snapshot();
    const broken = x.withDatabase(x.local.prisma.$extends({ query: { localOperation: { create() { throw new Error("Synthetic clinical journal failure"); } } } }));
    const initialSave = cmd(snapshot, "SAVE_DIAGNOSIS", { ...input, ...versions(entry) });
    await assert.rejects(broken.queue.command(await x.proof("doctor", "/api/lan/v1/queue/command", initialSave, broken.access), initialSave));
    assert.equal(await x.local.prisma.localDiagnosisRevision.count(), 0);
    assert.equal((await x.local.prisma.localClinicVisit.findUniqueOrThrow({ where: { id_scopeId_epoch: { id: entry.appointmentId, scopeId: x.expected.scopeId, epoch: 1n } } })).diagnosisVersion, 0n);
    await assert.rejects(preparationActor(x.cloud.prisma, x.actors.doctor.userId, randomUUID(), x.actors.doctor.clerkSessionId, () => x.at));
    await x.command("doctor", cmd(snapshot, "SAVE_DIAGNOSIS", { ...input, ...versions(entry) }));
    const count = await x.local.prisma.localOperation.count(); snapshot = await x.snapshot();
    await assert.rejects(x.command("doctor", cmd(snapshot, "SAVE_DIAGNOSIS", { ...input, ...versions(entry), diagnosis: "Stale overwrite" })), conflict);
    entry = snapshot.entries.find(value => value.id === entry.id);
    for (const fields of [{ visitId: randomUUID() }, { diagnosis: "x".repeat(1001) }, { expectedEntryVersion: "0" }]) {
      await assert.rejects(x.command("doctor", cmd(snapshot, "SAVE_DIAGNOSIS", { ...input, ...versions(entry), ...fields })));
    }
    await assert.rejects(x.command("secretary", cmd(snapshot, "COMPLETE_VISIT", { entryId: entry.id, ...versions(entry), expectedDiagnosisVersion: "0" })), conflict);
    assert.equal(await x.local.prisma.localOperation.count(), count);
    assert.equal(await x.local.prisma.localDiagnosisRevision.count(), 1); assert.equal(await x.local.prisma.localVisitCompletion.count(), 0);
    assert.equal(entry.diagnosis, input.diagnosis);
    x.time(new Date(x.actors.doctor.bound.expiresAt).getTime() + 1);
    await assert.rejects(x.command("doctor", cmd(snapshot, "SAVE_DIAGNOSIS", { ...input, ...versions(entry) })));
    assert.equal(await x.local.prisma.localOperation.count(), count);
  } finally { await x.close(); }
});

test("a diagnosis already durably prepared from the cloud retains checkpoint provenance at local completion", async () => {
  const x = await createQueueFixture({ preparedDiagnosis: "Synthetic prepared cloud diagnosis" });
  try {
    const entry = await serve(x), snapshot = await x.snapshot();
    assert.equal(entry.diagnosisSource, "PREPARED"); assert.equal(entry.diagnosisVersion, "0");
    await x.command("secretary", cmd(snapshot, "COMPLETE_VISIT", { entryId: entry.id, ...versions(entry) }));
    const completion = await x.local.prisma.localVisitCompletion.findFirstOrThrow();
    assert.equal(completion.diagnosisRevisionId, null); assert.equal(completion.preparedDiagnosisCheckpoint, 0n);
    assert.equal(completion.diagnosisHash, hash(entry.diagnosis)); assert.equal(await x.local.prisma.localDiagnosisRevision.count(), 0);
  } finally { await x.close(); }
});

test("devices with different prepared patient facts cannot share clinical ownership at the same checkpoint", async () => {
  await assert.rejects(createQueueFixture({ omitWalkInFrom: "secretary2" }), /Same checkpoint has different prepared facts/);
});
