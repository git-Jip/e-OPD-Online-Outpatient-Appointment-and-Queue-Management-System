import assert from "node:assert/strict";
import { mock } from "node:test";
import { prisma } from "../../src/config/prisma.js";
import { getDoctorAvailability, getDoctorMonthlyAvailability } from "../../src/services/doctorService.js";

const date = "2026-10-18";
const doctorId = "11111111-1111-4111-8111-111111111111";
const window = {
  id: "fictional-schedule", dayOfWeek: "SUNDAY", startTime: "08:00", endTime: "23:59",
  patientBookingOpensAt: "06:00", slotDurationMinutes: 30, maxPatients: 1,
  bookingMethod: "BOTH", effectiveFrom: new Date(date), effectiveUntil: null,
};
let appointments = [];
let exceptions = [];
let checks = 0;
const restoreQueries = [];
function stub(model, method, implementation) {
  const delegate = prisma[model];
  const original = delegate[method];
  delegate[method] = implementation;
  restoreQueries.push(() => { delegate[method] = original; });
}
mock.timers.enable({ apis: ["Date"], now: new Date(`${date}T23:12:00+08:00`) });
stub("doctor", "findFirst", async () => ({ id: doctorId, firstName: "Fictional", lastName: "Doctor", specialization: "General" }));
stub("doctorSchedule", "findMany", async () => [window]);
stub("scheduleException", "findMany", async () => exceptions);
stub("appointment", "findMany", async () => appointments);
function clock(time) { mock.timers.setTime(new Date(`${date}T${time}:00+08:00`).getTime()); }
async function check(name, action) { await action(); checks++; console.log(`PASS ${name}`); }
const availability = () => getDoctorAvailability(doctorId, date);

try {
  await check("the clinic queue remains open during the current interval", async () => {
    const result = await availability();
    assert.equal(result.bookingStatus, "OPEN");
    assert.equal(result.slots[0].startTime, "23:00");
    assert.equal(result.slots[0].endTime, "23:30");
    assert.equal(result.slots.some((slot) => slot.endTime <= "23:12"), false);
  });
  await check("queue registration includes the final partial interval until 23:59", async () => {
    for (const time of ["23:30", "23:45", "23:58"]) {
      clock(time);
      const result = await availability();
      assert.equal(result.bookingStatus, "OPEN");
      assert.deepEqual(result.slots.map(({ startTime, endTime }) => ({ startTime, endTime })), [{ startTime: "23:30", endTime: "23:59" }]);
    }
  });
  await check("appointment requests still require a future complete 30-minute slot", async () => {
    clock("22:59");
    let result = await availability();
    assert.deepEqual(result.appointmentTimes, [{ startTime: "23:00", endTime: "23:30" }]);
    clock("23:12");
    result = await availability();
    assert.deepEqual(result.appointmentTimes, []);
    assert.equal(result.appointmentSlots.some((slot) => slot.startTime === "23:30"), false);
  });
  await check("the queue closes exactly at the configured end time", async () => {
    clock("23:59");
    assert.deepEqual((await availability()).slots, []);
  });
  await check("the configured booking opening time is preserved", async () => {
    clock("05:59");
    assert.equal((await availability()).bookingStatus, "NOT_OPEN");
    clock("06:00");
    assert.equal((await availability()).slots[0].startTime, "08:00");
  });
  await check("capacity and unavailable periods still block the final interval", async () => {
    clock("23:45");
    appointments = [{ startTime: "23:30", endTime: "23:59" }];
    assert.deepEqual((await availability()).slots, []);
    appointments = [];
    exceptions = [{ type: "UNAVAILABLE", startTime: "23:30", endTime: "23:59" }];
    assert.deepEqual((await availability()).slots, []);
    exceptions = [];
    assert.equal((await availability()).bookingStatus, "OPEN");
  });
  await check("monthly and daily availability agree at the closing boundary", async () => {
    const day = (await getDoctorMonthlyAvailability(doctorId, "2026-10")).days.find((item) => item.date === date);
    const daily = await availability();
    assert.equal(day.bookingStatus, daily.bookingStatus);
    assert.equal(day.slotCount, daily.slots.length);
    assert.deepEqual(day.appointmentTimes, daily.appointmentTimes);
    assert.equal((await getDoctorAvailability(doctorId, "2026-10-25")).slots.length, 0);
  });
  await check("a cancelled clinic date is distinguished from missing weekly hours", async () => {
    exceptions = [{ type: "UNAVAILABLE", startTime: null, endTime: null }];
    const result = await availability();
    assert.equal(result.bookingStatus, "CLINIC_CLOSED");
    assert.equal(result.hasClinicSchedule, false);
    assert.deepEqual(result.slots, []);
    assert.deepEqual(result.methods, []);
    exceptions = [];
  });
  console.log(`${checks} schedule booking-hours checks passed.`);
} finally {
  for (const restore of restoreQueries) restore();
  mock.timers.reset();
  await prisma.$disconnect();
}
