import assert from "node:assert/strict";
import test from "node:test";
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
const { prisma } = await import("../../src/config/prisma.js");
const { cancelDoctorAppointmentsByDate, recordDoctorAppointmentDiagnosis } = await import("../../src/services/doctorModuleService.js");
const { cancelAppointmentsByDateSchema } = await import("../../src/common/validators/doctorModuleSchemas.js");
const { enqueueAutomaticThirdInLineSms, enqueueThirdInLineSms } = await import("../../src/services/smsService.js");
const { getBusinessDateText } = await import("../../src/common/utils/date.js");

function mockMethod(t, model, name, implementation) {
  const original = model[name];
  const replacement = t.mock.fn(implementation);
  model[name] = replacement;
  t.after(() => { model[name] = original; });
  return replacement;
}

test("bulk cancellation validates its optional booking path", () => {
  const appointmentDate = getBusinessDateText();
  assert.equal(cancelAppointmentsByDateSchema.parse({ appointmentDate, bookingPath: "SCHEDULE" }).bookingPath, "SCHEDULE");
  assert.equal(cancelAppointmentsByDateSchema.parse({ appointmentDate }).bookingPath, undefined);
  assert.equal(cancelAppointmentsByDateSchema.safeParse({ appointmentDate, bookingPath: "INVALID" }).success, false);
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
    notification: {
      create: async () => ({}),
      createMany: async input => { sms.push(...input.data); assert.equal(input.skipDuplicates, true); return { count: 1 }; },
    },
  };
  mockMethod(t, prisma, "$queryRaw", async () => [{ installed: false }]);
  mockMethod(t, prisma.doctor, "findUnique", async () => ({ id: "doctor" }));
  mockMethod(t, prisma, "$transaction", async callback => callback(transaction));
  assert.deepEqual(await cancelDoctorAppointmentsByDate("doctor-user", { appointmentDate, bookingPath: "SCHEDULE" }), { cancelledAppointments: 2 });
  assert.equal(lookup.doctorId, "doctor");
  assert.equal(lookup.appointmentDate.toISOString().slice(0, 10), appointmentDate);
  assert.equal(lookup.bookingPath, "SCHEDULE");
  assert.deepEqual(updated.map(input => input.where.id), ["waiting", "called"]);
  assert.equal(sms.length, 2);
  assert.ok(sms.every(notification => notification.channel === "SMS" && notification.type === "DOCTOR_CANCELLATION" && notification.recipient === "639171234567"));
  assert.deepEqual(sms.map(notification => notification.deduplicationKey), ["sms:doctor-cancellation:waiting", "sms:doctor-cancellation:called"]);
  await assert.rejects(cancelDoctorAppointmentsByDate("doctor-user", { appointmentDate: "2000-01-01", bookingPath: "SCHEDULE" }), /past date/);

  updated.length = 0;
  await cancelDoctorAppointmentsByDate("doctor-user", { appointmentDate });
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
