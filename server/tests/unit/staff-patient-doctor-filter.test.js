import assert from "node:assert/strict";
import test from "node:test";
import { patientSearchSchema } from "../../src/common/validators/staffSchemas.js";
import { buildPatientSearchWhere } from "../../src/common/utils/patientSearch.js";
import { encodePatientDirectoryCursor } from "../../src/services/patientDirectoryPage.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";

const { prisma } = await import("../../src/config/prisma.js");
const { searchPatients } = await import("../../src/services/staffService.js");
const { findPatients } = await import("../../src/controllers/staffController.js");
const doctorId = "11111111-1111-4111-8111-111111111111";
const otherDoctorId = "22222222-2222-4222-8222-222222222222";
const patientId = "33333333-3333-4333-8333-333333333333";
const archivedId = "44444444-4444-4444-8444-444444444444";
const patientRole = { role: { code: "PATIENT" } };
const doctorScope = { some: { doctorId } };

function mockMethod(t, model, name, implementation) {
  const original = model[name];
  const replacement = t.mock.fn(implementation);
  model[name] = replacement;
  t.after(() => { model[name] = original; });
  return replacement;
}

function patient(overrides = {}) {
  return {
    id: patientId, firstName: "Jeff", lastName: "Lagan", contactNumber: "09123456789",
    dateOfBirth: new Date("2000-01-01T00:00:00Z"),
    user: { firebaseUid: null, email: "counter@example.com", role: { code: "PATIENT" } },
    appointments: [], _count: { appointments: 0 }, ...overrides,
  };
}

function appointment(id, assignedDoctorId, status = "COMPLETED") {
  return {
    id, patientId, appointmentDate: new Date("2026-10-20T00:00:00Z"),
    startTime: "08:00", endTime: "08:30", bookingPath: "APPOINTMENT", status,
    reasonForVisit: "Follow-up", diagnosis: "Recorded diagnosis", queue: null,
    doctor: { id: assignedDoctorId, firstName: "Doctor", lastName: assignedDoctorId, specialization: "INTERNAL MEDICINE" },
  };
}

function mockDirectory(t, { patients = [], archives = [], visits = [] } = {}) {
  mockMethod(t, prisma.archive, "findMany", async () => archives);
  const lookup = mockMethod(t, prisma.patient, "findMany", async () => patients);
  const history = mockMethod(t, prisma.appointment, "findMany", async () => visits);
  return { lookup, history };
}

test("patient doctor filter accepts an optional UUID and rejects malformed filters", () => {
  assert.equal(patientSearchSchema.parse({ doctorId }).doctorId, doctorId);
  assert.equal(patientSearchSchema.parse({}).doctorId, undefined);
  assert.equal(patientSearchSchema.parse({ doctorId: "" }).doctorId, "");
  for (const value of ["doctor-name", [doctorId], { id: doctorId }]) {
    assert.equal(patientSearchSchema.safeParse({ doctorId: value }).success, false);
  }
});

test("patient API applies the doctor filter before limits while preserving cross-doctor record details", async (t) => {
  const latest = appointment("latest-other-doctor", otherDoctorId, "CONFIRMED");
  const visits = [appointment("older-selected-doctor", doctorId), appointment("completed-other-doctor", otherDoctorId)];
  const { lookup, history } = mockDirectory(t, {
    patients: [patient({ appointments: [latest], _count: { appointments: 6 } })], visits,
  });
  let response;
  await findPatients({ query: { doctorId, search: "Jeff Lagan" } }, { json: (value) => { response = value; } });
  const query = lookup.mock.calls[0].arguments[0];
  assert.deepEqual(query.where, {
    user: patientRole, ...buildPatientSearchWhere("Jeff Lagan", { includeEmail: true }), appointments: doctorScope,
  });
  assert.equal(query.take, 20);
  assert.equal(query.where.appointments.some.status, undefined, "Any appointment status can establish the doctor relationship");
  assert.equal(query.include.appointments.where, undefined, "Do not replace global latest visit with the selected doctor's visit");
  assert.deepEqual(query.include._count, { select: { appointments: true } });
  assert.deepEqual(history.mock.calls[0].arguments[0].where, { patientId: { in: [patientId] }, status: "COMPLETED" });
  assert.equal(response.patients[0].appointmentCount, 6);
  assert.equal(response.patients[0].latestAppointment.doctor.id, otherDoctorId);
  assert.deepEqual(response.patients[0].visitHistory.map((visit) => visit.doctor.id), [doctorId, otherDoctorId]);
  assert.equal(response.patients[0].hasOnlineAccount, false);
});

test("all-doctors API retains zero-visit counter records and optional pagination", async (t) => {
  const { lookup } = mockDirectory(t, { patients: [patient()] });
  for (const query of [{ pageSize: "10" }, { doctorId: "", pageSize: "10" }]) {
    let response;
    await findPatients({ query }, { json: (value) => { response = value; } });
    const lookupQuery = lookup.mock.calls.at(-1).arguments[0];
    assert.deepEqual(lookupQuery.where, { user: patientRole });
    assert.equal(lookupQuery.take, 11);
    assert.equal(response.patients[0].appointmentCount, 0);
    assert.equal(response.patients[0].latestAppointment, null);
    assert.deepEqual(response.patients[0].visitHistory, []);
    assert.deepEqual(response.pageInfo, { nextCursor: null });
  }
});

test("doctor filter combines with active and archived patient scopes and search before pagination", async (t) => {
  const archived = { entityId: archivedId, archivedAt: new Date("2026-10-01T00:00:00Z"), reason: "Archived", archivedBy: null };
  const { lookup } = mockDirectory(t, { archives: [archived] });
  for (const view of ["ACTIVE", "ARCHIVED"]) {
    await searchPatients("Jeff", view, { doctorId, pageSize: 10 });
    const query = lookup.mock.calls.at(-1).arguments[0];
    assert.deepEqual(query.where, {
      user: patientRole,
      id: view === "ARCHIVED" ? { in: [archivedId] } : { notIn: [archivedId] },
      ...buildPatientSearchWhere("Jeff", { includeEmail: true }), appointments: doctorScope,
    });
    assert.equal(query.take, 11);
    assert.deepEqual(query.orderBy, [{ createdAt: "desc" }, { id: "desc" }]);
  }
});

test("doctor filter remains part of cursor validation and a cursor outside its scope is rejected", async (t) => {
  const { lookup } = mockDirectory(t);
  const cursorLookup = mockMethod(t, prisma.patient, "findFirst", async () => null);
  const cursor = encodePatientDirectoryCursor({ id: patientId });
  await assert.rejects(searchPatients("Jeff", "ACTIVE", { doctorId, pageSize: 10, cursor }), { statusCode: 400 });
  assert.deepEqual(cursorLookup.mock.calls[0].arguments[0].where, {
    AND: [{ user: patientRole, ...buildPatientSearchWhere("Jeff", { includeEmail: true }), appointments: doctorScope }, { id: patientId }],
  });
  assert.equal(lookup.mock.calls.length, 0, "Do not query another page after rejecting its scope");
});

test("invalid doctor filters are rejected before any patient or archive lookup", async (t) => {
  const { lookup } = mockDirectory(t);
  await assert.rejects(findPatients({ query: { doctorId: "invalid" } }, { json: () => assert.fail("must not respond successfully") }));
  assert.equal(prisma.archive.findMany.mock.calls.length, 0);
  assert.equal(lookup.mock.calls.length, 0);
});
