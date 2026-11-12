import assert from "node:assert/strict";
import { prisma } from "../../src/config/prisma.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { expirePastAppointments } from "../../src/services/appointmentExpiryService.js";
import { autoCloseEndedQueueSessions } from "../../src/services/queueSessionClosureService.js";
import { updateSecretaryQueueEntryStatus } from "../../src/services/doctorModuleService.js";

const stamp = Date.now().toString().slice(-8);
// Future fixtures stay isolated from the running server's real-time sweeper.
const clinicDate = "2098-04-14";
const asDate = (date) => new Date(`${date}T00:00:00.000Z`);
const clock = (time, date = clinicDate) => new Date(`${date}T${time}:00+08:00`);
const dayNames = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const dayOfWeek = dayNames[asDate(clinicDate).getUTCDay()];
const userIds = [];
const doctorIds = [];
const appointmentIds = [];
const sessionIds = [];
let patient;
let secretaryUserId;
let sequence = 0;

async function createDoctor(roleId, label, phonePrefix) {
  const user = await prisma.user.create({
    data: {
      email: `clinic-close-${label}-${stamp}@eopd.test`, roleId,
      termsAcceptedAt: new Date(), termsVersion: "1.0",
      doctor: { create: {
        firstName: "Clinic", lastName: label, contactNumber: `${phonePrefix}${stamp}`,
        licenseNumber: `CLINIC-CLOSE-${label}-${stamp}`, specialization: "General Medicine",
      } },
    }, include: { doctor: true },
  });
  userIds.push(user.id);
  doctorIds.push(user.doctor.id);
  return user;
}

async function createAppointment(doctorId, status, extra = {}) {
  const minutes = 8 * 60 + sequence++ * 10;
  const startTime = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  const appointment = await prisma.appointment.create({ data: {
    doctorId, patientId: patient.id, bookedById: patient.userId,
    appointmentDate: asDate(clinicDate), startTime, endTime: "16:00",
    source: "ONLINE", bookingPath: "APPOINTMENT", status, ...extra,
  } });
  appointmentIds.push(appointment.id);
  return appointment;
}

async function createSession(doctor, date = clinicDate, extra = {}) {
  const session = await prisma.queueSession.create({ data: {
    doctorId: doctor.doctor.id, openedById: doctor.id,
    queueDate: asDate(date), status: "OPEN", ...extra,
  } });
  sessionIds.push(session.id);
  return session;
}

async function createQueue(session, appointment, queueNumber, status) {
  return prisma.queue.create({ data: {
    queueSessionId: session.id, appointmentId: appointment.id, patientId: patient.id,
    queueNumber, status, createdById: patient.userId,
  } });
}

async function appointmentState(appointment) {
  return prisma.appointment.findUniqueOrThrow({ where: { id: appointment.id }, include: { queue: true } });
}

