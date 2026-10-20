import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { withOfflineTestDatabase } from "./support/offline-test-database.js";
import { preparationFixture, proof } from "./support/offline-preparation-fixtures.js";
import { projectOfflineDataset } from "../../src/services/offlineSnapshotService.js";
import { createOfflineCaptureService } from "../../src/services/offlineCaptureService.js";
import { createOfflineDiagnosisService, evaluateOfflineDiagnosisDraft, selectCheckedDiagnosisForHistory } from "../../src/services/offlineDiagnosisService.js";
import { offlineDigest } from "../../src/security/offlineGrantCrypto.js";
import { hashOfflinePayload } from "../../src/security/offlineReceiptPolicy.js";
import { runSerializableTransaction } from "../../src/common/utils/transaction.js";
import { evaluateOfflineClinicalHistory } from "../../src/services/offlineHistoryFinalizationService.js";
import { applyOfflineCapture, readOfflineStagedPayload } from "../../src/services/offlineCaptureApplicationService.js";
import { transitionOfflineActionReceipt } from "../../src/services/offlineActionReceiptService.js";
import { snapshotOfflineOnlineData } from "./support/offline-authority-fixtures.js";

const options = { applyCapture: true, applyPreparation: true, applyApplication: true, applyDiagnosisNotes: true };
const fails = (call, code) => assert.rejects(call, (error) => error.details?.code === code);

async function fixture(database) {
  const f = await preparationFixture(database, { projectDataset: projectOfflineDataset });
  await database.doctorServicePriceRule.create({ data: { doctorId: f.clinic.doctor.id,
    code: "OPD_SCHEDULE_CONSULTATION", category: "APPOINTMENT", name: "Synthetic consultation", amount: "750.25",
    createdById: f.auths.DOCTOR.userId, updatedById: f.auths.DOCTOR.userId } });
  const newPatientUser = await database.user.create({ data: { email: `${randomUUID()}@offline.test.invalid`,
    roleId: f.clinic.users.PATIENT.roleId, termsAcceptedAt: f.now, termsVersion: "offline-test",
    patient: { create: { firstName: "Second", lastName: "Patient", contactNumber: "09170000001",
      addressLine: "Synthetic test address", dateOfBirth: new Date("1992-01-01T00:00:00Z") } } }, include: { patient: true } });
  const devices = {};
  for (const role of ["DOCTOR_SECRETARY", "DOCTOR"]) {
    const device = await f.enroll(f.auths[role]);
    const prepared = await f.prepare(device, role === "DOCTOR_SECRETARY" ? { patientIds: [newPatientUser.patient.id] } : {});
    devices[role] = { ...device, prepared, activated: await f.activate(device, prepared) };
  }
  let now = f.now;
  const adapters = { "diagnosis.draft": evaluateOfflineDiagnosisDraft };
  const captures = createOfflineCaptureService({ database, keys: f.keys, clock: () => now, adapters });
  const notes = createOfflineDiagnosisService({ database, clock: () => now, adapters });
  const send = async (role, kind, payload) => {
    const installed = devices[role];
    const action = { deviceId: installed.device.deviceId, grantId: installed.prepared.result.grantId,
      actionId: randomUUID(), kind, formatVersion: 1, capturedAt: f.now.toISOString(), payload };
    const body = { ...action, grant: installed.activated.grant,
      signature: proof(installed.pair, { purpose: "eopd:offline:action", action }) };
    return captures.receive(f.auths[role], body);
  };
  const historyPayload = (patientId, { existing = false } = {}) => ({
    localConsultationId: randomUUID(), revision: 1, baseRevision: 0, baseHistoryHash: null,
    claimId: devices.DOCTOR_SECRETARY.activated.claimId, doctorId: f.clinic.doctor.id,
    clinicDate: "2026-10-19", patientId,
    appointmentId: existing ? f.clinic.appointment.id : null,
    queueEntryId: existing ? f.clinic.entry.id : null,
    baseAppointmentUpdatedAt: existing ? f.clinic.appointment.updatedAt.toISOString() : null,
    baseQueueUpdatedAt: existing ? f.clinic.entry.updatedAt.toISOString() : null,
    provisionalLabel: existing ? null : "Temporary 1",
    events: ["REGISTERED", "CALLED", "SERVING", "FINISHED"].map((type, index) =>
      ({ sequence: index + 1, type, occurredAt: f.now.toISOString() })),
  });
  return { ...f, devices, captures, notes, send, historyPayload, newPatient: newPatientUser.patient,
    setTime: (value) => { now = value; } };
}

