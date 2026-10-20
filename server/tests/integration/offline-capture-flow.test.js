import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { withOfflineTestDatabase } from "./support/offline-test-database.js";
import { preparationFixture, proof, keyPair } from "./support/offline-preparation-fixtures.js";
import { projectOfflineDataset } from "../../src/services/offlineSnapshotService.js";
import { createOfflineCaptureService } from "../../src/services/offlineCaptureService.js";
import { applyOfflineCapture } from "../../src/services/offlineCaptureApplicationService.js";
import { sampleRegistration, createSyntheticPatientEffect } from "./support/offline-capture-fixtures.js";
import { offlineDigest } from "../../src/security/offlineGrantCrypto.js";
import { seedOfflineClinic, snapshotOfflineOnlineData } from "./support/offline-authority-fixtures.js";

const options = { applyCapture: true, applyPreparation: true, applyApplication: true };
const rejectsCode = (run, code) => assert.rejects(run, (e) => e.details?.code === code);
async function fixture(database) {
  const f = await preparationFixture(database, { projectDataset: projectOfflineDataset });
  const rate = await database.doctorServicePriceRule.create({ data: { doctorId: f.clinic.doctor.id, code: "OPD_SCHEDULE_CONSULTATION",
    category: "APPOINTMENT", name: "Synthetic consultation", amount: "750.25", createdById: f.auths.DOCTOR.userId, updatedById: f.auths.DOCTOR.userId } });
  let at = f.now;
  const service = createOfflineCaptureService({ database, keys: f.keys, clock: () => at });
  const installed = {};
  for (const role of ["OPD_STAFF", "DOCTOR", "DOCTOR_SECRETARY"]) {
    const device = await f.enroll(f.auths[role]);
    const prepared = await f.prepare(device);
    installed[role] = { ...device, prepared, activated: await f.activate(device, prepared) };
  }
  const snapshot = { rateRuleId: rate.id, rateUpdatedAt: rate.updatedAt.toISOString(), rateAmountCentavos: 75025,
    lineItems: [], subtotalCentavos: 75025, discountCentavos: 0, amountDueCentavos: 75025 };
  const billActionId = randomUUID();
  const historyActionId = randomUUID();
  const payloads = {
    "patient.registration": sampleRegistration(),
    "diagnosis.draft": { doctorId: f.clinic.doctor.id, appointmentId: f.clinic.appointment.id,
      baseAppointmentUpdatedAt: f.clinic.appointment.updatedAt.toISOString(), baseDiagnosisHash: offlineDigest(f.clinic.appointment.diagnosis), diagnosis: "Synthetic offline diagnosis" },
    "queue.history": { localConsultationId: randomUUID(), revision: 1, baseRevision: 0, baseHistoryHash: null,
      claimId: installed.DOCTOR_SECRETARY.activated.claimId, doctorId: f.clinic.doctor.id, clinicDate: "2026-10-19", patientId: f.clinic.patient.id,
      appointmentId: f.clinic.appointment.id, queueEntryId: f.clinic.entry.id,
      baseAppointmentUpdatedAt: f.clinic.appointment.updatedAt.toISOString(), baseQueueUpdatedAt: f.clinic.entry.updatedAt.toISOString(),
      provisionalLabel: null, events: [{ sequence: 1, type: "FINISHED", occurredAt: f.now.toISOString() }] },
    "bill.draft": { doctorId: f.clinic.doctor.id, historyActionId, appointmentId: null, snapshot },
    "cash.capture": { doctorId: f.clinic.doctor.id, billActionId, existingPaymentId: null, billRevision: null, snapshot,
      amountCollectedCentavos: 75025, method: "CASH", collectedAt: f.now.toISOString(), paperReceiptReference: "PRIVATE-PAPER-ONLY" },
  };
  const body = (role, kind, payload = payloads[kind], overrides = {}) => {
    const i = installed[role];
    const action = { deviceId: i.device.deviceId, grantId: i.prepared.result.grantId, actionId: kind === "bill.draft" ? billActionId
      : kind === "queue.history" ? historyActionId : randomUUID(), kind, formatVersion: 1, capturedAt: f.now.toISOString(), payload, ...overrides };
    return { ...action, grant: i.activated.grant, signature: proof(i.pair, { purpose: "eopd:offline:action", action }) };
  };
  return { ...f, service, installed, body, payloads, rate, setDeliveryTime: (value) => { at = value; } };
}

test("application cursor migration preserves existing authority/staging and refuses evidence loss", async () => {
  await withOfflineTestDatabase(async ({ database, sql, applicationMigrationSql, rollbackApplication, verifySchema }) => {
    await seedOfflineClinic(database);
    const before = await snapshotOfflineOnlineData(sql);
    await sql.query(applicationMigrationSql);
    await verifySchema({ includeApplication: true });
    assert.deepEqual(await snapshotOfflineOnlineData(sql), before);
    await rollbackApplication(); await sql.query(applicationMigrationSql);
    assert.deepEqual(await snapshotOfflineOnlineData(sql), before);
  }, { applyCapture: true, applyPreparation: true });
});

