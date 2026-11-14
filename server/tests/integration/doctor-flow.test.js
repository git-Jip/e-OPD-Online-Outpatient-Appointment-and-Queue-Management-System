import assert from "node:assert/strict";
import { mock } from "node:test";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const stamp = Date.now().toString().slice(-8);
// This worklist fixture expects its 07:00 booking to remain active. Keep the
// clinic clock before closing time so running the regression later in the day
// cannot turn that booking into a no-show before the worklist is asserted.
mock.timers.enable({ apis: ["Date"], now: new Date(`${getBusinessDateText()}T07:15:00+08:00`) });
const doctorEmail = `doctor-module-${stamp}@eopd.test`;
const patientEmail = `doctor-patient-${stamp}@eopd.test`;
const password = "DoctorFlow123!";
const pastDate = new Date(`${getBusinessDateText()}T00:00:00.000Z`);
pastDate.setUTCDate(pastDate.getUTCDate() - 1);
const firstDate = new Date(`${getBusinessDateText()}T00:00:00.000Z`);
firstDate.setUTCDate(firstDate.getUTCDate() + 2);
const secondDate = new Date(firstDate);
secondDate.setUTCDate(secondDate.getUTCDate() + 7);
const pastDateText = pastDate.toISOString().slice(0, 10);
const firstDateText = firstDate.toISOString().slice(0, 10);
const secondDateText = secondDate.toISOString().slice(0, 10);
const dayNames = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

let server;
let baseUrl;
let doctorUserId;
let patientUserId;
let doctorId;
let queueSessionId;

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const body = await response.json();

  if (!response.ok) {
    throw new Error(`${response.status}: ${body.message}`);
  }

  return body;
}