test("doctor history-note migration is additive, reversible while empty and preserves clinical evidence", async () => {
  await withOfflineTestDatabase(async ({ database, sql, rollbackDiagnosisNotes, diagnosisNotesMigrationSql, verifySchema }) => {
    const f = await fixture(database);
    const before = await snapshotOfflineOnlineData(sql);
    await verifySchema();
    await rollbackDiagnosisNotes();
    await sql.query(diagnosisNotesMigrationSql);
    await verifySchema();
    assert.deepEqual(await snapshotOfflineOnlineData(sql), before);
    const history = await f.send("DOCTOR_SECRETARY", "queue.history", f.historyPayload(f.newPatient.id));
    f.setTime(new Date(f.now.getTime() + 60_000));
    await f.notes.create(f.auths.DOCTOR, history.receiptId, { submissionId: randomUUID(),
      diagnosis: "Doctor's original note", consultedAt: f.now.toISOString() });
    assert.equal(await database.offlineHistoryDiagnosisNote.count(), 1);
    await assert.rejects(rollbackDiagnosisNotes(), /Cannot roll back retained doctor history notes/);
    await assert.rejects(database.offlineHistoryDiagnosisNote.deleteMany());
    assert.deepEqual(await snapshotOfflineOnlineData(sql), before);
  }, options);
});

