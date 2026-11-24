import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mock } from "node:test";
import jwt from "jsonwebtoken";
import { app } from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/config/prisma.js";
import { getSessionVersion } from "../../src/services/authService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

assert.equal(env.NODE_ENV, "test");
assert.match(new URL(env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
mock.timers.enable({ apis: ["Date"], now: new Date("2026-11-03T09:00:00+08:00") });
const tag = randomUUID().slice(0, 8);
let server, origin, contact = 0;
async function user(roleCode, label, profile) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  return prisma.user.create({ data: { email: `patient-total-${tag}-${label}@eopd.test`, roleId: role.id,
    termsAcceptedAt: new Date(), termsVersion: "test", ...profile }, include: { role: true, doctor: true, patient: true } });
}
async function get(account, path) {
  const token = jwt.sign({ role: account.role.code, sessionVersion: getSessionVersion(account.passwordHash) },
    env.JWT_SECRET, { subject: account.id, expiresIn: "24h" });
  const response = await fetch(`${origin}/api${path}`, { headers: { Authorization: `Bearer ${token}` } });
  return { status: response.status, body: await response.json() };
}
async function total(account, path, expected) {
  const response = await get(account, path);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.deepEqual(response.body, { totalPatients: expected });
}
try {
  await ensureSystemRoles();
  const doctors = [], secretaries = [];
  for (const label of ["One", "Two"]) {
    const doctor = await user("DOCTOR", label, { doctor: { create: { firstName: "Fictional", lastName: label,
      contactNumber: `0917000000${contact++}`, licenseNumber: `TOTAL-${tag}-${label}`, specialization: "General Medicine" } } });
    doctors.push(doctor);
    secretaries.push(await user("DOCTOR_SECRETARY", `Secretary-${label}`, { doctorSecretary: { create: {
      firstName: "Test", lastName: label, contactNumber: `0917000000${contact++}`, employeeNumber: `TOTAL-${tag}-${label}`,
      assignedDoctorId: doctor.doctor.id } } }));
  }
  const staff = await user("OPD_STAFF", "Staff", { opdStaff: { create: { firstName: "Test", lastName: "Staff",
    contactNumber: "09179999999", employeeNumber: `STAFF-${tag}`, position: "OPD Staff" } } });
  const patients = [];
  for (const label of ["Shared", "SameOne", "SameTwo", "Pending", "Cancelled", "Canonical", "Linked", "OtherDoctor"]) {
    patients.push(await user("PATIENT", label, { patient: { create: {
      firstName: ["SameOne", "SameTwo"].includes(label) ? "Same" : label, lastName: "Fictional Patient",
      contactNumber: "09171234567", addressLine: "Test address", dateOfBirth: new Date("1990-01-01") } } }));
  }
  await prisma.patientRecordAccess.create({ data: { userId: patients[5].id, patientId: patients[6].patient.id,
    verifiedById: staff.id, verifiedAt: new Date() } });
  let visitSequence = 0;
  const visit = (patientId, doctorId, status = "COMPLETED") => ({ id: randomUUID(), patientId, doctorId, status,
    appointmentDate: new Date(`2026-${String(1 + visitSequence++).padStart(2, "0")}-01`),
    startTime: "08:00", endTime: "08:30", bookingPath: "SCHEDULE", source: "WALK_IN", bookedById: staff.id });
  const initialVisits = [
    visit(patients[0].patient.id, doctors[0].doctor.id), visit(patients[0].patient.id, doctors[0].doctor.id),
    visit(patients[0].patient.id, doctors[1].doctor.id), visit(patients[1].patient.id, doctors[0].doctor.id),
    visit(patients[2].patient.id, doctors[0].doctor.id), visit(patients[3].patient.id, doctors[0].doctor.id, "PENDING"),
    visit(patients[4].patient.id, doctors[0].doctor.id, "CANCELLED"), visit(patients[5].patient.id, doctors[0].doctor.id),
    visit(patients[6].patient.id, doctors[0].doctor.id), visit(patients[6].patient.id, doctors[1].doctor.id),
    visit(patients[7].patient.id, doctors[1].doctor.id),
  ];
  await prisma.appointment.createMany({ data: initialVisits });
  const patientRole = await prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } });
  const extra = Array.from({ length: 205 }, (_, index) => ({ id: randomUUID(), patientId: randomUUID(), index }));
  await prisma.user.createMany({ data: extra.map(row => ({ id: row.id, roleId: patientRole.id,
    email: `patient-total-${tag}-extra-${row.index}@eopd.test`, termsAcceptedAt: new Date(), termsVersion: "test" })) });
  await prisma.patient.createMany({ data: extra.map(row => ({ id: row.patientId, userId: row.id, firstName: "Shared name",
    lastName: "Separate patient", contactNumber: "09171234567", addressLine: "Test address", dateOfBirth: new Date("1990-01-01") })) });
  await prisma.appointment.createMany({ data: extra.map(row => ({ id: randomUUID(), patientId: row.patientId,
    doctorId: doctors[row.index < 201 ? 0 : 1].doctor.id, appointmentDate: new Date("2025-01-01"), startTime: "08:00", endTime: "08:30",
    bookingPath: "APPOINTMENT", status: "COMPLETED", source: "ONLINE", bookedById: staff.id })) });
  server = app.listen(0, "127.0.0.1"); await new Promise(resolve => server.once("listening", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  const doctorSummary = "/doctor/patients?records=COMPLETED&summary=true";
  const staffSummary = "/staff/patients?summary=true";
  await total(secretaries[0], doctorSummary, 205);
  await total(secretaries[1], doctorSummary, 7);
  await total(staff, staffSummary, 212);
  await total(secretaries[0], `${doctorSummary}&doctorId=${doctors[1].doctor.id}`, 205);
  assert.equal((await get(staff, "/staff/patients?pageSize=1")).body.patients.length, 1);
  assert.equal((await get(secretaries[0], "/doctor/patients?records=COMPLETED&pageSize=1")).body.patients.length, 1);
  console.log("PASS counts exceed list limits, count repeat visits once, preserve distinct people with shared names/phones, and consolidate only verified record links");
  assert.equal((await get(patients[0], staffSummary)).status, 403);
  assert.equal((await get(patients[0], doctorSummary)).status, 403);
  assert.equal((await get(secretaries[0], staffSummary)).status, 403);
  await prisma.doctorSecretary.update({ where: { userId: secretaries[0].id }, data: { assignedDoctorId: doctors[1].doctor.id } });
  await total(secretaries[0], doctorSummary, 7);
  await prisma.doctorSecretary.update({ where: { userId: secretaries[0].id }, data: { assignedDoctorId: doctors[0].doctor.id } });
  console.log("PASS current doctor assignment and existing role/permission guards scope every aggregate read");
  await total(staff, `${staffSummary}&view=ARCHIVED`, 0);
  const archive = await prisma.archive.create({ data: { entityType: "PATIENT", entityId: patients[1].patient.id,
    snapshot: { name: "Same Fictional Patient" }, archivedById: staff.id, reason: "Test archive" } });
  await total(secretaries[0], doctorSummary, 204); await total(staff, staffSummary, 211);
  await prisma.archive.update({ where: { id: archive.id }, data: { restoredAt: new Date(), restoredById: staff.id } });
  await total(secretaries[0], doctorSummary, 205); await total(staff, staffSummary, 212);
  await prisma.appointment.update({ where: { id: initialVisits[5].id }, data: { status: "COMPLETED" } });
  await total(secretaries[0], doctorSummary, 206); await total(staff, staffSummary, 212);
  console.log("PASS archived records follow directory visibility and a new completion does not increase the OPD total");
  const token = jwt.sign({ role: staff.role.code, sessionVersion: getSessionVersion(staff.passwordHash) }, env.JWT_SECRET,
    { subject: staff.id, expiresIn: "24h" });
  const prepared = await fetch(`${origin}/api/pwa/bootstrap`, { method: "POST", headers: {
    Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ deviceId: randomUUID() }) });
  assert.equal(prepared.status, 200);
  const snapshot = await prepared.json();
  assert.equal(snapshot.snapshot.responses.find(row => row.url === "/staff/patients" && row.params.summary === "true").data.totalPatients, 212);
  console.log("PASS device preparation saves the complete total independently of its bounded patient working copy");
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await prisma.$disconnect(); mock.timers.reset();
}
