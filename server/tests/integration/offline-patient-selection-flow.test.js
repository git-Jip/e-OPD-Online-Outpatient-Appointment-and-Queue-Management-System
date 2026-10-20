import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { withOfflineTestDatabase } from "./support/offline-test-database.js";
import { preparationFixture } from "./support/offline-preparation-fixtures.js";
import { searchOfflinePatientCandidates } from "../../src/services/offlinePatientSelectionService.js";
import { projectOfflineDataset } from "../../src/services/offlineSnapshotService.js";

test("offline patient selection finds only active, unarchived patients without directory data", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await preparationFixture(database);
    const patientRoleId = f.clinic.users.PATIENT.roleId;
    const createPatient = (lastName, status = "ACTIVE", deletedAt = null) => database.patient.create({ data: {
      firstName: "Search", lastName, contactNumber: `09${randomUUID().replaceAll("-", "").slice(0, 9)}`,
      addressLine: "Private address", dateOfBirth: new Date("1991-04-05T00:00:00Z"),
      user: { create: { email: `${randomUUID()}@offline.test.invalid`, roleId: patientRoleId,
        status, deletedAt, termsAcceptedAt: f.now, termsVersion: "test" } },
    } });
    const active = await createPatient("CandidateActive");
    const archived = await createPatient("CandidateArchived");
    await database.archive.create({ data: { entityType: "PATIENT", entityId: archived.id,
      snapshot: {}, archivedById: f.auths.DOCTOR_SECRETARY.userId } });
    await createPatient("CandidateSuspended", "SUSPENDED");
    await createPatient("CandidateDeleted", "ACTIVE", f.now);

    const patients = await searchOfflinePatientCandidates(database, f.auths.DOCTOR_SECRETARY,
      { search: "Candidate" }, f.now);
    assert.deepEqual(patients.map((patient) => patient.id), [active.id]);
    assert.deepEqual(Object.keys(patients[0]).sort(),
      ["id", "name", "dateOfBirth", "contactNumberSuffix", "seenByYourDoctor"].sort());
    assert.equal(patients[0].seenByYourDoctor, false);
    assert.equal(JSON.stringify(patients).includes("Private address"), false);
    assert.equal(JSON.stringify(patients).includes("@offline.test.invalid"), false);
    const audit = await database.auditTrail.findFirstOrThrow({ where: {
      action: "OFFLINE_PATIENT_CANDIDATES_SEARCHED", actorUserId: f.auths.DOCTOR_SECRETARY.userId,
    } });
    assert.deepEqual(audit.newValues, { resultCount: 1 });
    assert.equal(JSON.stringify(audit).includes("Candidate"), false);

    await assert.rejects(() => searchOfflinePatientCandidates(database, f.auths.DOCTOR,
      { search: "Candidate" }, f.now), (error) => error.details?.code === "OFFLINE_ROLE_NOT_ALLOWED");
    await assert.rejects(() => searchOfflinePatientCandidates(database, f.auths.DOCTOR_SECRETARY,
      { search: "" }, f.now));
    await assert.rejects(() => searchOfflinePatientCandidates(database, f.auths.DOCTOR_SECRETARY,
      { search: "C" }, f.now));
  }, { applyCapture: true, applyPreparation: true });
});

test("a secretary can prepare an empty queue with all active, unarchived patients or an explicit selection", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await preparationFixture(database, { projectDataset: projectOfflineDataset });
    await database.paymentRecord.delete({ where: { id: f.clinic.payment.id } });
    await database.queue.delete({ where: { id: f.clinic.entry.id } });
    await database.appointment.delete({ where: { id: f.clinic.appointment.id } });
    for (const code of ["OPD_CONSULTATION", "OPD_SCHEDULE_CONSULTATION"]) {
      await database.doctorServicePriceRule.create({ data: { doctorId: f.clinic.doctor.id,
        code, category: "APPOINTMENT", name: code, amount: "500.00",
        createdById: f.auths.DOCTOR.userId, updatedById: f.auths.DOCTOR.userId } });
    }
    const addPatient = (lastName, status = "ACTIVE", deletedAt = null) => database.patient.create({ data: {
      firstName: "Clinic", lastName, contactNumber: `09${randomUUID().replaceAll("-", "").slice(0, 9)}`,
      addressLine: "Private address", dateOfBirth: new Date("1991-04-05T00:00:00Z"),
      user: { create: { email: `${randomUUID()}@offline.test.invalid`, roleId: f.clinic.users.PATIENT.roleId,
        status, deletedAt, termsAcceptedAt: f.now, termsVersion: "test" } },
    } });
    const active = await addPatient("AdditionalActive");
    const archived = await addPatient("Archived");
    await database.archive.create({ data: { entityType: "PATIENT", entityId: archived.id,
      snapshot: {}, archivedById: f.auths.DOCTOR_SECRETARY.userId } });
    await addPatient("Suspended", "SUSPENDED");
    await addPatient("Deleted", "ACTIVE", f.now);
    const secretary = await f.enroll();
    const automatic = await f.prepare(secretary);
    const expectedIds = [f.clinic.patient.id, active.id].sort();
    assert.deepEqual(automatic.result.dataset.sections.queue, []);
    assert.deepEqual(automatic.result.dataset.sections.patients.map((patient) => patient.id), expectedIds);
    assert.deepEqual(Object.keys(automatic.result.dataset.sections.patients[0]).sort(),
      ["contactNumberSuffix", "dateOfBirth", "id", "name", "updatedAt", "version"].sort());
    const grant = await database.offlineAccessGrant.findUniqueOrThrow({ where: { id: automatic.result.grantId } });
    assert.deepEqual(grant.scope.patientIds, expectedIds);
    assert.equal(JSON.stringify(automatic.result.dataset).includes("Private address"), false);
    const selected = await f.prepare(secretary, { patientIds: [f.clinic.patient.id] });
    assert.deepEqual(selected.result.dataset.sections.queue, []);
    assert.deepEqual(selected.result.dataset.sections.patients.map((patient) => patient.id), [f.clinic.patient.id]);
    const archive = await database.archive.create({ data: { entityType: "PATIENT",
      entityId: f.clinic.patient.id, snapshot: {}, archivedById: f.auths.DOCTOR_SECRETARY.userId } });
    await assert.rejects(() => f.prepare(secretary, { patientIds: [f.clinic.patient.id] }),
      (error) => error.details?.code === "OFFLINE_PATIENT_UNAVAILABLE");
    await database.archive.delete({ where: { id: archive.id } });
    await database.user.update({ where: { id: f.clinic.users.PATIENT.id }, data: { status: "SUSPENDED" } });
    await assert.rejects(() => f.prepare(secretary, { patientIds: [f.clinic.patient.id] }),
      (error) => error.details?.code === "OFFLINE_PATIENT_UNAVAILABLE");
  }, { applyCapture: true, applyPreparation: true });
});

