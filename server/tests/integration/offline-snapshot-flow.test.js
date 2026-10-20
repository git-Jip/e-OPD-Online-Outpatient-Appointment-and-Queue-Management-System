import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { withOfflineTestDatabase } from "./support/offline-test-database.js";
import { preparationFixture } from "./support/offline-preparation-fixtures.js";
import { projectOfflineDataset } from "../../src/services/offlineSnapshotService.js";
import { offlineDigest } from "../../src/security/offlineGrantCrypto.js";
import { verifyOfflineSnapshot } from "../../../client/src/offline/snapshot.js";
import { createOfflinePreparationService } from "../../src/services/offlinePreparationService.js";
import { OFFLINE_SNAPSHOT_LIMITS } from "../../../shared/offlineSnapshotProtocol.js";

const options = { applyCapture: true, applyPreparation: true };
const rejectsCode = (run, code) => assert.rejects(run, (e) => e.details?.code === code);
const sortedKeys = (value) => Object.keys(value).sort();

async function fixture(database, { includeCompletedBill = true } = {}) {
  const f = await preparationFixture(database, { projectDataset: projectOfflineDataset });
  const rates = [];
  for (const [code, amount] of [["OPD_CONSULTATION", "1000.01"], ["OPD_SCHEDULE_CONSULTATION", "500.99"]]) {
    rates.push(await database.doctorServicePriceRule.create({ data: { doctorId: f.clinic.doctor.id, code, category: "APPOINTMENT",
      name: code, amount, createdById: f.auths.DOCTOR.userId, updatedById: f.auths.DOCTOR.userId } }));
  }
  await database.doctorServicePriceRule.create({ data: { doctorId: f.clinic.doctor.id, code: "REQUEST_OTHER", category: "MEDICAL_REQUEST",
    name: "Do not cache medical request prices", amount: "888.00", createdById: f.auths.DOCTOR.userId, updatedById: f.auths.DOCTOR.userId } });
  if (!includeCompletedBill) return { ...f, rates };
  const completedVisit = await database.appointment.create({ data: {
    doctorId: f.clinic.doctor.id, patientId: f.clinic.patient.id, appointmentDate: f.clinic.queue.queueDate,
    startTime: "07:00", endTime: "07:30", source: "WALK_IN", status: "COMPLETED",
    bookedById: f.auths.DOCTOR_SECRETARY.userId,
  } });
  const completedBill = await database.paymentRecord.create({ data: {
    appointmentId: completedVisit.id, doctorServicePriceRuleId: f.clinic.price.id,
    subtotal: "750.25", totalDiscount: "50.25", amountDue: "700.00", amountPaid: "700.00",
    method: "CASH", status: "VERIFIED", recordedById: f.auths.DOCTOR_SECRETARY.userId,
    verifiedById: f.auths.DOCTOR_SECRETARY.userId, isPosted: true, billRevision: 2,
    paidAt: f.now, verifiedAt: f.now,
  } });
  return { ...f, rates, clinic: { ...f.clinic, completedVisit, payment: completedBill } };
}

