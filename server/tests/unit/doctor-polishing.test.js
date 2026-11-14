import assert from "node:assert/strict";
import test from "node:test";
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
const { prisma } = await import("../../src/config/prisma.js");
const { cancelDoctorAppointmentsByDate, recordDoctorAppointmentDiagnosis } = await import("../../src/services/doctorModuleService.js");
const { cancelAppointmentsByDateSchema, doctorCancellationSchema, secretaryQueueStatusSchema, unavailablePeriodSchema } = await import("../../src/common/validators/doctorModuleSchemas.js");
const { enqueueAutomaticThirdInLineSms, enqueueThirdInLineSms } = await import("../../src/services/smsService.js");
const { getBusinessDateText } = await import("../../src/common/utils/date.js");
const { getPatientQueues, patientQueueStatusNotice } = await import("../../src/services/queueService.js");

function mockMethod(t, model, name, implementation) {
  const original = model[name];
  const replacement = t.mock.fn(implementation);
  model[name] = replacement;
  t.after(() => { model[name] = original; });
  return replacement;
}

test("bulk cancellation validates its optional booking path", () => {
  const input = { appointmentDate: getBusinessDateText(), reason: "Clinic staffing changed." };
  assert.equal(cancelAppointmentsByDateSchema.parse({ ...input, bookingPath: "SCHEDULE" }).bookingPath, "SCHEDULE");
  assert.equal(cancelAppointmentsByDateSchema.parse(input).bookingPath, undefined);
  assert.equal(cancelAppointmentsByDateSchema.safeParse({ ...input, bookingPath: "INVALID" }).success, false);
});

test("manual clinic and appointment cancellation schemas require a trimmed reason", () => {
  const appointmentDate = getBusinessDateText();
  const cases = [
    [cancelAppointmentsByDateSchema, { appointmentDate, bookingPath: "APPOINTMENT" }],
    [cancelAppointmentsByDateSchema, { appointmentDate, bookingPath: "SCHEDULE" }],
    [cancelAppointmentsByDateSchema, { appointmentDate, scheduleId: "5dfc75b2-73a0-4510-800f-3b2e94ba72f0" }],
    [unavailablePeriodSchema, { exceptionDate: appointmentDate }],
    [doctorCancellationSchema, {}],
    [secretaryQueueStatusSchema, { status: "CANCELLED" }],
  ];
  for (const [schema, payload] of cases) {
    for (const reason of [undefined, "", " \n\t ", "x".repeat(501)]) {
      const result = schema.safeParse({ ...payload, reason });
      assert.equal(result.success, false);
      assert.equal(result.error.issues[0].path[0], "reason");
    }
    assert.equal(schema.parse({ ...payload, reason: "  Doctor unavailable.  " }).reason, "Doctor unavailable.");
  }
  for (const status of ["CALLED", "SERVING", "COMPLETED", "SKIPPED"]) {
    assert.equal(secretaryQueueStatusSchema.safeParse({ status }).success, true);
  }
});