try {
  await ensureSystemRoles();
  const [doctorRole, patientRole, secretaryRole] = await Promise.all([
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR_SECRETARY" } }),
  ]);
  const patientUser = await prisma.user.create({ data: {
    email: `clinic-close-patient-${stamp}@eopd.test`, roleId: patientRole.id,
    termsAcceptedAt: new Date(), termsVersion: "1.0",
    patient: { create: {
      firstName: "Clinic", lastName: "Patient", contactNumber: `095${stamp}`,
      addressLine: "Test address", dateOfBirth: asDate("1990-01-01"),
    } },
  }, include: { patient: true } });
  userIds.push(patientUser.id);
  patient = patientUser.patient;
  const primary = await createDoctor(doctorRole.id, "Primary", "099");
  const override = await createDoctor(doctorRole.id, "Override", "098");
  const fallback = await createDoctor(doctorRole.id, "Fallback", "097");
  const secretary = await prisma.user.create({ data: {
    email: `clinic-close-secretary-${stamp}@eopd.test`, roleId: secretaryRole.id,
    termsAcceptedAt: new Date(), termsVersion: "1.0",
    doctorSecretary: { create: {
      assignedDoctorId: override.doctor.id, employeeNumber: `CLINIC-CLOSE-${stamp}`,
      firstName: "Clinic", lastName: "Secretary", contactNumber: `096${stamp}`,
    } },
  } });
  secretaryUserId = secretary.id;
  userIds.push(secretary.id);

  const hours = (doctor, startTime, endTime, extra = {}) => ({
    doctorId: doctor.doctor.id, createdById: doctor.id, dayOfWeek,
    startTime, endTime, effectiveFrom: asDate(clinicDate), isActive: true, ...extra,
  });
  await prisma.doctorSchedule.createMany({ data: [
    hours(primary, "08:00", "12:00"),
    hours(primary, "14:00", "17:00", { bookingMethod: "APPOINTMENT" }),
    hours(primary, "18:00", "21:00", { isActive: false }),
    hours(primary, "18:00", "22:00", { effectiveFrom: asDate("2098-04-15") }),
    hours(primary, "18:00", "23:00", { effectiveFrom: asDate("2098-04-01"), effectiveUntil: asDate("2098-04-13") }),
    hours(override, "08:00", "17:00"),
  ] });
  await prisma.scheduleException.create({ data: {
    doctorId: override.doctor.id, createdById: override.id,
    exceptionDate: asDate(clinicDate), type: "AVAILABLE_OVERRIDE", startTime: "17:00", endTime: "18:00",
  } });

  const session = await createSession(primary, clinicDate, { lastIssuedNumber: 3, currentlyServingNumber: 3 });
  const waiting = await createAppointment(primary.doctor.id, "IN_QUEUE", { bookingPath: "SCHEDULE" });
  const called = await createAppointment(primary.doctor.id, "IN_QUEUE", { bookingPath: "SCHEDULE" });
  const serving = await createAppointment(primary.doctor.id, "IN_CONSULTATION");
  await createQueue(session, waiting, 1, "WAITING");
  await createQueue(session, called, 2, "CALLED");
  const servingQueue = await createQueue(session, serving, 3, "SERVING");
  const unresolved = [waiting, called];
  for (const status of ["PENDING", "CONFIRMED", "CHECKED_IN"]) {
    unresolved.push(await createAppointment(primary.doctor.id, status,
      status === "CONFIRMED" ? { startTime: "16:50", endTime: "17:00" } : {}));
  }
  const unqueuedConsultation = await createAppointment(primary.doctor.id, "IN_CONSULTATION");
  const terminal = [];
  for (const status of ["COMPLETED", "CANCELLED", "REJECTED", "NO_SHOW", "EXPIRED"]) {
    terminal.push(await createAppointment(primary.doctor.id, status));
  }
  const future = await createAppointment(primary.doctor.id, "CONFIRMED", { appointmentDate: asDate("2098-04-15") });
  const overrideAppointment = await createAppointment(override.doctor.id, "CONFIRMED", { startTime: "17:50", endTime: "18:00" });
  const overrideSession = await createSession(override, clinicDate, { lastIssuedNumber: 1 });
  const manuallySkipped = await createAppointment(override.doctor.id, "IN_QUEUE", { bookingPath: "SCHEDULE" });
  const manualQueue = await createQueue(overrideSession, manuallySkipped, 1, "WAITING");

  const absent = await createAppointment(primary.doctor.id, "CONFIRMED", { startTime: "10:00", endTime: "10:30" });
  const arrived = await createAppointment(primary.doctor.id, "CONFIRMED", {
    startTime: "10:01", endTime: "10:31", checkedInAt: clock("09:55"),
  });
  unresolved.push(arrived);
  for (const time of ["10:14", "10:15"]) {
    assert.equal(await expirePastAppointments({ doctorId: primary.doctor.id, now: clock(time) }), 0);
  }
  const graceSweeps = await Promise.all([
    expirePastAppointments({ doctorId: primary.doctor.id, now: clock("10:16") }),
    expirePastAppointments({ doctorId: primary.doctor.id, now: clock("10:16") }),
  ]);
  assert.equal(graceSweeps[0] + graceSweeps[1], 1);
  assert.equal((await appointmentState(absent)).status, "NO_SHOW");
  assert.equal((await appointmentState(arrived)).status, "CONFIRMED");
  assert.equal((await appointmentState(waiting)).queue.status, "WAITING");
  assert.equal((await appointmentState(called)).queue.status, "CALLED");
  assert.equal((await appointmentState(serving)).queue.status, "SERVING");
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: absent.id } }), 0);
  const arrivalNotices = await prisma.notification.findMany({ where: { appointmentId: absent.id } });
  assert.equal(arrivalNotices.length, 1);
  assert.match(arrivalNotices[0].message, /15-minute arrival grace period/);
  assert.equal(await expirePastAppointments({ appointmentId: absent.id, now: clock("10:17") }), 0);

  for (const time of ["11:59", "12:00", "16:59"]) {
    assert.equal(await expirePastAppointments({ doctorId: primary.doctor.id, now: clock(time) }), 0,
      `Visits must stay active at ${time}; the final session ends at 17:00.`);
  }
  const concurrentCounts = await Promise.all([
    expirePastAppointments({ doctorId: primary.doctor.id, now: clock("17:00") }),
    expirePastAppointments({ doctorId: primary.doctor.id, now: clock("17:00") }),
  ]);
  assert.equal(concurrentCounts.reduce((sum, count) => sum + count, 0), unresolved.length);
  for (const appointment of unresolved) {
    assert.equal((await appointmentState(appointment)).status, "NO_SHOW");
  }
  for (const appointment of [waiting, called]) {
    const state = await appointmentState(appointment);
    assert.equal(state.queue.status, "SKIPPED");
    assert.equal(state.queue.skippedAt.toISOString(), clock("17:00").toISOString());
  }
  assert.equal((await appointmentState(serving)).status, "IN_CONSULTATION");
  assert.equal((await appointmentState(serving)).queue.status, "SERVING");
  assert.equal((await appointmentState(unqueuedConsultation)).status, "IN_CONSULTATION");
  assert.equal((await appointmentState(future)).status, "CONFIRMED");
  for (const appointment of terminal) assert.equal((await appointmentState(appointment)).status, appointment.status);
  assert.equal((await appointmentState(overrideAppointment)).status, "CONFIRMED", "A doctor-scoped sweep must leave another doctor's visits untouched.");
  assert.equal(await autoCloseEndedQueueSessions({ queueSessionId: session.id, now: clock("17:00") }), 0);
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: session.id } })).currentlyServingNumber, 3);
  const notices = await prisma.notification.findMany({ where: { appointmentId: { in: unresolved.map(({ id }) => id) } } });
  assert.equal(notices.length, unresolved.length, "Concurrent sweeps must create one notification per resolved visit.");
  assert.ok(notices.every((notice) => notice.channel === "IN_APP" && /no.show/i.test(notice.title)));
  assert.equal(await expirePastAppointments({ doctorId: primary.doctor.id, now: clock("17:01") }), 0);
  assert.equal(await prisma.notification.count({ where: { appointmentId: { in: unresolved.map(({ id }) => id) } } }), notices.length);

  await prisma.$transaction([
    prisma.appointment.update({ where: { id: serving.id }, data: { status: "COMPLETED", completedAt: clock("17:05") } }),
    prisma.queue.update({ where: { id: servingQueue.id }, data: { status: "COMPLETED", completedAt: clock("17:05") } }),
  ]);
  assert.equal(await autoCloseEndedQueueSessions({ queueSessionId: session.id, now: clock("17:05") }), 1);
  const closedSession = await prisma.queueSession.findUniqueOrThrow({ where: { id: session.id } });
  assert.equal(closedSession.status, "CLOSED");
  assert.equal(closedSession.currentlyServingNumber, null);
  assert.equal(await autoCloseEndedQueueSessions({ queueSessionId: session.id, now: clock("17:06") }), 0);

  await updateSecretaryQueueEntryStatus(secretaryUserId, manualQueue.id, "SKIPPED");
  assert.equal((await appointmentState(manuallySkipped)).status, "NO_SHOW", "Manually skipping a patient must still mark the visit No show.");
  assert.equal(await autoCloseEndedQueueSessions({ queueSessionId: overrideSession.id, now: clock("17:59") }), 0,
    "The final available-hours override must keep the clinic open until 18:00.");
  assert.equal((await appointmentState(overrideAppointment)).status, "CONFIRMED");
  assert.equal(await autoCloseEndedQueueSessions({ queueSessionId: overrideSession.id, now: clock("18:00") }), 1);
  assert.equal((await appointmentState(overrideAppointment)).status, "NO_SHOW");

  const fallbackSession = await createSession(fallback, clinicDate, { lastIssuedNumber: 1 });
  const fallbackQueued = await createAppointment(fallback.doctor.id, "IN_QUEUE", { startTime: "09:00", endTime: "10:30" });
  const fallbackBooked = await createAppointment(fallback.doctor.id, "CONFIRMED", { startTime: "10:50", endTime: "11:00" });
  await createQueue(fallbackSession, fallbackQueued, 1, "WAITING");
  assert.equal(await expirePastAppointments({ doctorId: fallback.doctor.id, now: clock("10:59") }), 0);
  assert.equal(await autoCloseEndedQueueSessions({ queueSessionId: fallbackSession.id, now: clock("11:00") }), 1,
    "Without configured hours, final booked clinic hours must resolve visits and close the queue.");
  assert.equal((await appointmentState(fallbackQueued)).status, "NO_SHOW");
  assert.equal((await appointmentState(fallbackBooked)).status, "NO_SHOW");

  const yesterday = "2098-04-13";
  const overdueSession = await createSession(fallback, yesterday, { lastIssuedNumber: 2, currentlyServingNumber: 2 });
  const overdue = await createAppointment(fallback.doctor.id, "IN_QUEUE", { appointmentDate: asDate(yesterday) });
  // A legacy appointment status must not override the queue's active service.
  const overdueServing = await createAppointment(fallback.doctor.id, "IN_QUEUE", { appointmentDate: asDate(yesterday) });
  await createQueue(overdueSession, overdue, 1, "WAITING");
  await createQueue(overdueSession, overdueServing, 2, "SERVING");
  assert.equal(await expirePastAppointments({ doctorId: fallback.doctor.id, now: clock("00:01") }), 1);
  assert.equal((await appointmentState(overdue)).status, "NO_SHOW", "A restart after the clinic date must apply No show rather than Expired.");
  assert.equal((await appointmentState(overdueServing)).status, "IN_QUEUE");
  assert.equal((await appointmentState(overdueServing)).queue.status, "SERVING");
  assert.equal(await autoCloseEndedQueueSessions({ queueSessionId: overdueSession.id, now: clock("00:01") }), 0);

  // Commit a competing resolution after the handler's initial read, before its
  // transaction starts. A stale Call/Serve must not resurrect a No show visit.
  for (const [index, requestedStatus] of ["CALLED", "SERVING"].entries()) {
    const raceDate = `2098-04-${16 + index}`;
    const raceSession = await createSession(override, raceDate, {
      lastIssuedNumber: 1, currentlyServingNumber: requestedStatus === "SERVING" ? 1 : null,
    });
    const raceAppointment = await createAppointment(override.doctor.id, "IN_QUEUE", { appointmentDate: asDate(raceDate) });
    const raceQueue = await createQueue(raceSession, raceAppointment, 1, requestedStatus === "SERVING" ? "CALLED" : "WAITING");
    const originalFindFirst = prisma.queue.findFirst.bind(prisma.queue);
    let resolutionCommitted = false;
    prisma.queue.findFirst = async (args) => {
      const snapshot = await originalFindFirst(args);
      if (!resolutionCommitted && args.where.id === raceQueue.id) {
        resolutionCommitted = true;
        await prisma.$transaction([
          prisma.appointment.update({ where: { id: raceAppointment.id }, data: { status: "NO_SHOW" } }),
          prisma.queue.update({ where: { id: raceQueue.id }, data: { status: "SKIPPED", skippedAt: clock("17:00", raceDate) } }),
          prisma.queueSession.update({ where: { id: raceSession.id }, data: { currentlyServingNumber: null } }),
        ]);
      }
      return snapshot;
    };
    try {
      await assert.rejects(updateSecretaryQueueEntryStatus(secretaryUserId, raceQueue.id, requestedStatus),
        (error) => error.statusCode === 409, `A stale ${requestedStatus} must reject a concurrently resolved visit.`);
    } finally {
      prisma.queue.findFirst = originalFindFirst;
    }
    assert.equal(resolutionCommitted, true);
    const state = await appointmentState(raceAppointment);
    assert.equal(state.status, "NO_SHOW");
    assert.equal(state.queue.status, "SKIPPED");
    assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: raceSession.id } })).currentlyServingNumber, null);
  }

  const pastDate = asDate(getBusinessDateText());
  pastDate.setUTCDate(pastDate.getUTCDate() - 1);
  const pastDateText = pastDate.toISOString().slice(0, 10);
  const pastSession = await createSession(override, pastDateText, { lastIssuedNumber: 1 });
  const pastSkipped = await createAppointment(override.doctor.id, "NO_SHOW", { appointmentDate: pastDate });
  const pastQueue = await createQueue(pastSession, pastSkipped, 1, "SKIPPED");
  await assert.rejects(updateSecretaryQueueEntryStatus(secretaryUserId, pastQueue.id, "CALLED"),
    (error) => error.statusCode === 409, "Ended clinic visits must not be recalled into the active queue.");
  assert.equal((await appointmentState(pastSkipped)).status, "NO_SHOW");
  assert.equal((await appointmentState(pastSkipped)).queue.status, "SKIPPED");

  console.log("Clinic-end No show checks passed: final hours, overrides, fallback hours, overdue visits, idempotent concurrency, ongoing consultations, manual skip, recall guard, and queue closure.");
} finally {
  if (userIds.length) await prisma.auditTrail.deleteMany({ where: { OR: [
    { actorUserId: { in: userIds } }, { entityId: { in: [...sessionIds, ...appointmentIds] } },
  ] } });
  if (patient) await prisma.notification.deleteMany({ where: { userId: patient.userId } });
  if (sessionIds.length) {
    await prisma.queue.deleteMany({ where: { queueSessionId: { in: sessionIds } } });
    await prisma.queueSession.deleteMany({ where: { id: { in: sessionIds } } });
  }
  if (appointmentIds.length) await prisma.appointment.deleteMany({ where: { id: { in: appointmentIds } } });
  if (doctorIds.length) {
    await prisma.doctorSchedule.deleteMany({ where: { doctorId: { in: doctorIds } } });
    await prisma.scheduleException.deleteMany({ where: { doctorId: { in: doctorIds } } });
  }
  if (secretaryUserId) await prisma.user.delete({ where: { id: secretaryUserId } });
  if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
}