test("daily datasets use explicit role fields, doctor-owned rates and complete browser-verifiable manifests", async (t) => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const secretary = await f.enroll();
    const doctor = await f.enroll(f.auths.DOCTOR);
    const staff = await f.enroll(f.auths.OPD_STAFF);
    const originalBill = await database.paymentRecord.findUniqueOrThrow({ where: { id: f.clinic.payment.id } });
    const prepared = await f.prepare(secretary, { patientIds: [f.clinic.patient.id] });
    const dataset = prepared.result.dataset;
    await t.test("secretary gets minimal identity and exact historical bills without diagnoses or accounts", async () => {
      assert.deepEqual(sortedKeys(dataset.sections), ["clinic", "discounts", "patients", "queue", "rates", "schedules", "visits"]);
      assert.deepEqual(sortedKeys(dataset.sections.patients[0]), ["contactNumberSuffix", "dateOfBirth", "id", "name", "updatedAt", "version"]);
      assert.deepEqual(sortedKeys(dataset.sections.visits[0]), ["bill", "bookingPath", "doctorId", "endTime", "id", "patientId", "queueEntryId", "queueStatus", "source", "startTime", "status", "updatedAt", "version"]);
      const serialized = JSON.stringify(dataset);
      for (const forbidden of ["Synthetic retained diagnosis", "Synthetic test address", "firebaseUid", "secretEnvelope", "passwordHash", "paymongoCheckoutUrl", "@offline.test.invalid"]) assert.equal(serialized.includes(forbidden), false, forbidden);
      const completed = dataset.sections.visits.find((visit) => visit.id === f.clinic.completedVisit.id);
      const active = dataset.sections.visits.find((visit) => visit.id === f.clinic.appointment.id);
      assert.equal(completed.bill.amountDue, "700.00");
      assert.equal(completed.bill.billRevision, 2);
      assert.equal(completed.bill.cashEligible, false);
      assert.equal(active.bill, null);
      assert.equal(dataset.sections.queue[0].queueNumber, 7);
      assert.equal(dataset.sections.clinic[0].queueSession.lastIssuedNumber, 7);
      assert.equal(dataset.sections.queue[0].lane, "APPOINTMENT");
      assert.equal(dataset.sections.queue[0].boardPosition, 1);
      assert.deepEqual(await database.paymentRecord.findUniqueOrThrow({ where: { id: f.clinic.payment.id } }), originalBill);
    });
    await t.test("rates are exact decimal PHP evidence with content and timestamp versions", async () => {
      assert.deepEqual(dataset.sections.rates.map((r) => r.amount).sort(), ["1000.01", "500.99"]);
      for (const rate of dataset.sections.rates) {
        assert.equal(rate.doctorId, f.clinic.doctor.id);
        assert.equal(rate.currency, "PHP");
        assert.equal(rate.category, "APPOINTMENT");
        assert.match(rate.version, /^[a-f0-9]{64}$/);
        assert.match(rate.updatedAt, /Z$/);
      }
      assert.equal(dataset.sections.rates.some((r) => r.code.startsWith("REQUEST_")), false);
    });
    await t.test("manifest binds identity/counts/row versions and rejects altered or incomplete sections", async () => {
      const expected = dataset.manifest.identity;
      assert.deepEqual(await verifyOfflineSnapshot(dataset, expected, prepared.result.manifestHash), dataset);
      assert.equal(expected.grantId, prepared.result.grantId);
      const withoutQueue = structuredClone(dataset);
      delete withoutQueue.sections.queue;
      await assert.rejects(verifyOfflineSnapshot(withoutQueue, expected, prepared.result.manifestHash));
      const changed = structuredClone(dataset);
      changed.sections.rates[0].amount = "0.01";
      await assert.rejects(verifyOfflineSnapshot(changed, expected, prepared.result.manifestHash));
      const wrongCount = structuredClone(dataset);
      wrongCount.manifest.sections.patients.count++;
      await assert.rejects(verifyOfflineSnapshot(wrongCount, expected, prepared.result.manifestHash));
      await assert.rejects(verifyOfflineSnapshot(dataset, { ...expected, ownerUserId: randomUUID() }, prepared.result.manifestHash));
      await assert.rejects(verifyOfflineSnapshot(dataset, expected, "0".repeat(64)));
      assert.equal((await f.activate(secretary, prepared)).readyForOffline, false);
    });
    await t.test("doctor has only eligible same-day visits and current diagnosis conflict facts", async () => {
      const result = (await f.prepare(doctor)).result;
      assert.deepEqual(sortedKeys(result.dataset.sections), ["clinic", "patients", "visits"]);
      const visit = result.dataset.sections.visits.find((row) => row.id === f.clinic.appointment.id);
      assert.equal(visit.currentDiagnosis, "Synthetic retained diagnosis");
      assert.equal(visit.baseDiagnosisHash, offlineDigest("Synthetic retained diagnosis"));
      assert.equal(visit.canDraftDiagnosis, true);
      assert.equal(visit.officialDiagnosisRequiresServing, true);
      assert.equal("bill" in visit, false);
      assert.equal("medicalRequests" in visit, false);
      const identity = result.dataset.manifest.identity;
      await verifyOfflineSnapshot(result.dataset, identity, result.manifestHash);
    });
    await t.test("staff dataset contains registration prerequisites and no patient/queue/price sections", async () => {
      const result = (await f.prepare(staff)).result;
      assert.deepEqual(sortedKeys(result.dataset.sections), ["clinic", "registration"]);
      assert.equal(result.dataset.sections.registration[0].officialRegistrationRequiresOnlineReview, true);
      assert.equal(result.dataset.sections.registration[0].createsQueueEntry, false);
      assert.equal(JSON.stringify(result.dataset).includes(f.clinic.patient.id), false);
      await verifyOfflineSnapshot(result.dataset, result.dataset.manifest.identity, result.manifestHash);
      const audit = await database.auditTrail.findFirstOrThrow({ where: { action: "OFFLINE_PREPARATION_CREATED", entityId: result.grantId } });
      assert.deepEqual(audit.newValues.sectionCounts, { clinic: 1, registration: 1 });
      assert.equal("patientIds" in audit.newValues, false);
    });
  }, options);
});