test("all five signed kinds are received independently without canonical clinical or payment effects", async (t) => {
  await withOfflineTestDatabase(async ({ database, sql, rollbackApplication }) => {
    const f = await fixture(database);
    const before = await snapshotOfflineOnlineData(sql);
    const results = {};
    for (const [kind, role] of [["cash.capture", "DOCTOR_SECRETARY"], ["queue.history", "DOCTOR_SECRETARY"],
      ["diagnosis.draft", "DOCTOR"], ["bill.draft", "DOCTOR_SECRETARY"], ["patient.registration", "OPD_STAFF"]]) {
      await t.test(`${kind} preserves evidence and exposes waiting rather than paid/completed`, async () => {
        const input = f.body(role, kind);
        const received = await f.service.receive(f.auths[role], input);
        assert.equal(received.state, "WAITING_DEPENDENCY");
        assert.equal(received.canonicalApplied, false);
        assert.equal(received.terminal, false);
        assert.ok(Object.values(received.canonical).every((id) => id === null));
        assert.equal(JSON.stringify(received).includes("PRIVATE-PAPER"), false);
        assert.equal(JSON.stringify(received).includes("Synthetic offline diagnosis"), false);
        results[kind] = { input, received, role };
      });
    }
    await t.test("expired-at-delivery originals remain acceptable and GET status never reevaluates", async () => {
      f.setDeliveryTime(new Date("2026-10-19T10:00:00Z"));
      const original = results["cash.capture"];
      const retry = await f.service.receive(f.auths.DOCTOR_SECRETARY, original.input);
      assert.equal(retry.receiptId, original.received.receiptId);
      const cursors = await database.offlineApplicationWork.findMany({ orderBy: [{ rootReceiptId: "asc" }, { receiptId: "asc" }] });
      assert.equal((await f.service.status(f.auths.DOCTOR_SECRETARY, { deviceId: original.input.deviceId, actionId: original.input.actionId })).state, "WAITING_DEPENDENCY");
      assert.deepEqual(await database.offlineApplicationWork.findMany({ orderBy: [{ rootReceiptId: "asc" }, { receiptId: "asc" }] }), cursors);
      await rejectsCode(f.service.status(f.auths.DOCTOR, { deviceId: original.input.deviceId, actionId: original.input.actionId }), "OFFLINE_RECEIPT_NOT_FOUND");
    });
    await t.test("canonical rows remain unchanged and pending cursor rollback is refused", async () => {
      assert.deepEqual(await snapshotOfflineOnlineData(sql), before);
      assert.equal(await database.offlineActionReceipt.count(), 5);
      await assert.rejects(rollbackApplication(), /preserve pending work/);
    });
  }, options);
});

test("foreign authority, device proof, entity scope, rate evidence and changed content fail safely", async (t) => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const input = f.body("DOCTOR", "diagnosis.draft");
    await f.service.receive(f.auths.DOCTOR, input);
    await t.test("roles, ownership and the installation proof cannot be supplied in the body", async () => {
      await assert.rejects(f.service.receive(f.auths.DOCTOR, { ...input, userId: f.auths.DOCTOR.userId }));
      await rejectsCode(f.service.receive(f.auths.OPD_STAFF, input), "OFFLINE_DEVICE_UNAVAILABLE");
      const alteredProof = { ...input, signature: proof(keyPair(), {}) };
      await rejectsCode(f.service.receive(f.auths.DOCTOR, alteredProof), "OFFLINE_DEVICE_PROOF_INVALID");
      await rejectsCode(f.service.receive(f.auths.DOCTOR, f.body("DOCTOR", "cash.capture")), "OFFLINE_ACTION_NOT_ALLOWED");
      await rejectsCode(f.service.receive(f.auths.DOCTOR, { ...input, grant: { ...input.grant, kid: "unknown" } }), "OFFLINE_GRANT_PROOF_INVALID");
    });
    await t.test("unprepared patients/visits, invented prices and replaced action content are rejected", async () => {
      await rejectsCode(f.service.receive(f.auths.DOCTOR, f.body("DOCTOR", "diagnosis.draft", { ...f.payloads["diagnosis.draft"], appointmentId: randomUUID() })), "OFFLINE_ENTITY_OUTSIDE_SCOPE");
      const rate = f.payloads["bill.draft"].snapshot;
      const tampered = { ...rate, rateAmountCentavos: rate.rateAmountCentavos + 1, subtotalCentavos: rate.subtotalCentavos + 1, amountDueCentavos: rate.amountDueCentavos + 1 };
      await rejectsCode(f.service.receive(f.auths.DOCTOR_SECRETARY, f.body("DOCTOR_SECRETARY", "bill.draft", { ...f.payloads["bill.draft"], snapshot: tampered })), "OFFLINE_RATE_EVIDENCE_MISMATCH");
      const replacement = f.body("DOCTOR", "diagnosis.draft", { ...f.payloads["diagnosis.draft"], diagnosis: "Replaced original" }, { actionId: input.actionId });
      await rejectsCode(f.service.receive(f.auths.DOCTOR, replacement), "OFFLINE_ACTION_CONTENT_MISMATCH");
      assert.equal((await database.offlineDiagnosisDraft.findFirstOrThrow()).diagnosis, "Synthetic offline diagnosis");
      assert.equal(await database.offlineActionReceipt.count(), 1);
    });
  }, options);
});

