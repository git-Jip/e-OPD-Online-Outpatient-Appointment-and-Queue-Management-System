import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { withOfflineTestDatabase } from "./support/offline-test-database.js";
import { preparationFixture, proof } from "./support/offline-preparation-fixtures.js";
import { projectOfflineDataset } from "../../src/services/offlineSnapshotService.js";
import { createOfflineCaptureService } from "../../src/services/offlineCaptureService.js";
import { createOfflineDiagnosisService, evaluateOfflineDiagnosisDraft } from "../../src/services/offlineDiagnosisService.js";
import { evaluateOfflineClinicalHistory } from "../../src/services/offlineHistoryFinalizationService.js";
import { hashOfflinePayload } from "../../src/security/offlineReceiptPolicy.js";
import { offlineDigest } from "../../src/security/offlineGrantCrypto.js";
import { compareOfflineLiveResume } from "../../src/services/offlineLiveResumeService.js";

const options = { applyCapture: true, applyPreparation: true, applyApplication: true, applyDiagnosisNotes: true };

async function fixture(database, { servingPointer = 7, withoutQueue = false } = {}) {
  const f = await preparationFixture(database, { projectDataset: projectOfflineDataset });
  await database.queueSession.update({ where: { id: f.clinic.queue.id }, data: { currentlyServingNumber: servingPointer } });
  if (withoutQueue) {
    await database.queue.delete({ where: { id: f.clinic.entry.id } });
    f.clinic.appointment = await database.appointment.update({ where: { id: f.clinic.appointment.id },
      data: { status: "CHECKED_IN" } });
  }
  await database.doctorServicePriceRule.create({ data: { doctorId: f.clinic.doctor.id,
    code: "OPD_SCHEDULE_CONSULTATION", category: "APPOINTMENT", name: "Synthetic consultation", amount: "750.25",
    createdById: f.auths.DOCTOR.userId, updatedById: f.auths.DOCTOR.userId } });
  const second = await database.user.create({ data: { email: `${randomUUID()}@offline.test.invalid`,
    roleId: f.clinic.users.PATIENT.roleId, termsAcceptedAt: f.now, termsVersion: "offline-test",
    patient: { create: { firstName: "Second", lastName: "Patient", contactNumber: "09170000001",
      addressLine: "Synthetic test address", dateOfBirth: new Date("1992-01-01T00:00:00Z") } } },
  include: { patient: true } });
  const devices = {};
  for (const role of ["DOCTOR_SECRETARY", "DOCTOR"]) {
    const installed = await f.enroll(f.auths[role]);
    const prepared = await f.prepare(installed, role === "DOCTOR_SECRETARY" ? { patientIds: [second.patient.id] } : {});
    devices[role] = { ...installed, prepared, activated: await f.activate(installed, prepared) };
  }
  let now = f.now;
  let failAfterEffect = false;
  const adapters = { "queue.history": async (tx, receipt, payload) => {
    const decision = await evaluateOfflineClinicalHistory(tx, receipt, payload);
    if (!failAfterEffect || decision.state !== "APPLIED") return decision;
    return { ...decision, effect: async (...args) => {
      await decision.effect(...args);
      throw new Error("Synthetic failure after canonical writes");
    } };
  }, "diagnosis.draft": evaluateOfflineDiagnosisDraft };
  const captures = createOfflineCaptureService({ database, keys: f.keys, clock: () => now, adapters });
  const notes = createOfflineDiagnosisService({ database, clock: () => now, adapters });
  const send = async (role, kind, payload, actionId = randomUUID()) => {
    const installed = devices[role];
    const action = { deviceId: installed.device.deviceId, grantId: installed.prepared.result.grantId,
      actionId, kind, formatVersion: 1, capturedAt: f.now.toISOString(), payload };
    return captures.receive(f.auths[role], { ...action, grant: installed.activated.grant,
      signature: proof(installed.pair, { purpose: "eopd:offline:action", action }) });
  };
  const history = (patientId, { existing = false, events = ["FINISHED"], localConsultationId = randomUUID(),
    revision = 1, baseHistoryHash = null } = {}) => ({
    localConsultationId, revision, baseRevision: revision - 1, baseHistoryHash,
    claimId: devices.DOCTOR_SECRETARY.activated.claimId, doctorId: f.clinic.doctor.id,
    clinicDate: "2026-10-19", patientId,
    appointmentId: existing ? f.clinic.appointment.id : null,
    queueEntryId: existing ? f.clinic.entry.id : null,
    baseAppointmentUpdatedAt: existing ? f.clinic.appointment.updatedAt.toISOString() : null,
    baseQueueUpdatedAt: existing ? f.clinic.entry.updatedAt.toISOString() : null,
    provisionalLabel: existing ? null : "Temporary 1",
    events: events.map((type, index) => ({ sequence: index + 1, type, occurredAt: f.now.toISOString() })),
  });
  return { ...f, second: second.patient, devices, captures, notes, send, history,
    later: () => { now = new Date(f.now.getTime() + 60_000); },
    failAfterEffect: (value) => { failAfterEffect = value; } };
}

