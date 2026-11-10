import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:1/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";

const { prisma } = await import("../../src/config/prisma.js");
const { listStaffSchedules } = await import("../../src/services/staffScheduleService.js");
const { staffScheduleQuerySchema } = await import("../../src/common/validators/staffSchemas.js");
const { staffRouter } = await import("../../src/routes/staffRoutes.js");
const { authenticate } = await import("../../src/middleware/auth.js");
const { errorHandler } = await import("../../src/middleware/errorHandler.js");

const selectedDate = "2020-01-06"; // Historical Monday: monitoring has no booking-date gate.
const asDate = (value) => new Date(`${value}T00:00:00Z`);
function schedule(fields = {}) {
  return {
    id: "weekly", dayOfWeek: "MONDAY", startTime: "08:00", endTime: "12:00",
    bookingMethod: "SCHEDULE", patientBookingOpensAt: "06:00", slotDurationMinutes: 30,
    effectiveFrom: asDate("2020-01-01"), effectiveUntil: null, ...fields,
  };
}
function doctor(fields = {}) {
  return {
    id: "doctor", firstName: "Anne", middleName: null, lastName: "Doctor", suffix: null,
    specialization: "General Medicine", roomNumber: "OPD-1", isAcceptingAppointments: false,
    schedules: [schedule()], scheduleExceptions: [], ...fields,
  };
}
const databaseFor = (doctors) => ({ doctor: { findMany: async () => doctors } });

test("monitor query requires a valid calendar date and permits historical and future dates", () => {
  for (const date of [selectedDate, "2030-01-07"]) {
    assert.deepEqual(staffScheduleQuerySchema.parse({ date }), { date });
  }
  for (const input of [{}, { date: "2020-02-30" }, { date: "tomorrow" }, { date: [selectedDate] }]) {
    assert.equal(staffScheduleQuerySchema.safeParse(input).success, false);
  }
});

test("monitor fetches only active doctors and published nonexpired hours without booking or patient data", async () => {
  let query;
  const result = await listStaffSchedules({ date: selectedDate }, {
    doctor: { findMany: async (input) => { query = input; return [doctor()]; } },
  });
  assert.deepEqual(query.where, { user: { status: "ACTIVE" } });
  assert.deepEqual(query.select.schedules.where, {
    isActive: true, OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: asDate(selectedDate) } }],
  });
  assert.deepEqual(query.select.scheduleExceptions.where, { exceptionDate: asDate(selectedDate) });
  assert.equal(query.select.appointments, undefined);
  assert.equal(query.select.queueSessions, undefined);
  assert.equal(query.select.schedules.select.createdById, undefined);
  assert.equal(query.select.scheduleExceptions.select.createdById, undefined);
  assert.equal(result.date, selectedDate);
  assert.equal(result.doctors[0].isAcceptingAppointments, false, "Stopped online booking does not hide clinic hours.");
  assert.equal(result.doctors[0].name, "Anne Doctor");
  assert.equal(result.doctors[0].schedules[0].effectiveFrom, "2020-01-01");
  assert.deepEqual(result.doctors[0].windows, [{ startTime: "08:00", endTime: "12:00", bookingMethod: "SCHEDULE" }]);
});

test("day windows obey weekday and inclusive effective periods while upcoming weekly hours remain published", async () => {
  const rows = [
    schedule({ id: "last-day", effectiveUntil: asDate(selectedDate) }),
    schedule({ id: "first-day", startTime: "13:00", endTime: "14:00", effectiveFrom: asDate(selectedDate) }),
    schedule({ id: "upcoming", effectiveFrom: asDate("2020-01-13") }),
    schedule({ id: "tuesday", dayOfWeek: "TUESDAY" }),
  ];
  const { doctors: [result] } = await listStaffSchedules({ date: selectedDate }, databaseFor([doctor({ schedules: rows })]));
  assert.equal(result.schedules.length, 4);
  assert.equal(result.schedules[2].effectiveFrom, "2020-01-13");
  assert.equal(result.schedules[0].effectiveUntil, selectedDate);
  assert.deepEqual(result.windows, [
    { startTime: "08:00", endTime: "12:00", bookingMethod: "SCHEDULE" },
    { startTime: "13:00", endTime: "14:00", bookingMethod: "SCHEDULE" },
  ]);
});