test("only the assigned doctor can document an exact synced secretary history and all originals survive", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const foreignClerkId = `user_${randomUUID()}`;
    const foreignUser = await database.user.create({ data: { email: `${randomUUID()}@offline.test.invalid`,
      firebaseUid: `clerk:${foreignClerkId}`, roleId: f.clinic.users.DOCTOR.roleId,
      termsAcceptedAt: f.now, termsVersion: "offline-test", doctor: { create: {
        firstName: "Foreign", lastName: "Doctor", specialization: "Test", contactNumber: randomUUID().slice(0, 20),
        licenseNumber: randomUUID(),
      } } } });
    await database.userMfaFactor.create({ data: { userId: foreignUser.id, confirmedAt: f.now,
      secretEnvelope: "test-only-encrypted-secret" } });
    await database.userMfaSession.create({ data: { userId: foreignUser.id, clerkSessionId: "sess_offline_preparation_tests",
      factorVersion: 1, verifiedAt: f.now, stepUpAt: f.now, expiresAt: new Date(f.now.getTime() + 43_200_000) } });
    const foreignAuth = { userId: foreignUser.id, role: "DOCTOR", clerkUserId: foreignClerkId,
      clerkSessionId: "sess_offline_preparation_tests" };
    assert.deepEqual(await f.notes.list(f.auths.DOCTOR), []);
    const history = await f.send("DOCTOR_SECRETARY", "queue.history", f.historyPayload(f.newPatient.id));
    const listed = await f.notes.list(f.auths.DOCTOR);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].historyId, history.receiptId);
    assert.equal(listed[0].patientId, f.newPatient.id);
    assert.deepEqual(await f.notes.list(foreignAuth), []);
    f.setTime(new Date(f.now.getTime() + 60_000));
    const submissionId = randomUUID();
    const body = { submissionId, diagnosis: "Doctor's original post-sync note", consultedAt: f.now.toISOString() };
    await fails(() => f.notes.create(f.auths.DOCTOR_SECRETARY, history.receiptId, body), "OFFLINE_DOCTOR_ONLY");
    await fails(() => f.notes.create(foreignAuth, history.receiptId, body), "OFFLINE_HISTORY_NOT_AVAILABLE");
    await fails(() => f.notes.create(f.auths.DOCTOR, randomUUID(), body), "OFFLINE_HISTORY_NOT_AVAILABLE");
    await fails(() => f.notes.create(f.auths.DOCTOR, history.receiptId,
      { ...body, consultedAt: "2026-10-18T01:00:00.000Z" }), "OFFLINE_CONSULTATION_TIME_INVALID");
    await assert.rejects(f.notes.create(f.auths.DOCTOR, history.receiptId, { ...body, diagnosis: "x" }), { name: "ZodError" });
    const first = await f.notes.create(f.auths.DOCTOR, history.receiptId, body);
    const versionAfterFirst = (await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: history.receiptId } })).updatedAt;
    const retry = await f.notes.create(f.auths.DOCTOR, history.receiptId, body);
    assert.equal(first.noteId, retry.noteId);
    assert.equal((await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: history.receiptId } })).updatedAt.getTime(),
      versionAfterFirst.getTime());
    assert.notEqual(first.consultedAt, first.authoredAt);
    assert.equal(await database.offlineHistoryDiagnosisNote.count(), 1);
    await fails(() => f.notes.create(f.auths.DOCTOR, history.receiptId,
      { ...body, diagnosis: "Changed under the same submission" }), "OFFLINE_DIAGNOSIS_SUBMISSION_CHANGED");
    const staged = await database.offlineConsultationHistory.findUniqueOrThrow({ where: { receiptId: history.receiptId }, include: { receipt: true } });
    assert.equal((await selectCheckedDiagnosisForHistory(database, staged)).state, "READY");
    await database.user.update({ where: { id: f.auths.DOCTOR.userId }, data: { status: "SUSPENDED" } });
    assert.equal((await selectCheckedDiagnosisForHistory(database, staged)).state, "NEEDS_REVIEW");
    await database.user.update({ where: { id: f.auths.DOCTOR.userId }, data: { status: "ACTIVE" } });
    await f.notes.create(f.auths.DOCTOR, history.receiptId, { ...body, submissionId: randomUUID(), diagnosis: "Conflicting second note" });
    assert.equal((await selectCheckedDiagnosisForHistory(database, staged)).state, "NEEDS_REVIEW");
    assert.equal(await database.offlineHistoryDiagnosisNote.count(), 2);
    assert.equal((await database.appointment.findUniqueOrThrow({ where: { id: f.clinic.appointment.id } })).diagnosis,
      f.clinic.appointment.diagnosis);
  }, options);
});

test("a same-day existing visit makes a secretary-only history ambiguous rather than guessed", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const history = await f.send("DOCTOR_SECRETARY", "queue.history", f.historyPayload(f.clinic.patient.id));
    const candidates = await f.notes.list(f.auths.DOCTOR);
    assert.equal(candidates.length, 1);
    assert.equal(candidates[0].needsAttention, true);
    f.setTime(new Date(f.now.getTime() + 60_000));
    await fails(() => f.notes.create(f.auths.DOCTOR, history.receiptId, { submissionId: randomUUID(),
      diagnosis: "Could belong to another same-day visit", consultedAt: f.now.toISOString() }),
    "OFFLINE_HISTORY_VISIT_AMBIGUOUS");
    assert.equal(await database.offlineHistoryDiagnosisNote.count(), 0);
  }, options);
});

