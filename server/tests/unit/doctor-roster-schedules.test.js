import assert from "node:assert/strict";
import { test } from "node:test";
import { doctorRoster } from "../../prisma/fixtures/doctor-roster.js";
import { createManagedUserSchema, assignUserRoleSchema } from "../../src/common/validators/adminSchemas.js";
import { doctorProfileSchema, doctorScheduleSchema } from "../../src/common/validators/doctorModuleSchemas.js";

const doctor = (firstName, lastName) => doctorRoster.find(
  (record) => record.firstName === firstName && record.lastName === lastName,
);

test("the hospital roster has 47 weekly windows for 21 of its 25 doctors", () => {
  assert.equal(doctorRoster.length, 25);
  assert.equal(doctorRoster.filter((record) => record.schedules.length > 0).length, 21);
  assert.equal(doctorRoster.flatMap((record) => record.schedules).length, 47);
  for (const record of doctorRoster) {
    const days = new Set();
    for (const schedule of record.schedules) {
      doctorScheduleSchema.parse({
        ...schedule, effectiveFrom: "2026-10-21", slotDurationMinutes: 30, maxPatients: 1,
      });
      assert.equal(days.has(schedule.dayOfWeek), false, `${record.email} has a duplicate day`);
      days.add(schedule.dayOfWeek);
      assert.notEqual(schedule.dayOfWeek, "SUNDAY");
      const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
      assert.equal(minutes(schedule.endTime) - minutes(schedule.startTime),
        record.lastName === "Esguerra" ? 180 : 60);
    }
  }
});

test("ambiguous appointment/secretary entries have no invented bookable hours", () => {
  assert.deepEqual(doctorRoster.filter((record) => record.schedules.length === 0).map(
    (record) => `${record.firstName} ${record.lastName}`,
  ), ["John Emmanuel Custodio", "Jose Jesse Villanueva", "Breshel Bea Sarabia", "Ivy Turno"]);
  for (const record of doctorRoster.filter((record) => record.schedules.length === 0)) {
    assert.ok(record.scheduleNote);
  }
});

test("photo row alignment, noon, afternoon, half-hour, and explicit ranges are preserved", () => {
  assert.deepEqual(doctor("Advent Genesis", "Araja").schedules,
    [{ dayOfWeek: "SATURDAY", startTime: "13:00", endTime: "14:00" }]);
  assert.deepEqual(doctor("Katherine Jane", "Barredo").schedules,
    [{ dayOfWeek: "THURSDAY", startTime: "11:30", endTime: "12:30" }]);
  assert.deepEqual(doctor("Winston", "Esguerra").schedules,
    [{ dayOfWeek: "FRIDAY", startTime: "15:00", endTime: "18:00" }]);
  assert.deepEqual(doctor("Emanuel", "Saldaña").schedules,
    [{ dayOfWeek: "FRIDAY", startTime: "14:00", endTime: "15:00" }]);
  assert.deepEqual(doctor("Maria Sirikit", "Macatangay").schedules, [
    { dayOfWeek: "WEDNESDAY", startTime: "13:00", endTime: "14:00" },
    { dayOfWeek: "SATURDAY", startTime: "10:00", endTime: "11:00" },
  ]);
  const endaya = doctor("Arlene", "Endaya").schedules;
  assert.deepEqual(endaya.map((schedule) => schedule.dayOfWeek), ["MONDAY", "TUESDAY", "WEDNESDAY", "FRIDAY"]);
  assert.ok(endaya.every((schedule) => schedule.startTime === "12:00" && schedule.endTime === "13:00"));
  assert.deepEqual(doctor("Carlos", "Hernandez").schedules,
    [{ dayOfWeek: "WEDNESDAY", startTime: "13:00", endTime: "14:00" }]);
});

test("admin creation and assignment normalize pediatric labels while doctor profile saves ignore specialization", () => {
  const profile = {
    firstName: "Demo", lastName: "Doctor", email: "demo@eopd.test",
    contactNumber: "00000000001", isAcceptingAppointments: true,
  };
  for (const specialization of ["Pedia", "Pedialogist", "Pediologist", " PEDIA "]) {
    assert.equal(createManagedUserSchema.parse({
      ...profile, role: "DOCTOR", licenseNumber: "DEMO", specialization,
    }).specialization, "PEDIATRICIAN");
    assert.equal(assignUserRoleSchema.parse({ role: "DOCTOR", specialization }).specialization, "PEDIATRICIAN");
    assert.equal(Object.hasOwn(doctorProfileSchema.parse({ ...profile, specialization }), "specialization"), false);
  }
  assert.equal(assignUserRoleSchema.parse({ role: "DOCTOR" }).specialization, undefined);
  for (const specialization of ["INTERNAL MEDICINE", "SURGEON", "OB-GYNECOLOGIST", "PEDIATRICIAN", "ENT", "General Medicine"]) {
    assert.equal(Object.hasOwn(doctorProfileSchema.parse({ ...profile, specialization }), "specialization"), false);
  }
});
