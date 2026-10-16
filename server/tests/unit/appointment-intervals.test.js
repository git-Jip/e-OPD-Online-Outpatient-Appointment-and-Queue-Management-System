import assert from "node:assert/strict";
import {
  appointmentIntervalsOverlap,
  fullAppointmentSlot,
  listAppointmentSlots,
  listOpenAppointmentTimes,
} from "../../src/services/appointmentIntervals.js";

const window = {
  startTime: "09:00",
  endTime: "11:10",
  slotDurationMinutes: 30,
};

assert.deepEqual(fullAppointmentSlot(window, "10:30"), {
  startTime: "10:30",
  endTime: "11:00",
});
assert.equal(fullAppointmentSlot(window, "09:01"), null);
assert.equal(fullAppointmentSlot(window, "11:00"), null);
assert.equal(
  appointmentIntervalsOverlap(
    { startTime: "09:00", endTime: "09:30" },
    { startTime: "09:30", endTime: "10:00" },
  ),
  false,
);
assert.equal(
  appointmentIntervalsOverlap(
    { startTime: "10:00", endTime: "10:30" },
    { startTime: "10:10", endTime: "10:20" },
  ),
  true,
);
assert.deepEqual(
  listOpenAppointmentTimes(
    [window],
    [{ startTime: "09:45", endTime: "10:00" }],
    [{ startTime: "10:10", endTime: "10:20" }],
  ).map((slot) => slot.startTime),
  ["09:00", "10:30"],
);

// A taken or blocked time is still listed, so the patient scheduler can show
// it as refused instead of dropping it out of the grid.
assert.deepEqual(
  listAppointmentSlots(
    [window],
    [{ startTime: "09:45", endTime: "10:00" }],
    [{ startTime: "10:10", endTime: "10:20" }],
  ).map((slot) => [slot.startTime, slot.available, slot.reason]),
  [
    ["09:00", true, null],
    ["09:30", false, "UNAVAILABLE"],
    ["10:00", false, "TAKEN"],
    ["10:30", true, null],
  ],
);
assert.deepEqual(
  listAppointmentSlots([window], [], [], "09:30").map((slot) => [
    slot.startTime,
    slot.reason,
  ]),
  [
    ["09:00", "PAST"],
    ["09:30", "PAST"],
    ["10:00", null],
    ["10:30", null],
  ],
);

console.log("Appointment interval unit checks passed.");
