import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createQueueFixture } from "./support/lan-queue-fixture.js";
import { syncFixture } from "./support/lan-sync-fixture.js";
import { createClinicalApplication } from "../../src/clinic-outage/application/clinical.js";
import { createCloudApplication } from "../../src/clinic-outage/application/coordinator.js";
import { rowHash } from "../../src/clinic-outage/application/domainWrites.js";

async function command(x, action, fields = {}, actor = "secretary") {
  return x.command(actor, { action, operationId: randomUUID(), expectedRevision: (await x.snapshot(actor)).revision, ...fields });
}
const versions = entry => ({ expectedEntryVersion: entry.version, expectedDiagnosisVersion: entry.diagnosisVersion });
async function clinicalVisit(x) {
  let entry = (await x.snapshot()).entries[0];
  for (const status of ["CALLED", "SERVING"]) await command(x, "QUEUE_STATUS", { entryId: entry.id, status });
  entry = (await x.snapshot()).entries.find(e => e.id === entry.id);
  const diagnosis = await command(x, "SAVE_DIAGNOSIS", { visitId: entry.appointmentId, ...versions(entry), diagnosis: "Synthetic imported diagnosis" }, "doctor");
  entry = (await x.snapshot()).entries.find(e => e.id === entry.id);
  await command(x, "COMPLETE_VISIT", { entryId: entry.id, ...versions(entry) });
  return { entry, diagnosis };
}
async function upload(x, { incomplete = false } = {}) {
  const f = syncFixture(x), rows = await f.rows();
  const storage = { ...f.storage, keys: new Map([...f.storage.keys, ...x.queueOptions.storage.keys]) };
  x.cloudOnline(true); await x.tick();
  const uploaded = incomplete ? rows.slice(0, -1) : rows;
  for (let i = 0; i < uploaded.length; i += 10) await f.service.submit(f.request(uploaded.slice(i, i + 10)));
  return { ...f, storage, operations: rows, apply: createClinicalApplication({ database: x.cloud.prisma, storage }) };
}

test("sealed clinical imports preserve identities, numbers, diagnosis, staff and times once while normal cloud writes remain fenced", async () => {
  const x = await createQueueFixture();
  try {
    // An unrelated draft requiring review must not block this patient's care.
    await command(x, "SAVE_REGISTRATION_DRAFT", { expectedDraftVersion: "0", patient: { firstName: "Synthetic", lastName: "Queue0",
      dateOfBirth: "1990-01-01", contactNumber: "09170000100", addressLine: "Synthetic draft duplicate" } }, "staff");
    const { entry } = await clinicalVisit(x);
    const arrived = await command(x, "ARRIVE", { appointmentId: x.arrivalIds[0] }, "staff");
    await command(x, "PRIORITY_REQUEST", { entryId: arrived.result.entryId, category: "SENIOR_CITIZEN" });
    await command(x, "PRIORITY_REVIEW", { entryId: arrived.result.entryId, decision: "APPROVED", note: "Synthetic verified priority" });
    const beforePayments = await x.cloud.prisma.paymentRecord.count(), f = await upload(x);
    const apply = createCloudApplication({ database: x.cloud.prisma, storage: f.storage });
    await Promise.all([apply(x.expected), apply(x.expected)]);
    const works = await x.cloud.prisma.lanApplicationWork.findMany({ include: { receipt: true } });
    assert.equal(works.find(w => w.receipt.kind === "LOCAL_REGISTRATION_DRAFT_SAVED").state, "REVIEW");
    assert.ok(works.filter(w => w.receipt.kind !== "LOCAL_REGISTRATION_DRAFT_SAVED").every(w => w.state === "APPLIED"), JSON.stringify(works.map(w => [w.receipt.sequence.toString(), w.state, w.lastErrorCode])));
    const visit = await x.cloud.prisma.appointment.findUniqueOrThrow({ where: { id: entry.appointmentId } });
    assert.equal(visit.status, "COMPLETED"); assert.equal(visit.diagnosis, "Synthetic imported diagnosis"); assert.equal(+visit.completedAt, x.at);
    const q = await x.cloud.prisma.queue.findUniqueOrThrow({ where: { id: arrived.result.entryId } });
    assert.equal(q.queueNumber, arrived.result.queueNumber); assert.equal(q.createdById, x.actors.staff.userId);
    assert.equal((await x.cloud.prisma.priorityRequest.findUniqueOrThrow({ where: { queueEntryId: q.id } })).status, "APPROVED");
    const audits = await x.cloud.prisma.auditTrail.findMany({ where: { action: "LAN_CLINICAL_APPLIED" } });
    assert.equal(audits.length, works.length - 1); assert.ok(audits.some(a => a.actorUserId === x.actors.doctor.userId && a.newValues.originalDeviceId === x.actors.doctor.deviceId));
    assert.equal(await x.cloud.prisma.paymentRecord.count(), beforePayments);
    await assert.rejects(x.cloud.prisma.appointment.update({ where: { id: visit.id }, data: { diagnosis: "unadmitted overwrite" } }), /CLINIC_SCOPE_PAUSED/);
    assert.equal((await x.cloud.prisma.lanClinicScope.findUniqueOrThrow({ where: { id: x.expected.scopeId } })).state, "RECONCILING");
    await assert.rejects(x.cloud.prisma.lanReconciliationWrite.deleteMany(), /immutable/);
    await f.service.submit(f.request(f.operations)); await apply(x.expected);
    assert.equal(await x.cloud.prisma.auditTrail.count({ where: { action: "LAN_CLINICAL_APPLIED" } }), audits.length);
  } finally { await x.close(); }
});