test("prepared visit applies only with its doctor draft and preserves official queue identity", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database, { servingPointer: null });
    const history = f.history(f.clinic.patient.id, { existing: true });
    const first = await f.send("DOCTOR_SECRETARY", "queue.history", history);
    assert.equal(first.state, "WAITING_DEPENDENCY");
    assert.equal((await database.appointment.findUniqueOrThrow({ where: { id: f.clinic.appointment.id } })).status, "IN_CONSULTATION");
    const draft = { doctorId: f.clinic.doctor.id, appointmentId: f.clinic.appointment.id,
      baseAppointmentUpdatedAt: f.clinic.appointment.updatedAt.toISOString(),
      baseDiagnosisHash: offlineDigest(f.clinic.appointment.diagnosis), diagnosis: "Doctor's final offline diagnosis" };
    await f.send("DOCTOR", "diagnosis.draft", draft);
    const receipt = await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: first.receiptId } });
    const appointment = await database.appointment.findUniqueOrThrow({ where: { id: f.clinic.appointment.id } });
    const queue = await database.queue.findUniqueOrThrow({ where: { id: f.clinic.entry.id } });
    assert.equal(receipt.state, "APPLIED");
    assert.equal(appointment.status, "COMPLETED");
    assert.equal(appointment.diagnosis, draft.diagnosis);
    assert.equal(queue.status, "COMPLETED");
    assert.equal(queue.queueNumber, 7);
    assert.equal((await database.queueSession.findUniqueOrThrow({ where: { id: f.clinic.queue.id } })).lastIssuedNumber, 7);
    assert.equal(await database.notification.count({ where: { appointmentId: appointment.id, createdAt: { gt: f.now } } }), 0);
    assert.equal((await f.send("DOCTOR_SECRETARY", "queue.history", history, first.actionId)).state, "APPLIED");
    assert.equal((await f.send("DOCTOR_SECRETARY", "queue.history", history)).state, "NEEDS_REVIEW");
  }, options);
});

test("new prepared-patient visit waits for exact note, applies once and resolves covered revisions", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const localConsultationId = randomUUID();
    const events = ["REGISTERED", "CALLED", "SERVING", "FINISHED"];
    let previous = null;
    const receipts = [];
    for (let revision = 1; revision <= events.length; revision += 1) {
      const payload = f.history(f.second.id, { events: events.slice(0, revision), localConsultationId,
        revision, baseHistoryHash: previous ? hashOfflinePayload(previous) : null });
      receipts.push(await f.send("DOCTOR_SECRETARY", "queue.history", payload));
      previous = payload;
    }
    assert.equal(receipts.at(-1).state, "WAITING_DEPENDENCY");
    assert.equal(await database.appointment.count({ where: { patientId: f.second.id } }), 0);
    f.later();
    const noteInput = { submissionId: randomUUID(), diagnosis: "Doctor's post-sync diagnosis",
      consultedAt: f.now.toISOString() };
    const note = await f.notes.create(f.auths.DOCTOR, receipts.at(-1).receiptId, noteInput);
    const applied = await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: receipts.at(-1).receiptId } });
    assert.equal(applied.state, "APPLIED");
    assert.equal((await f.notes.create(f.auths.DOCTOR, receipts.at(-1).receiptId, noteInput)).noteId, note.noteId);
    await assert.rejects(() => f.notes.create(f.auths.DOCTOR, receipts.at(-1).receiptId,
      { ...noteInput, submissionId: randomUUID(), diagnosis: "Late conflicting note" }),
    (error) => error.details?.code === "OFFLINE_HISTORY_NOT_AVAILABLE");
    assert.equal(applied.canonicalPatientId, f.second.id);
    assert.equal((await database.queue.findUniqueOrThrow({ where: { id: applied.canonicalQueueEntryId } })).queueNumber, 8);
    assert.equal((await database.appointment.findUniqueOrThrow({ where: { id: applied.canonicalAppointmentId } })).status, "COMPLETED");
    assert.equal((await database.queueSession.findUniqueOrThrow({ where: { id: f.clinic.queue.id } })).currentlyServingNumber, 7);
    for (const predecessor of receipts.slice(0, -1)) {
      const row = await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: predecessor.receiptId } });
      assert.equal(row.state, "RESOLVED");
      assert.equal(row.resolvedByReceiptId, applied.id);
      assert.equal(row.canonicalAppointmentId, applied.canonicalAppointmentId);
    }
    assert.equal(await database.appointment.count({ where: { patientId: f.second.id } }), 1);
  }, options);
});