test("staging survives a processing crash and same-ID retry resumes without a second canonical effect", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const input = f.body("OPD_STAFF", "patient.registration");
    const crashed = createOfflineCaptureService({ database, keys: f.keys, clock: () => f.now,
      adapters: { "patient.registration": async () => { throw new Error("Synthetic crash after durable staging"); } } });
    await rejectsCode(crashed.receive(f.auths.OPD_STAFF, input), "OFFLINE_CAPTURE_STORAGE_UNAVAILABLE");
    assert.equal(await database.offlinePatientRegistrationDraft.count(), 1);
    const received = await database.offlineActionReceipt.findFirstOrThrow();
    assert.equal(received.state, "RECEIVED");
    const pending = await database.offlineApplicationWork.findFirstOrThrow();
    assert.ok(pending.processedVersion < pending.wakeVersion);
    const priorCount = await database.patient.count();
    const restarted = createOfflineCaptureService({ database, keys: f.keys, clock: () => f.now,
      adapters: { "patient.registration": async () => ({ state: "APPLIED", effect: (tx) => createSyntheticPatientEffect(tx, f.clinic) }) } });
    const applied = await restarted.receive(f.auths.OPD_STAFF, input);
    assert.equal(applied.state, "APPLIED"); assert.equal(applied.canonicalApplied, true);
    assert.equal(await database.patient.count(), priorCount + 1);
    assert.equal((await restarted.receive(f.auths.OPD_STAFF, input)).receiptId, applied.receiptId);
    assert.equal(await database.patient.count(), priorCount + 1);
  }, options);
});

test("application rechecks authority and commits effect, receipt and audit together", async (t) => {
  await withOfflineTestDatabase(async ({ database, sql }) => {
    const f = await fixture(database);
    const input = f.body("OPD_STAFF", "patient.registration");
    await f.service.receive(f.auths.OPD_STAFF, input);
    const identity = { userId: f.auths.OPD_STAFF.userId, deviceId: input.deviceId, actionId: input.actionId };
    const effect = (tx) => createSyntheticPatientEffect(tx, f.clinic);
    const beforeCount = await database.patient.count();
    await t.test("a suspended original actor prevents application without removing the evidence", async () => {
      await database.user.update({ where: { id: identity.userId }, data: { status: "SUSPENDED" } });
      await rejectsCode(applyOfflineCapture(database, identity, effect, { now: f.now }), "OFFLINE_APPLICATION_AUTHORITY_CHANGED");
      assert.equal(await database.patient.count(), beforeCount);
      assert.equal(await database.offlinePatientRegistrationDraft.count(), 1);
      await database.user.update({ where: { id: identity.userId }, data: { status: "ACTIVE" } });
    });
    for (const table of ["AuditLog", "OfflineActionReceipt"]) await t.test(`${table} failure rolls back the canonical fixture effect`, async () => {
      await sql.query(`CREATE FUNCTION "_offline_test_control"."reject_application"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF ${table === "AuditLog" ? "NEW.action = 'OFFLINE_ACTION_APPLIED'" : "NEW.state = 'APPLIED'"} THEN RAISE EXCEPTION 'Synthetic application failure'; END IF; RETURN NEW; END $$`);
      await sql.query(`CREATE TRIGGER "reject_application" BEFORE ${table === "AuditLog" ? "INSERT" : "UPDATE"} ON "${table}" FOR EACH ROW EXECUTE FUNCTION "_offline_test_control"."reject_application"()`);
      try { await assert.rejects(applyOfflineCapture(database, identity, effect, { now: f.now })); }
      finally { await sql.query(`DROP TRIGGER "reject_application" ON "${table}"`); await sql.query('DROP FUNCTION "_offline_test_control"."reject_application"()'); }
      assert.equal(await database.patient.count(), beforeCount);
      assert.equal((await database.offlineActionReceipt.findFirstOrThrow()).state, "WAITING_DEPENDENCY");
    });
    const result = await applyOfflineCapture(database, identity, effect, { now: f.now });
    assert.equal(result.state, "APPLIED");
    assert.equal(await database.patient.count(), beforeCount + 1);
    assert.equal(await database.auditTrail.count({ where: { action: "OFFLINE_ACTION_APPLIED", entityId: result.id } }), 1);
  }, options);
});
