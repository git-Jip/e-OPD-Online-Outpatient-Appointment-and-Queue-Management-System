import assert from "node:assert/strict";
import { test } from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:1/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
process.env.PHILSMS_API_TOKEN = "";
process.env.PHILSMS_SENDER_ID = "";

const { prisma } = await import("../../src/config/prisma.js");
const { operationContext } = await import("../../src/config/operationContext.js");
const { registerWalkIn } = await import("../../src/services/staffService.js");
const { walkInRegistrationSchema } = await import("../../src/common/validators/staffSchemas.js");
const { secretaryWalkInRegistrationSchema } = await import("../../src/common/validators/doctorModuleSchemas.js");
const { validatePatientDetails } = await import("../../../shared/patientValidation.js");

const clinicDate = "2030-01-07";
const actorUserId = "11111111-1111-4111-8111-111111111111";
const doctorId = "22222222-2222-4222-8222-222222222222";
const patientId = "33333333-3333-4333-8333-333333333333";
const patient = {
  id: patientId, userId: "44444444-4444-4444-8444-444444444444",
  firstName: "Test", middleName: "Maria", lastName: "Patient",
  user: { accountOrigin: "SELF_REGISTERED", role: { code: "PATIENT" } },
};
const newPatient = {
  firstName: "Test", middleName: "Maria", lastName: "Patient",
  contactNumber: "09123456789", dateOfBirth: "2000-01-01",
  gender: "Female", addressLine: "123 Test Street", city: "Balayan", province: "Batangas",
};
const baseInput = { doctorId, existingPatientId: patientId, appointmentDate: clinicDate, bookingPath: "SCHEDULE" };

test("both walk-in schemas accept concern revisions and Other while preserving optional legacy concerns", () => {
  const selected = { id: "66666666-6666-4666-8666-666666666666", updatedAt: "2030-01-01T00:00:00.000Z" };
  for (const schema of [walkInRegistrationSchema, secretaryWalkInRegistrationSchema]) {
    const parsed = schema.parse({ ...baseInput, concernSelections: [selected], otherConcern: "  Dizziness  ",
      reasonForVisit: "Client preview", label: "Untrusted extra label" });
    assert.deepEqual(parsed.concernSelections, [selected]);
    assert.equal(parsed.otherConcern, "Dizziness");
    assert.equal(parsed.label, undefined);
    assert.ok(schema.safeParse(baseInput).success, "walk-in concern remains optional");
    assert.ok(schema.safeParse({ ...baseInput, reasonForVisit: "Existing free text" }).success);
    for (const input of [
      { concernSelections: [] }, { concernSelections: [selected, selected] },
      { concernSelections: [{ ...selected, id: "invalid" }] },
      { concernSelections: [{ ...selected, updatedAt: "invalid" }] },
      { concernSelections: [selected], otherConcern: " " }, { otherConcern: "x".repeat(501) },
    ]) assert.equal(schema.safeParse({ ...baseInput, ...input }).success, false, JSON.stringify(input));
  }
});

test("walk-in registration enforces signup patient rules before accepting a request", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2030-01-07T00:01:00+08:00") });
  const invalidFields = {
    firstName: [" ", "A", "Anna2", "Anna٢", "A".repeat(101)],
    middleName: ["Maria3", "MariaⅢ", "M".repeat(101)],
    lastName: [" ", "A", "Reyes4", "L".repeat(101)],
    suffix: ["Jr2", "J".repeat(21)],
    contactNumber: ["", "0912345678", "091234567890", "+639123456789", "09123abc789", "0912 345678"],
    addressLine: [" ", "1234", "A".repeat(256)],
    dateOfBirth: ["", "2030-01-07", "2030-01-08", "2001-02-29", "2000-02-30", "not-a-date"],
  };
  for (const [field, values] of Object.entries(invalidFields)) {
    for (const value of values) {
      const details = { ...newPatient, [field]: value };
      const result = walkInRegistrationSchema.safeParse({ ...baseInput, existingPatientId: "", newPatient: details });
      assert.equal(result.success, false, `${field} must reject ${JSON.stringify(value)}`);
      const issue = result.error.issues.find(item => item.path.join(".") === `newPatient.${field}`);
      assert.equal(issue?.message, validatePatientDetails(details, clinicDate)[field], "Browser and API must show the same field error");
    }
  }
  const valid = walkInRegistrationSchema.parse({ ...baseInput, existingPatientId: "", newPatient: {
    ...newPatient, firstName: "  María-José  ", middleName: "", lastName: "O’Reyes", dateOfBirth: "2000-02-29",
    contactNumber: " 09123456789 ", addressLine: " 123 Test Street ",
  } });
  assert.equal(valid.newPatient.firstName, "María-José");
  assert.equal(valid.newPatient.middleName, "");
  assert.equal(valid.newPatient.contactNumber, "09123456789");
  assert.equal(valid.newPatient.addressLine, "123 Test Street");
  assert.deepEqual(validatePatientDetails(valid.newPatient, clinicDate), {});
  assert.equal(walkInRegistrationSchema.safeParse({ ...baseInput, existingPatientId: "", newPatient,
    invitePatient: true, inviteEmail: "invalid-email" }).success, false);
  assert.equal(walkInRegistrationSchema.safeParse({ ...baseInput, reasonForVisit: "x".repeat(501) }).success, false);
});

