import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { beforeEach } from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
const { prisma } = await import("../../src/config/prisma.js");
const { Prisma } = await import("../../src/generated/prisma/client.ts");
const { updateProfile } = await import("../../src/controllers/patientController.js");
const { getPatientProfileForUser } = await import("../../src/services/patientService.js");

beforeEach(t => { replace(t, prisma.appointment, "findFirst", async () => null); });

function replace(t, object, key, implementation) {
  const original = object[key];
  const replacement = t.mock.fn(implementation);
  object[key] = replacement;
  t.after(() => { object[key] = original; });
  return replacement;
}

function profileInput(overrides = {}) {
  return {
    needsCompletion: true,
    firstName: "Maria", middleName: "Elena", lastName: "Santos", suffix: "Jr",
    contactNumber: "09171234567", gender: "Female", addressLine: "Fictional patient address",
    city: "Balayan", province: "Batangas", postalCode: "4213", dateOfBirth: "1960-03-12",
    isExistingHospitalPatient: true, hospitalPatientNumber: "LEGACY-FIXTURE",
    lastHospitalVisitDate: "2025-02-10", previousHospitalDoctor: "Dr Fixture",
    ...overrides,
  };
}

function requestFor(userId, body) {
  return { auth: { userId }, body, ip: "127.0.0.1", get: () => "saved-profile-unit-fixture" };
}

function previousRecord(overrides = {}) {
  return {
    id: randomUUID(), firstName: "Maria", lastName: "Santos", middleName: "Elena",
    contactNumber: "09171234567", contactNumberNormalized: "9171234567",
    dateOfBirth: new Date("1960-03-12"), createdAt: new Date("2025-01-01"), appointments: [],
    ...overrides,
  };
}

function matchingRecords(query, records) {
  return records.filter(record => query.where.OR.some(clause => {
    if (clause.contactNumberNormalized) return record.contactNumberNormalized === clause.contactNumberNormalized;
    return clause.AND.every(field => {
      if (field.firstName) return record.firstName.toLowerCase() === field.firstName.equals.toLowerCase();
      if (field.lastName) return record.lastName.toLowerCase() === field.lastName.equals.toLowerCase();
      return record.dateOfBirth.getTime() === field.dateOfBirth.getTime();
    });
  })).slice(0, query.take);
}

function saveFixture(t, { matched = true, pending = false, ownsPatient = false, existingSnapshot = null } = {}) {
  const userId = randomUUID();
  const patientId = randomUUID();
  const operations = [];
  let durableSnapshot = existingSnapshot;
  let stagedSnapshot;
  const locks = t.mock.fn(async () => { operations.push("lock"); return []; });
  const userWrite = t.mock.fn(async ({ data }) => {
    if (Object.hasOwn(data, "pendingPatientProfile")) stagedSnapshot = data.pendingPatientProfile;
    operations.push("user-write");
    return { id: userId, pendingPatientProfile: stagedSnapshot };
  });
  const created = t.mock.fn(async ({ data }) => {
    operations.push("patient-create");
    return { id: patientId, ...data, user: { email: "verified@example.test", status: "ACTIVE" } };
  });
  const updated = t.mock.fn(async ({ data }) => ({
    id: patientId, userId, ...data, user: { email: "verified@example.test", status: "ACTIVE" },
  }));
  const candidateRead = t.mock.fn(async (query) => {
    if (query.where.NOT) return [];
    return matched ? matchingRecords(query, [previousRecord()]) : [];
  });
  const audit = t.mock.fn(async ({ data }) => { operations.push("audit"); return { id: randomUUID(), ...data }; });
  replace(t, prisma.auditTrail, "create", audit);
  const transaction = replace(t, prisma, "$transaction", async (operation) => {
    operations.push("begin");
    stagedSnapshot = durableSnapshot;
    try {
      const result = await operation({
        $queryRaw: locks,
        user: {
          findUnique: async () => ({ id: userId, role: { code: "PATIENT" }, patient: ownsPatient ? { id: patientId } : null, pendingPatientProfile: durableSnapshot }),
          update: userWrite,
        },
        patient: {
          findUnique: async () => ownsPatient ? { id: patientId } : null,
          findMany: candidateRead,
          create: created,
          update: updated,
        },
        patientRecordClaim: {
          findFirst: async () => pending ? { id: "pending-claim" } : null,
          create: async () => assert.fail("saving signup details does not submit a request"),
          upsert: async () => assert.fail("saving signup details does not submit a request"),
        },
        patientAccountPairing: { findFirst: async () => null },
        appointment: { findFirst: query => prisma.appointment.findFirst(query) },
        auditTrail: { create: audit },
      });
      durableSnapshot = stagedSnapshot;
      operations.push("commit");
      return result;
    } catch (error) {
      operations.push("rollback");
      throw error;
    }
  });
  return { userId, patientId, operations, locks, userWrite, created, updated, candidateRead, audit, transaction, snapshot: () => durableSnapshot };
}