test("automatic secretary preparation fails clearly above the patient snapshot limit while explicit selection still works", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await preparationFixture(database, { projectDataset: projectOfflineDataset });
    for (const code of ["OPD_CONSULTATION", "OPD_SCHEDULE_CONSULTATION"]) {
      await database.doctorServicePriceRule.create({ data: { doctorId: f.clinic.doctor.id,
        code, category: "APPOINTMENT", name: code, amount: "500.00",
        createdById: f.auths.DOCTOR.userId, updatedById: f.auths.DOCTOR.userId } });
    }
    const records = Array.from({ length: 600 }, (_, index) => ({ userId: randomUUID(), patientId: randomUUID(), index }));
    await database.user.createMany({ data: records.map((record) => ({ id: record.userId,
      email: `${record.userId}@offline.test.invalid`, roleId: f.clinic.users.PATIENT.roleId,
      termsAcceptedAt: f.now, termsVersion: "test" })) });
    await database.patient.createMany({ data: records.map((record) => ({ id: record.patientId,
      userId: record.userId, firstName: "Directory", lastName: `Patient${record.index}`,
      contactNumber: `09${String(record.index).padStart(9, "0")}`,
      addressLine: "Private address", dateOfBirth: new Date("1991-04-05T00:00:00Z") })) });
    const secretary = await f.enroll();
    await assert.rejects(() => f.prepare(secretary), (error) => {
      assert.equal(error.details?.code, "OFFLINE_PATIENT_DIRECTORY_TOO_LARGE");
      assert.match(error.message, /Select expected patients online instead/);
      return true;
    });
    const selected = await f.prepare(secretary, { patientIds: [f.clinic.patient.id] });
    assert.deepEqual(selected.result.dataset.sections.patients.map((patient) => patient.id), [f.clinic.patient.id]);
  }, { applyCapture: true, applyPreparation: true });
});

test("offline search pages past archived matches and rejects searches beyond its scan budget", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await preparationFixture(database);
    const records = [];
    const addPatient = (prefix, index, archived) => {
      const userId = randomUUID();
      const patientId = randomUUID();
      records.push({ userId, patientId, prefix, index, archived });
      return patientId;
    };
    for (let index = 0; index < 105; index++) addPatient("PagePatient", index, true);
    const pageResultId = addPatient("PagePatient", 9999, false);
    for (let index = 0; index < 500; index++) addPatient("LimitPatient", index, true);
    addPatient("LimitPatient", 9999, false);
    await database.user.createMany({ data: records.map((record) => ({ id: record.userId,
      email: `${record.userId}@offline.test.invalid`, roleId: f.clinic.users.PATIENT.roleId,
      termsAcceptedAt: f.now, termsVersion: "test" })) });
    await database.patient.createMany({ data: records.map((record) => ({ id: record.patientId,
      userId: record.userId, firstName: "Search", lastName: `${record.prefix}${String(record.index).padStart(4, "0")}`,
      contactNumber: `09${String(record.index).padStart(9, "0")}`,
      addressLine: "Private address", dateOfBirth: new Date("1991-04-05T00:00:00Z") })) });
    await database.archive.createMany({ data: records.filter((record) => record.archived).map((record) => ({
      entityType: "PATIENT", entityId: record.patientId, snapshot: {},
      archivedById: f.auths.DOCTOR_SECRETARY.userId,
    })) });

    const pageResults = await searchOfflinePatientCandidates(database, f.auths.DOCTOR_SECRETARY,
      { search: "PagePatient" }, f.now);
    assert.deepEqual(pageResults.map((patient) => patient.id), [pageResultId]);
    await assert.rejects(() => searchOfflinePatientCandidates(database, f.auths.DOCTOR_SECRETARY,
      { search: "LimitPatient" }, f.now), (error) => {
      assert.equal(error.details?.code, "OFFLINE_PATIENT_SEARCH_TOO_BROAD");
      assert.match(error.message, /more specific patient name or contact number/);
      assert.equal(error.message.includes("LimitPatient"), false);
      return true;
    });
  }, { applyCapture: true, applyPreparation: true });
});