function replace(t, target, key, implementation) {
  const original = target[key];
  target[key] = t.mock.fn(implementation);
  t.after(() => { target[key] = original; });
}

function clinicSchedule(overrides = {}) {
  return {
    doctorId, dayOfWeek: "MONDAY", startTime: "09:00", endTime: "17:00",
    slotDurationMinutes: 30, bookingMethod: "SCHEDULE", isActive: true,
    effectiveFrom: new Date("2030-01-01T00:00:00.000Z"), effectiveUntil: null,
    ...overrides,
  };
}

function matchesQuery(row, where) {
  return Object.entries(where).every(([field, condition]) => {
    if (field === "OR") return condition.some((item) => matchesQuery(row, item));
    if (field === "AND") return condition.every((item) => matchesQuery(row, item));
    const value = row[field];
    if (condition && typeof condition === "object" && !(condition instanceof Date)) {
      return Object.entries(condition).every(([operator, target]) =>
        operator === "lte" ? value <= target : operator === "gte" ? value >= target
          : operator === "in" ? target.includes(value) : operator === "notIn" ? !target.includes(value)
            : operator === "not" ? value !== target : false);
    }
    return value instanceof Date && condition instanceof Date
      ? value.getTime() === condition.getTime() : value === condition;
  });
}

function registrationFixture(t, options = {}) {
  // 09:15 in the hospital. No real database, SMS, invitation, or network calls.
  t.mock.timers.enable({ apis: ["Date"], now: new Date(options.now ?? `${clinicDate}T01:15:00.000Z`) });
  const doctor = { id: doctorId, userId: "55555555-5555-4555-8555-555555555555", isAcceptingAppointments: true };
  const schedules = options.schedules ?? [clinicSchedule({ bookingMethod: options.bookingMethod ?? "SCHEDULE" })];
  const exceptions = (options.exceptions ?? []).map((exception) => ({
    doctorId, exceptionDate: new Date(`${clinicDate}T00:00:00.000Z`), ...exception,
  }));
  let committed = { patients: [patient], users: [], appointments: options.appointments ?? [], queues: [], priorityRequests: [], notifications: [], lastIssuedNumber: 17 };
  const calls = { patientWrites: 0, appointmentWrites: 0, priorityWrites: 0, rolledBack: 0, appointmentCounts: [], dailyChecks: [], sessions: [], audits: [], transactionOptions: [] };
  replace(t, prisma.oPDStaff, "findUnique", async () => ({ userId: actorUserId, isActive: true }));
  replace(t, prisma.doctor, "findFirst", async ({ where }) => {
    assert.equal(where.id, doctorId, "registration must use the selected doctor");
    assert.deepEqual(where.user, { status: "ACTIVE" });
    return options.inactiveDoctor ? null : doctor;
  });
  replace(t, prisma.auditTrail, "create", async ({ data }) => { calls.audits.push(data); });
  replace(t, prisma, "$transaction", async (operation, transactionOptions) => {
    calls.transactionOptions.push(transactionOptions);
    const state = structuredClone(committed);
    const transaction = {
      oPDStaff: { findUnique: prisma.oPDStaff.findUnique },
      doctor: { findFirst: prisma.doctor.findFirst },
      doctorSchedule: { findMany: async ({ where }) => {
        assert.equal(where.doctorId, doctorId);
        return schedules.filter((row) => matchesQuery(row, where));
      } },
      scheduleException: {
        findMany: async ({ where }) => exceptions.filter((row) => matchesQuery(row, where)),
        count: async () => options.unavailable ? 1 : 0,
      },
      role: { findUnique: async () => ({ id: "patient-role" }) },
      user: { create: async ({ data }) => {
        calls.patientWrites += 1;
        const user = { id: "new-patient-user", ...data };
        state.users.push(user);
        state.patients.push({ id: "new-patient", userId: user.id, ...data.patient.create });
        return user;
      } },
      patient: {
        findMany: async () => options.duplicates ?? [],
        findUnique: async ({ where }) => state.patients.find((row) => where.userId ? row.userId === where.userId : row.id === where.id) ?? null,
        findUniqueOrThrow: async ({ where }) => {
          const found = state.patients.find((row) => where.userId ? row.userId === where.userId : row.id === where.id);
          assert.ok(found);
          return found;
        },
      },
      archive: { findMany: async () => [] },
      auditTrail: { create: prisma.auditTrail.create },
      patientRecordAccess: { findFirst: async () => null, findMany: async () => [] },
      $queryRaw: async () => [],
      appointment: {
        create: async ({ data }) => {
          calls.appointmentWrites += 1;
          if (options.appointmentError) throw options.appointmentError;
          if (options.appointmentConflict) throw Object.assign(new Error("duplicate"), { code: "P2002" });
          const row = { id: "new-appointment", createdAt: new Date(), ...data };
          state.appointments.push(row);
          return row;
        },
        update: async ({ where, data }) => {
          const row = state.appointments.find((item) => item.id === where.id);
          Object.assign(row, data);
          return row;
        },
        count: async ({ where }) => {
          calls.appointmentCounts.push(where);
          return options.occupied ? 1 : 0;
        },
        findFirst: async ({ where, select }) => {
          assert.ok(where.patientId?.in, "the lookup must check the patient's same-day visits");
          assert.deepEqual(select, { id: true }, "an earlier appointment must never supply schedule times");
          calls.dailyChecks.push(where);
          return state.appointments.find((row) => matchesQuery(row, where)) ?? null;
        },
      },
      queueSession: {
        findUniqueOrThrow: async () => ({ id: "selected-doctor-session", scheduleQueueOrder: state.scheduleQueueOrder, regularCallsSincePriority: 0 }),
        upsert: async ({ where, create }) => {
          calls.sessions.push(where);
          assert.equal(where.doctorId_queueDate.doctorId, doctorId);
          assert.equal(create.doctorId, doctorId);
          assert.equal(create.queueDate.toISOString().slice(0, 10), clinicDate);
          return { id: "selected-doctor-session", status: options.queueStatus ?? "OPEN", lastIssuedNumber: state.lastIssuedNumber };
        },
        update: async ({ where, data }) => {
          assert.equal(where.id, "selected-doctor-session");
          if (data.lastIssuedNumber) state.lastIssuedNumber += data.lastIssuedNumber.increment;
          if (data.scheduleQueueOrder?.push) state.scheduleQueueOrder = [...(state.scheduleQueueOrder ?? []), data.scheduleQueueOrder.push];
          if (Array.isArray(data.scheduleQueueOrder)) state.scheduleQueueOrder = data.scheduleQueueOrder;
          return { id: where.id, lastIssuedNumber: state.lastIssuedNumber };
        },
      },
      queue: { findMany: async () => state.queues.map((row) => ({ ...row,
        appointment: state.appointments.find((item) => item.id === row.appointmentId),
        priorityRequest: state.priorityRequests.find((item) => item.queueEntryId === row.id),
      })), create: async ({ data }) => {
        const row = { id: "new-queue-entry", status: "WAITING", ...data };
        state.queues.push(row);
        return row;
      } },
      priorityRequest: {
        findUnique: async ({ where }) => state.priorityRequests.find((row) => matchesQuery(row, where)) ?? null,
        create: async ({ data }) => {
          calls.priorityWrites += 1;
          const row = { id: "new-priority-request", status: "PENDING", ...data };
          state.priorityRequests.push(row);
          return row;
        },
        update: async ({ where, data }) => {
          const row = state.priorityRequests.find((item) => item.id === where.id);
          Object.assign(row, data);
          return row;
        },
      },
      doctorSecretary: { findMany: async () => [{ userId: "secretary-user" }] },
      notification: {
        create: async ({ data }) => { state.notifications.push(data); },
        createMany: async ({ data }) => { state.notifications.push(...data); },
      },
    };
    try {
      const result = await operation(transaction);
      committed = state;
      return result;
    } catch (error) {
      calls.rolledBack += 1;
      throw error;
    }
  });
  return { state: () => committed, calls };
}