test("a second doctor note makes an in-flight one-note finalization retry into review", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const base = f.historyPayload(f.newPatient.id);
    let previous = null;
    let final;
    for (let revision = 1; revision <= 4; revision++) {
      const payload = { ...base, revision, baseRevision: revision - 1,
        baseHistoryHash: previous ? hashOfflinePayload(previous) : null,
        events: base.events.slice(0, revision) };
      final = await f.send("DOCTOR_SECRETARY", "queue.history", payload);
      previous = payload;
    }
    f.setTime(new Date(f.now.getTime() + 60_000));
    await f.notes.create(f.auths.DOCTOR, final.receiptId, { submissionId: randomUUID(),
      diagnosis: "First doctor note", consultedAt: f.now.toISOString() });
    let signalRead;
    let releaseRead;
    const read = new Promise((resolve) => { signalRead = resolve; });
    const hold = new Promise((resolve) => { releaseRead = resolve; });
    let attempts = 0;
    const processing = runSerializableTransaction(database, async (tx) => {
      attempts++;
      const receipt = await tx.offlineActionReceipt.findUniqueOrThrow({ where: { id: final.receiptId } });
      const payload = await readOfflineStagedPayload(tx, receipt);
      const decision = await evaluateOfflineClinicalHistory(tx, receipt, payload);
      if (attempts === 1) { signalRead(decision); await hold; }
      const identity = { userId: receipt.ownerUserId, deviceId: receipt.deviceId, actionId: receipt.actionId };
      const now = new Date(f.now.getTime() + 120_000);
      if (decision.state === "APPLIED") {
        await applyOfflineCapture(tx, identity, decision.effect, { now });
      } else {
        await transitionOfflineActionReceipt(tx, { ...identity, actorUserId: receipt.ownerUserId,
          state: decision.state, reasonCode: decision.reasonCode, now });
      }
      return decision;
    }, { retryDelayMs: 10, transactionOptions: { timeout: 15000 } });
    try {
      assert.equal((await read).state, "APPLIED");
      await f.notes.create(f.auths.DOCTOR, final.receiptId, { submissionId: randomUUID(),
        diagnosis: "Conflicting second doctor note", consultedAt: f.now.toISOString() });
    } finally { releaseRead(); }
    const decision = await processing;
    assert.ok(attempts >= 2);
    assert.equal(decision.state, "NEEDS_REVIEW");
    assert.equal(decision.reasonCode, "OFFLINE_DIAGNOSIS_IDENTITY_CONFLICT");
    assert.equal((await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: final.receiptId } })).state,
      "NEEDS_REVIEW");
    assert.equal(await database.offlineHistoryDiagnosisNote.count({ where: { historyReceiptId: final.receiptId } }), 2);
    assert.equal(await database.appointment.count({ where: { patientId: f.newPatient.id } }), 0);
  }, options);
});

for (const order of ["doctor-first", "history-first"]) {
  test(`${order} prepared appointment evidence matches exactly without clinical completion`, async () => {
    await withOfflineTestDatabase(async ({ database }) => {
      const f = await fixture(database);
      const draft = { doctorId: f.clinic.doctor.id, appointmentId: f.clinic.appointment.id,
        baseAppointmentUpdatedAt: f.clinic.appointment.updatedAt.toISOString(),
        baseDiagnosisHash: offlineDigest(f.clinic.appointment.diagnosis), diagnosis: "Prepared doctor diagnosis" };
      const historyPayload = f.historyPayload(f.clinic.patient.id, { existing: true });
      let history;
      if (order === "doctor-first") {
        await f.send("DOCTOR", "diagnosis.draft", draft);
        history = await f.send("DOCTOR_SECRETARY", "queue.history", historyPayload);
      } else {
        history = await f.send("DOCTOR_SECRETARY", "queue.history", historyPayload);
        await f.send("DOCTOR", "diagnosis.draft", draft);
      }
      const staged = await database.offlineConsultationHistory.findUniqueOrThrow({ where: { receiptId: history.receiptId }, include: { receipt: true } });
      const match = await selectCheckedDiagnosisForHistory(database, staged);
      assert.equal(match.state, "READY");
      assert.equal(match.diagnosis, draft.diagnosis);
      assert.equal((await database.appointment.findUniqueOrThrow({ where: { id: f.clinic.appointment.id } })).diagnosis,
        f.clinic.appointment.diagnosis);
      await database.appointment.update({ where: { id: f.clinic.appointment.id }, data: { diagnosis: "Changed online" } });
      assert.equal((await selectCheckedDiagnosisForHistory(database, staged)).state, "NEEDS_REVIEW");
    }, options);
  });
}