test("a matching signup creates only the current profile, without granting access to the old record", async t => {
  const fixture = saveFixture(t);
  const body = profileInput({ email: "forged@example.test", id: "forged-patient", userId: "forged-account", password: "do-not-store" });
  let response;
  await updateProfile(requestFor(fixture.userId, body), { json: value => { response = value; } });
  assert.equal(response.profile.id, fixture.patientId);
  assert.equal(response.profile.hasMatchingPreviousRecord, true);
  const data = fixture.created.mock.calls[0].arguments[0].data;
  assert.equal(data.userId, fixture.userId);
  assert.equal(data.firstName, "Maria");
  for (const field of ["email", "id", "password", "firebaseUid"]) assert.equal(Object.hasOwn(data, field), false);
  assert.equal(fixture.transaction.mock.calls[0].arguments[1].isolationLevel, "Serializable");
  assert.equal(fixture.operations.at(-1), "commit");
  assert.ok(fixture.audit.mock.calls.some(call => call.arguments[0].data.action === "PATIENT_RECORD_MATCH_SURFACED"));
});

test("profile edits cannot reset an existing patient or overwrite completed-visit history", async t => {
  const fixture = saveFixture(t, { ownsPatient: true, matched: false });
  const latestVisit = {
    appointmentDate: new Date("2026-11-04"),
    doctor: { firstName: "Jeff", middleName: "Ortega", lastName: "Lagan", suffix: null },
  };
  prisma.appointment.findFirst = t.mock.fn(async () => latestVisit);
  let response;
  await updateProfile(requestFor(fixture.userId, profileInput({
    needsCompletion: undefined, isExistingHospitalPatient: false,
    lastHospitalVisitDate: "", previousHospitalDoctor: "Wrong doctor",
  })), { json: body => { response = body; } });
  const saved = fixture.updated.mock.calls[0].arguments[0].data;
  assert.equal(saved.isExistingHospitalPatient, true);
  assert.equal(saved.lastHospitalVisitDate, latestVisit.appointmentDate);
  assert.equal(saved.previousHospitalDoctor, "Jeff Ortega Lagan");
  assert.equal(response.profile.hospitalHistoryManaged, true);
  assert.equal(response.profile.lastHospitalVisitDate, "2026-11-04");
});

test("pending verification does not prevent current profile creation", async t => {
  const fixture = saveFixture(t, { pending: true, existingSnapshot: profileInput() });
  let response;
  await updateProfile(requestFor(fixture.userId, profileInput()), { json: value => { response = value; } });
  assert.equal(response.profile.id, fixture.patientId);
  assert.equal(fixture.created.mock.calls.length, 1);
  assert.equal(fixture.operations.at(-1), "commit");
});

