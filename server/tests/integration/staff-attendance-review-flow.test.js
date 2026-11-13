import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { mock } from "node:test";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

assert.match(new URL(process.env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
mock.timers.enable({ apis: ["Date"], now: new Date("2098-04-14T04:00:00Z") });
const password = "AttendanceReview123!";
let server;

try {
  await ensureSystemRoles();
  const roles = Object.fromEntries((await prisma.role.findMany()).map(role => [role.code, role.id]));
  const passwordHash = await hash(password, 4);
  const createUser = (role, label, profile) => prisma.user.create({
    data: { roleId: roles[role], email: `attendance-review-${label}@example.invalid`,
      passwordHash, termsAcceptedAt: new Date(), termsVersion: "1.0", ...profile },
    include: { doctor: true, patient: true },
  });
  const staff = await createUser("OPD_STAFF", "staff", { opdStaff: { create: {
    employeeNumber: "ATTENDANCE-STAFF", firstName: "Attendance", lastName: "Staff",
    contactNumber: "09991110001", position: "OPD Clerk",
  } } });
  const doctor = await createUser("DOCTOR", "doctor", { doctor: { create: {
    firstName: "Attendance", lastName: "Doctor", contactNumber: "09991110002",
    licenseNumber: "ATTENDANCE-DOCTOR", specialization: "General Medicine",
  } } });
  const secretary = await createUser("DOCTOR_SECRETARY", "secretary", { doctorSecretary: { create: {
    assignedDoctorId: doctor.doctor.id, firstName: "Attendance", lastName: "Secretary",
    contactNumber: "09991110003", employeeNumber: "ATTENDANCE-SECRETARY",
  } } });
  const patients = await Promise.all([0, 1].map(index => createUser("PATIENT", `patient-${index}`, {
    patient: { create: { firstName: "Attendance", lastName: `Patient ${index}`,
      contactNumber: `0999111001${index}`, dateOfBirth: new Date("1990-01-01"), addressLine: "Fictional test address" } },
  })));
  const patientId = patients[0].patient.id;
  const otherPatientId = patients[1].patient.id;
  const restriction = await prisma.patientBookingRestriction.create({ data: {
    patientId, startsAt: new Date(), endsAt: new Date("2098-04-21T04:00:00Z"),
  } });
  const visits = await Promise.all([0, 1, 2].map(index => prisma.appointment.create({ data: {
    doctorId: doctor.doctor.id, patientId, bookedById: patients[0].id,
    appointmentDate: new Date(`2098-04-${String(12 + index).padStart(2, "0")}T00:00:00Z`),
    startTime: "09:00", endTime: "09:30", status: "NO_SHOW", source: "ONLINE", bookingPath: "APPOINTMENT",
  } })));
  await prisma.patientNoShowStrike.createMany({ data: visits.map((visit, index) => ({
    appointmentId: visit.id, patientId, restrictionId: restriction.id, reason: "ARRIVAL_GRACE_EXPIRED",
    occurredAt: new Date(`2098-04-${String(12 + index).padStart(2, "0")}T01:16:00Z`),
  })) });
  server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${server.address().port}/api`;
  async function request(path, token, body, method = "GET") {
    const response = await fetch(origin + path, {
      method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json() };
  }
  async function login(user) {
    const result = await request("/auth/login", null, { email: user.email, password }, "POST");
    assert.equal(result.status, 200, JSON.stringify(result.body));
    return result.body.accessToken;
  }
  const [staffToken, doctorToken, secretaryToken, patientToken] = await Promise.all([staff, doctor, secretary, patients[0]].map(login));
  const reviewPath = `/staff/patients/${patientId}/attendance`;
  const correctPath = `${reviewPath}/visits/${visits[0].id}/correct`;
  const liftPath = `${reviewPath}/restrictions/${restriction.id}/lift`;
  for (const [token, status] of [[undefined, 401], [doctorToken, 403], [secretaryToken, 403], [patientToken, 403]]) {
    assert.equal((await request(reviewPath, token)).status, status);
    assert.equal((await request(correctPath, token, { reason: "Staff verified attendance." }, "POST")).status, status);
    assert.equal((await request(liftPath, token, { reason: "Staff approved online booking." }, "POST")).status, status);
  }
  const review = await request(reviewPath, staffToken);
  assert.equal(review.status, 200, JSON.stringify(review.body));
  assert.equal(review.body.restriction.id, restriction.id);
  assert.equal(review.body.strikes.length, 3);
  assert.ok(review.body.strikes.every(strike => strike.triggeredRestriction));
  assert.equal((await request(correctPath, staffToken, { reason: " " }, "POST")).status, 400);
  assert.equal((await request(liftPath, staffToken, { reason: " " }, "POST")).status, 400);
  const wrongCorrection = await request(`/staff/patients/${otherPatientId}/attendance/visits/${visits[0].id}/correct`, staffToken,
    { reason: "Wrong patient's visit." }, "POST");
  assert.ok([404, 409].includes(wrongCorrection.status), JSON.stringify(wrongCorrection.body));
  assert.equal((await prisma.patientNoShowStrike.findUniqueOrThrow({ where: { appointmentId: visits[0].id } })).excusedAt, null);
  const wrongLift = await request(`/staff/patients/${otherPatientId}/attendance/restrictions/${restriction.id}/lift`, staffToken,
    { reason: "Wrong patient's restriction." }, "POST");
  assert.ok([404, 409].includes(wrongLift.status), JSON.stringify(wrongLift.body));
  assert.equal((await prisma.patientBookingRestriction.findUniqueOrThrow({ where: { id: restriction.id } })).liftedAt, null);
  const corrected = await request(correctPath, staffToken, { reason: "Patient arrival was confirmed at the counter." }, "POST");
  assert.equal(corrected.status, 200, JSON.stringify(corrected.body));
  assert.equal(corrected.body.restriction, null);
  assert.ok((await prisma.patientNoShowStrike.findUniqueOrThrow({ where: { appointmentId: visits[0].id } })).excusedAt);
  assert.ok((await prisma.patientBookingRestriction.findUniqueOrThrow({ where: { id: restriction.id } })).liftedAt);
  const otherRestriction = await prisma.patientBookingRestriction.create({ data: {
    patientId: otherPatientId, startsAt: new Date(), endsAt: new Date("2098-04-21T04:00:00Z"),
  } });
  for (const [index, visit] of visits.entries()) {
    const otherVisit = await prisma.appointment.create({ data: {
      doctorId: doctor.doctor.id, patientId: otherPatientId, bookedById: patients[1].id,
      appointmentDate: visit.appointmentDate, startTime: "10:00", endTime: "10:30",
      status: "NO_SHOW", source: "ONLINE", bookingPath: "APPOINTMENT",
    } });
    await prisma.patientNoShowStrike.create({ data: {
      appointmentId: otherVisit.id, patientId: otherPatientId, restrictionId: otherRestriction.id,
      reason: "ARRIVAL_GRACE_EXPIRED", occurredAt: new Date(`2098-04-${String(12 + index).padStart(2, "0")}T02:16:00Z`),
    } });
  }
  const otherLiftPath = `/staff/patients/${otherPatientId}/attendance/restrictions/${otherRestriction.id}/lift`;
  const lifted = await request(otherLiftPath, staffToken, { reason: "Staff reviewed exceptional circumstances." }, "POST");
  assert.equal(lifted.status, 200, JSON.stringify(lifted.body));
  assert.equal(lifted.body.restriction, null);
  assert.ok((await prisma.patientBookingRestriction.findUniqueOrThrow({ where: { id: otherRestriction.id } })).liftedAt);
  assert.equal((await request(otherLiftPath, staffToken, { reason: "Repeated old submission." }, "POST")).status, 200);
  assert.equal(await prisma.auditTrail.count({ where: { actorUserId: staff.id, action: "PATIENT_BOOKING_RESTRICTION_LIFTED", entityId: otherPatientId } }), 1);
  const operationsPermission = await prisma.permission.findUniqueOrThrow({ where: { code: "OPD_OPERATIONS_ACCESS" } });
  await prisma.rolePermission.deleteMany({ where: { roleId: roles.OPD_STAFF, permissionId: operationsPermission.id } });
  assert.equal((await request(reviewPath, staffToken)).status, 403);
  assert.equal((await request(correctPath, staffToken, { reason: "Staff permission was removed." }, "POST")).status, 403);
  assert.ok(await prisma.auditTrail.findFirst({ where: { actorUserId: staff.id, action: "PATIENT_ATTENDANCE_VIEWED", entityId: patientId } }));
  console.log("Staff attendance authorization, revoked permission, required reasons, cross-patient protection, correction and early lifting passed.");
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await prisma.$disconnect();
  mock.timers.reset();
}