try {
  await ensureSystemRoles();
  const [doctorRole, patientRole] = await Promise.all([
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } }),
  ]);
  const passwordHash = await hash(password, 4);

  const doctorUser = await prisma.user.create({
    data: {
      email: doctorEmail,
      passwordHash,
      roleId: doctorRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctor: {
        create: {
          firstName: "Module",
          middleName: "Test",
          lastName: "Doctor",
          suffix: "Jr.",
          contactNumber: `091${stamp}`,
          licenseNumber: `DOC-${stamp}`,
          specialization: "General Medicine",
          roomNumber: "OPD-2",
        },
      },
    },
    include: { doctor: true },
  });
  doctorUserId = doctorUser.id;
  doctorId = doctorUser.doctor.id;

  const patientUser = await prisma.user.create({
    data: {
      email: patientEmail,
      passwordHash,
      roleId: patientRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      patient: {
        create: {
          firstName: "Module",
          lastName: "Patient",
          contactNumber: `092${stamp}`,
          addressLine: "Balayan, Batangas",
          dateOfBirth: new Date("1994-06-15T00:00:00.000Z"),
        },
      },
    },
    include: { patient: true },
  });
  patientUserId = patientUser.id;

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  const login = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: doctorEmail, password }),
  });
  const authHeaders = { Authorization: `Bearer ${login.accessToken}` };
  assert.equal(login.user.displayName, "Module Test Doctor Jr., MD");

  const profile = await request("/doctor/profile", { headers: authHeaders });
  assert.equal(profile.profile.role, "DOCTOR");
  assert.equal(profile.profile.email, doctorEmail);
  assert.equal(profile.profile.firstName, "Module");
  assert.equal(profile.profile.middleName, "Test");
  assert.equal(profile.profile.suffix, "Jr.", "MD must not be saved in the personal suffix field");
  assert.equal(Object.hasOwn(profile.profile, "department"), false);

  const updatedProfile = await request("/doctor/profile", {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify({
      firstName: profile.profile.firstName,
      middleName: profile.profile.middleName,
      lastName: profile.profile.lastName,
      suffix: profile.profile.suffix,
      email: profile.profile.email,
      contactNumber: profile.profile.contactNumber,
      specialization: profile.profile.specialization,
      roomNumber: "OPD-4",
      secretaryName: "Front Desk Secretary",
      secretaryContactNumber: "",
      bio: "Available for outpatient consultation.",
      isAcceptingAppointments: profile.profile.isAcceptingAppointments,
    }),
  });
  assert.equal(updatedProfile.profile.roomNumber, "OPD-4");
  assert.equal(Object.hasOwn(updatedProfile.profile, "department"), false);
  assert.equal(updatedProfile.profile.secretaryName, "Front Desk Secretary");

  /* Booking capability is configured per weekly window now, so there is no
   * doctor-wide booking mode to set. The schedule assertions below cover it. */

  const created = await request("/doctor/schedules", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      dayOfWeek: dayNames[firstDate.getUTCDay()],
      startTime: "08:00",
      endTime: "10:00",
      slotDurationMinutes: 30,
      maxPatients: 1,
      effectiveFrom: firstDateText,
      effectiveUntil: "",
      isActive: true,
    }),
  });
  assert.equal(created.schedule.startTime, "08:00");

  const updated = await request(
    `/doctor/schedules/${created.schedule.id}`,
    {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({
        ...created.schedule,
        startTime: "09:00",
        endTime: "11:00",
      }),
    },
  );
  assert.equal(updated.schedule.endTime, "11:00");

  const olderRequest = await prisma.appointment.create({
    data: {
      patientId: patientUser.patient.id,
      doctorId,
      appointmentDate: firstDate,
      startTime: "10:00",
      endTime: "10:30",
      reasonForVisit: "Older pending request",
      source: "ONLINE",
      status: "PENDING",
      bookedById: patientUserId,
      createdAt: new Date(Date.now() - 60_000),
    },
  });
  const newerRequest = await prisma.appointment.create({
    data: {
      patientId: patientUser.patient.id,
      doctorId,
      appointmentDate: firstDate,
      startTime: "10:30",
      endTime: "11:00",
      reasonForVisit: "Newer pending request",
      source: "ONLINE",
      status: "PENDING",
      bookedById: patientUserId,
      createdAt: new Date(),
    },
  });
  const todayAppointment = await prisma.appointment.create({
    data: {
      patientId: patientUser.patient.id,
      doctorId,
      appointmentDate: new Date(`${getBusinessDateText()}T00:00:00.000Z`),
      startTime: "07:00",
      endTime: "07:30",
      reasonForVisit: "Today's automatic appointment list",
      source: "ONLINE",
      status: "CONFIRMED",
      bookedById: patientUserId,
      reviewedById: doctorUserId,
      reviewedAt: new Date(),
      confirmedAt: new Date(),
    },
  });
  const completedTodayAppointment = await prisma.appointment.create({
    data: {
      patientId: patientUser.patient.id,
      doctorId,
      appointmentDate: new Date(`${getBusinessDateText()}T00:00:00.000Z`),
      startTime: "07:30",
      endTime: "08:00",
      reasonForVisit: "Completed consultation moved to records",
      source: "ONLINE",
      status: "COMPLETED",
      bookedById: patientUserId,
      reviewedById: doctorUserId,
      reviewedAt: new Date(),
      confirmedAt: new Date(),
      diagnosis: "Resolved visit",
    },
  });
  // Separate creation times under the frozen clock so history ordering is deterministic.
  mock.timers.tick(1);
  const cancelledTodayAppointment = await prisma.appointment.create({
    data: {
      patientId: patientUser.patient.id,
      doctorId,
      appointmentDate: new Date(`${getBusinessDateText()}T00:00:00.000Z`),
      startTime: "08:00",
      endTime: "08:30",
      reasonForVisit: "Cancelled appointment hidden by default",
      source: "ONLINE",
      status: "CANCELLED",
      bookedById: patientUserId,
      reviewedById: doctorUserId,
      reviewedAt: new Date(),
      confirmedAt: new Date(),
      cancellationReason: "Patient rescheduled.",
    },
  });

  const requests = await request("/doctor/appointments?status=PENDING", {
    headers: authHeaders,
  });
  assert.equal(requests.summary.total, 2);
  assert.deepEqual(new Set(requests.appointments.map((item) => item.id)), new Set([newerRequest.id, olderRequest.id]));

  const todayView = await request(
    "/doctor/appointments?view=TODAY&scope=ACTIVE",
    { headers: authHeaders },
  );
  assert.equal(todayView.summary.total, 1);
  assert.equal(todayView.appointments[0].id, todayAppointment.id);

  const completedStatusView = await request(
    "/doctor/appointments?view=TODAY&status=COMPLETED",
    { headers: authHeaders },
  );
  assert.equal(completedStatusView.summary.total, 1);
  assert.equal(
    completedStatusView.appointments[0].id,
    completedTodayAppointment.id,
  );
  const closedScopeView = await request(
    "/doctor/appointments?scope=CLOSED",
    { headers: authHeaders },
  );
  assert.equal(closedScopeView.summary.total, 2);
  assert.deepEqual(
    closedScopeView.appointments.map((item) => item.id),
    [cancelledTodayAppointment.id, completedTodayAppointment.id],
  );
  await prisma.appointment.deleteMany({
    where: {
      id: {
        in: [
          olderRequest.id,
          newerRequest.id,
          todayAppointment.id,
          completedTodayAppointment.id,
          cancelledTodayAppointment.id,
        ],
      },
    },
  });

  const pastAppointment = await prisma.appointment.create({
    data: {
      patientId: patientUser.patient.id,
      doctorId,
      appointmentDate: pastDate,
      startTime: "08:00",
      endTime: "08:30",
      reasonForVisit: "Previous consultation",
      source: "WALK_IN",
      status: "COMPLETED",
      bookedById: doctorUserId,
    },
  });

  const appointment = await prisma.appointment.create({
    data: {
      patientId: patientUser.patient.id,
      doctorId,
      scheduleId: created.schedule.id,
      appointmentDate: firstDate,
      startTime: "09:00",
      endTime: "09:30",
      reasonForVisit: "Follow-up consultation",
      source: "ONLINE",
      status: "IN_QUEUE",
      bookedById: patientUserId,
    },
  });
  const queueSession = await prisma.queueSession.create({
    data: {
      doctorId,
      queueDate: firstDate,
      lastIssuedNumber: 1,
      currentlyServingNumber: 1,
      openedById: doctorUserId,
    },
  });
  queueSessionId = queueSession.id;
  const queue = await prisma.queue.create({
    data: {
      queueSessionId,
      appointmentId: appointment.id,
      patientId: patientUser.patient.id,
      queueNumber: 1,
      status: "CALLED",
      createdById: doctorUserId,
    },
  });

  const monitored = await request(
    `/doctor/appointments?date=${firstDateText}`,
    { headers: authHeaders },
  );
  assert.equal(monitored.summary.total, 1);
  assert.equal(monitored.appointments[0].patient.name, "Module Patient");
  assert.equal(monitored.appointments[0].queue.queueNumber, 1);

  const history = await request("/doctor/appointments?view=HISTORY", {
    headers: authHeaders,
  });
  assert.equal(history.summary.total, 1);
  assert.equal(history.appointments[0].id, pastAppointment.id);
  assert.equal(history.appointments[0].appointmentDate, pastDateText);

  const selectedHistoryDate = await request(
    `/doctor/appointments?view=HISTORY&date=${pastDateText}`,
    { headers: authHeaders },
  );
  assert.equal(selectedHistoryDate.summary.total, 1);
  assert.equal(selectedHistoryDate.appointments[0].id, pastAppointment.id);

  const emptyHistoryDate = new Date(pastDate);
  emptyHistoryDate.setUTCDate(emptyHistoryDate.getUTCDate() - 1);
  const emptyHistory = await request(
    `/doctor/appointments?view=HISTORY&date=${emptyHistoryDate.toISOString().slice(0, 10)}`,
    { headers: authHeaders },
  );
  assert.equal(emptyHistory.summary.total, 0);

  const cancelled = await request(
    `/doctor/appointments/${appointment.id}/cancel`,
    {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ reason: " Doctor unavailable. " }),
    },
  );
  assert.equal(cancelled.appointment.status, "CANCELLED");
  assert.equal(
    cancelled.appointment.cancellationReason,
    "Doctor unavailable.",
  );
  assert.equal(cancelled.appointment.queue.status, "CANCELLED");

  const savedQueue = await prisma.queue.findUniqueOrThrow({
    where: { id: queue.id },
  });
  assert.equal(savedQueue.status, "CANCELLED");
  const updatedQueueSession = await prisma.queueSession.findUniqueOrThrow({
    where: { id: queueSessionId },
  });
  assert.equal(updatedQueueSession.currentlyServingNumber, null);
  const cancellationNotice = await prisma.notification.findFirst({
    where: {
      userId: patientUserId,
      appointmentId: appointment.id,
      type: "DOCTOR_CANCELLATION",
    },
  });
  assert.ok(cancellationNotice);

  const secondAppointment = await prisma.appointment.create({
    data: {
      patientId: patientUser.patient.id,
      doctorId,
      scheduleId: created.schedule.id,
      appointmentDate: secondDate,
      startTime: "10:00",
      endTime: "10:30",
      source: "ONLINE",
      status: "CONFIRMED",
      bookedById: patientUserId,
    },
  });
  const sameDateAppointment = await prisma.appointment.create({
    data: {
      patientId: patientUser.patient.id,
      doctorId,
      appointmentDate: secondDate,
      startTime: "10:30",
      endTime: "11:00",
      source: "WALK_IN",
      status: "CONFIRMED",
      bookedById: doctorUserId,
    },
  });

  const dateCancellation = await request("/doctor/appointment-cancellations", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      appointmentDate: secondDateText,
      scheduleId: created.schedule.id,
      reason: "Clinic schedule was cancelled.",
    }),
  });
  assert.equal(dateCancellation.cancelledAppointments, 2);

  const savedSecondAppointment = await prisma.appointment.findUniqueOrThrow({
    where: { id: secondAppointment.id },
  });
  assert.equal(savedSecondAppointment.status, "CANCELLED");
  assert.equal(
    savedSecondAppointment.cancellationReason,
    "Clinic schedule was cancelled.",
  );
  const dateCancellationNotice = await prisma.notification.findFirst({
    where: {
      userId: patientUserId,
      appointmentId: secondAppointment.id,
      type: "DOCTOR_CANCELLATION",
    },
  });
  assert.ok(dateCancellationNotice);
  assert.match(
    dateCancellationNotice.message,
    /Your appointment on .* was cancelled/,
  );
  const savedSameDateAppointment = await prisma.appointment.findUniqueOrThrow({
    where: { id: sameDateAppointment.id },
  });
  assert.equal(savedSameDateAppointment.status, "CANCELLED");

  const exceptionCount = await prisma.scheduleException.count({
    where: { doctorId, exceptionDate: secondDate },
  });
  assert.equal(exceptionCount, 1, "Cancelling the clinic date must also block new bookings");

  const deleted = await request(
    `/doctor/schedules/${created.schedule.id}`,
    {
      method: "DELETE",
      headers: authHeaders,
    },
  );
  assert.equal(deleted.message, "Schedule deleted successfully.");
  const deletedSchedule = await prisma.doctorSchedule.findUnique({
    where: { id: created.schedule.id },
  });
  assert.equal(deletedSchedule, null);

  console.log(
    "Doctor schedules, appointment monitoring, cancellation, queue updates, and patient alerts are correct.",
  );
} finally {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  if (patientUserId) {
    await prisma.notification.deleteMany({ where: { userId: patientUserId } });
  }
  if (queueSessionId) {
    await prisma.queue.deleteMany({ where: { queueSessionId } });
    await prisma.queueSession.deleteMany({ where: { id: queueSessionId } });
  }
  if (doctorId) {
    await prisma.appointment.deleteMany({ where: { doctorId } });
    await prisma.scheduleException.deleteMany({ where: { doctorId } });
    await prisma.doctorSchedule.deleteMany({ where: { doctorId } });
  }
  if (patientUserId) {
    await prisma.user.deleteMany({ where: { id: patientUserId } });
  }
  if (doctorUserId) {
    await prisma.user.deleteMany({ where: { id: doctorUserId } });
  }

  await prisma.$disconnect();
}
