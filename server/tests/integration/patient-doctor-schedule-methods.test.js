import assert from "node:assert/strict";
import { prisma } from "../../src/config/prisma.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { listAvailableDoctors } from "../../src/services/doctorService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const stamp = Date.now().toString().slice(-8);
const today = getBusinessDateText();
function dateAfter(days) {
  const date = new Date(`${today}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date;
}
let userId;
let doctorId;

try {
  await ensureSystemRoles();
  const role = await prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } });
  const user = await prisma.user.create({
    data: {
      email: `directory-methods-${stamp}@eopd.test`, roleId: role.id,
      termsAcceptedAt: new Date(), termsVersion: "1.0",
      doctor: { create: {
        firstName: "Directory", lastName: "Methods", contactNumber: `099${stamp}`,
        licenseNumber: `DIRECTORY-METHODS-${stamp}`, specialization: "General Medicine",
      } },
    }, include: { doctor: true },
  });
  userId = user.id;
  doctorId = user.doctor.id;
  const session = (dayOfWeek, startTime, endTime, bookingMethod, extra = {}) => ({
    doctorId, createdById: userId, dayOfWeek, startTime, endTime, bookingMethod,
    patientBookingOpensAt: "06:00", slotDurationMinutes: 30,
    effectiveFrom: dateAfter(0), isActive: true, ...extra,
  });
  await prisma.doctorSchedule.createMany({ data: [
    session("MONDAY", "08:00", "12:00", "SCHEDULE"),
    session("TUESDAY", "09:00", "11:00", "APPOINTMENT", { patientBookingOpensAt: "00:00" }),
    session("MONDAY", "14:00", "16:00", "APPOINTMENT", { patientBookingOpensAt: "00:00" }),
    session("MONDAY", "13:00", "17:00", "SCHEDULE", {
      patientBookingOpensAt: "11:00", effectiveFrom: dateAfter(7), effectiveUntil: dateAfter(21),
    }),
    session("THURSDAY", "10:00", "12:00", "BOTH", { patientBookingOpensAt: "08:00", slotDurationMinutes: 20 }),
    session("FRIDAY", "08:00", "10:00", "SCHEDULE", { isActive: false }),
    session("WEDNESDAY", "08:00", "10:00", "SCHEDULE", { effectiveFrom: dateAfter(-30), effectiveUntil: dateAfter(-1) }),
    session("WEDNESDAY", "13:00", "15:00", "APPOINTMENT", { effectiveFrom: dateAfter(-30), effectiveUntil: dateAfter(-1) }),
  ] });

  const before = await prisma.doctorSchedule.findMany({ where: { doctorId }, orderBy: { id: "asc" } });
  const doctor = (await listAvailableDoctors()).find((entry) => entry.id === doctorId);
  assert.ok(doctor);
  assert.deepEqual(doctor.methods, ["SCHEDULE", "APPOINTMENT"]);
  assert.deepEqual(doctor.clinicDays, ["MONDAY", "THURSDAY"]);
  assert.deepEqual(doctor.appointmentDays, ["MONDAY", "TUESDAY", "THURSDAY"]);
  assert.equal(doctor.clinicSchedule.some((entry) => entry.dayOfWeek === "TUESDAY"), false,
    "An appointment-only weekday must not be presented as a queue registration day.");

  const mondayClinic = doctor.clinicSchedule[0];
  assert.equal(mondayClinic.bookingOpensAt, "06:00",
    "The appointment session's opening time must not change queue registration information.");
  assert.deepEqual(mondayClinic.sessions.map(({ startTime, endTime, bookingOpensAt }) => ({ startTime, endTime, bookingOpensAt })), [
    { startTime: "08:00", endTime: "12:00", bookingOpensAt: "06:00" },
    { startTime: "13:00", endTime: "17:00", bookingOpensAt: "11:00" },
  ]);
  assert.equal(mondayClinic.sessions[1].effectiveFrom, dateAfter(7).toISOString().slice(0, 10));
  assert.equal(mondayClinic.sessions[1].effectiveUntil, dateAfter(21).toISOString().slice(0, 10));
  assert.deepEqual(doctor.appointmentSchedule[0].sessions.map(({ startTime, endTime }) => ({ startTime, endTime })), [
    { startTime: "14:00", endTime: "16:00" },
  ]);
  assert.ok(doctor.appointmentSchedule.every((day) => !Object.hasOwn(day, "bookingOpensAt") &&
    day.sessions.every((entry) => !Object.hasOwn(entry, "bookingOpensAt"))));

  const legacyClinic = doctor.clinicSchedule.find((entry) => entry.dayOfWeek === "THURSDAY");
  const legacyAppointment = doctor.appointmentSchedule.find((entry) => entry.dayOfWeek === "THURSDAY");
  assert.equal(legacyClinic.sessions[0].startTime, "10:00");
  assert.equal(legacyAppointment.sessions[0].startTime, "10:00");
  assert.equal(legacyAppointment.sessions[0].slotDurationMinutes, 20);
  assert.equal(legacyAppointment.sessions[0].effectiveFrom, today);
  assert.equal(legacyAppointment.sessions[0].effectiveUntil, null);
  assert.deepEqual(await prisma.doctorSchedule.findMany({ where: { doctorId }, orderBy: { id: "asc" } }), before,
    "Reading patient schedule details must not modify clinic availability.");
  console.log("Patient doctor schedules separate clinic registration and appointment hours, preserve session/date details, exclude inactive/expired rows, and support legacy mixed hours.");
} finally {
  if (doctorId) await prisma.doctorSchedule.deleteMany({ where: { doctorId } });
  if (userId) await prisma.user.delete({ where: { id: userId } });
  await prisma.$disconnect();
}