test("successful first Patient creation clears saved signup details within the same committed transaction", async t => {
  const fixture = saveFixture(t, { matched: false, existingSnapshot: profileInput() });
  let response;
  await updateProfile(requestFor(fixture.userId, profileInput({ isExistingHospitalPatient: false })), { json: value => { response = value; } });
  assert.equal(response.profile.id, fixture.patientId);
  assert.equal(response.profile.hasMatchingPreviousRecord, false);
  assert.equal(fixture.created.mock.calls.length, 1);
  const cleared = fixture.snapshot();
  assert.ok(cleared === null || cleared === Prisma.DbNull, "a complete Patient must not retain a second signup profile");
  assert.equal(fixture.operations.at(-1), "commit");
  assert.equal(fixture.userWrite.mock.calls.length, 1);
});

test("a stale setup save cannot recreate signup details after staff has connected the account", async t => {
  const fixture = saveFixture(t, { ownsPatient: true });
  await assert.rejects(updateProfile(requestFor(fixture.userId, profileInput()), {}), error => {
    assert.equal(error.statusCode, 409);
    assert.equal(error.details.code, "PATIENT_PROFILE_SETUP_STALE");
    return true;
  });
  assert.equal(fixture.snapshot(), null);
  assert.equal(fixture.userWrite.mock.calls.length, 0);
  assert.equal(fixture.created.mock.calls.length, 0);
  assert.equal(fixture.updated.mock.calls.length, 0);
});

test("profile edits recalculate eligibility from the saved identity", async t => {
  const fixture = saveFixture(t, { ownsPatient: true });
  let response;
  const output = { json: value => { response = value; } };
  await updateProfile(requestFor(fixture.userId, profileInput({ needsCompletion: undefined })), output);
  assert.equal(response.profile.hasMatchingPreviousRecord, true);
  await updateProfile(requestFor(fixture.userId, profileInput({ needsCompletion: undefined, firstName: "Another" })), output);
  assert.equal(response.profile.hasMatchingPreviousRecord, false, "a shared phone no longer matches after the saved name changes");
  assert.equal(fixture.created.mock.calls.length, 0);
  assert.equal(fixture.updated.mock.calls.length, 2);
});

for (const connected of [false, true]) {
  test(`profile reports ${connected ? "completed" : "unverified"} record connection independently of patient type`, async t => {
    const userId = randomUUID();
    const patient = {
      ...profileInput(), id: randomUUID(), userId,
      dateOfBirth: new Date("1960-03-12"), lastHospitalVisitDate: new Date("2025-02-10"),
    };
    const read = replace(t, prisma.user, "findUnique", async () => ({
      id: userId, email: "verified@example.test", status: "ACTIVE", patient,
      claimedAt: connected ? new Date("2026-11-02T01:00:00Z") : null,
    }));
    const candidates = replace(t, prisma.patient, "findMany", async () => [previousRecord()]);
    const profile = await getPatientProfileForUser(userId);
    assert.equal(profile.id, patient.id);
    assert.equal(profile.firstName, patient.firstName);
    assert.equal(profile.isExistingHospitalPatient, true);
    assert.equal(profile.recordConnected, connected);
    assert.equal(profile.hasMatchingPreviousRecord, !connected);
    assert.equal(candidates.mock.calls.length, connected ? 0 : 1);
    assert.deepEqual(read.mock.calls[0].arguments[0].where, { id: userId });
  });
}