test("new existing-patient walk-ins retain local visit/entry IDs and queue numbers without creating money records", async () => {
  const x = await createQueueFixture();
  try {
    const result = await command(x, "WALK_IN", { patientId: x.walkInPatientId, scheduleId: x.scheduleId, startTime: "11:00", endTime: "11:15", reasonForVisit: "Synthetic outage consultation" }, "staff");
    const before = await x.cloud.prisma.paymentRecord.count(), f = await upload(x);
    await f.apply(x.expected); await f.apply(x.expected);
    const visit = await x.cloud.prisma.appointment.findUniqueOrThrow({ where: { id: result.result.visitId } });
    assert.equal(visit.source, "WALK_IN"); assert.equal(visit.bookedById, x.actors.staff.userId);
    assert.equal(visit.reasonForVisit, "Synthetic outage consultation");
    const queue = await x.cloud.prisma.queue.findUniqueOrThrow({ where: { id: result.result.entryId } });
    assert.equal(queue.queueNumber, result.result.queueNumber); assert.equal(queue.appointmentId, visit.id);
    assert.equal(await x.cloud.prisma.paymentRecord.count(), before);
  } finally { await x.close(); }
});

test("partial uploads wait and revoked original doctors hold diagnosis and dependent completion without overwrite", async () => {
  const x = await createQueueFixture();
  try {
    const { entry } = await clinicalVisit(x), f = await upload(x, { incomplete: true });
    assert.equal((await f.apply(x.expected)).waiting, true);
    assert.equal((await x.cloud.prisma.appointment.findUniqueOrThrow({ where: { id: entry.appointmentId } })).diagnosis, null);
    const doctorOp = f.operations.find(o => o.kind === "LOCAL_DIAGNOSIS_SAVED");
    await x.cloud.prisma.lanPreparation.update({ where: { id: doctorOp.grantId }, data: { revokedAt: new Date(x.at + 1) } });
    await f.service.submit(f.request(f.operations.slice(-1))); await f.apply(x.expected);
    const works = await x.cloud.prisma.lanApplicationWork.findMany({ include: { receipt: true } });
    assert.equal(works.find(w => w.receipt.kind === "LOCAL_DIAGNOSIS_SAVED").state, "REVIEW");
    assert.equal(works.find(w => w.receipt.kind === "LOCAL_VISIT_COMPLETED").state, "WAITING");
    const visit = await x.cloud.prisma.appointment.findUniqueOrThrow({ where: { id: entry.appointmentId } });
    assert.equal(visit.diagnosis, null); assert.equal(visit.status, "IN_CONSULTATION");
  } finally { await x.close(); }
});