test("foreign/archived patients and changed roster, rate, bill, assignment or queue refuse activation", async (t) => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const secretary = await f.enroll();
    const doctor = await f.enroll(f.auths.DOCTOR);
    await t.test("unknown or archived selected patients are refused without directory downloads", async () => {
      await rejectsCode(f.prepare(secretary, { patientIds: [randomUUID()] }), "OFFLINE_PATIENT_UNAVAILABLE");
      const unrelated = await database.patient.create({ data: { firstName: "Unrelated", lastName: "Patient", contactNumber: "09170000001",
        addressLine: "Do not download", dateOfBirth: new Date("1995-01-01T00:00:00Z"), user: { create: {
          email: `${randomUUID()}@test.invalid`, roleId: f.clinic.users.PATIENT.roleId, termsAcceptedAt: f.now, termsVersion: "test" } } } });
      await rejectsCode(f.prepare(doctor, { patientIds: [unrelated.id] }), "OFFLINE_PATIENT_SCOPE_INVALID");
      // The secretary's existing counter search permits explicitly selected
      // active patients even before they have an appointment with this doctor.
      const selected = await f.prepare(secretary, { patientIds: [unrelated.id] });
      assert.equal(selected.result.dataset.sections.patients.length, 2);
      const archive = await database.archive.create({ data: { entityType: "PATIENT", entityId: unrelated.id, snapshot: {}, archivedById: secretary.auth.userId } });
      await rejectsCode(f.activate(secretary, selected), "OFFLINE_PATIENT_UNAVAILABLE");
      await database.archive.delete({ where: { id: archive.id } });
      await database.user.update({ where: { id: unrelated.userId }, data: { status: "SUSPENDED" } });
      await rejectsCode(f.prepare(secretary, { patientIds: [unrelated.id] }), "OFFLINE_PATIENT_UNAVAILABLE");
    });
    await t.test("editing the doctor's rate, including same-timestamp changes, makes the snapshot stale", async () => {
      const prepared = await f.prepare(secretary);
      const rate = f.rates[0];
      await database.doctorServicePriceRule.update({ where: { id: rate.id }, data: { amount: "1001.01", updatedAt: rate.updatedAt } });
      await rejectsCode(f.activate(secretary, prepared), "OFFLINE_SNAPSHOT_STALE");
      await rejectsCode(f.preparation.prepare(secretary.auth, prepared.input), "OFFLINE_PREPARATION_CHANGED");
      assert.equal((await database.offlineAccessGrant.findUniqueOrThrow({ where: { id: prepared.result.grantId } })).activatedAt, null);
      await database.doctorServicePriceRule.update({ where: { id: rate.id }, data: { amount: rate.amount, updatedAt: rate.updatedAt } });
    });
    await t.test("bill revisions and patient/appointment changes cannot activate stale snapshots", async () => {
      const prepared = await f.prepare(secretary);
      await database.paymentRecord.update({ where: { id: f.clinic.payment.id }, data: { billRevision: 3 } });
      await rejectsCode(f.activate(secretary, prepared), "OFFLINE_SNAPSHOT_STALE");
      const doctorPrepared = await f.prepare(doctor);
      await database.appointment.update({ where: { id: f.clinic.appointment.id }, data: { diagnosis: "Changed by online doctor" } });
      await rejectsCode(f.activate(doctor, doctorPrepared), "OFFLINE_SNAPSHOT_STALE");
      const patientPrepared = await f.prepare(doctor);
      await database.patient.update({ where: { id: f.clinic.patient.id }, data: { lastName: "Changed" } });
      await rejectsCode(f.activate(doctor, patientPrepared), "OFFLINE_SNAPSHOT_STALE");
    });
    await t.test("queue status and removed consultation rates require a refresh", async () => {
      const prepared = await f.prepare(secretary);
      await database.queueSession.update({ where: { id: f.clinic.queue.id }, data: { status: "PAUSED" } });
      await rejectsCode(f.activate(secretary, prepared), "OFFLINE_QUEUE_UNAVAILABLE");
      await database.queueSession.update({ where: { id: f.clinic.queue.id }, data: { status: "OPEN" } });
      await database.doctorServicePriceRule.update({ where: { id: f.rates[1].id }, data: { isActive: false } });
      await rejectsCode(f.prepare(secretary), "OFFLINE_CONSULTATION_RATE_REQUIRED");
      await database.doctorServicePriceRule.update({ where: { id: f.rates[1].id }, data: { isActive: true } });
    });
    await t.test("foreign doctor prices and visits never appear, and reassignment blocks activation", async () => {
      const otherUser = await database.user.create({ data: { email: `${randomUUID()}@test.invalid`, roleId: f.clinic.users.DOCTOR.roleId,
        termsAcceptedAt: f.now, termsVersion: "test" } });
      const other = await database.doctor.create({ data: { userId: otherUser.id, firstName: "Other", lastName: "Doctor",
        specialization: "Test", licenseNumber: randomUUID(), contactNumber: randomUUID().slice(0, 20) } });
      const rate = await database.doctorServicePriceRule.create({ data: { doctorId: other.id, code: "OPD_CONSULTATION",
        name: "Foreign doctor secret rate", amount: "9999.99", createdById: otherUser.id, updatedById: otherUser.id } });
      const visit = await database.appointment.create({ data: { doctorId: other.id, patientId: f.clinic.patient.id,
        appointmentDate: f.clinic.queue.queueDate, startTime: "10:00", endTime: "10:30", source: "WALK_IN", status: "CONFIRMED", bookedById: secretary.auth.userId } });
      const prepared = await f.prepare(secretary);
      assert.equal(JSON.stringify(prepared.result.dataset).includes(rate.id), false);
      assert.equal(JSON.stringify(prepared.result.dataset).includes(visit.id), false);
      await database.doctorSecretary.update({ where: { id: f.clinic.profile.id }, data: { assignedDoctorId: other.id } });
      await rejectsCode(f.activate(secretary, prepared), "OFFLINE_PREPARATION_CHANGED");
      assert.equal(await database.offlineGrantActivation.count(), 0);
    });
  }, options);
});