for (const { name, candidates, eligible } of [
  { name: "no previous staff record", candidates: [], eligible: false },
  { name: "matching name and birth date with a different phone", candidates: [previousRecord({ contactNumberNormalized: "9187654321" })], eligible: true },
  { name: "matching name, birth date and phone", candidates: [previousRecord()], eligible: true },
  { name: "shared family phone with another name", candidates: [previousRecord({ firstName: "Another" })], eligible: false },
  { name: "shared phone and name with another birth date", candidates: [previousRecord({ dateOfBirth: new Date("1961-03-12") })], eligible: false },
]) {
  test(`record connection eligibility handles ${name}`, async t => {
    const userId = randomUUID();
    replace(t, prisma.user, "findUnique", async () => ({
      id: userId, email: "verified@example.test", status: "ACTIVE", claimedAt: null,
      patient: { ...profileInput(), id: randomUUID(), userId, dateOfBirth: new Date("1960-03-12"), lastHospitalVisitDate: null },
    }));
    const read = replace(t, prisma.patient, "findMany", async query => matchingRecords(query, candidates));
    const profile = await getPatientProfileForUser(userId);
    assert.equal(profile.hasMatchingPreviousRecord, eligible);
    const where = read.mock.calls[0].arguments[0].where;
    assert.equal(where.user.accountOrigin, "STAFF_REGISTERED");
    assert.equal(where.user.firebaseUid, null);
    assert.deepEqual(where.recordClaims, { none: { claimantUserId: userId } }, "prior claims from this account must be excluded");
    assert.deepEqual(where.OR, [{ AND: [
      { firstName: { equals: "Maria", mode: "insensitive" } },
      { lastName: { equals: "Santos", mode: "insensitive" } },
      { dateOfBirth: new Date("1960-03-12") },
    ] }], "eligibility must require the full identity before the candidate limit applies");
    assert.equal(Object.hasOwn(profile, "candidates"), false, "the response reveals no unverified record details");
  });
}

test("shared phone candidates cannot crowd an exact identity out of the eligibility query", async t => {
  const userId = randomUUID();
  replace(t, prisma.user, "findUnique", async () => ({
    id: userId, email: "verified@example.test", status: "ACTIVE", claimedAt: null,
    patient: { ...profileInput(), id: randomUUID(), userId, dateOfBirth: new Date("1960-03-12"), lastHospitalVisitDate: null },
  }));
  const records = [
    ...Array.from({ length: 20 }, (_, index) => previousRecord({ firstName: `Family member ${index}` })),
    previousRecord({ contactNumberNormalized: "9187654321" }),
  ];
  const read = replace(t, prisma.patient, "findMany", async query => matchingRecords(query, records));
  const profile = await getPatientProfileForUser(userId);
  assert.equal(profile.hasMatchingPreviousRecord, true);
  assert.equal(read.mock.calls[0].arguments[0].where.OR.length, 1, "phone-only records must not compete for bounded candidate slots");
});

test("an account without valid saved signup details has no record connection eligibility", async t => {
  replace(t, prisma.user, "findUnique", async () => ({
    id: randomUUID(), email: "verified@example.test", status: "ACTIVE", claimedAt: null, patient: null,
    pendingPatientProfile: { firstName: "Maria" },
  }));
  const read = replace(t, prisma.patient, "findMany", async () => assert.fail("incomplete identities must not search previous records"));
  const profile = await getPatientProfileForUser(randomUUID());
  assert.equal(profile.hasMatchingPreviousRecord, false);
  assert.equal(read.mock.calls.length, 0);
});

test("materialized signup details include matching previous record eligibility", async t => {
  const fixture = saveFixture(t, { existingSnapshot: profileInput() });
  replace(t, prisma.user, "findUnique", async () => ({
    id: fixture.userId, email: "verified@example.test", status: "ACTIVE", claimedAt: null,
    patient: null, pendingPatientProfile: profileInput(),
  }));
  replace(t, prisma.patient, "findUnique", async () => fixture.created.mock.calls.length ? {
    id: fixture.patientId, ...fixture.created.mock.calls[0].arguments[0].data,
    user: { email: "verified@example.test", status: "ACTIVE", claimedAt: null },
  } : null);
  replace(t, prisma.patient, "findMany", async () => [previousRecord()]);
  const profile = await getPatientProfileForUser(fixture.userId);
  assert.equal(profile.id, fixture.patientId);
  assert.equal(profile.hasMatchingPreviousRecord, true);
  assert.equal(fixture.created.mock.calls.length, 1);
});
