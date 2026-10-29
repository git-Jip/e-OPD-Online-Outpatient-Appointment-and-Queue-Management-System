import assert from "node:assert/strict";
import { prisma } from "../../src/config/prisma.js";
import { runSerializableTransaction } from "../../src/common/utils/transaction.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { callBookedAppointment } from "../../src/services/appointmentCallService.js";
import { assignSecretaryAppointmentToQueue } from "../../src/services/doctorModuleService.js";
import { listStaffAppointments } from "../../src/services/staffService.js";

// Future fixtures keep the running application's clinic sweeper out of this test.
const date = new Date("2098-04-14T00:00:00.000Z");
const clock = time => new Date(`2098-04-14T${time}:00+08:00`);
const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const userIds = [];
const appointmentIds = [];
let doctor;
let secretary;
let patient;
const load = id => prisma.appointment.findUniqueOrThrow({ where: { id }, include: { patient: true, queue: true } });
const call = (id, now = clock("09:45")) => runSerializableTransaction(prisma, async transaction => {
  const appointment = await transaction.appointment.findUniqueOrThrow({ where: { id }, include: { patient: true, queue: true } });
  await callBookedAppointment(transaction, secretary.id, appointment, doctor, now);
}, { retryCodes: ["P2034", "P2002"] });

