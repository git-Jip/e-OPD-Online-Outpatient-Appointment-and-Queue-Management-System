import assert from "node:assert/strict";
import { test } from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:1/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";

const { prisma } = await import("../../src/config/prisma.js");
const { listStaffDoctors } = await import("../../src/services/staffService.js");
const { staffDoctorQuerySchema } = await import("../../src/common/validators/staffSchemas.js");
const { getDoctors } = await import("../../src/controllers/staffController.js");
const { doctorRouter } = await import("../../src/routes/doctorRoutes.js");
const { authenticate } = await import("../../src/middleware/auth.js");

const date = "2030-01-07";
const dayNames = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

test("authenticated staff can read monthly appointment dates without granting appointment changes", () => {
  assert.equal(doctorRouter.stack.find((layer) => !layer.route).handle, authenticate);
  const route = doctorRouter.stack.find((layer) => layer.route?.path === "/:id/monthly-availability" && layer.route.methods.get);
  assert.ok(route);
  const authorize = route.route.stack[0].handle;
  for (const role of ["PATIENT", "OPD_STAFF"]) {
    let allowed = false;
    authorize({ auth: { role } }, {}, () => { allowed = true; });
    assert.equal(allowed, true);
  }
  assert.throws(() => authorize({ auth: { role: "ADMIN" } }, {}, () => assert.fail("unexpected access")), (error) => error.statusCode === 403);
  assert.ok(doctorRouter.stack.filter((layer) => layer.route).every((layer) => Object.keys(layer.route.methods).every((method) => method === "get")));
});

function doctor(id, fields = {}) {
  return {
    id, firstName: id, lastName: "Doctor", specialization: "General Medicine",
    roomNumber: "OPD-1", isAcceptingAppointments: true, user: { status: "ACTIVE" }, ...fields,
  };
}

function schedule(doctorId, fields = {}) {
  const clinicDate = fields.clinicDate ?? date;
  return {
    doctorId, dayOfWeek: dayNames[new Date(`${clinicDate}T00:00:00Z`).getUTCDay()],
    startTime: "09:00", endTime: "11:00", bookingMethod: "SCHEDULE", isActive: true,
    patientBookingOpensAt: "12:00", slotDurationMinutes: 30, maxPatients: 1,
    effectiveFrom: new Date(`${clinicDate}T00:00:00Z`), effectiveUntil: null, ...fields,
  };
}

function fixture(t, { doctors, schedules = [], exceptions = [], appointments = [], sessions = [] }) {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(`${date}T00:00:00Z`) });
  const calls = {};
  function replace(model, key, name, implementation) {
    const original = model[key];
    calls[name] = t.mock.fn(implementation);
    model[key] = calls[name];
    t.after(() => { model[key] = original; });
  }
  replace(prisma.doctor, "findMany", "doctors", async ({ where, include }) => {
    assert.deepEqual(where, { user: { status: "ACTIVE" } });
    return doctors.filter((item) => item.user.status === "ACTIVE").map((item) => {
      if (!include) return item;
      const scheduleWhere = include.schedules.where;
      const exceptionWhere = include.scheduleExceptions.where;
      return { ...item,
        schedules: schedules.filter((window) => window.doctorId === item.id &&
          window.isActive === scheduleWhere.isActive && scheduleWhere.bookingMethod.in.includes(window.bookingMethod) &&
          (!window.effectiveUntil || window.effectiveUntil >= scheduleWhere.OR[1].effectiveUntil.gte)),
        scheduleExceptions: exceptions.filter((exception) => exception.doctorId === item.id &&
          exception.type === exceptionWhere.type && exception.startTime && exception.endTime &&
          new Date(`${exception.clinicDate ?? date}T00:00:00Z`) >= exceptionWhere.exceptionDate.gte),
      };
    });
  });
  replace(prisma.doctor, "findFirst", "bookableDoctor", async ({ where }) => doctors.find((item) =>
    item.id === where.id && item.isAcceptingAppointments && item.user.status === "ACTIVE") ?? null);
  replace(prisma.doctorSchedule, "findMany", "schedules", async ({ where }) => schedules.filter((item) =>
    item.doctorId === where.doctorId && item.dayOfWeek === where.dayOfWeek && item.isActive &&
    item.effectiveFrom <= where.effectiveFrom.lte &&
    (!item.effectiveUntil || item.effectiveUntil >= where.OR[1].effectiveUntil.gte)));
  replace(prisma.scheduleException, "findMany", "exceptions", async ({ where }) => exceptions.filter((item) =>
    item.doctorId === where.doctorId && (item.clinicDate ?? date) === where.exceptionDate.toISOString().slice(0, 10)));
  replace(prisma.appointment, "findMany", "appointments", async ({ where, select }) => appointments.filter((item) =>
    item.doctorId === where.doctorId && (item.clinicDate ?? date) === where.appointmentDate.toISOString().slice(0, 10) &&
    !where.status.notIn.includes(item.status ?? "CONFIRMED"))
    .map((item) => Object.fromEntries(Object.keys(select).map((key) => [key, item[key]]))));
  replace(prisma.queueSession, "findMany", "sessions", async ({ where }) => {
    assert.equal(where.queueDate.toISOString().slice(0, 10), date);
    return sessions.filter((item) => where.doctorId.in.includes(item.doctorId));
  });
  return calls;
}