function register(input = {}) {
  return registerWalkIn(actorUserId, walkInRegistrationSchema.parse({ ...baseInput, ...input }), "http://localhost:5173");
}

for (const bookingPath of ["SCHEDULE", "APPOINTMENT"]) {
  for (const patientSource of ["EXISTING", "NEW"]) {
    for (const priorityCategory of ["SENIOR_CITIZEN", "PERSON_WITH_DISABILITY", "PREGNANT", ""]) {
      test(`OPD staff ${bookingPath} registration for a ${patientSource} patient verifies ${priorityCategory || "no priority"} at the counter`, async (t) => {
        const fixture = registrationFixture(t, { bookingMethod: bookingPath });
        const result = await register({ bookingPath, priorityCategory,
          ...(patientSource === "NEW" ? { existingPatientId: "", newPatient } : {}),
          ...(bookingPath === "APPOINTMENT" ? { startTime: "14:00", endTime: "14:30" } : {}),
          verifiedById: "untrusted-user", status: "PENDING", verifyPriorityInPerson: false,
        });
        const state = fixture.state();
        assert.equal(state.appointments[0].status, bookingPath === "SCHEDULE" ? "IN_QUEUE" : "CONFIRMED");
        assert.equal(state.queues.length, bookingPath === "SCHEDULE" ? 1 : 0);
        assert.equal(state.priorityRequests.length, priorityCategory ? 1 : 0);
        if (!priorityCategory) return;
        const claim = state.priorityRequests[0];
        assert.equal(claim.status, "APPROVED");
        assert.equal(claim.category, priorityCategory);
        assert.equal(claim.appointmentId, result.appointmentId);
        assert.equal(claim.queueEntryId ?? null, state.queues[0]?.id ?? null);
        assert.equal(claim.verifiedById, actorUserId);
        assert.equal(claim.verifiedAt.toISOString(), new Date().toISOString());
        assert.equal(claim.verificationNote, "Verified in person during walk-in registration.");
        const audit = fixture.calls.audits.find((row) => row.action === "PRIORITY_REQUEST_VERIFIED");
        assert.equal(audit.actorUserId, actorUserId);
        assert.equal(audit.entityId, claim.id);
        assert.equal(audit.newValues.doctorId, doctorId);
        assert.equal(state.notifications.filter((row) => row.title === "Priority approved").length, 1);
      });
    }
  }
}