test("queue cancellation scopes the doctor, date and schedule lane and creates each cancellation SMS atomically", async t => {
  const appointmentDate = getBusinessDateText();
  const records = [
    { id: "waiting", bookingPath: "SCHEDULE", status: "IN_QUEUE" },
    { id: "called", bookingPath: "SCHEDULE", status: "IN_QUEUE" },
    { id: "serving", bookingPath: "SCHEDULE", status: "IN_CONSULTATION" },
    { id: "finished", bookingPath: "SCHEDULE", status: "COMPLETED" },
    { id: "booked", bookingPath: "APPOINTMENT", status: "IN_QUEUE" },
  ].map((record, index) => ({ ...record, doctorId: "doctor", appointmentDate: new Date(`${appointmentDate}T00:00:00Z`), startTime: "08:00", endTime: "08:30", patient: { userId: `patient-${index}`, contactNumber: "09171234567" }, queue: { id: `queue-${index}`, status: "WAITING", queueSessionId: "session", queueNumber: index + 1 } }));
  const updated = [];
  const sms = [];
  let lookup;
  const transaction = {
    appointment: {
      findMany: async ({ where }) => {
        lookup = where;
        return records.filter(record => record.doctorId === where.doctorId && (!where.bookingPath || record.bookingPath === where.bookingPath) && where.status.in.includes(record.status));
      },
      updateMany: async input => { updated.push(input); return { count: 1 }; },
    },
    queue: { update: async () => ({}) },
    queueSession: { updateMany: async () => ({ count: 0 }) },
    patientRecordAccess: { findFirst: async () => null },
    auditTrail: { create: async () => ({}) },
    notification: {
      create: async () => ({}),
      createMany: async input => { sms.push(...input.data); assert.equal(input.skipDuplicates, true); return { count: 1 }; },
    },
  };
  mockMethod(t, prisma, "$queryRaw", async () => [{ installed: false }]);
  mockMethod(t, prisma.doctor, "findUnique", async () => ({ id: "doctor" }));
  mockMethod(t, prisma, "$transaction", async callback => callback(transaction));
  const reason = "Clinic staffing changed.";
  assert.deepEqual(await cancelDoctorAppointmentsByDate("doctor-user", { appointmentDate, bookingPath: "SCHEDULE", reason }), { cancelledAppointments: 2 });
  assert.equal(lookup.doctorId, "doctor");
  assert.equal(lookup.appointmentDate.toISOString().slice(0, 10), appointmentDate);
  assert.equal(lookup.bookingPath, "SCHEDULE");
  assert.deepEqual(updated.map(input => input.where.id), ["waiting", "called"]);
  assert.equal(sms.length, 2);
  assert.ok(sms.every(notification => notification.channel === "SMS" && notification.type === "DOCTOR_CANCELLATION" && notification.recipient === "639171234567"));
  assert.deepEqual(sms.map(notification => notification.deduplicationKey), ["sms:doctor-cancellation:waiting", "sms:doctor-cancellation:called"]);
  await assert.rejects(cancelDoctorAppointmentsByDate("doctor-user", { appointmentDate: "2000-01-01", bookingPath: "SCHEDULE", reason }), /past date/);

  updated.length = 0;
  await cancelDoctorAppointmentsByDate("doctor-user", { appointmentDate, reason });
  assert.equal(lookup.bookingPath, undefined);
  assert.deepEqual(updated.map(input => input.where.id), ["waiting", "called", "booked"]);
});