test("doctor query accepts legacy calls and requires a valid date/method pair", () => {
  assert.deepEqual(staffDoctorQuerySchema.parse({}), {});
  assert.deepEqual(staffDoctorQuerySchema.parse({ date, bookingPath: "SCHEDULE" }), { date, bookingPath: "SCHEDULE" });
  for (const query of [
    { date }, { bookingPath: "SCHEDULE" }, { date: "2030-02-30", bookingPath: "SCHEDULE" },
    { date, bookingPath: "OTHER" }, { date: [date], bookingPath: "SCHEDULE" },
  ]) assert.equal(staffDoctorQuerySchema.safeParse(query).success, false);
});

test("legacy doctor response and controller envelope retain their exact shape", async (t) => {
  const calls = fixture(t, { doctors: [doctor("active"), doctor("inactive", { user: { status: "INACTIVE" } })] });
  const expected = [{ id: "active", name: "active Doctor, MD", specialization: "General Medicine", roomNumber: "OPD-1", isAcceptingAppointments: true }];
  assert.deepEqual(await listStaffDoctors(), expected);
  let body;
  await getDoctors({ query: {} }, { json: (value) => { body = value; } });
  assert.deepEqual(body, { doctors: expected });
  for (const name of ["schedules", "exceptions", "appointments", "sessions", "bookableDoctor"]) {
    assert.equal(calls[name].mock.callCount(), 0, `legacy calls must not read ${name}`);
  }
  await assert.rejects(getDoctors({ query: { date } }, { json: () => assert.fail("invalid query must not respond successfully") }));
  assert.equal(calls.doctors.mock.callCount(), 2, "invalid paired query fails before a database read");
});

test("schedule eligibility allows pre-session counter admission without online gates or capacity", async (t) => {
  const calls = fixture(t, {
    doctors: [doctor("counter", { isAcceptingAppointments: false })],
    schedules: [schedule("counter")],
    appointments: [{ doctorId: "counter", startTime: "09:00", endTime: "09:30", source: "ONLINE", bookingPath: "SCHEDULE" }],
  });
  const [result] = await listStaffDoctors({ date, bookingPath: "SCHEDULE" });
  assert.deepEqual(result.walkInAvailability, {
    available: true, reason: null, windows: [{ startTime: "09:00", endTime: "11:00" }], appointmentTimes: [],
  });
  assert.equal(calls.sessions.mock.callCount(), 1);
  assert.equal(calls.bookableDoctor.mock.callCount(), 0);
  assert.equal(calls.appointments.mock.callCount(), 0);
});

