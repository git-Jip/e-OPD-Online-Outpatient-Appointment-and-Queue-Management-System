import assert from "node:assert/strict";
import {
  APPOINTMENT_CHECK_IN_EARLY_MINUTES,
  APPOINTMENT_CHECK_IN_GRACE_MINUTES,
  assertAppointmentCanCheckIn,
  checkInAppointmentToQueue,
} from "../../src/services/appointmentCheckInService.js";

const appointment = {
  appointmentDate: new Date("2026-09-25T00:00:00.000Z"),
  bookingPath: "APPOINTMENT",
  status: "CONFIRMED",
  startTime: "10:00",
};

assert.equal(APPOINTMENT_CHECK_IN_EARLY_MINUTES, 30);
assert.equal(APPOINTMENT_CHECK_IN_GRACE_MINUTES, 15);

assert.throws(
  () =>
    assertAppointmentCanCheckIn(
      appointment,
      new Date("2026-09-25T01:29:00.000Z"),
    ),
  /Check-in opens at 09:30/,
);

assert.doesNotThrow(() =>
  assertAppointmentCanCheckIn(
    appointment,
    new Date("2026-09-25T01:30:00.000Z"),
  ),
);
assert.doesNotThrow(() =>
  assertAppointmentCanCheckIn(
    appointment,
    new Date("2026-09-25T02:15:00.000Z"),
  ),
);

assert.throws(
  () =>
    assertAppointmentCanCheckIn(
      appointment,
      new Date("2026-09-25T02:16:00.000Z"),
    ),
  /15-minute appointment check-in grace period has ended/,
);

assert.throws(
  () =>
    assertAppointmentCanCheckIn(
      appointment,
      new Date("2026-09-26T01:30:00.000Z"),
    ),
  /Only today's appointments can be checked in/,
);

for (const time of ["00:01", "08:00", "10:15"]) {
  assert.doesNotThrow(() => assertAppointmentCanCheckIn(
    appointment, new Date(`2026-09-25T${time}:00+08:00`), { allowFlexibleCall: true },
  ));
}
assert.throws(() => assertAppointmentCanCheckIn(
  appointment, new Date("2026-09-25T10:16:00+08:00"), { allowFlexibleCall: true },
), /15-minute appointment check-in grace period has ended/);
assert.throws(() => assertAppointmentCanCheckIn(
  appointment, new Date("2026-09-24T10:00:00+08:00"), { allowFlexibleCall: true },
), /Only today's appointments/);
assert.throws(() => assertAppointmentCanCheckIn(
  appointment, new Date("2026-09-26T10:00:00+08:00"), { allowFlexibleCall: true },
), /Only today's appointments/);

assert.doesNotThrow(() =>
  assertAppointmentCanCheckIn(
    { ...appointment, bookingPath: "SCHEDULE" },
    new Date("2026-09-25T00:15:00.000Z"),
  ),
);
assert.doesNotThrow(() =>
  assertAppointmentCanCheckIn(
    { ...appointment, status: "CHECKED_IN" },
    new Date("2026-09-25T05:00:00.000Z"),
  ),
);

await assert.rejects(
  checkInAppointmentToQueue(
    {},
    "00000000-0000-0000-0000-000000000001",
    { ...appointment, status: "CANCELLED" },
    new Date("2026-09-25T01:45:00.000Z"),
  ),
  /Only confirmed appointments can be checked in/,
);

const patient = {
  id: "00000000-0000-0000-0000-000000000004",
  userId: "00000000-0000-0000-0000-000000000003",
};

await assert.rejects(
  checkInAppointmentToQueue(
    {
      patient: {
        findUnique: async () => patient,
        findMany: async () => [patient],
      },
      patientRecordAccess: {
        findMany: async () => [],
      },
      archive: {
        findMany: async () => [],
      },
      $queryRaw: async () => [],
      appointment: {
        updateMany: async () => ({ count: 0 }),
      },
    },
    "00000000-0000-0000-0000-000000000001",
    {
      ...appointment,
      id: "00000000-0000-0000-0000-000000000002",
      patientId: patient.id,
    },
    new Date("2026-09-25T01:45:00.000Z"),
  ),
  /changed while the patient was being checked in/,
);

console.log("Appointment check-in window rules are correct.");