test("walk-in validation allows optional middle name and schedule times, but appointments require ordered times", () => {
  for (const middleName of [undefined, "", "  Maria  "]) {
    const parsed = walkInRegistrationSchema.parse({ ...baseInput, existingPatientId: "", newPatient: { ...newPatient, middleName } });
    assert.equal(parsed.newPatient.middleName, middleName?.trim());
    assert.equal(parsed.startTime, undefined);
    assert.equal(parsed.endTime, undefined);
  }
  for (const times of [{}, { startTime: "14:00" }, { endTime: "14:30" }, { startTime: "14:30", endTime: "14:00" }]) {
    assert.equal(walkInRegistrationSchema.safeParse({ ...baseInput, bookingPath: "APPOINTMENT", ...times }).success, false);
  }
  const secretary = secretaryWalkInRegistrationSchema.parse(baseInput);
  assert.equal(Object.hasOwn(secretary, "doctorId"), false, "a secretary cannot post a different doctor");
  assert.equal(secretaryWalkInRegistrationSchema.safeParse({ ...baseInput, existingPatientId: "", newPatient }).success, false);
});

test("new patient middle name is persisted and registration immediately enters the selected doctor's queue", async (t) => {
  const fixture = registrationFixture(t);
  const response = await register({ existingPatientId: "", newPatient, reasonForVisit: "Checkup" });
  const state = fixture.state();
  assert.equal(state.patients.at(-1).middleName, "Maria");
  assert.equal(state.appointments[0].doctorId, doctorId);
  assert.equal(state.appointments[0].status, "IN_QUEUE");
  assert.equal(state.appointments[0].startTime, "09:15");
  assert.equal(state.appointments[0].endTime, "17:00");
  assert.equal(state.queues[0].queueSessionId, "selected-doctor-session");
  assert.equal(state.queues[0].patientId, "new-patient");
  assert.equal(state.queues[0].appointmentId, state.appointments[0].id);
  assert.equal(response.queueNumber, 18);
  assert.deepEqual(state.scheduleQueueOrder, [state.queues[0].id]);
  assert.equal(response.invitationSent, false);
  assert.equal(fixture.calls.audits[0].newValues.doctorId, doctorId);
});