test("clinical admission, canonical changes, audit and mapping roll back together on storage failure", async () => {
  const x = await createQueueFixture();
  try {
    const result = await command(x, "ARRIVE", { appointmentId: x.arrivalIds[0] }), f = await upload(x);
    let reached = false;
    const database = x.cloud.prisma.$extends({ query: { lanApplicationMapping: { async create({ args, query }) { reached = true; await query(args); throw new Error("Synthetic clinical mapping failure"); } } } });
    await assert.rejects(createClinicalApplication({ database, storage: f.storage })(x.expected), /Synthetic clinical mapping failure/); assert.equal(reached, true);
    assert.equal(await x.cloud.prisma.lanReconciliationWrite.count(), 0); assert.equal(await x.cloud.prisma.lanApplicationMapping.count(), 0);
    assert.equal(await x.cloud.prisma.queue.count({ where: { id: result.result.entryId } }), 0);
    assert.equal((await x.cloud.prisma.appointment.findUniqueOrThrow({ where: { id: x.arrivalIds[0] } })).status, "CONFIRMED");
    assert.equal((await x.cloud.prisma.lanApplicationWork.findFirstOrThrow()).state, "RECEIVED");
    await f.apply(x.expected); assert.equal(await x.cloud.prisma.queue.count({ where: { id: result.result.entryId } }), 1);
  } finally { await x.close(); }
});

test("an outage can create the day's first canonical queue session exactly once", async () => {
  const x = await createQueueFixture({ beforePrepare: async ({ cloud, f }) => {
    await cloud.prisma.queue.deleteMany({ where: { queueSessionId: f.ids.session } });
    await cloud.prisma.queueSession.delete({ where: { id: f.ids.session } });
  } });
  try {
    const arrived = await command(x, "ARRIVE", { appointmentId: x.arrivalIds[0] }), f = await upload(x);
    await f.apply(x.expected); await f.apply(x.expected);
    const session = await x.cloud.prisma.queueSession.findUniqueOrThrow({ where: { id: x.expected.scopeId } });
    assert.equal(session.lastIssuedNumber, 1);
    assert.equal((await x.cloud.prisma.queue.findUniqueOrThrow({ where: { id: arrived.result.entryId } })).queueSessionId, session.id);
    assert.equal((await x.cloud.prisma.lanApplicationWork.findFirstOrThrow()).state, "APPLIED");
  } finally { await x.close(); }
});

test("changed diagnoses and day-expiry housekeeping are retained for review while an unrelated arrival can still apply", async () => {
  const x = await createQueueFixture();
  try {
    const { entry } = await clinicalVisit(x);
    const arrived = await command(x, "ARRIVE", { appointmentId: x.arrivalIds[0] }), f = await upload(x);
    // Deliberately emulate already-divergent restored data with migration-owner
    // access in this disposable database. Ordinary runtime writes remain fenced.
    await x.cloud.client.query('ALTER TABLE "Appointment" DISABLE TRIGGER "LanFence_row"');
    try { await x.cloud.prisma.appointment.update({ where: { id: entry.appointmentId }, data: { diagnosis: "Synthetic competing diagnosis", status: "EXPIRED" } }); }
    finally { await x.cloud.client.query('ALTER TABLE "Appointment" ENABLE TRIGGER "LanFence_row"'); }
    await f.apply(x.expected);
    const visit = await x.cloud.prisma.appointment.findUniqueOrThrow({ where: { id: entry.appointmentId } });
    assert.equal(visit.diagnosis, "Synthetic competing diagnosis"); assert.equal(visit.status, "EXPIRED");
    const works = await x.cloud.prisma.lanApplicationWork.findMany({ include: { receipt: true }, orderBy: { receipt: { sequence: "asc" } } });
    assert.equal(works[0].state, "REVIEW"); assert.equal(works[0].lastErrorCode, "PREPARED_RECORD_CHANGED");
    assert.equal(works[3].state, "WAITING"); assert.equal(works[4].state, "APPLIED");
    assert.equal(await x.cloud.prisma.queue.count({ where: { id: arrived.result.entryId } }), 1);
    assert.equal(await x.cloud.prisma.auditTrail.count({ where: { action: "LAN_CLINICAL_APPLIED" } }), 1);
  } finally { await x.close(); }
});

