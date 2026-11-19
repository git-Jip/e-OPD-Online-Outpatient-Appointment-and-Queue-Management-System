import assert from "node:assert/strict";
import { test } from "node:test";

const { findNextClinicDate, NEXT_CLINIC_LOOKAHEAD_DAYS } = await import("../../src/services/doctorService.js");

// 2026-11-18 is a Wednesday, the clinic date the directory is checked against.
const TODAY = "2026-11-18";
const day = (text) => new Date(`${text}T00:00:00.000Z`);

const weeklyWindow = (dayOfWeek, startTime, endTime, bookingMethod, extra = {}) => ({
  dayOfWeek,
  startTime,
  endTime,
  bookingMethod,
  patientBookingOpensAt: "06:00",
  slotDurationMinutes: 30,
  effectiveFrom: day("2026-01-01"),
  effectiveUntil: null,
  ...extra,
});

const exception = (exceptionDate, type, startTime = null, endTime = null) => ({
  exceptionDate: day(exceptionDate),
  type,
  startTime,
  endTime,
});

test("a later weekly window is the next clinic date, with the methods it serves", () => {
  const next = findNextClinicDate({
    schedules: [weeklyWindow("MONDAY", "08:00", "12:00", "BOTH")],
    exceptions: [],
    currentDate: TODAY,
    currentTime: "09:00",
  });

  assert.deepEqual(next, { date: "2026-11-23", methods: ["SCHEDULE", "APPOINTMENT"], until: "12:00" });
});

test("today counts while one of its windows has not yet ended, and reports when it closes", () => {
  const next = findNextClinicDate({
    schedules: [weeklyWindow("WEDNESDAY", "08:00", "12:00", "SCHEDULE")],
    exceptions: [],
    currentDate: TODAY,
    currentTime: "09:00",
  });

  assert.deepEqual(next, { date: TODAY, methods: ["SCHEDULE"], until: "12:00" });
});

test("today stops counting once its last window has ended", () => {
  const next = findNextClinicDate({
    schedules: [weeklyWindow("WEDNESDAY", "08:00", "12:00", "SCHEDULE")],
    exceptions: [],
    currentDate: TODAY,
    currentTime: "12:30",
  });

  assert.deepEqual(next, { date: "2026-11-25", methods: ["SCHEDULE"], until: "12:00" });
});

test("a full-day closure moves the next clinic date past it", () => {
  const next = findNextClinicDate({
    schedules: [weeklyWindow("MONDAY", "08:00", "12:00", "BOTH")],
    exceptions: [exception("2026-11-23", "UNAVAILABLE")],
    currentDate: TODAY,
    currentTime: "09:00",
  });

  assert.equal(next.date, "2026-11-30");
});

test("a one-off availability override opens a day with no weekly window", () => {
  const next = findNextClinicDate({
    schedules: [],
    exceptions: [exception("2026-11-22", "AVAILABLE_OVERRIDE", "09:00", "10:00")],
    currentDate: TODAY,
    currentTime: "09:00",
  });

  assert.deepEqual(next, { date: "2026-11-22", methods: ["SCHEDULE", "APPOINTMENT"], until: "10:00" });
});

test("an appointment-only window reports only the appointment method", () => {
  const next = findNextClinicDate({
    schedules: [weeklyWindow("FRIDAY", "13:00", "15:00", "APPOINTMENT")],
    exceptions: [],
    currentDate: TODAY,
    currentTime: "09:00",
  });

  assert.deepEqual(next, { date: "2026-11-20", methods: ["APPOINTMENT"], until: "15:00" });
});

test("a window does not count before its effective date", () => {
  const next = findNextClinicDate({
    schedules: [weeklyWindow("FRIDAY", "08:00", "12:00", "SCHEDULE", { effectiveFrom: day("2026-11-27") })],
    exceptions: [],
    currentDate: TODAY,
    currentTime: "09:00",
  });

  assert.deepEqual(next, { date: "2026-11-27", methods: ["SCHEDULE"], until: "12:00" });
});

test("no bookable date inside the lookahead returns null", () => {
  assert.equal(NEXT_CLINIC_LOOKAHEAD_DAYS, 30);

  const next = findNextClinicDate({
    schedules: [weeklyWindow("MONDAY", "08:00", "12:00", "BOTH", { effectiveFrom: day("2026-12-28") })],
    exceptions: [],
    currentDate: TODAY,
    currentTime: "09:00",
  });

  assert.equal(next, null);
});