test("old schedule time fields are ignored in favor of actual clinic hours", async (t) => {
  const fixture = registrationFixture(t);
  await register({ startTime: "08:00", endTime: "08:30" });
  assert.equal(fixture.state().appointments[0].startTime, "09:15");
  assert.equal(fixture.state().appointments[0].endTime, "17:00");
  assert.equal(fixture.state().queues.length, 1);
  assert.equal(fixture.calls.transactionOptions[0]?.isolationLevel, "Serializable",
    "ordinary schedule registration must protect the daily check from concurrent bookings");
});

test("an earlier same-day schedule visit blocks another arrival minute without registration side effects", async (t) => {
  const fixture = registrationFixture(t, {
    appointments: [{
      id: "existing-appointment", patientId, doctorId,
      appointmentDate: new Date(`${clinicDate}T00:00:00.000Z`),
      startTime: "09:14", endTime: "17:00",
      source: "WALK_IN", bookingPath: "SCHEDULE", status: "IN_QUEUE",
    }],
  });
  const before = structuredClone(fixture.state());

  await assert.rejects(register({ priorityCategory: "SENIOR_CITIZEN" }),
    (error) => error.statusCode === 409 && /already.*(?:visit|book|appointment)/i.test(error.message));

  assert.deepEqual(fixture.state(), before, "rejection must preserve patient, visit, queue, numbering, and notification state");
  assert.equal(fixture.calls.patientWrites, 0);
  assert.equal(fixture.calls.priorityWrites, 0, "a rejected visit cannot create a priority claim");
  assert.equal(fixture.calls.rolledBack, 1);
  assert.deepEqual(fixture.calls.sessions, []);
  assert.deepEqual(fixture.calls.audits, []);
  assert.equal(fixture.calls.dailyChecks.length, 1);
  assert.equal(fixture.calls.transactionOptions[0]?.isolationLevel, "Serializable");
});

test("replayed walk-in serialization failures reach the outer boundary unchanged without an inner retry", async (t) => {
  const serializationError = Object.assign(new Error("serialization failure"), { code: "P2034" });
  const fixture = registrationFixture(t, { appointmentError: serializationError });
  await assert.rejects(prisma.$transaction((transaction) =>
    operationContext.run({ transaction }, () => register())),
  (error) => error === serializationError);
  assert.equal(fixture.calls.appointmentWrites, 1, "an aborted replay transaction must never run registration twice");
  assert.equal(fixture.calls.transactionOptions.length, 1, "only the outer replay transaction may be opened");
  assert.equal(fixture.calls.rolledBack, 1);
  assert.deepEqual(fixture.state().appointments, []);
  assert.deepEqual(fixture.state().queues, []);
  assert.deepEqual(fixture.calls.audits, []);
});

