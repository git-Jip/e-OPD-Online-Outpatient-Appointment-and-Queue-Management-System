import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { prisma } from "../../src/config/prisma.js";
import { doctorRoster } from "../../prisma/fixtures/doctor-roster.js";
import { listAvailableDoctors, getDoctorAvailability } from "../../src/services/doctorService.js";
import { listDoctorSchedules } from "../../src/services/doctorModuleService.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";

// This verifies the requested demo data in the development database. It never
// deletes records or replaces an existing calendar.
const run = promisify(execFile);
const serverRoot = fileURLToPath(new URL("../../", import.meta.url));
const seed = () => run(process.execPath, ["--import", "tsx", "prisma/seed-doctor-roster.js"], { cwd: serverRoot });
const users = () => prisma.user.findMany({
  where: { email: { in: doctorRoster.map((record) => record.email) } },
  include: { doctor: { include: { schedules: true } } },
  orderBy: { email: "asc" },
});
const windowKey = ({ dayOfWeek, startTime, endTime }) => `${dayOfWeek} ${startTime}-${endTime}`;

try {
  console.log((await seed()).stdout.trim());
  const seeded = await users();
  assert.equal(seeded.length, 25);
  assert.equal(seeded.flatMap((user) => user.doctor.schedules).length, 47);
  const directory = await listAvailableDoctors();
  for (const expected of doctorRoster) {
    const user = seeded.find((record) => record.email === expected.email);
    assert.ok(user.isDemo);
    const schedules = await listDoctorSchedules(user.id);
    assert.deepEqual(schedules.map(windowKey).sort(), expected.schedules.map(windowKey).sort());
    assert.ok(schedules.every((schedule) =>
      schedule.isActive && schedule.bookingMethod === "SCHEDULE" &&
      schedule.effectiveFrom === "2026-10-21" && schedule.patientBookingOpensAt === "06:00",
    ));
    const summary = directory.find((record) => record.id === user.doctor.id);
    assert.deepEqual(summary.clinicDays.slice().sort(), expected.schedules.map((schedule) => schedule.dayOfWeek).sort());
    assert.deepEqual(summary.methods, expected.schedules.length ? ["SCHEDULE"] : []);
    if (expected.scheduleNote) assert.ok(user.doctor.bio.includes(expected.scheduleNote));
  }

  const tomorrow = new Date(`${getBusinessDateText()}T00:00:00.000Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const date = tomorrow.toISOString().slice(0, 10);
  const day = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][tomorrow.getUTCDay()];
  for (const email of ["winston.esguerra@roster.demo.eopd.test", "john.emmanuel.custodio@roster.demo.eopd.test"]) {
    const user = seeded.find((record) => record.email === email);
    const expected = doctorRoster.find((record) => record.email === email);
    const availability = await getDoctorAvailability(user.doctor.id, date);
    assert.equal(availability.hasClinicSchedule, expected.schedules.some((schedule) => schedule.dayOfWeek === day));
    assert.deepEqual(availability.appointmentTimes, []);
    assert.deepEqual(availability.slots, []); // Future clinic registration stays closed.
  }

  const secondRun = (await seed()).stdout;
  assert.match(secondRun, /Doctor schedules: 0 added/);
  assert.deepEqual(await users(), seeded);
  const obsolete = await prisma.doctor.count({ where: { OR: [
    { specialization: { equals: "Pedia", mode: "insensitive" } },
    { specialization: { equals: "Pedialogist", mode: "insensitive" } },
    { specialization: { equals: "Pediologist", mode: "insensitive" } },
  ] } });
  assert.equal(obsolete, 0, "Apply the pediatric specialty normalization migration first.");
  console.log("47 roster windows, doctor schedule lists, patient directory/availability, closed unspecified hours, specialty cleanup, and repeat-seed preservation passed.");
} finally {
  await prisma.$disconnect();
}