test("schedule eligibility explains missing, elapsed, cancelled, paused, and closed clinics", async (t) => {
  const ids = ["none", "appointment-only", "elapsed", "cancelled-tail", "whole-day", "paused", "closed", "override", "inactive-window", "future-effective"];
  const calls = fixture(t, {
    doctors: ids.map((id) => doctor(id)),
    schedules: [
      schedule("appointment-only", { bookingMethod: "APPOINTMENT" }),
      schedule("elapsed", { startTime: "06:00", endTime: "07:00" }),
      schedule("cancelled-tail", { startTime: "07:00", endTime: "09:00" }),
      ...["whole-day", "paused", "closed"].map((id) => schedule(id)),
      schedule("inactive-window", { isActive: false }),
      schedule("future-effective", { effectiveFrom: new Date("2030-01-08T00:00:00Z") }),
    ],
    exceptions: [
      { doctorId: "cancelled-tail", type: "UNAVAILABLE", startTime: "08:00", endTime: "09:00" },
      { doctorId: "whole-day", type: "UNAVAILABLE", startTime: null, endTime: null },
      { doctorId: "override", type: "AVAILABLE_OVERRIDE", startTime: "10:00", endTime: "12:00" },
    ],
    sessions: [{ doctorId: "paused", status: "PAUSED" }, { doctorId: "closed", status: "CLOSED" }],
  });
  const results = new Map((await listStaffDoctors({ date, bookingPath: "SCHEDULE" })).map((item) => [item.id, item.walkInAvailability]));
  for (const id of ["none", "appointment-only", "whole-day", "inactive-window", "future-effective"]) {
    assert.equal(results.get(id).reason, "No clinic on this date.");
    assert.equal(results.get(id).available, false);
  }
  for (const id of ["elapsed", "cancelled-tail"]) assert.equal(results.get(id).reason, "Clinic hours have ended.");
  assert.equal(results.get("paused").reason, "The clinic queue is paused.");
  assert.equal(results.get("closed").reason, "The clinic queue is closed.");
  assert.equal(results.get("override").available, true);
  assert.deepEqual(results.get("override").windows, [{ startTime: "10:00", endTime: "12:00" }]);
  assert.equal(calls.sessions.mock.callCount(), 1, "queue states are fetched in one query for the doctor list");
});

test("appointment eligibility returns real free slots and ignores queue state", async (t) => {
  const calls = fixture(t, {
    doctors: [doctor("available"), doctor("full"), doctor("stopped", { isAcceptingAppointments: false })],
    schedules: [schedule("available", { bookingMethod: "APPOINTMENT" }), schedule("full", { bookingMethod: "APPOINTMENT" })],
    appointments: [
      { doctorId: "available", startTime: "09:00", endTime: "09:30", source: "ONLINE", bookingPath: "APPOINTMENT" },
      { doctorId: "available", startTime: "08:00", endTime: "23:59", source: "WALK_IN", bookingPath: "SCHEDULE" },
      { doctorId: "full", startTime: "09:00", endTime: "11:00", source: "WALK_IN", bookingPath: "APPOINTMENT" },
    ],
    sessions: [{ doctorId: "available", status: "CLOSED" }],
  });
  const results = new Map((await listStaffDoctors({ date, bookingPath: "APPOINTMENT" })).map((item) => [item.id, item.walkInAvailability]));
  assert.deepEqual(results.get("available"), {
    available: true, reason: null, windows: [{ startTime: "09:00", endTime: "11:00" }],
    appointmentTimes: [
      { startTime: "09:30", endTime: "10:00" }, { startTime: "10:00", endTime: "10:30" }, { startTime: "10:30", endTime: "11:00" },
    ],
  });
  assert.equal(results.get("full").reason, "No appointment times remain on this date. Choose another date.");
  assert.equal(results.get("full").available, false);
  assert.equal(results.get("stopped").reason, "The doctor is not accepting appointments.");
  assert.equal(calls.sessions.mock.callCount(), 0, "booked appointments do not join the queue until check-in");
});