test("ordinary walk-in serialization failures still retry fresh transactions and return a retryable conflict", async (t) => {
  const serializationError = Object.assign(new Error("serialization failure"), { code: "P2034" });
  const fixture = registrationFixture(t, { appointmentError: serializationError });
  await assert.rejects(register(), (error) => error.statusCode === 409 && /Please try again/.test(error.message));
  assert.equal(fixture.calls.appointmentWrites, 3);
  assert.equal(fixture.calls.transactionOptions.length, 3);
  assert.ok(fixture.calls.transactionOptions.every((options) => options.isolationLevel === "Serializable"));
  assert.equal(fixture.calls.rolledBack, 3);
  assert.deepEqual(fixture.state().appointments, []);
  assert.deepEqual(fixture.state().queues, []);
  assert.deepEqual(fixture.calls.audits, []);
});

test("missing, inapplicable, appointment-only, and cancelled clinic days reject before any patient or queue writes", async (t) => {
  const cases = [
    { name: "no schedule", schedules: [] },
    { name: "different weekday", schedules: [clinicSchedule({ dayOfWeek: "TUESDAY" })] },
    { name: "inactive schedule", schedules: [clinicSchedule({ isActive: false })] },
    { name: "future effective date", schedules: [clinicSchedule({ effectiveFrom: new Date("2030-01-08T00:00:00.000Z") })] },
    { name: "expired schedule", schedules: [clinicSchedule({ effectiveUntil: new Date("2030-01-06T00:00:00.000Z") })] },
    { name: "other doctor", schedules: [clinicSchedule({ doctorId: actorUserId })] },
    { name: "appointment-only day", bookingMethod: "APPOINTMENT" },
    { name: "cancelled day", exceptions: [{ type: "UNAVAILABLE", startTime: null, endTime: null }] },
    { name: "cancelled all hours", exceptions: [{ type: "UNAVAILABLE", startTime: "09:00", endTime: "17:00" }] },
    { name: "cancelled remaining hours", exceptions: [{ type: "UNAVAILABLE", startTime: "09:15", endTime: "17:00" }] },
    { name: "later appointment hours cannot extend a closed schedule queue", schedules: [
      clinicSchedule({ endTime: "09:15" }),
      clinicSchedule({ startTime: "09:15", bookingMethod: "APPOINTMENT" }),
    ] },
  ];
  for (const item of cases) await t.test(item.name, async (subtest) => {
    const fixture = registrationFixture(subtest, item);
    await assert.rejects(register({ existingPatientId: "", newPatient, invitePatient: true, inviteEmail: "fixture@example.invalid" }),
      (error) => error.statusCode === 409 && /clinic hours/.test(error.message));
    assert.equal(fixture.calls.patientWrites, 0);
    assert.deepEqual(fixture.state().users, []);
    assert.deepEqual(fixture.state().appointments, []);
    assert.deepEqual(fixture.state().queues, []);
    assert.deepEqual(fixture.calls.sessions, []);
    assert.deepEqual(fixture.calls.audits, []);
  });
});

test("effective clinic days, one-off openings, and remaining uncancelled hours can admit to the selected queue", async (t) => {
  const cases = [
    { name: "registration before clinic starts", now: `${clinicDate}T00:15:00.000Z`, closing: "17:00" },
    { name: "legacy both-method schedule", bookingMethod: "BOTH", closing: "17:00" },
    { name: "effective range includes this date", schedules: [clinicSchedule({
      effectiveFrom: new Date(`${clinicDate}T00:00:00.000Z`), effectiveUntil: new Date(`${clinicDate}T00:00:00.000Z`),
    })], closing: "17:00" },
    { name: "one-off clinic opening", schedules: [], exceptions: [
      { type: "AVAILABLE_OVERRIDE", startTime: "14:00", endTime: "16:00" },
    ], closing: "16:00" },
    { name: "cancelled tail", exceptions: [{ type: "UNAVAILABLE", startTime: "15:00", endTime: "17:00" }], closing: "15:00" },
    { name: "cancelled middle of the day", exceptions: [{ type: "UNAVAILABLE", startTime: "12:00", endTime: "14:00" }], closing: "17:00" },
    { name: "later appointment-only closing is ignored", schedules: [
      clinicSchedule({ endTime: "12:00" }), clinicSchedule({ startTime: "14:00", bookingMethod: "APPOINTMENT" }),
    ], closing: "12:00" },
  ];
  for (const item of cases) await t.test(item.name, async (subtest) => {
    const fixture = registrationFixture(subtest, item);
    const response = await register();
    assert.equal(response.queueNumber, 18);
    assert.equal(fixture.state().appointments[0].doctorId, doctorId);
    assert.equal(fixture.state().appointments[0].endTime, item.closing);
  });
});