test("timed cancellations split both clinic methods, including overlapping cancellations and overrides", async () => {
  const exceptions = [
    { id: "cancel-a", type: "UNAVAILABLE", startTime: "09:00", endTime: "10:00", reason: "Meeting" },
    { id: "cancel-b", type: "UNAVAILABLE", startTime: "09:30", endTime: "11:00", reason: "Extended meeting" },
    { id: "override", type: "AVAILABLE_OVERRIDE", startTime: "10:30", endTime: "13:00", reason: "Extra clinic" },
  ];
  const { doctors: [result] } = await listStaffSchedules({ date: selectedDate }, databaseFor([doctor({
    schedules: [schedule(), schedule({ id: "appointment", bookingMethod: "APPOINTMENT", startTime: "08:30" })],
    scheduleExceptions: exceptions,
  })]));
  assert.deepEqual(result.windows, [
    { startTime: "08:00", endTime: "09:00", bookingMethod: "SCHEDULE" },
    { startTime: "08:30", endTime: "09:00", bookingMethod: "APPOINTMENT" },
    { startTime: "11:00", endTime: "12:00", bookingMethod: "SCHEDULE" },
    { startTime: "11:00", endTime: "12:00", bookingMethod: "APPOINTMENT" },
    { startTime: "11:00", endTime: "13:00", bookingMethod: "BOTH" },
  ]);
  assert.deepEqual(result.exceptions, exceptions);
});

test("full-day and one-sided unavailability suppress all hours even when an override exists", async () => {
  for (const blocker of [
    { startTime: null, endTime: null }, { startTime: "09:00", endTime: null }, { startTime: null, endTime: "10:00" },
  ]) {
    const { doctors: [result] } = await listStaffSchedules({ date: selectedDate }, databaseFor([doctor({
      scheduleExceptions: [
        { id: "closed", type: "UNAVAILABLE", ...blocker, reason: "Away" },
        { id: "extra", type: "AVAILABLE_OVERRIDE", startTime: "13:00", endTime: "15:00", reason: null },
      ],
    })]));
    assert.deepEqual(result.windows, []);
    assert.equal(result.schedules.length, 1, "Published weekly hours remain visible alongside the cancellation.");
  }
});

test("override-only clinic and an empty directory are valid monitor results", async () => {
  const { doctors: [result] } = await listStaffSchedules({ date: "2030-01-07" }, databaseFor([doctor({
    schedules: [], scheduleExceptions: [{ id: "extra", type: "AVAILABLE_OVERRIDE", startTime: "15:00", endTime: "16:00", reason: null }],
  })]));
  assert.deepEqual(result.windows, [{ startTime: "15:00", endTime: "16:00", bookingMethod: "BOTH" }]);
  assert.deepEqual(await listStaffSchedules({ date: selectedDate }, databaseFor([])), { date: selectedDate, doctors: [] });
});

test("schedule GET enforces staff role and operations permission before schedule reads", async (t) => {
  const middleware = staffRouter.stack.filter((layer) => !layer.route).map((layer) => layer.handle);
  assert.equal(middleware[0], authenticate);
  const routes = staffRouter.stack.filter((layer) => layer.route?.path === "/schedules");
  assert.equal(routes.length, 1);
  assert.deepEqual(Object.keys(routes[0].route.methods), ["get"]);
  let reads = 0;
  let granted = true;
  const originalRead = prisma.doctor.findMany;
  const originalPermission = prisma.rolePermission.findFirst;
  prisma.doctor.findMany = async () => { reads += 1; return [doctor()]; };
  prisma.rolePermission.findFirst = async ({ where }) => {
    assert.equal(where.permission.code, "OPD_OPERATIONS_ACCESS");
    return granted ? { roleId: "staff-role" } : null;
  };
  t.after(() => { prisma.doctor.findMany = originalRead; prisma.rolePermission.findFirst = originalPermission; });

  const app = express();
  app.use((req, _res, next) => { req.auth = { userId: "staff-user", role: req.get("x-test-role") ?? "OPD_STAFF" }; next(); });
  app.use(...middleware.slice(1));
  app.get("/staff/schedules", ...routes[0].route.stack.map((layer) => layer.handle));
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}/staff/schedules`;
  const response = await fetch(`${url}?date=${selectedDate}`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).doctors[0].windows.length, 1);
  assert.equal(reads, 1);
  for (const role of ["PATIENT", "DOCTOR", "DOCTOR_SECRETARY", "ADMIN"]) {
    const denied = await fetch(`${url}?date=${selectedDate}`, { headers: { "x-test-role": role } });
    assert.equal(denied.status, 403);
  }
  granted = false;
  assert.equal((await fetch(`${url}?date=${selectedDate}`)).status, 403);
  granted = true;
  for (const query of ["", "?date=2020-02-30", `?date=${selectedDate}&date=2030-01-07`]) {
    assert.equal((await fetch(`${url}${query}`)).status, 400);
  }
  assert.equal(reads, 1, "Role, permission, and validation refusals occur before schedule access.");
});