test("same-row serving pointer blocks historical completion and leaves all canonical rows unchanged", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const history = await f.send("DOCTOR_SECRETARY", "queue.history", f.history(f.clinic.patient.id, { existing: true }));
    const draft = { doctorId: f.clinic.doctor.id, appointmentId: f.clinic.appointment.id,
      baseAppointmentUpdatedAt: f.clinic.appointment.updatedAt.toISOString(),
      baseDiagnosisHash: offlineDigest(f.clinic.appointment.diagnosis), diagnosis: "Doctor diagnosis" };
    await f.send("DOCTOR", "diagnosis.draft", draft);
    assert.equal((await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: history.receiptId } })).state, "NEEDS_REVIEW");
    assert.equal((await database.appointment.findUniqueOrThrow({ where: { id: f.clinic.appointment.id } })).status, "IN_CONSULTATION");
    assert.equal((await database.queue.findUniqueOrThrow({ where: { id: f.clinic.entry.id } })).status, "SERVING");
    assert.equal((await database.queueSession.findUniqueOrThrow({ where: { id: f.clinic.queue.id } })).currentlyServingNumber, 7);
  }, options);
});

test("unfinished local queue stays staged and exposes a fresh comparison without replaying serve", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database, { servingPointer: null });
    const captured = await f.send("DOCTOR_SECRETARY", "queue.history", f.history(f.second.id, { events: ["REGISTERED"] }));
    assert.equal(captured.state, "WAITING_DEPENDENCY");
    const proposal = await compareOfflineLiveResume(database, captured.receiptId, f.auths.DOCTOR_SECRETARY.userId);
    assert.equal(proposal.state, "PROPOSAL");
    assert.equal(proposal.localStatus, "REGISTERED");
    assert.equal(await database.appointment.count({ where: { patientId: f.second.id } }), 0);
    await database.queueSession.update({ where: { id: f.clinic.queue.id }, data: { status: "CLOSED" } });
    assert.equal((await compareOfflineLiveResume(database, captured.receiptId, f.auths.DOCTOR_SECRETARY.userId)).state, "NEEDS_REVIEW");
  }, options);
});

test("doctor-first evidence finalizes an existing visit without a queue using one server number", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database, { servingPointer: null, withoutQueue: true });
    const draft = { doctorId: f.clinic.doctor.id, appointmentId: f.clinic.appointment.id,
      baseAppointmentUpdatedAt: f.clinic.appointment.updatedAt.toISOString(),
      baseDiagnosisHash: offlineDigest(f.clinic.appointment.diagnosis), diagnosis: "Doctor-first diagnosis" };
    await f.send("DOCTOR", "diagnosis.draft", draft);
    const payload = { ...f.history(f.clinic.patient.id, { existing: true,
      events: ["REGISTERED", "CALLED", "SERVING", "FINISHED"] }),
    queueEntryId: null, baseQueueUpdatedAt: null };
    const received = await f.send("DOCTOR_SECRETARY", "queue.history", payload);
    assert.equal(received.state, "NEEDS_REVIEW");
    // A cumulative history requires every immutable predecessor. Add them to
    // prove out-of-order delivery wakes the final receipt safely.
    const localConsultationId = randomUUID();
    const events = ["REGISTERED", "CALLED", "SERVING", "FINISHED"];
    const parts = [];
    for (let index = 0; index < events.length; index += 1) {
      const previous = parts.at(-1);
      parts.push({ ...payload, localConsultationId, revision: index + 1, baseRevision: index,
        baseHistoryHash: previous ? hashOfflinePayload(previous) : null,
        events: payload.events.slice(0, index + 1) });
    }
    // The earlier divergent local identity above is preserved for review; the
    // exact second identity is independent and may complete.
    const last = await f.send("DOCTOR_SECRETARY", "queue.history", parts[3]);
    assert.equal(last.state, "WAITING_DEPENDENCY");
    for (const part of parts.slice(0, 3)) await f.send("DOCTOR_SECRETARY", "queue.history", part);
    const applied = await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: last.receiptId } });
    assert.equal(applied.state, "APPLIED");
    assert.equal(applied.canonicalAppointmentId, f.clinic.appointment.id);
    assert.equal((await database.queue.findUniqueOrThrow({ where: { id: applied.canonicalQueueEntryId } })).queueNumber, 8);
    assert.equal((await database.queueSession.findUniqueOrThrow({ where: { id: f.clinic.queue.id } })).lastIssuedNumber, 8);
  }, options);
});