test("snapshot row/UTF-8 byte budgets refuse complete oversized sets and preserve previous grants", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database, { includeCompletedBill: false });
    const doctor = await f.enroll(f.auths.DOCTOR);
    const retained = await f.prepare(doctor);
    await f.activate(doctor, retained);
    await database.appointment.update({ where: { id: f.clinic.appointment.id }, data: { startTime: "23:00", endTime: "23:30" } });
    const visits = Array.from({ length: OFFLINE_SNAPSHOT_LIMITS.visits }, (_, i) => ({
      doctorId: f.clinic.doctor.id, patientId: f.clinic.patient.id, appointmentDate: f.clinic.queue.queueDate,
      startTime: `${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}`,
      endTime: `${String(Math.floor((i + 1) / 60)).padStart(2, "0")}:${String((i + 1) % 60).padStart(2, "0")}`,
      source: "WALK_IN", status: "CONFIRMED", bookedById: doctor.auth.userId,
    }));
    await database.appointment.createMany({ data: visits });
    await rejectsCode(f.prepare(doctor), "OFFLINE_SNAPSHOT_TOO_LARGE");
    const extra = await database.appointment.findFirstOrThrow({ where: { doctorId: f.clinic.doctor.id, startTime: "00:00" } });
    await database.appointment.delete({ where: { id: extra.id } });
    const boundary = await f.prepare(doctor);
    assert.equal(boundary.result.dataset.sections.visits.length, OFFLINE_SNAPSHOT_LIMITS.visits);
    await verifyOfflineSnapshot(boundary.result.dataset, boundary.result.dataset.manifest.identity, boundary.result.manifestHash);
    await database.appointment.updateMany({ where: { doctorId: f.clinic.doctor.id }, data: { diagnosis: "患".repeat(1000), reasonForVisit: "診".repeat(500) } });
    await rejectsCode(f.prepare(doctor), "OFFLINE_SNAPSHOT_TOO_LARGE");
    assert.equal(await database.offlineGrantActivation.count(), 1);
    assert.equal((await database.offlineAccessGrant.findUniqueOrThrow({ where: { id: retained.result.grantId } })).manifestHash, retained.result.manifestHash);
  }, options);
});

test("a concurrent rate update cannot produce a mixed database snapshot", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const secretary = await f.enroll();
    let interleave = true;
    const projectDataset = async (tx, args) => {
      if (interleave) {
        interleave = false;
        await tx.doctorServicePriceRule.findMany({ where: { doctorId: f.clinic.doctor.id } });
        await database.doctorServicePriceRule.updateMany({ where: { id: { in: f.rates.map((r) => r.id) } }, data: { amount: "666.66" } });
      }
      return projectOfflineDataset(tx, args);
    };
    const service = createOfflinePreparationService({ ...f.deps, projectDataset });
    const initial = await f.prepare(secretary);
    const input = { ...initial.input };
    // The edit commits between two reads, but this transaction must keep one
    // consistent old snapshot. A subsequent activation sees the change.
    const retry = await service.prepare(secretary.auth, input);
    assert.equal(retry.manifestHash, initial.result.manifestHash);
    assert.deepEqual(retry.dataset.sections.rates.map((r) => r.amount).sort(), ["1000.01", "500.99"]);
    await rejectsCode(f.activate(secretary, initial), "OFFLINE_SNAPSHOT_STALE");
    const result = (await f.prepare(secretary)).result;
    assert.deepEqual(result.dataset.sections.rates.map((r) => r.amount), ["666.66", "666.66"]);
  }, options);
});