test("a conflicting canonical queue number is never silently renumbered or partially imported", async () => {
  const x = await createQueueFixture();
  try {
    const arrived = await command(x, "ARRIVE", { appointmentId: x.arrivalIds[0] }), f = await upload(x);
    await x.cloud.client.query('ALTER TABLE "QueueEntry" DISABLE TRIGGER "LanFence_row"');
    let collision;
    try { collision = await x.cloud.prisma.queue.create({ data: { queueSessionId: x.f.ids.session, patientId: x.walkInPatientId,
      queueNumber: arrived.result.queueNumber, createdById: x.actors.secretary.userId } }); }
    finally { await x.cloud.client.query('ALTER TABLE "QueueEntry" ENABLE TRIGGER "LanFence_row"'); }
    await f.apply(x.expected);
    assert.equal((await x.cloud.prisma.lanApplicationWork.findFirstOrThrow()).state, "REVIEW");
    assert.equal(await x.cloud.prisma.queue.count({ where: { id: arrived.result.entryId } }), 0);
    assert.equal(await x.cloud.prisma.queue.count({ where: { id: collision.id, queueNumber: arrived.result.queueNumber } }), 1);
    assert.equal((await x.cloud.prisma.appointment.findUniqueOrThrow({ where: { id: x.arrivalIds[0] } })).status, "CONFIRMED");
    assert.equal(await x.cloud.prisma.lanReconciliationWrite.count(), 0);
  } finally { await x.close(); }
});

test("a retained receipt cannot authorize arbitrary rows, wrong hashes, another transaction or an unmapped write", async () => {
  const x = await createQueueFixture();
  try {
    await command(x, "ARRIVE", { appointmentId: x.arrivalIds[0] }); await upload(x);
    const receipt = await x.cloud.prisma.lanOperationReceipt.findFirstOrThrow();
    const beforeHash = await rowHash(x.cloud.prisma, "Appointment", x.arrivalIds[0]);
    const admission = { receiptId: receipt.id, tableName: "Appointment", entityId: x.arrivalIds[0], beforeHash, afterHash: "0".repeat(64) };
    await assert.rejects(x.cloud.prisma.$transaction(async tx => {
      await tx.lanReconciliationWrite.create({ data: admission });
      await tx.appointment.update({ where: { id: x.arrivalIds[0] }, data: { status: "CANCELLED" } });
    }), /CLINIC_SCOPE_PAUSED/);
    await assert.rejects(x.cloud.prisma.lanReconciliationWrite.create({ data: { ...admission, ownerXid: "0" } }), /sealed reconciliation/);
    await assert.rejects(x.cloud.prisma.lanReconciliationWrite.create({ data: { ...admission, afterHash: beforeHash } }), /atomic application and mapping/);
    await assert.rejects(x.cloud.prisma.lanReconciliationWrite.create({ data: { ...admission, afterHash: null } }));
    assert.equal(await x.cloud.prisma.lanReconciliationWrite.count(), 0);
    assert.equal((await x.cloud.prisma.appointment.findUniqueOrThrow({ where: { id: x.arrivalIds[0] } })).status, "CONFIRMED");
    assert.equal((await x.cloud.prisma.lanApplicationWork.findFirstOrThrow()).state, "RECEIVED");
  } finally { await x.close(); }
});
