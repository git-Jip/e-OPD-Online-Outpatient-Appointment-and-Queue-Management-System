import assert from "node:assert/strict";
import { mock } from "node:test";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/prisma.js";
import { runSerializableTransaction } from "../../src/common/utils/transaction.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { registerWalkIn } from "../../src/services/staffService.js";
import { expirePastAppointments } from "../../src/services/appointmentExpiryService.js";
import { bookPatientAppointment, cancelPatientAppointment, listPatientAppointments } from "../../src/services/appointmentService.js";
import {
  excusePatientNoShow, getPatientBookingRestriction, liftPatientBookingRestriction, recordPatientNoShow,
} from "../../src/services/patientAttendanceService.js";

assert.match(new URL(process.env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
const clock = text => new Date(`${text}+08:00`);
const date = text => new Date(`${text}T00:00:00.000Z`);
mock.timers.enable({ apis: ["Date"], now: clock("2098-04-12T09:16:00") });
const password = "AttendanceFixture123!";
let server;
let sequence = 0;

try {
  await ensureSystemRoles();
  await prisma.patientAttendancePolicy.update({ where: { id: 1 }, data: { activatedAt: clock("2098-04-10T00:00:00") } });
  const roles = await prisma.role.findMany();
  const roleId = code => roles.find(role => role.code === code).id;
  const passwordHash = await hash(password, 4);
  const doctor = await prisma.user.create({ data: {
    roleId: roleId("DOCTOR"), email: "attendance-doctor@example.test", passwordHash,
    termsAcceptedAt: new Date(), termsVersion: "test",
    doctor: { create: { firstName: "Attendance", lastName: "Doctor", licenseNumber: "ATTENDANCE-TEST", contactNumber: "09900000001", specialization: "General Medicine" } },
  }, include: { doctor: true } });
  const createPatient = () => prisma.user.create({ data: {
    roleId: roleId("PATIENT"), email: `attendance-${sequence++}@example.test`, passwordHash,
    termsAcceptedAt: new Date(), termsVersion: "test",
    patient: { create: { firstName: "Attendance", lastName: "Patient", dateOfBirth: date("1990-01-01"), addressLine: "Fixture", contactNumber: "09900000002" } },
  }, include: { patient: true } });
  const patient = await createPatient();
  await prisma.doctorSchedule.createMany({ data: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"].flatMap(dayOfWeek => [
    { startTime: "08:00", endTime: "12:00", bookingMethod: "APPOINTMENT" },
    { startTime: "13:00", endTime: "23:59", bookingMethod: "SCHEDULE" },
  ].map(hours => ({ ...hours, dayOfWeek, doctorId: doctor.doctor.id, createdById: doctor.id,
    effectiveFrom: date("2098-04-01"), slotDurationMinutes: 30, patientBookingOpensAt: "00:00", maxPatients: 100 }))) });
  const createVisit = (account, visitDate, overrides = {}) => prisma.appointment.create({ data: {
    doctorId: doctor.doctor.id, patientId: account.patient.id, bookedById: account.id,
    source: "ONLINE", bookingPath: "APPOINTMENT", status: "CONFIRMED",
    appointmentDate: date(visitDate), startTime: "09:00", endTime: "09:30", ...overrides,
  } });
  const miss = async (account, visitDate) => {
    mock.timers.setTime(clock(`${visitDate}T09:16:00`).getTime());
    const visit = await createVisit(account, visitDate);
    await expirePastAppointments({ appointmentId: visit.id });
    return visit;
  };
  const first = await miss(patient, "2098-04-12");
  assert.equal(await prisma.patientNoShowStrike.count(), 1);
  assert.equal(await getPatientBookingRestriction(prisma, patient.patient.id), null);
  const second = await miss(patient, "2098-04-13");
  assert.equal(await prisma.notification.count({ where: { userId: patient.id, title: "Two missed visits recorded" } }), 1);
  const existing = await createVisit(patient, "2098-04-15");
  const third = await miss(patient, "2098-04-14");
  const restriction = await getPatientBookingRestriction(prisma, patient.patient.id);
  assert.equal(restriction.startsAt, clock("2098-04-14T09:16:00").toISOString());
  assert.equal(restriction.endsAt, clock("2098-04-21T09:16:00").toISOString());
  await expirePastAppointments({ patientId: patient.patient.id });
  assert.equal(await prisma.patientNoShowStrike.count(), 3);
  assert.equal(await prisma.patientBookingRestriction.count(), 1);
  assert.equal(await prisma.notification.count({ where: { title: "Online booking paused for seven days" } }), 1);
  const notice = await prisma.notification.findFirstOrThrow({ where: { title: "Online booking paused for seven days" } });
  assert.match(notice.message, /April 21, 2098.*9:16 AM Manila time/u);

  server = app.listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${server.address().port}/api`;
  const login = await fetch(`${origin}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: patient.email, password }) });
  assert.equal(login.status, 200);
  const { accessToken } = await login.json();
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` };
  for (const bookingPath of ["APPOINTMENT", "SCHEDULE"]) {
    const response = await fetch(`${origin}/patient/appointments`, { method: "POST", headers, body: JSON.stringify({
      doctorId: doctor.doctor.id, appointmentDate: bookingPath === "SCHEDULE" ? "2098-04-14" : "2098-04-16",
      bookingPath, startTime: "10:00", reasonForVisit: "Fixture concern",
    }) });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).details.code, "PATIENT_BOOKING_RESTRICTED");
  }
  assert.equal((await listPatientAppointments(patient.id)).bookingRestriction.id, restriction.id);
  assert.equal((await listPatientAppointments(patient.id)).appointments.some(visit => visit.id === existing.id), true);
  assert.equal((await cancelPatientAppointment(patient.id, existing.id)).status, "CANCELLED");
  const staff = await prisma.user.create({ data: {
    roleId: roleId("OPD_STAFF"), email: "attendance-staff@example.test", passwordHash,
    termsAcceptedAt: new Date(), termsVersion: "test",
    opdStaff: { create: { firstName: "Attendance", lastName: "Staff", employeeNumber: "ATTENDANCE-STAFF", contactNumber: "09900000003", position: "OPD Clerk" } },
  } });
  const assisted = await registerWalkIn(staff.id, {
    doctorId: doctor.doctor.id, existingPatientId: patient.patient.id, appointmentDate: "2098-04-15",
    startTime: "10:00", endTime: "10:30", bookingPath: "APPOINTMENT", reasonForVisit: "Counter assisted visit",
  });
  assert.ok(assisted.appointmentId);
  const payments = await fetch(`${origin}/patient/payments`, { headers });
  assert.equal(payments.status, 200);

  // Correcting one of the exact triggering visits restores booking immediately.
  await runSerializableTransaction(prisma, transaction => excusePatientNoShow(transaction, {
    patientId: patient.patient.id, appointmentId: second.id, actorUserId: doctor.id,
    reason: "The arrival was recorded incorrectly.",
  }));
  assert.equal(await getPatientBookingRestriction(prisma, patient.patient.id), null);
  await runSerializableTransaction(prisma, transaction => excusePatientNoShow(transaction, {
    patientId: patient.patient.id, appointmentId: second.id, actorUserId: doctor.id, reason: "Repeated correction.",
  }));
  assert.equal(await prisma.notification.count({ where: { title: "Online booking restored" } }), 1);
  assert.equal(await prisma.appointment.count({ where: { id: { in: [first.id, second.id, third.id] } } }), 3);

  // Three new visits after reopening are needed for a fresh restriction.
  await miss(patient, "2098-04-16");
  await miss(patient, "2098-04-17");
  assert.equal(await getPatientBookingRestriction(prisma, patient.patient.id), null);
  await miss(patient, "2098-04-18");
  const nextRestriction = await getPatientBookingRestriction(prisma, patient.patient.id);
  assert.equal(nextRestriction.endsAt, clock("2098-04-25T09:16:00").toISOString());
  mock.timers.setTime(clock("2098-04-25T09:16:00").getTime());
  assert.equal(await getPatientBookingRestriction(prisma, patient.patient.id), null);
  const booked = await bookPatientAppointment(patient.id, {
    doctorId: doctor.doctor.id, appointmentDate: "2098-04-26", startTime: "10:00", bookingPath: "APPOINTMENT", reasonForVisit: "Reopened booking",
  });
  assert.equal(booked.status, "CONFIRMED");
  const manual = await miss(patient, "2098-04-27");
  await miss(patient, "2098-04-28");
  await miss(patient, "2098-04-29");
  const manualRestriction = await getPatientBookingRestriction(prisma, patient.patient.id);
  await runSerializableTransaction(prisma, transaction => liftPatientBookingRestriction(transaction, {
    patientId: patient.patient.id, restrictionId: manualRestriction.id, reason: "Counter reviewed the absence.", actorUserId: doctor.id,
  }));
  assert.equal(await getPatientBookingRestriction(prisma, patient.patient.id), null);
  assert.equal(await prisma.patientNoShowStrike.count({ where: { appointmentId: manual.id } }), 1);

  // Earlier policy outcomes and non-attendance evidence cannot become strikes.
  const excluded = await createPatient();
  const old = await createVisit(excluded, "2098-04-09");
  await expirePastAppointments({ appointmentId: old.id });
  const legacy = await createVisit(excluded, "2098-04-20", { status: "NO_SHOW" });
  const walkIn = await createVisit(excluded, "2098-04-29", { source: "WALK_IN" });
  await expirePastAppointments({ appointmentId: walkIn.id });
  const checkedIn = await createVisit(excluded, "2098-04-28", { checkedInAt: clock("2098-04-28T09:00:00"), status: "CHECKED_IN" });
  await expirePastAppointments({ appointmentId: checkedIn.id });
  const queue = await createVisit(excluded, "2098-04-29", { bookingPath: "SCHEDULE", status: "IN_QUEUE", startTime: "13:00", endTime: "13:30" });
  mock.timers.setTime(clock("2098-04-30T00:00:00").getTime());
  await expirePastAppointments({ appointmentId: queue.id });
  assert.equal(await prisma.patientNoShowStrike.count({ where: { patientId: excluded.patient.id } }), 0);
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: legacy.id } })).status, "NO_SHOW");

  // Duplicate and concurrent delivery share one strike per visit.
  const concurrent = await createPatient();
  const dates = ["2098-04-27", "2098-04-28", "2098-04-29"];
  const visits = await Promise.all(dates.map(visitDate => createVisit(concurrent, visitDate, { status: "NO_SHOW" })));
  await Promise.all(visits.map(visit => runSerializableTransaction(prisma, transaction => recordPatientNoShow(transaction, {
    appointmentId: visit.id, reason: "ARRIVAL_GRACE_EXPIRED", occurredAt: clock(`${visit.appointmentDate.toISOString().slice(0, 10)}T09:16:00`),
  }))));
  await runSerializableTransaction(prisma, transaction => recordPatientNoShow(transaction, {
    appointmentId: visits[0].id, reason: "ARRIVAL_GRACE_EXPIRED", occurredAt: clock("2098-04-27T09:16:00"),
  }));
  assert.equal(await prisma.patientNoShowStrike.count({ where: { patientId: concurrent.patient.id } }), 3);
  assert.equal(await prisma.patientBookingRestriction.count({ where: { patientId: concurrent.patient.id } }), 1);
  const extra = await createVisit(concurrent, "2098-04-30", { status: "NO_SHOW" });
  await runSerializableTransaction(prisma, transaction => recordPatientNoShow(transaction, {
    appointmentId: extra.id, reason: "ARRIVAL_GRACE_EXPIRED", occurredAt: new Date(),
  }));
  await runSerializableTransaction(prisma, transaction => excusePatientNoShow(transaction, {
    appointmentId: visits[0].id, reason: "Attendance correction.", actorUserId: doctor.id,
  }));
  assert.ok(await getPatientBookingRestriction(prisma, concurrent.patient.id), "Three remaining absences keep the restriction active.");
  await runSerializableTransaction(prisma, transaction => excusePatientNoShow(transaction, {
    appointmentId: visits[1].id, reason: "Second attendance correction.", actorUserId: doctor.id,
  }));
  assert.equal(await getPatientBookingRestriction(prisma, concurrent.patient.id), null);

  await prisma.patientAttendancePolicy.update({ where: { id: 1 }, data: { activatedAt: date("2097-01-01") } });
  const boundaryPatient = await createPatient();
  const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const events = [new Date(cutoff.getTime() - 1), cutoff, clock("2098-04-29T09:16:00"), new Date()];
  for (const [index, occurredAt] of events.entries()) {
    const visit = await createVisit(boundaryPatient, occurredAt.toISOString().slice(0, 10), { status: "NO_SHOW", startTime: `${String(8 + index).padStart(2, "0")}:00` });
    await runSerializableTransaction(prisma, transaction => recordPatientNoShow(transaction, {
      appointmentId: visit.id, reason: "ARRIVAL_GRACE_EXPIRED", occurredAt,
    }));
    if (index < 3) assert.equal(await getPatientBookingRestriction(prisma, boundaryPatient.patient.id), null);
  }
  assert.ok(await getPatientBookingRestriction(prisma, boundaryPatient.patient.id));
  console.log("Attendance policy passed automatic grace, warning, both booking APIs, seven-day reopening, corrections, cycle reset, old-status exclusions and concurrent delivery.");
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await prisma.$disconnect();
  mock.timers.reset();
}