try {
  await ensureSystemRoles();
  const roles = Object.fromEntries((await prisma.role.findMany({ where: { code: { in: ["DOCTOR", "DOCTOR_SECRETARY", "PATIENT"] } } })).map(role => [role.code, role.id]));
  const doctorUser = await prisma.user.create({ data: {
    email: `direct-call-doctor-${stamp}@eopd.test`, roleId: roles.DOCTOR,
    termsAcceptedAt: new Date(), termsVersion: "1.0",
    doctor: { create: { firstName: "Direct", lastName: "Doctor", contactNumber: "09170000001", licenseNumber: `CALL-${stamp}`, specialization: "General Medicine", roomNumber: "104" } },
  }, include: { doctor: true } });
  userIds.push(doctorUser.id);
  doctor = doctorUser.doctor;
  secretary = await prisma.user.create({ data: {
    email: `direct-call-secretary-${stamp}@eopd.test`, roleId: roles.DOCTOR_SECRETARY,
    termsAcceptedAt: new Date(), termsVersion: "1.0",
    doctorSecretary: { create: { firstName: "Direct", lastName: "Secretary", employeeNumber: `CALL-${stamp}`, contactNumber: "09170000002", assignedDoctorId: doctor.id } },
  } });
  userIds.push(secretary.id);
  const patientUser = await prisma.user.create({ data: {
    email: `direct-call-patient-${stamp}@eopd.test`, roleId: roles.PATIENT,
    termsAcceptedAt: new Date(), termsVersion: "1.0",
    patient: { create: { firstName: "Direct", lastName: "Patient", contactNumber: "09170000003", addressLine: "Test address", dateOfBirth: new Date("1990-01-01") } },
  }, include: { patient: true } });
  userIds.push(patientUser.id);
  patient = patientUser.patient;
  for (let index = 0; index < 6; index++) {
    const appointment = await prisma.appointment.create({ data: {
      doctorId: doctor.id, patientId: patient.id, bookedById: patientUser.id,
      appointmentDate: date, startTime: `10:0${index}`, endTime: "16:00",
      source: "ONLINE", bookingPath: index === 5 ? "SCHEDULE" : "APPOINTMENT", status: "CONFIRMED",
    } });
    appointmentIds.push(appointment.id);
  }
  await assert.rejects(assignSecretaryAppointmentToQueue(doctorUser.id, appointmentIds[0], { callPatient: true }), /Only the Secretary/);
  await assert.rejects(assignSecretaryAppointmentToQueue(secretary.id, "00000000-0000-4000-8000-000000000000", { callPatient: true }), /Appointment not found/);
  await assert.rejects(call(appointmentIds[5]), /Use the clinic queue/);
  await assert.rejects(call(appointmentIds[0], clock("08:00")), /Check-in opens/);
  await assert.rejects(call(appointmentIds[0], new Date("2098-04-15T10:00:00+08:00")), /appointment date/);

  await call(appointmentIds[0], clock("10:45"));
  let first = await load(appointmentIds[0]);
  assert.equal(first.status, "IN_QUEUE");
  assert.equal(first.queue.status, "CALLED");
  assert.ok(first.checkedInAt && first.queue.calledAt);
  const sessionId = first.queue.queueSessionId;
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: sessionId } })).currentlyServingNumber, first.queue.queueNumber);
  await call(appointmentIds[0]);
  const notices = await prisma.notification.findMany({ where: { appointmentId: first.id } });
  assert.equal(notices.length, 1, "A direct call sends only one doctor-ready notice, including on retry.");
  assert.equal(notices[0].title, "Doctor ready");
  assert.match(notices[0].message, /room 104/);
  assert.doesNotMatch(notices[0].message, /queue|waiting|number/i);
  const audit = await prisma.auditTrail.findFirst({ where: { actorUserId: secretary.id, entityId: first.queue.id } });
  assert.equal(audit.newValues.to, "CALLED");

  const assertUntouched = async id => {
    const saved = await load(id);
    assert.equal(saved.status, "CONFIRMED");
    assert.equal(saved.checkedInAt, null);
    assert.equal(saved.queue, null);
    assert.equal(await prisma.notification.count({ where: { appointmentId: id } }), 0);
  };
  await assert.rejects(call(appointmentIds[1]), /Finish the current patient/);
  await assertUntouched(appointmentIds[1]);
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: sessionId } })).lastIssuedNumber, 1, "A blocked call must roll back number allocation too.");
  await prisma.queue.update({ where: { id: first.queue.id }, data: { status: "COMPLETED" } });
  for (const status of ["PAUSED", "CLOSED"]) {
    await prisma.queueSession.update({ where: { id: sessionId }, data: { status, currentlyServingNumber: null } });
    await assert.rejects(call(appointmentIds[1]), /cannot accept new entries/);
    await assertUntouched(appointmentIds[1]);
  }
  await prisma.queueSession.update({ where: { id: sessionId }, data: { status: "OPEN" } });
  await assert.rejects(call(appointmentIds[1], clock("16:01")), /Clinic hours have ended/);
  await assertUntouched(appointmentIds[1]);
  const raced = await Promise.allSettled([call(appointmentIds[1]), call(appointmentIds[2])]);
  assert.equal(raced.filter(result => result.status === "fulfilled").length, 1);
  const winner = await load(appointmentIds[raced[0].status === "fulfilled" ? 1 : 2]);
  await assertUntouched(appointmentIds[raced[0].status === "fulfilled" ? 2 : 1]);
  assert.equal(await prisma.queue.count({ where: { queueSessionId: sessionId, status: "CALLED" } }), 1);
  await prisma.queue.update({ where: { id: winner.queue.id }, data: { status: "COMPLETED" } });
  await prisma.queueSession.update({ where: { id: sessionId }, data: { currentlyServingNumber: null } });
  const repeated = await Promise.allSettled([call(appointmentIds[3]), call(appointmentIds[3])]);
  assert.equal(repeated.filter(result => result.status === "fulfilled").length, 2);
  assert.equal(await prisma.queue.count({ where: { appointmentId: appointmentIds[3] } }), 1);
  assert.equal(await prisma.notification.count({ where: { appointmentId: appointmentIds[3] } }), 1);
  first = await load(appointmentIds[3]);
  await prisma.queue.update({ where: { id: first.queue.id }, data: { status: "SERVING" } });
  await prisma.appointment.update({ where: { id: first.id }, data: { status: "IN_CONSULTATION" } });
  await assert.rejects(call(appointmentIds[4]), /Finish the current patient/);
  await assertUntouched(appointmentIds[4]);
  const staffPage = await listStaffAppointments({ date: "2098-04-14", doctorId: doctor.id, limit: 10 });
  assert.equal(staffPage.appointments.find(row => row.id === appointmentIds[0]).bookingPath, "APPOINTMENT");
  assert.equal(staffPage.appointments.find(row => row.id === appointmentIds[5]).bookingPath, "SCHEDULE");
  await prisma.appointment.update({ where: { id: appointmentIds[4] }, data: { status: "CANCELLED" } });
  await assert.rejects(call(appointmentIds[4]), /can no longer be called/);
  console.log("Direct appointment call: atomic admission, one notice, retry/concurrency, clinic/window and role guards passed.");
} finally {
  if (appointmentIds.length) {
    await prisma.notification.deleteMany({ where: { appointmentId: { in: appointmentIds } } });
    await prisma.priorityRequest.deleteMany({ where: { appointmentId: { in: appointmentIds } } });
    await prisma.queue.deleteMany({ where: { appointmentId: { in: appointmentIds } } });
    await prisma.appointment.deleteMany({ where: { id: { in: appointmentIds } } });
  }
  if (doctor) await prisma.queueSession.deleteMany({ where: { doctorId: doctor.id } });
  if (userIds.length) {
    await prisma.auditTrail.deleteMany({ where: { actorUserId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
  await prisma.$disconnect();
}
