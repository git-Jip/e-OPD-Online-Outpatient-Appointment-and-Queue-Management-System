import assert from "node:assert/strict";
import { test } from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:1/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";

const { prisma } = await import("../../src/config/prisma.js");
const { getDoctorAvailability, getDoctorMonthlyAvailability } = await import("../../src/services/doctorService.js");
const { resolveClinicEndTime } = await import("../../src/services/clinicEndTimeService.js");

const doctorId = "11111111-1111-4111-8111-111111111111";
const clinicDate = "2030-01-07";
const allTimes = ["09:00", "09:30", "10:00", "10:30"];

function replace(t, target, key, implementation) {
  const original = target[key];
  target[key] = t.mock.fn(implementation);
  t.after(() => { target[key] = original; });
}

function project(row, select) {
  return select
    ? Object.fromEntries(Object.entries(select).filter(([, included]) => included)
      .map(([key]) => [key, row[key]]))
    : row;
}

function mockAvailability(t, appointments) {
  // 08:00 in the hospital: all four clinic slots remain in the future.
  t.mock.timers.enable({ apis: ["Date"], now: new Date(`${clinicDate}T00:00:00.000Z`) });
  const date = new Date(`${clinicDate}T00:00:00.000Z`);
  const rows = appointments.map((appointment) => ({
    doctorId, appointmentDate: date, status: "IN_QUEUE", ...appointment,
  }));
  const schedule = {
    id: "22222222-2222-4222-8222-222222222222",
    doctorId, dayOfWeek: "MONDAY", isActive: true,
    startTime: "09:00", endTime: "11:00", patientBookingOpensAt: "06:00",
    slotDurationMinutes: 30, maxPatients: 1, bookingMethod: "BOTH",
    effectiveFrom: new Date("2030-01-01T00:00:00.000Z"), effectiveUntil: null,
  };
  replace(t, prisma.doctor, "findFirst", async ({ where }) => {
    assert.equal(where.id, doctorId);
    return { id: doctorId, firstName: "Test", lastName: "Doctor", specialization: "Internal Medicine" };
  });
  replace(t, prisma.doctorSchedule, "findMany", async ({ where, select }) => {
    assert.equal(where.doctorId, doctorId);
    return [project(schedule, select)];
  });
  replace(t, prisma.scheduleException, "findMany", async () => []);
  replace(t, prisma.appointment, "findMany", async ({ where, select }) => {
    assert.equal(where.doctorId, doctorId);
    const requestedDate = where.appointmentDate;
    return rows.filter((row) => requestedDate instanceof Date
      ? row.appointmentDate.getTime() === requestedDate.getTime()
      : row.appointmentDate >= requestedDate.gte && row.appointmentDate <= requestedDate.lte)
      .filter((row) => !where.status.notIn.includes(row.status))
      // Honor actual Prisma projection: missing source/path selections must
      // make the behavioral assertions fail instead of leaking fixture fields.
      .map((row) => project(row, select));
  });
}

async function dailyAndMonthly() {
  const daily = await getDoctorAvailability(doctorId, clinicDate);
  const monthly = await getDoctorMonthlyAvailability(doctorId, "2030-01");
  const monthDay = monthly.days.find((day) => day.date === clinicDate);
  assert.ok(monthDay, "monthly availability must include the clinic date");
  return { daily, monthDay };
}

const queuedWalkIn = {
  startTime: "08:00", endTime: "23:59", source: "WALK_IN", bookingPath: "SCHEDULE",
};

test("daily and monthly appointment slots ignore broad walk-in queue metadata", async (t) => {
  mockAvailability(t, [queuedWalkIn]);
  const { daily, monthDay } = await dailyAndMonthly();
  for (const result of [daily, monthDay]) {
    assert.deepEqual(result.appointmentTimes.map((slot) => slot.startTime), allTimes);
    assert.ok(result.appointmentSlots.every((slot) => slot.available && slot.reason === null));
    assert.ok(result.methods.includes("APPOINTMENT"));
  }
  assert.deepEqual(daily.slots.map((slot) => slot.startTime), allTimes);
  assert.equal(monthDay.slotCount, 4);
});

test("daily and monthly slots retain both online and staff appointment reservations", async (t) => {
  mockAvailability(t, [
    queuedWalkIn,
    { startTime: "09:30", endTime: "10:00", source: "ONLINE", bookingPath: "APPOINTMENT" },
    { startTime: "10:00", endTime: "10:30", source: "WALK_IN", bookingPath: "APPOINTMENT" },
  ]);
  const { daily, monthDay } = await dailyAndMonthly();
  for (const result of [daily, monthDay]) {
    assert.deepEqual(result.appointmentTimes.map((slot) => slot.startTime), ["09:00", "10:30"]);
    assert.deepEqual(result.appointmentSlots.filter((slot) => !slot.available)
      .map((slot) => [slot.startTime, slot.reason]), [["09:30", "TAKEN"], ["10:00", "TAKEN"]]);
  }
});

test("online SCHEDULE bookings still consume clinic capacity and reserve appointment time", async (t) => {
  mockAvailability(t, [
    queuedWalkIn,
    { startTime: "09:00", endTime: "09:30", source: "ONLINE", bookingPath: "SCHEDULE" },
  ]);
  const { daily, monthDay } = await dailyAndMonthly();
  for (const result of [daily, monthDay]) {
    assert.deepEqual(result.appointmentTimes.map((slot) => slot.startTime), allTimes.slice(1));
    assert.equal(result.appointmentSlots.find((slot) => slot.startTime === "09:00").reason, "TAKEN");
  }
  assert.deepEqual(daily.slots.map((slot) => slot.startTime), allTimes.slice(1));
  assert.ok(daily.slots.every((slot) => slot.remainingCapacity === 1));
  assert.equal(monthDay.slotCount, 3);
});

test("clinic closing keeps legacy appointment fallback and prefers configured hours", async () => {
  let fallbackReads = 0;
  const database = {
    doctorSchedule: { findMany: async () => [] },
    scheduleException: { findMany: async () => [] },
    appointment: { findFirst: async () => {
      fallbackReads += 1;
      return { endTime: "12:00" };
    } },
  };
  assert.equal(await resolveClinicEndTime({ doctorId, clinicDate }, database), "12:00");
  assert.equal(fallbackReads, 1);
  database.doctorSchedule.findMany = async () => [{ endTime: "14:00" }, { endTime: "17:00" }];
  assert.equal(await resolveClinicEndTime({ doctorId, clinicDate }, database), "17:00");
  assert.equal(fallbackReads, 1, "configured clinic closing takes precedence over earlier visits");
});