test("closed or paused queues roll back new patient, appointment, and queue registration", async (t) => {
  for (const queueStatus of ["CLOSED", "PAUSED"]) await t.test(queueStatus, async (subtest) => {
    const fixture = registrationFixture(subtest, { queueStatus });
    await assert.rejects(register({ existingPatientId: "", newPatient, invitePatient: true, inviteEmail: "fixture@example.invalid" }),
      (error) => error.statusCode === 409 && error.message.includes(queueStatus.toLowerCase()));
    assert.equal(fixture.calls.patientWrites, 1, "patient creation is inside the rejected transaction");
    assert.equal(fixture.calls.rolledBack, 1);
    assert.equal(fixture.state().patients.length, 1);
    assert.deepEqual(fixture.state().users, []);
    assert.deepEqual(fixture.state().appointments, []);
    assert.deepEqual(fixture.state().queues, []);
    assert.deepEqual(fixture.calls.audits, []);
  });
});

test("schedule dates, elapsed clinic closing, and the final minute fail before patient creation", async (t) => {
  const cases = [
    { input: { appointmentDate: "2030-01-06" }, status: 400 },
    { input: { appointmentDate: "2030-01-08" }, status: 400 },
    { options: { now: `${clinicDate}T09:00:00.000Z` }, status: 409 },
    { options: { now: `${clinicDate}T15:59:00.000Z`, schedules: [] }, status: 409 },
    { options: { inactiveDoctor: true }, status: 404 },
  ];
  for (const [index, item] of cases.entries()) await t.test(`guard ${index + 1}`, async (subtest) => {
    const fixture = registrationFixture(subtest, item.options);
    await assert.rejects(register({ existingPatientId: "", newPatient, ...item.input }), (error) => error.statusCode === item.status);
    assert.equal(fixture.calls.patientWrites, 0);
    assert.deepEqual(fixture.state().appointments, []);
    assert.deepEqual(fixture.state().queues, []);
  });
});

test("appointments keep explicit complete time slots and do not issue a queue number", async (t) => {
  const fixture = registrationFixture(t, { bookingMethod: "APPOINTMENT" });
  const response = await register({ bookingPath: "APPOINTMENT", startTime: "14:00", endTime: "14:30" });
  assert.equal(response.queueNumber, null);
  assert.deepEqual(fixture.state().queues, []);
  assert.deepEqual(fixture.calls.sessions, []);
  assert.equal(fixture.state().appointments[0].startTime, "14:00");
  assert.equal(fixture.state().appointments[0].endTime, "14:30");
  assert.equal(fixture.state().appointments[0].status, "CONFIRMED");
  assert.deepEqual(fixture.calls.appointmentCounts[0].NOT, { AND: [{ source: "WALK_IN" }, { bookingPath: "SCHEDULE" }] });
  assert.deepEqual(fixture.state().notifications.map((row) => row.userId), [patient.userId, "55555555-5555-4555-8555-555555555555", "secretary-user"]);
});

test("appointments still reject past times, partial slots, unavailable hours, and occupied slots", async (t) => {
  const cases = [
    { input: { startTime: "09:00", endTime: "09:30" }, status: 400 },
    { input: { startTime: "14:15", endTime: "14:30" }, status: 409 },
    { input: { startTime: "17:00", endTime: "17:30" }, status: 409 },
    { options: { unavailable: true }, status: 409 },
    { options: { occupied: true }, status: 409 },
  ];
  for (const [index, item] of cases.entries()) await t.test(`slot guard ${index + 1}`, async (subtest) => {
    const fixture = registrationFixture(subtest, { bookingMethod: "APPOINTMENT", ...item.options });
    await assert.rejects(register({ existingPatientId: "", newPatient, bookingPath: "APPOINTMENT", startTime: "14:00", endTime: "14:30", ...item.input }),
      (error) => error.statusCode === item.status);
    assert.equal(fixture.calls.patientWrites, 0);
    assert.deepEqual(fixture.state().appointments, []);
  });
});
