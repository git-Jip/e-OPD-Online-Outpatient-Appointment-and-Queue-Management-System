import assert from "node:assert/strict";
import { mock } from "node:test";
import { prisma } from "../../src/config/prisma.js";
import { runSerializableTransaction } from "../../src/common/utils/transaction.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { callBookedAppointment } from "../../src/services/appointmentCallService.js";
import { markDoctorAppointmentNoShow } from "../../src/services/doctorAppointmentNoShowService.js";
import {
  assignSecretaryAppointmentToQueue,
  recordDoctorAppointmentDiagnosis,
  updateSecretaryQueueEntryStatus,
} from "../../src/services/doctorModuleService.js";
import { doctorAppointmentDiagnosisSchema } from "../../src/common/validators/doctorModuleSchemas.js";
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
let foreignDoctorUser;
const load = id => prisma.appointment.findUniqueOrThrow({ where: { id }, include: { patient: true, queue: true } });
const call = (id, now = clock("09:45")) => runSerializableTransaction(prisma, async transaction => {
  const appointment = await transaction.appointment.findUniqueOrThrow({ where: { id }, include: { patient: true, queue: true } });
  await callBookedAppointment(transaction, secretary.id, appointment, doctor, now);
}, { retryCodes: ["P2034", "P2002"] });
mock.timers.enable({ apis: ["Date"], now: clock("09:45") });
const serve = async (id, now = clock("09:46")) => {
  mock.timers.setTime(now.getTime());
  try {
    return await updateSecretaryQueueEntryStatus(secretary.id, (await load(id)).queue.id, "SERVING");
  } finally {
    mock.timers.setTime(clock("09:45").getTime());
  }
};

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
  foreignDoctorUser = await prisma.user.create({ data: {
    email: `direct-call-foreign-doctor-${stamp}@eopd.test`, roleId: roles.DOCTOR,
    termsAcceptedAt: new Date(), termsVersion: "1.0",
    doctor: { create: { firstName: "Other", lastName: "Doctor", contactNumber: "09170000004", licenseNumber: `OTHER-CALL-${stamp}`, specialization: "General Medicine" } },
  } });
  userIds.push(foreignDoctorUser.id);
  await prisma.doctorServicePriceRule.create({ data: {
    doctorId: doctor.id, code: "OPD_CONSULTATION", name: "Booked consultation", amount: 650,
    createdById: doctorUser.id, updatedById: doctorUser.id,
  } });
  await prisma.doctorServicePriceRule.create({ data: {
    doctorId: doctor.id, code: "OPD_SCHEDULE_CONSULTATION", name: "Clinic queue consultation", amount: 350,
    createdById: doctorUser.id, updatedById: doctorUser.id,
  } });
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
  for (let index = 0; index < 7; index++) {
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
  await assert.rejects(call(appointmentIds[0], new Date("2098-04-13T10:00:00+08:00")), /appointment date/);
  await assert.rejects(call(appointmentIds[0], new Date("2098-04-15T10:00:00+08:00")), /appointment date/);
  await assert.rejects(call(appointmentIds[0], clock("10:16")), /15-minute appointment check-in grace period has ended/);
  await assert.rejects(markDoctorAppointmentNoShow(doctorUser.id, appointmentIds[0]), /once the booked time starts/);

  await call(appointmentIds[0], clock("08:00"));
  let first = await load(appointmentIds[0]);
  assert.equal(first.status, "IN_QUEUE");
  assert.equal(first.queue.status, "CALLED");
  assert.ok(first.checkedInAt && first.queue.calledAt);
  assert.equal(first.queue.serviceStartedAt, null);
  assert.equal(first.startTime, "10:00", "Calling early must retain the reserved appointment time.");
  assert.equal(first.queue.calledAt.toISOString(), clock("08:00").toISOString());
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
  await assert.rejects(recordDoctorAppointmentDiagnosis(doctorUser.id, first.id, { diagnosis: "Not served yet", finishConsultation: true }), error => error.statusCode === 409);
  await assert.rejects(recordDoctorAppointmentDiagnosis(secretary.id, first.id, { diagnosis: "Wrong role", finishConsultation: true }), error => error.statusCode === 403);
  await assert.rejects(updateSecretaryQueueEntryStatus(doctorUser.id, first.queue.id, "SERVING"), error => error.statusCode === 403);
  assert.equal((await load(first.id)).diagnosis, null);
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: first.id } }), 0);
  for (const status of ["PAUSED", "CLOSED"]) {
    await prisma.queueSession.update({ where: { id: sessionId }, data: { status } });
    await assert.rejects(serve(first.id), /clinic must be open/i);
    assert.equal((await load(first.id)).queue.serviceStartedAt, null);
  }
  await prisma.queueSession.update({ where: { id: sessionId }, data: { status: "OPEN" } });
  for (const wrongDate of [new Date("2098-04-13T09:45:00+08:00"), new Date("2098-04-15T09:45:00+08:00")]) {
    await assert.rejects(serve(first.id, wrongDate), /appointment date/);
  }
  await assert.rejects(serve(first.id, clock("16:01")), /Clinic hours have ended/);
  assert.equal((await load(first.id)).queue.status, "CALLED");
  assert.equal(await prisma.notification.count({ where: { appointmentId: first.id } }), 1);
  const originalServeTransaction = prisma.$transaction;
  prisma.$transaction = function (operation, options) {
    return originalServeTransaction.call(prisma, transaction => operation(new Proxy(transaction, {
      get(target, property) {
        if (property === "notification") return { create: async () => { throw new Error("Simulated serve notification failure"); } };
        return Reflect.get(target, property);
      },
    })), options);
  };
  try {
    await assert.rejects(serve(first.id), /Simulated serve notification failure/);
  } finally {
    prisma.$transaction = originalServeTransaction;
  }
  const failedServe = await load(first.id);
  assert.equal(failedServe.status, "IN_QUEUE");
  assert.equal(failedServe.queue.status, "CALLED");
  assert.equal(failedServe.queue.serviceStartedAt, null);
  assert.equal(await prisma.notification.count({ where: { appointmentId: first.id } }), 1);
  await serve(first.id, clock("08:05"));
  first = await load(first.id);
  assert.equal(first.status, "IN_CONSULTATION");
  assert.equal(first.queue.status, "SERVING");
  assert.equal(first.queue.serviceStartedAt.toISOString(), clock("08:05").toISOString());
  assert.equal(first.queue.calledAt.toISOString(), clock("08:00").toISOString());
  const serveNoticeCount = await prisma.notification.count({ where: { appointmentId: first.id } });
  assert.equal(serveNoticeCount, 2);
  assert.equal(await prisma.notification.count({ where: { appointmentId: first.id, title: "Consultation started" } }), 1);
  await assert.rejects(serve(first.id), error => error.statusCode === 409);
  await call(first.id);
  assert.equal((await load(first.id)).queue.serviceStartedAt.toISOString(), clock("08:05").toISOString());
  assert.equal(await prisma.notification.count({ where: { appointmentId: first.id } }), serveNoticeCount);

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
  assert.equal(doctorAppointmentDiagnosisSchema.safeParse({ diagnosis: "   ", finishConsultation: true }).success, false);
  assert.equal(doctorAppointmentDiagnosisSchema.parse({ diagnosis: "Valid diagnosis", finishConsultation: true }).finishConsultation, true);
  assert.equal(doctorAppointmentDiagnosisSchema.parse({ diagnosis: "Valid diagnosis" }).finishConsultation, false);
  assert.equal(doctorAppointmentDiagnosisSchema.safeParse({ finishConsultation: true }).success, true);
  assert.equal(doctorAppointmentDiagnosisSchema.safeParse({ finishConsultation: false }).success, false);
  await assert.rejects(recordDoctorAppointmentDiagnosis(doctorUser.id, first.id, { diagnosis: "   ", finishConsultation: true }), error => error.statusCode === 400);
  await assert.rejects(recordDoctorAppointmentDiagnosis(foreignDoctorUser.id, first.id, { diagnosis: "Wrong owner", finishConsultation: true }), /Appointment not found/);
  await assert.rejects(updateSecretaryQueueEntryStatus(doctorUser.id, first.queue.id, "COMPLETED"), error => error.statusCode === 403);
  assert.equal((await load(first.id)).queue.status, "SERVING");
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: first.id } }), 0);

  // A billing failure must roll back the diagnosis, completion, and serving pointer.
  const originalTransaction = prisma.$transaction;
  prisma.$transaction = function (operation, options) {
    return originalTransaction.call(prisma, transaction => operation(new Proxy(transaction, {
      get(target, property) {
        if (property === "doctorServicePriceRule") return { findFirst: async () => { throw new Error("Simulated billing failure"); } };
        return Reflect.get(target, property);
      },
    })), options);
  };
  try {
    await assert.rejects(recordDoctorAppointmentDiagnosis(doctorUser.id, first.id, { diagnosis: "Must roll back", finishConsultation: true }), /Simulated billing failure/);
  } finally {
    prisma.$transaction = originalTransaction;
  }
  const rolledBack = await load(first.id);
  assert.equal(rolledBack.status, "IN_CONSULTATION");
  assert.equal(rolledBack.diagnosis, null);
  assert.equal(rolledBack.completedAt, null);
  assert.equal(rolledBack.queue.status, "SERVING");
  assert.equal(rolledBack.queue.completedAt, null);
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: sessionId } })).currentlyServingNumber, first.queue.queueNumber);
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: first.id } }), 0);
  assert.equal(await prisma.notification.count({ where: { appointmentId: first.id, title: "Consultation completed" } }), 0);

  const savedDiagnosis = await recordDoctorAppointmentDiagnosis(doctorUser.id, first.id, { diagnosis: "Initial diagnosis" });
  assert.equal(savedDiagnosis.status, "IN_CONSULTATION");
  assert.equal(savedDiagnosis.queue.status, "SERVING");
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: first.id } }), 0);
  await recordDoctorAppointmentDiagnosis(doctorUser.id, first.id, { diagnosis: "Acute viral syndrome" });
  const finished = await recordDoctorAppointmentDiagnosis(doctorUser.id, first.id, { finishConsultation: true });
  assert.equal(finished.status, "COMPLETED");
  const saved = await load(first.id);
  assert.equal(saved.diagnosis, "Acute viral syndrome");
  assert.equal(saved.queue.status, "COMPLETED");
  assert.ok(saved.completedAt && saved.queue.completedAt);
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: sessionId } })).currentlyServingNumber, null);
  const payment = await prisma.paymentRecord.findUniqueOrThrow({ where: { appointmentId: first.id }, include: { lineItems: true } });
  assert.equal(payment.status, "UNPAID");
  assert.equal(payment.isPosted, false);
  assert.equal(Number(payment.amountDue), 650);
  assert.equal(payment.lineItems.length, 1);
  assert.equal(await prisma.notification.count({ where: { appointmentId: first.id, title: "Consultation completed" } }), 1);
  assert.equal(await prisma.notification.count({ where: { appointmentId: first.id, title: "Charges being prepared" } }), 1);
  assert.ok(await prisma.auditTrail.findFirst({ where: { actorUserId: doctorUser.id, action: "APPOINTMENT_DIAGNOSIS_RECORDED", entityId: first.id } }));
  await assert.rejects(recordDoctorAppointmentDiagnosis(doctorUser.id, first.id, { diagnosis: "Must not overwrite history", finishConsultation: true }), error => error.statusCode === 409);
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: first.id } }), 1);
  assert.equal(await prisma.notification.count({ where: { appointmentId: first.id, title: "Consultation completed" } }), 1);
  assert.equal((await load(first.id)).diagnosis, "Acute viral syndrome");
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
  assert.equal(winner.status, "IN_QUEUE");
  assert.equal(winner.queue.status, "CALLED");
  assert.equal(await prisma.queue.count({ where: { queueSessionId: sessionId, status: "CALLED" } }), 1);
  await assert.rejects(recordDoctorAppointmentDiagnosis(doctorUser.id, winner.id, { finishConsultation: true }), { statusCode: 409 });
  await serve(winner.id);
  await assert.rejects(recordDoctorAppointmentDiagnosis(secretary.id, winner.id, { finishConsultation: true }), { statusCode: 403 });
  const finishedWithoutDiagnosis = await recordDoctorAppointmentDiagnosis(doctorUser.id, winner.id, { finishConsultation: true });
  assert.equal(finishedWithoutDiagnosis.status, "COMPLETED");
  assert.equal(finishedWithoutDiagnosis.queue.status, "COMPLETED");
  assert.equal(finishedWithoutDiagnosis.diagnosis, null);
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: winner.id } }), 1);
  assert.equal(await prisma.auditTrail.count({ where: { action: "APPOINTMENT_DIAGNOSIS_RECORDED", entityId: winner.id } }), 0);
  const repeated = await Promise.allSettled([call(appointmentIds[3], clock("10:18")), call(appointmentIds[3], clock("10:18"))]);
  assert.equal(repeated.filter(result => result.status === "fulfilled").length, 2);
  assert.equal(await prisma.queue.count({ where: { appointmentId: appointmentIds[3] } }), 1);
  assert.equal(await prisma.notification.count({ where: { appointmentId: appointmentIds[3] } }), 1);
  first = await load(appointmentIds[3]);
  assert.equal(first.status, "IN_QUEUE");
  assert.equal(first.queue.status, "CALLED");
  assert.equal(first.queue.serviceStartedAt, null);
  await assert.rejects(call(appointmentIds[4]), /Finish the current patient/);
  await assertUntouched(appointmentIds[4]);
  const staffPage = await listStaffAppointments({ date: "2098-04-14", doctorId: doctor.id, limit: 10 });
  assert.equal(staffPage.appointments.find(row => row.id === appointmentIds[0]).bookingPath, "APPOINTMENT");
  assert.equal(staffPage.appointments.find(row => row.id === appointmentIds[5]).bookingPath, "SCHEDULE");
  const repeatedServe = await Promise.allSettled([serve(first.id), serve(first.id)]);
  assert.equal(repeatedServe.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(await prisma.notification.count({ where: { appointmentId: first.id, title: "Consultation started" } }), 1);
  await recordDoctorAppointmentDiagnosis(doctorUser.id, first.id, { diagnosis: "Repeated call consultation", finishConsultation: true });

  // A previously called appointment is served explicitly without a new queue entry.
  const legacySession = await prisma.queueSession.update({ where: { id: sessionId }, data: { lastIssuedNumber: { increment: 1 } } });
  const legacyQueue = await prisma.queue.create({ data: {
    queueSessionId: sessionId, appointmentId: appointmentIds[4], patientId: patient.id,
    queueNumber: legacySession.lastIssuedNumber, status: "CALLED", createdById: secretary.id,
    calledAt: clock("09:30"),
  } });
  await prisma.appointment.update({ where: { id: appointmentIds[4] }, data: { status: "IN_QUEUE", checkedInAt: clock("09:30") } });
  await prisma.queueSession.update({ where: { id: sessionId }, data: { currentlyServingNumber: legacyQueue.queueNumber } });
  await call(appointmentIds[4]);
  const recovered = await load(appointmentIds[4]);
  assert.equal(recovered.queue.id, legacyQueue.id);
  assert.equal(recovered.queue.status, "CALLED");
  assert.equal(recovered.status, "IN_QUEUE");
  assert.ok(recovered.queue.calledAt);
  assert.equal(recovered.queue.serviceStartedAt, null);
  const recoveryNoticeCount = await prisma.notification.count({ where: { appointmentId: recovered.id } });
  await call(recovered.id);
  assert.equal(await prisma.queue.count({ where: { appointmentId: recovered.id } }), 1);
  assert.equal(await prisma.notification.count({ where: { appointmentId: recovered.id } }), recoveryNoticeCount);
  await serve(recovered.id);
  await recordDoctorAppointmentDiagnosis(doctorUser.id, recovered.id, { diagnosis: "Legacy called consultation", finishConsultation: true });

  await prisma.appointment.update({ where: { id: appointmentIds[6] }, data: { status: "CANCELLED" } });
  await assert.rejects(call(appointmentIds[6]), /can no longer be called/);
  assert.equal((await load(appointmentIds[6])).queue, null);
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: appointmentIds[6] } }), 0);

  // Both lanes use Call patient -> Serve now -> doctor saves diagnosis and finishes.
  const scheduleSession = await prisma.queueSession.update({ where: { id: sessionId }, data: { lastIssuedNumber: { increment: 1 } } });
  const scheduleQueue = await prisma.queue.create({ data: {
    queueSessionId: sessionId, appointmentId: appointmentIds[5], patientId: patient.id,
    queueNumber: scheduleSession.lastIssuedNumber, status: "WAITING", createdById: secretary.id,
  } });
  await prisma.appointment.update({ where: { id: appointmentIds[5] }, data: { status: "IN_QUEUE" } });
  await updateSecretaryQueueEntryStatus(secretary.id, scheduleQueue.id, "CALLED");
  await assert.rejects(updateSecretaryQueueEntryStatus(secretary.id, scheduleQueue.id, "COMPLETED"),
    /Only a consultation in progress can be finished/);
  await assert.rejects(recordDoctorAppointmentDiagnosis(doctorUser.id, appointmentIds[5], {
    diagnosis: "Not served yet", finishConsultation: true,
  }), error => error.statusCode === 409);
  await updateSecretaryQueueEntryStatus(secretary.id, scheduleQueue.id, "SERVING");
  const scheduleSaved = await recordDoctorAppointmentDiagnosis(doctorUser.id, appointmentIds[5], { diagnosis: "Routine follow-up" });
  assert.equal(scheduleSaved.status, "IN_CONSULTATION");
  assert.equal((await load(appointmentIds[5])).queue.status, "SERVING");
  await assert.rejects(recordDoctorAppointmentDiagnosis(secretary.id, appointmentIds[5], {
    diagnosis: "Wrong role", finishConsultation: true,
  }), error => error.statusCode === 403);
  await assert.rejects(recordDoctorAppointmentDiagnosis(foreignDoctorUser.id, appointmentIds[5], {
    diagnosis: "Wrong owner", finishConsultation: true,
  }), error => error.statusCode === 404);
  await assert.rejects(recordDoctorAppointmentDiagnosis(doctorUser.id, appointmentIds[5], {
    diagnosis: "   ", finishConsultation: true,
  }), error => error.statusCode === 400);
  assert.equal((await load(appointmentIds[5])).diagnosis, "Routine follow-up");
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: appointmentIds[5] } }), 0);

  // A late audit failure must roll back the completed queue, diagnosis, fee and notices together.
  const noticesBeforeScheduleFinish = await prisma.notification.count({ where: { appointmentId: appointmentIds[5] } });
  const auditsBeforeScheduleFinish = await prisma.auditTrail.count({ where: { entityId: scheduleQueue.id } });
  prisma.$transaction = function (operation, options) {
    return originalTransaction.call(prisma, transaction => operation(new Proxy(transaction, {
      get(target, property) {
        if (property === "auditTrail") return { create: async () => { throw new Error("Simulated finish audit failure"); } };
        return Reflect.get(target, property);
      },
    })), options);
  };
  try {
    await assert.rejects(recordDoctorAppointmentDiagnosis(doctorUser.id, appointmentIds[5], {
      diagnosis: "Must roll back schedule", finishConsultation: true,
    }), /Simulated finish audit failure/);
  } finally { prisma.$transaction = originalTransaction; }
  const scheduleRolledBack = await load(appointmentIds[5]);
  assert.equal(scheduleRolledBack.status, "IN_CONSULTATION");
  assert.equal(scheduleRolledBack.diagnosis, "Routine follow-up");
  assert.equal(scheduleRolledBack.completedAt, null);
  assert.equal(scheduleRolledBack.queue.status, "SERVING");
  assert.equal(scheduleRolledBack.queue.completedAt, null);
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: sessionId } })).currentlyServingNumber, scheduleQueue.queueNumber);
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: appointmentIds[5] } }), 0);
  assert.equal(await prisma.notification.count({ where: { appointmentId: appointmentIds[5] } }), noticesBeforeScheduleFinish);
  assert.equal(await prisma.auditTrail.count({ where: { entityId: scheduleQueue.id } }), auditsBeforeScheduleFinish);

  const scheduleFinishes = await Promise.allSettled([0, 1].map(() => recordDoctorAppointmentDiagnosis(
    doctorUser.id, appointmentIds[5], { diagnosis: "Routine follow-up completed", finishConsultation: true },
  )));
  assert.equal(scheduleFinishes.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(scheduleFinishes.find(result => result.status === "rejected").reason.statusCode, 409);
  const scheduleFinished = await load(appointmentIds[5]);
  assert.equal(scheduleFinished.status, "COMPLETED");
  assert.equal(scheduleFinished.diagnosis, "Routine follow-up completed");
  assert.equal(scheduleFinished.queue.status, "COMPLETED");
  assert.ok(scheduleFinished.completedAt && scheduleFinished.queue.completedAt);
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: sessionId } })).currentlyServingNumber, null);
  const schedulePayment = await prisma.paymentRecord.findUniqueOrThrow({ where: { appointmentId: appointmentIds[5] }, include: { lineItems: true } });
  assert.equal(Number(schedulePayment.amountDue), 350, "A schedule visit uses its own fee, never the appointment fee.");
  assert.equal(schedulePayment.status, "UNPAID");
  assert.equal(schedulePayment.isPosted, false);
  assert.equal(schedulePayment.lineItems.length, 1);
  assert.equal(await prisma.notification.count({ where: { appointmentId: appointmentIds[5], title: "Charges being prepared" } }), 1);
  assert.equal(await prisma.notification.count({ where: {
    appointmentId: appointmentIds[5], queueEntryId: scheduleQueue.id, message: { contains: "is now completed" },
  } }), 1);
  assert.equal(await prisma.auditTrail.count({ where: { entityId: scheduleQueue.id } }), auditsBeforeScheduleFinish + 1);
  await assert.rejects(recordDoctorAppointmentDiagnosis(doctorUser.id, appointmentIds[5], {
    diagnosis: "Must not overwrite finished visit", finishConsultation: true,
  }), error => error.statusCode === 409);
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: appointmentIds[5] } }), 1);
  assert.equal((await load(appointmentIds[5])).diagnosis, "Routine follow-up completed");

  const absentAppointments = [];
  for (const startTime of ["10:10", "10:11"]) {
    const appointment = await prisma.appointment.create({ data: {
      doctorId: doctor.id, patientId: patient.id, bookedById: patient.userId,
      appointmentDate: date, startTime, endTime: "16:00",
      source: "ONLINE", bookingPath: "APPOINTMENT", status: "CONFIRMED",
    } });
    appointmentIds.push(appointment.id);
    absentAppointments.push(appointment.id);
  }
  const [unqueuedId, calledId] = absentAppointments;
  mock.timers.setTime(clock("10:12").getTime());
  await assert.rejects(markDoctorAppointmentNoShow(foreignDoctorUser.id, unqueuedId), (error) => error.statusCode === 404);
  await assert.rejects(markDoctorAppointmentNoShow(secretary.id, unqueuedId), (error) => error.statusCode === 404);
  await assert.rejects(markDoctorAppointmentNoShow(doctorUser.id, appointmentIds[0]), (error) => error.statusCode === 409);
  await call(calledId, clock("10:12"));
  assert.equal((await markDoctorAppointmentNoShow(doctorUser.id, unqueuedId)).status, "NO_SHOW");
  assert.equal((await load(unqueuedId)).queue, null);
  const results = await Promise.all([
    markDoctorAppointmentNoShow(doctorUser.id, calledId),
    markDoctorAppointmentNoShow(doctorUser.id, calledId),
  ]);
  assert.ok(results.every((result) => result.status === "NO_SHOW" && result.queue.status === "SKIPPED"));
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: sessionId } })).currentlyServingNumber, null);
  assert.equal(await prisma.notification.count({
    where: { appointmentId: { in: absentAppointments }, title: "Appointment marked as no show" },
  }), 2);
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: { in: absentAppointments } } }), 0);
  assert.equal(await prisma.auditTrail.count({
    where: { entityId: { in: absentAppointments }, actorUserId: doctorUser.id, action: "APPOINTMENT_NO_SHOW_RECORDED" },
  }), 2);
  console.log("Appointment call, save/edit diagnosis, finish, billing, and manual no-show checks passed.");
} finally {
  mock.timers.reset();
  if (appointmentIds.length) {
    await prisma.notification.deleteMany({ where: { appointmentId: { in: appointmentIds } } });
    await prisma.priorityRequest.deleteMany({ where: { appointmentId: { in: appointmentIds } } });
    await prisma.paymentRecord.deleteMany({ where: { appointmentId: { in: appointmentIds } } });
    await prisma.queue.deleteMany({ where: { appointmentId: { in: appointmentIds } } });
    await prisma.appointment.deleteMany({ where: { id: { in: appointmentIds } } });
  }
  if (doctor) {
    await prisma.queueSession.deleteMany({ where: { doctorId: doctor.id } });
    await prisma.doctorServicePriceRule.deleteMany({ where: { doctorId: doctor.id } });
  }
  if (userIds.length) {
    await prisma.auditTrail.deleteMany({ where: { actorUserId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
  await prisma.$disconnect();
}