test("appointment doctor selection follows offered methods across dates while booking still requires a free time", async (t) => {
  const ids = ["another-day", "schedule-only", "inactive", "expired", "future", "legacy-both", "one-off", "past-override", "stopped", "fully-booked"];
  fixture(t, {
    doctors: ids.map((id) => doctor(id, { isAcceptingAppointments: id !== "stopped" })),
    schedules: [
      schedule("another-day", { bookingMethod: "APPOINTMENT", dayOfWeek: "TUESDAY" }),
      schedule("schedule-only"),
      schedule("inactive", { bookingMethod: "APPOINTMENT", isActive: false }),
      schedule("expired", { bookingMethod: "APPOINTMENT", effectiveUntil: new Date("2030-01-06T00:00:00Z") }),
      schedule("future", { bookingMethod: "APPOINTMENT", effectiveFrom: new Date("2030-02-01T00:00:00Z") }),
      schedule("legacy-both", { bookingMethod: "BOTH", dayOfWeek: "TUESDAY" }),
      schedule("stopped", { bookingMethod: "APPOINTMENT" }),
      schedule("fully-booked", { bookingMethod: "APPOINTMENT" }),
    ],
    exceptions: [
      { doctorId: "one-off", type: "AVAILABLE_OVERRIDE", clinicDate: "2030-01-08", startTime: "09:00", endTime: "10:00" },
      { doctorId: "past-override", type: "AVAILABLE_OVERRIDE", clinicDate: "2030-01-06", startTime: "09:00", endTime: "10:00" },
    ],
    appointments: [{ doctorId: "fully-booked", startTime: "09:00", endTime: "11:00", bookingPath: "APPOINTMENT", source: "ONLINE" }],
  });
  const results = new Map((await listStaffDoctors({ date, bookingPath: "APPOINTMENT" })).map((item) => [item.id, item]));
  for (const id of ["another-day", "future", "legacy-both", "one-off", "fully-booked"]) {
    assert.equal(results.get(id).acceptsAppointments, true, `${id} must remain selectable even without free times on this date`);
    assert.equal(results.get(id).walkInAvailability.available, false);
    assert.deepEqual(results.get(id).walkInAvailability.appointmentTimes, []);
    assert.match(results.get(id).walkInAvailability.reason, /Choose another date/);
  }
  for (const id of ["schedule-only", "inactive", "expired", "past-override", "stopped"]) {
    assert.equal(results.get(id).acceptsAppointments, false, `${id} must not be selectable for appointments`);
    assert.equal(results.get(id).walkInAvailability.available, false);
  }
  const nextDay = await listStaffDoctors({ date: "2030-01-08", bookingPath: "APPOINTMENT" });
  const availableDoctor = nextDay.find((item) => item.id === "another-day");
  assert.equal(availableDoctor.acceptsAppointments, true);
  assert.equal(availableDoctor.walkInAvailability.available, true);
  assert.equal(availableDoctor.walkInAvailability.appointmentTimes.length, 4);
});

test("invalid booking dates disable options without clinic reads; future appointment dates remain available", async (t) => {
  const calls = fixture(t, {
    doctors: [doctor("doctor")],
    schedules: [schedule("doctor", { clinicDate: "2030-01-08", bookingMethod: "APPOINTMENT" })],
  });
  const [futureSchedule] = await listStaffDoctors({ date: "2030-01-08", bookingPath: "SCHEDULE" });
  assert.equal(futureSchedule.walkInAvailability.available, false);
  assert.match(futureSchedule.walkInAvailability.reason, /today only/);
  const [pastAppointment] = await listStaffDoctors({ date: "2030-01-06", bookingPath: "APPOINTMENT" });
  assert.equal(pastAppointment.walkInAvailability.available, false);
  assert.match(pastAppointment.walkInAvailability.reason, /past/);
  assert.equal(calls.schedules.mock.callCount(), 0);
  assert.equal(calls.sessions.mock.callCount(), 0);
  const [futureAppointment] = await listStaffDoctors({ date: "2030-01-08", bookingPath: "APPOINTMENT" });
  assert.equal(futureAppointment.walkInAvailability.available, true);
  assert.equal(futureAppointment.walkInAvailability.appointmentTimes.length, 4);
});