test("automatic third-in-line scans only today's open sessions and deduplicates queue-entry alerts", async () => {
  let query;
  let status = "OPEN";
  let entries = [1, 2, 3, 4].map(number => ({ id: `queue-${number}`, queueNumber: number, status: number === 1 ? "SERVING" : "WAITING", checkedInAt: new Date(number), patient: { userId: `patient-${number}`, contactNumber: "09171234567" }, appointment: { startTime: "08:00", bookingPath: "SCHEDULE", source: "WALK_IN" } }));
  const stored = new Map();
  const transaction = {
    queueSession: { findUnique: async () => ({ status, doctor: { firstName: "Jeff", lastName: "Lagan" } }) },
    queue: { findMany: async () => entries },
    patientRecordAccess: { findFirst: async () => null },
    notification: { createMany: async ({ data, skipDuplicates }) => {
      assert.equal(skipDuplicates, true);
      let count = 0;
      for (const notification of data) if (!stored.has(notification.deduplicationKey)) { stored.set(notification.deduplicationKey, notification); count += 1; }
      return { count };
    } },
  };
  const options = {
    now: new Date("2026-10-22T01:00:00Z"),
    client: { queueSession: { findMany: async input => { query = input; return [{ id: "session" }]; } } },
    enqueue: id => enqueueThirdInLineSms(transaction, id),
  };
  assert.equal(await enqueueAutomaticThirdInLineSms(options), 1);
  assert.deepEqual(query.where, { status: "OPEN", queueDate: new Date("2026-10-22T00:00:00Z") });
  assert.ok(stored.has("sms:queue-near:queue-3"));
  assert.match(stored.get("sms:queue-near:queue-3").message, /Queue #3, you are now 3rd in line/);
  assert.equal(await enqueueAutomaticThirdInLineSms(options), 0);
  entries = entries.slice(1);
  assert.equal(await enqueueAutomaticThirdInLineSms(options), 1);
  assert.ok(stored.has("sms:queue-near:queue-4"));
  status = "PAUSED";
  assert.equal(await enqueueAutomaticThirdInLineSms(options), 0);
  status = "CLOSED";
  assert.equal(await enqueueAutomaticThirdInLineSms(options), 0);
  status = "OPEN";
  entries = entries.slice(0, 2);
  assert.equal(await enqueueAutomaticThirdInLineSms(options), 0);
  assert.equal(stored.size, 2);
});

test("appointment near-turn SMS keeps third-place eligibility and deduplication without patient queue numbers", async () => {
  let roomNumber = "OPD-7";
  let stored;
  const entries = [1, 2, 3].map(number => ({
    id: `booked-${number}`, queueNumber: 90 + number, status: "WAITING",
    patient: { userId: `patient-${number}`, contactNumber: "09171234567" },
    appointment: { startTime: `${String(number + 7).padStart(2, "0")}:00`, bookingPath: "APPOINTMENT" },
  }));
  const keys = new Set();
  const transaction = {
    queueSession: { findUnique: async () => ({ status: "OPEN", doctor: { firstName: "Test", lastName: "Doctor", roomNumber } }) },
    queue: { findMany: async () => entries },
    patientRecordAccess: { findFirst: async () => null },
    notification: { createMany: async ({ data }) => {
      stored = data[0];
      if (keys.has(stored.deduplicationKey)) return { count: 0 };
      keys.add(stored.deduplicationKey);
      return { count: 1 };
    } },
  };
  assert.equal(await enqueueThirdInLineSms(transaction, "session"), 1);
  assert.equal(stored.channel, "SMS");
  assert.equal(stored.deduplicationKey, "sms:queue-near:booked-3");
  assert.match(stored.message, /appointment with Test Doctor, MD is approaching/);
  assert.match(stored.message, /near room OPD-7/);
  assert.doesNotMatch(stored.message, /Queue|#93|3rd/i);
  assert.equal(await enqueueThirdInLineSms(transaction, "session"), 0);
  roomNumber = null;
  entries[2].id = "booked-without-room";
  assert.equal(await enqueueThirdInLineSms(transaction, "session"), 1);
  assert.match(stored.message, /near the clinic/);
  entries.pop();
  assert.equal(await enqueueThirdInLineSms(transaction, "session"), 0);
});

test("patient appointment notices use waiting and room guidance while schedule notices retain numbers", () => {
  const appointment = { queueNumber: 42, appointment: { bookingPath: "APPOINTMENT" } };
  const waiting = patientQueueStatusNotice(appointment, "WAITING");
  assert.equal(waiting.title, "Waiting for your appointment");
  assert.doesNotMatch(waiting.message, /queue|checked in|arrived|42/i);
  const called = patientQueueStatusNotice(appointment, "CALLED", "OPD-7");
  assert.equal(called.title, "Doctor ready");
  assert.match(called.message, /proceed to room OPD-7/);
  assert.match(patientQueueStatusNotice(appointment, "CALLED").message, /proceed to the clinic/);
  for (const status of ["CALLED", "SERVING", "COMPLETED", "SKIPPED", "CANCELLED"]) {
    assert.doesNotMatch(patientQueueStatusNotice(appointment, status).message, /queue number|42/i);
  }
  assert.deepEqual(patientQueueStatusNotice({ ...appointment, appointment: { bookingPath: "SCHEDULE" } }, "CALLED"), {
    title: "Queue status updated", message: "Queue number 42 is now called.",
  });
});

test("patient queue DTO identifies reserved appointments while preserving numbered schedule data", async t => {
  const date = new Date(`${getBusinessDateText()}T00:00:00Z`);
  const records = ["APPOINTMENT", "SCHEDULE"].map((bookingPath, index) => ({
    id: `queue-${index}`, queueSessionId: `session-${index}`, queueNumber: index ? 7 : 42,
    status: "WAITING", checkedInAt: new Date(),
    appointment: { id: `visit-${index}`, bookingPath, appointmentDate: date, startTime: "09:00", endTime: "09:30" },
    queueSession: {
      currentlyServingNumber: 5,
      queues: [{ queueNumber: 5, appointment: { bookingPath: index ? "SCHEDULE" : "APPOINTMENT" } }],
      doctor: { id: "doctor", firstName: "Test", lastName: "Doctor", roomNumber: "OPD-7" },
    },
  }));
  mockMethod(t, prisma.patient, "findUnique", async () => ({ id: "patient" }));
  mockMethod(t, prisma.patientRecordAccess, "findMany", async () => []);
  mockMethod(t, prisma.appointment, "findMany", async () => []);
  mockMethod(t, prisma.queue, "findMany", async ({ where }) => {
    if (where.patientId) return records;
    const record = records.find(entry => entry.queueSessionId === where.queueSessionId);
    return record.appointment.bookingPath === "SCHEDULE"
      ? [{ ...record, id: "earlier", queueNumber: 6 }, record]
      : [record];
  });
  records[1].queueSession.queues[0].appointment.bookingPath = "APPOINTMENT";
  const [appointment, schedule] = await getPatientQueues("patient-user");
  assert.equal(appointment.bookingPath, "APPOINTMENT");
  assert.equal(appointment.status, "WAITING");
  assert.equal(appointment.currentlyServingBookingPath, "APPOINTMENT");
  assert.deepEqual(appointment.appointment, { id: "visit-0", date: getBusinessDateText(), startTime: "09:00", endTime: "09:30", bookingPath: "APPOINTMENT" });
  assert.equal(schedule.bookingPath, "SCHEDULE");
  assert.equal(schedule.queueNumber, 7);
  assert.equal(schedule.peopleAhead, 1);
  assert.equal(schedule.currentlyServingNumber, 5);
  assert.equal(schedule.currentlyServingBookingPath, "APPOINTMENT");
  records[1].queueSession.queues[0].appointment.bookingPath = "SCHEDULE";
  assert.equal((await getPatientQueues("patient-user"))[1].currentlyServingBookingPath, "SCHEDULE");
  records[1].queueSession.currentlyServingNumber = null;
  records[1].queueSession.queues = [];
  assert.equal((await getPatientQueues("patient-user"))[1].currentlyServingBookingPath, null);
});

test("diagnosis save rejects a patient whose turn ended after the initial lookup", async t => {
  mockMethod(t, prisma, "$queryRaw", async () => [{ installed: false }]);
  mockMethod(t, prisma.doctor, "findUnique", async () => ({ id: "doctor" }));
  mockMethod(t, prisma.appointment, "findFirst", async () => ({ id: "visit", status: "IN_CONSULTATION", queue: { status: "SERVING" } }));
  let predicate;
  mockMethod(t, prisma, "$transaction", async callback => callback({
    appointment: { updateMany: async ({ where }) => { predicate = where; return { count: 0 }; } },
  }));
  await assert.rejects(recordDoctorAppointmentDiagnosis("doctor-user", "visit", { diagnosis: "Allergic rhinitis" }), /currently being served/);
  assert.deepEqual(predicate, { id: "visit", doctorId: "doctor", status: "IN_CONSULTATION", queue: { is: { status: "SERVING" } } });
});