test("failure after canonical writes rolls back appointment, queue and acknowledgements; retry converges", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const localConsultationId = randomUUID();
    const events = ["REGISTERED", "CALLED", "SERVING", "FINISHED"];
    let previous = null;
    let last;
    for (let revision = 1; revision <= events.length; revision += 1) {
      const payload = f.history(f.second.id, { events: events.slice(0, revision), localConsultationId,
        revision, baseHistoryHash: previous ? hashOfflinePayload(previous) : null });
      last = await f.send("DOCTOR_SECRETARY", "queue.history", payload);
      previous = payload;
    }
    f.later();
    f.failAfterEffect(true);
    const body = { submissionId: randomUUID(), diagnosis: "Retained doctor's note", consultedAt: f.now.toISOString() };
    const first = await f.notes.create(f.auths.DOCTOR, last.receiptId, body);
    assert.equal(first.reevaluationPending, true);
    assert.equal(await database.appointment.count({ where: { patientId: f.second.id } }), 0);
    assert.equal((await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: last.receiptId } })).state,
      "WAITING_DEPENDENCY");
    assert.equal((await database.queueSession.findUniqueOrThrow({ where: { id: f.clinic.queue.id } })).lastIssuedNumber, 7);
    f.failAfterEffect(false);
    const retry = await f.notes.create(f.auths.DOCTOR, last.receiptId, body);
    assert.equal(retry.noteId, first.noteId);
    assert.equal((await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: last.receiptId } })).state, "APPLIED");
    assert.equal(await database.appointment.count({ where: { patientId: f.second.id } }), 1);
  }, options);
});

test("online cancellation after capture forces review instead of reviving the visit", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database, { servingPointer: null });
    const history = await f.send("DOCTOR_SECRETARY", "queue.history", f.history(f.clinic.patient.id, { existing: true }));
    await database.appointment.update({ where: { id: f.clinic.appointment.id }, data: { status: "CANCELLED" } });
    const draft = { doctorId: f.clinic.doctor.id, appointmentId: f.clinic.appointment.id,
      baseAppointmentUpdatedAt: f.clinic.appointment.updatedAt.toISOString(),
      baseDiagnosisHash: offlineDigest(f.clinic.appointment.diagnosis), diagnosis: "Delayed doctor diagnosis" };
    await f.send("DOCTOR", "diagnosis.draft", draft);
    assert.equal((await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: history.receiptId } })).state, "NEEDS_REVIEW");
    assert.equal((await database.appointment.findUniqueOrThrow({ where: { id: f.clinic.appointment.id } })).status, "CANCELLED");
    assert.equal((await database.queue.findUniqueOrThrow({ where: { id: f.clinic.entry.id } })).status, "SERVING");
  }, options);
});

test("valid finished evidence may be imported after the queue closes without reopening it", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const localConsultationId = randomUUID();
    const events = ["REGISTERED", "CALLED", "SERVING", "FINISHED"];
    let previous = null;
    let last;
    for (let revision = 1; revision <= events.length; revision += 1) {
      const payload = f.history(f.second.id, { events: events.slice(0, revision), localConsultationId,
        revision, baseHistoryHash: previous ? hashOfflinePayload(previous) : null });
      last = await f.send("DOCTOR_SECRETARY", "queue.history", payload);
      previous = payload;
    }
    await database.queueSession.update({ where: { id: f.clinic.queue.id }, data: { status: "CLOSED" } });
    f.later();
    await f.notes.create(f.auths.DOCTOR, last.receiptId, { submissionId: randomUUID(),
      diagnosis: "Completed before clinic closure", consultedAt: f.now.toISOString() });
    const session = await database.queueSession.findUniqueOrThrow({ where: { id: f.clinic.queue.id } });
    assert.equal(session.status, "CLOSED");
    assert.equal(session.currentlyServingNumber, 7);
    assert.equal(session.lastIssuedNumber, 8);
    assert.equal((await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: last.receiptId } })).state, "APPLIED");
  }, options);
});
