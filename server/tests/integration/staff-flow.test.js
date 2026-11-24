import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import {
  getBusinessDateText,
  getBusinessTimeText,
} from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { toDatabaseDate } from "../../src/services/doctorService.js";
import { autoCloseEndedQueueSessions } from "../../src/services/queueSessionClosureService.js";

const stamp = Date.now().toString().slice(-7); // Four-digit mobile prefix + seven digits.
const staffEmail = `staff-flow-${stamp}@eopd.test`;
const doctorEmail = `staff-doctor-${stamp}@eopd.test`;
const secretaryEmail = `staff-secretary-${stamp}@eopd.test`;
const password = "StaffFlow123!";
const dateText = getBusinessDateText();
const today = toDatabaseDate(dateText);
const currentMinutes = getBusinessTimeText()
  .split(":")
  .map(Number)
  .reduce((hours, minutes) => hours * 60 + minutes);
const checkInStartMinutes = Math.min(currentMinutes + 5, 23 * 60 + 59);
const checkInStartTime = `${String(Math.floor(checkInStartMinutes / 60)).padStart(2, "0")}:${String(checkInStartMinutes % 60).padStart(2, "0")}`;
const checkInEndMinutes = Math.min(checkInStartMinutes + 30, 23 * 60 + 59);
const checkInEndTime = `${String(Math.floor(checkInEndMinutes / 60)).padStart(2, "0")}:${String(checkInEndMinutes % 60).padStart(2, "0")}`;

let server;
let baseUrl;
let staffUserId;
let doctorUserId;
let secretaryUserId;
let walkInUserId;
let nonPatientProfileUserId;
let queueSessionId;
let consultationPriceRuleId;
let doctorConsultationPriceRuleId;
let consultationPriceRuleSnapshot;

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
  const staffRole = await prisma.role.findUniqueOrThrow({
    where: { code: "OPD_STAFF" },
  });
  const doctorRole = await prisma.role.findUniqueOrThrow({
    where: { code: "DOCTOR" },
  });
  const secretaryRole = await prisma.role.findUniqueOrThrow({
    where: { code: "DOCTOR_SECRETARY" },
  });
  const passwordHash = await hash(password, 4);

  const staffUser = await prisma.user.create({
    data: {
      email: staffEmail,
      passwordHash,
      roleId: staffRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      opdStaff: {
        create: {
          employeeNumber: `STAFF-${stamp}`,
          firstName: "Flow",
          lastName: "Staff",
          contactNumber: `0914${stamp}`,
          position: "OPD Clerk",
        },
      },
    },
  });
  staffUserId = staffUser.id;

  const existingConsultationPriceRule =
    await prisma.servicePriceRule.findUnique({
      where: { code: "OPD_CONSULTATION" },
    });

  if (existingConsultationPriceRule) {
    consultationPriceRuleId = existingConsultationPriceRule.id;
    consultationPriceRuleSnapshot = {
      amount: existingConsultationPriceRule.amount,
      description: existingConsultationPriceRule.description,
      isActive: existingConsultationPriceRule.isActive,
      name: existingConsultationPriceRule.name,
      updatedById: existingConsultationPriceRule.updatedById,
    };
    await prisma.servicePriceRule.update({
      where: { id: consultationPriceRuleId },
      data: {
        amount: 650,
        isActive: true,
        updatedById: staffUserId,
      },
    });
  } else {
    const consultationPriceRule = await prisma.servicePriceRule.create({
      data: {
        code: "OPD_CONSULTATION",
        name: "OPD consultation",
        description: "Standard outpatient appointment consultation fee.",
        amount: 650,
        createdById: staffUserId,
        updatedById: staffUserId,
      },
    });
    consultationPriceRuleId = consultationPriceRule.id;
  }

  const doctorUser = await prisma.user.create({
    data: {
      email: doctorEmail,
      passwordHash,
      roleId: doctorRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctor: {
        create: {
          firstName: "Queue",
          lastName: "Doctor",
          contactNumber: `0913${stamp}`,
          licenseNumber: `QUEUE-${stamp}`,
          specialization: "General Medicine",
          roomNumber: "OPD-3",
        },
      },
    },
    include: { doctor: true },
  });
  doctorUserId = doctorUser.id;
  // Keep the fixture clinic open when this test runs after the morning visit.
  await prisma.doctorSchedule.create({ data: {
    doctorId: doctorUser.doctor.id, createdById: doctorUserId,
    dayOfWeek: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][today.getUTCDay()],
    startTime: "00:00", endTime: "23:59", effectiveFrom: today,
  } });
  const doctorConsultationPriceRule = await prisma.doctorServicePriceRule.create({
    data: {
      doctorId: doctorUser.doctor.id,
      code: "OPD_SCHEDULE_CONSULTATION",
      name: "By schedule consultation",
      amount: 650,
      createdById: staffUserId,
      updatedById: staffUserId,
    },
  });
  doctorConsultationPriceRuleId = doctorConsultationPriceRule.id;

  const secretaryUser = await prisma.user.create({
    data: {
      email: secretaryEmail,
      passwordHash,
      roleId: secretaryRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctorSecretary: {
        create: {
          assignedDoctorId: doctorUser.doctor.id,
          employeeNumber: `SEC-${stamp}`,
          firstName: "Queue",
          lastName: "Secretary",
          contactNumber: `0912${stamp}`,
          position: "Doctor Secretary",
        },
      },
    },
  });
  secretaryUserId = secretaryUser.id;

  const nonPatientProfileUser = await prisma.user.create({
    data: {
      email: `non-patient-profile-${stamp}@eopd.test`,
      passwordHash,
      roleId: staffRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      patient: {
        create: {
          firstName: "Directory",
          lastName: "Leak",
          contactNumber: `0998${stamp}`,
          addressLine: "Hidden staff profile",
          dateOfBirth: toDatabaseDate("1990-01-01"),
        },
      },
    },
  });
  nonPatientProfileUserId = nonPatientProfileUser.id;

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  const login = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: staffEmail, password }),
  });
  const authHeaders = { Authorization: `Bearer ${login.accessToken}` };
  const secretaryLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: secretaryEmail, password }),
  });
  const secretaryHeaders = {
    Authorization: `Bearer ${secretaryLogin.accessToken}`,
  };
  const doctorLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: doctorEmail, password }),
  });
  const doctorHeaders = {
    Authorization: `Bearer ${doctorLogin.accessToken}`,
  };

  const profile = await request("/staff/profile", { headers: authHeaders });
  assert.equal(profile.profile.role, "OPD_STAFF");
  assert.equal(profile.profile.email, staffEmail);

  const updatedProfile = await request("/staff/profile", {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify({
      firstName: profile.profile.firstName,
      middleName: profile.profile.middleName,
      lastName: profile.profile.lastName,
      suffix: profile.profile.suffix,
      email: profile.profile.email,
      contactNumber: profile.profile.contactNumber,
      position: "OPD Coordinator",
    }),
  });
  assert.equal(updatedProfile.profile.position, "OPD Coordinator");

  const doctors = await request("/staff/doctors", { headers: authHeaders });
  assert.equal(
    doctors.doctors.some((doctor) => doctor.id === doctorUser.doctor.id),
    true,
  );

  const walkIn = await request("/staff/walk-ins", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      existingPatientId: "",
      newPatient: {
        firstName: "Walkin",
        middleName: "",
        lastName: "Patient",
        suffix: "",
        contactNumber: `0912${stamp}`,
        addressLine: "Balayan, Batangas",
        city: "Balayan",
        province: "Batangas",
        postalCode: "4213",
        dateOfBirth: "1950-01-15",
      },
      doctorId: doctorUser.doctor.id,
      appointmentDate: dateText,
      startTime: "08:00",
      endTime: "08:30",
      reasonForVisit: "Walk-in consultation",
      priorityCategory: "SENIOR_CITIZEN",
    }),
  });
  assert.equal(walkIn.queueNumber, 1);

  const walkInAppointment = await prisma.appointment.findUniqueOrThrow({
    where: { id: walkIn.appointmentId },
    include: { patient: true, queue: true, priorityRequest: true },
  });
  walkInUserId = walkInAppointment.patient.userId;
  queueSessionId = walkInAppointment.queue.queueSessionId;
  assert.equal(walkInAppointment.status, "IN_QUEUE");
  assert.equal(walkInAppointment.priorityRequest.status, "APPROVED");
  assert.equal(walkInAppointment.priorityRequest.verifiedById, staffUserId);
  assert.ok(walkInAppointment.priorityRequest.verifiedAt);

  const patientSearch = await request(
    "/staff/patients?search=Walkin",
    { headers: authHeaders },
  );
  assert.equal(patientSearch.patients[0].id, walkInAppointment.patientId);
  /* A counter-created record's address is a synthetic walkin.<uuid>@local.eopd
     placeholder that reaches no mailbox. Showing it to staff reads as an
     address the patient actually gave. */
  assert.equal(patientSearch.patients[0].email, null);
  assert.equal(patientSearch.patients[0].hasOnlineAccount, false);

  const patientDirectory = await request("/staff/patients", {
    headers: authHeaders,
  });
  assert.equal(
    patientDirectory.patients.some(
      (patient) => patient.id === walkInAppointment.patientId,
    ),
    true,
  );
  assert.equal(
    patientDirectory.patients.some(
      (patient) => patient.name === "Directory Leak",
    ),
    false,
  );

  const nonPatientSearch = await request(
    "/staff/patients?search=Directory",
    { headers: authHeaders },
  );
  assert.equal(nonPatientSearch.patients.length, 0);

  const pendingPriority = await request(
    "/doctor/priority-requests?status=PENDING",
    { headers: secretaryHeaders },
  );
  assert.equal(pendingPriority.requests.some(
    (item) => item.patient.id === walkInAppointment.patientId,
  ), false, "staff-verified walk-in priority does not need secretary review");
  const priorityId = walkInAppointment.priorityRequest.id;
  await assert.rejects(request(
    `/doctor/priority-requests/${priorityId}/verify`,
    {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({
        status: "APPROVED",
        verificationNote: "Senior citizen ID verified",
      }),
    },
  ), /409:.*already been reviewed/);
  const priorityDecisionNotice = await prisma.notification.findFirst({
    where: { userId: walkInUserId, title: "Priority approved" },
  });
  assert.match(priorityDecisionNotice.message, /Your priority was verified for this visit/);

  const queueBoard = await request(`/doctor/appointments?date=${dateText}`, {
    headers: secretaryHeaders,
  });
  const walkInQueueRecord = queueBoard.appointments.find(
    (item) => item.id === walkIn.appointmentId,
  );
  assert.equal(walkInQueueRecord.queue.priority.status, "APPROVED");
  const queueId = walkInQueueRecord.queue.id;

  await assert.rejects(
    request(`/staff/queues?date=${dateText}`, {
      headers: authHeaders,
    }),
    /404: Route not found/,
  );
  await assert.rejects(
    request("/staff/priority-requests", { headers: authHeaders }),
    /404: Route not found/,
  );

  const calledBySecretary = await request(`/doctor/queues/${queueId}/status`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ status: "CALLED" }),
  });
  assert.equal(calledBySecretary.queue.status, "CALLED");

  await assert.rejects(
    request(`/doctor/appointments/${walkIn.appointmentId}/diagnosis`, {
      method: "PATCH",
      headers: doctorHeaders,
      body: JSON.stringify({ diagnosis: "Diagnosis entered before the turn" }),
    }),
    /409: Diagnosis can only be recorded for the patient currently being served\./,
  );

  const serving = await request(`/doctor/queues/${queueId}/status`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ status: "SERVING" }),
  });
  assert.equal(serving.queue.status, "SERVING");

  await assert.rejects(
    request(`/doctor/queues/${queueId}/status`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "COMPLETED" }),
    }),
    /409: The doctor finishes this consultation when saving the diagnosis\./,
  );

  const diagnosis = await request(
    `/doctor/appointments/${walkIn.appointmentId}/diagnosis`,
    {
      method: "PATCH",
      headers: doctorHeaders,
      body: JSON.stringify({ diagnosis: "Acute viral upper respiratory infection" }),
    },
  );
  assert.equal(diagnosis.appointment.diagnosis, "Acute viral upper respiratory infection");

  await assert.rejects(request(`/doctor/queues/${queueId}/status`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ status: "COMPLETED" }),
  }), /409: The doctor finishes this consultation when saving the diagnosis\./);
  const completed = await request(`/doctor/appointments/${walkIn.appointmentId}/diagnosis`, {
    method: "PATCH",
    headers: doctorHeaders,
    body: JSON.stringify({ diagnosis: "Acute viral upper respiratory infection", finishConsultation: true }),
  });
  assert.equal(completed.appointment.status, "COMPLETED");
  assert.equal(completed.appointment.queue.status, "COMPLETED");

  // A claim left unverified until the visit moved on can no longer be reviewed.
  const approvedClaim = await prisma.priorityRequest.findUniqueOrThrow({
    where: { id: priorityId },
  });
  await prisma.priorityRequest.update({
    where: { id: priorityId },
    data: { status: "PENDING", verifiedById: null, verifiedAt: null },
  });
  const endedVisitClaims = await request(
    `/doctor/priority-requests?date=${dateText}&status=PENDING`,
    { headers: secretaryHeaders },
  );
  assert.equal(
    endedVisitClaims.requests.find((item) => item.id === priorityId).canReview,
    false,
  );
  await assert.rejects(
    request(`/doctor/priority-requests/${priorityId}/verify`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "APPROVED" }),
    }),
    /409: This priority request can only be reviewed before consultation/,
  );
  await prisma.priorityRequest.update({
    where: { id: priorityId },
    data: {
      status: approvedClaim.status,
      verifiedById: approvedClaim.verifiedById,
      verifiedAt: approvedClaim.verifiedAt,
    },
  });

  await assert.rejects(
    request(`/doctor/appointments/${walkIn.appointmentId}/diagnosis`, {
      method: "PATCH",
      headers: doctorHeaders,
      body: JSON.stringify({ diagnosis: "Diagnosis edited after completion" }),
    }),
    /409: Diagnosis can only be recorded for the patient currently being served\./,
  );

  const completedAppointment = await prisma.appointment.findUniqueOrThrow({
    where: { id: walkIn.appointmentId },
    include: { paymentRecord: true },
  });
  assert.equal(completedAppointment.status, "COMPLETED");
  assert.equal(completedAppointment.bookingPath, "SCHEDULE");
  assert.ok(completedAppointment.paymentRecord, "completion creates the draft using the matching doctor schedule rate");
  assert.equal(completedAppointment.paymentRecord.status, "UNPAID");
  assert.equal(Number(completedAppointment.paymentRecord.amountDue), 650);
  assert.equal(
    completedAppointment.paymentRecord.doctorServicePriceRuleId,
    doctorConsultationPriceRuleId,
  );
  assert.equal(completedAppointment.paymentRecord.recordedById, null);

  const staffCompletedHistory = await request(
    "/staff/appointments?status=COMPLETED",
    { headers: authHeaders },
  );
  const completedStaffRecord = staffCompletedHistory.appointments.find(
    (appointment) => appointment.id === walkIn.appointmentId,
  );
  assert.ok(completedStaffRecord);
  assert.equal(
    completedStaffRecord.diagnosis,
    "Acute viral upper respiratory infection",
  );

  const completedPatientRecord = await request(
    "/staff/patients?search=Walkin",
    { headers: authHeaders },
  );
  const completedVisit = completedPatientRecord.patients
    .find((patient) => patient.id === walkInAppointment.patientId)
    ?.visitHistory.find(
      (visit) => visit.id === walkIn.appointmentId,
    );
  assert.ok(completedVisit);
  assert.equal(
    completedVisit.diagnosis,
    "Acute viral upper respiratory infection",
  );
  assert.equal(completedVisit.doctor.id, doctorUser.doctor.id);

  const secretaryDraftPayments = await request(
    "/doctor/payments?status=UNPAID&type=CONSULTATION",
    { headers: secretaryHeaders },
  );
  assert.equal(
    secretaryDraftPayments.payments.some(
      (payment) =>
        payment.id === completedAppointment.paymentRecord.id &&
        payment.isPosted === false,
    ),
    true,
  );
  await assert.rejects(
    request("/doctor/priority-requests", {
      method: "POST",
      headers: secretaryHeaders,
      body: JSON.stringify({
        queueEntryId: queueId,
        category: "SENIOR_CITIZEN",
      }),
    }),
    /409: This queue entry already has a priority request/,
  );

  const onlineAppointment = await prisma.appointment.create({
    data: {
      patientId: walkInAppointment.patientId,
      doctorId: doctorUser.doctor.id,
      appointmentDate: today,
      startTime: checkInStartTime,
      endTime: checkInEndTime,
      source: "ONLINE",
      bookingPath: "APPOINTMENT",
      status: "PENDING",
      bookedById: walkInUserId,
    },
  });

  const firstAppointmentPage = await request(
    `/staff/appointments?date=${dateText}&doctorId=${doctorUser.doctor.id}&limit=1`,
    { headers: authHeaders },
  );
  assert.equal(firstAppointmentPage.appointments.length, 1);
  assert.ok(firstAppointmentPage.nextCursor);
  const secondAppointmentPage = await request(
    `/staff/appointments?date=${dateText}&doctorId=${doctorUser.doctor.id}&limit=1&cursor=${firstAppointmentPage.nextCursor}`,
    { headers: authHeaders },
  );
  assert.equal(secondAppointmentPage.appointments.length, 1);
  assert.notEqual(secondAppointmentPage.appointments[0].id, firstAppointmentPage.appointments[0].id);
  const searchedAppointments = await request(
    "/staff/appointments?source=ONLINE&specialization=General%20Medicine&patient=Walkin&limit=10",
    { headers: authHeaders },
  );
  assert.ok(searchedAppointments.appointments.some((appointment) => appointment.id === onlineAppointment.id));
  assert.ok(searchedAppointments.appointments.every((appointment) => appointment.source === "ONLINE"));
  const dashboardAppointments = await request(
    `/staff/appointments?date=${dateText}&limit=1&summary=true`,
    { headers: authHeaders },
  );
  assert.equal(
    dashboardAppointments.summary.total,
    Object.values(dashboardAppointments.summary.counts).reduce((total, count) => total + count, 0),
  );
  assert.ok(dashboardAppointments.summary.total > dashboardAppointments.appointments.length);
  assert.ok(dashboardAppointments.summary.worklist.length <= 8);
  assert.ok(dashboardAppointments.summary.worklist.every((appointment) =>
    ["PENDING", "CONFIRMED", "CHECKED_IN"].includes(appointment.status)));

  await assert.rejects(
    request(`/staff/appointments/${onlineAppointment.id}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ status: "CONFIRMED" }),
    }),
    /403: OPD staff can only view appointments/,
  );
  await prisma.appointment.update({ where: { id: onlineAppointment.id }, data: { status: "CONFIRMED", confirmedAt: new Date() } });
  const confirmed = await prisma.appointment.findUniqueOrThrow({ where: { id: onlineAppointment.id }, include: { queue: true } });
  assert.equal(confirmed.status, "CONFIRMED");
  assert.equal(confirmed.queue, null);

  // Keep a real patient waiting while the pause behavior is checked. Without
  // active work, the 08:30 fallback clinic end can auto-close this session
  // before the assertion when the suite runs later in the day.
  const sessionKeeper = await prisma.appointment.create({
    data: {
      patientId: walkInAppointment.patientId,
      doctorId: doctorUser.doctor.id,
      appointmentDate: today,
      startTime: "23:00",
      endTime: "23:30",
      source: "ONLINE",
      bookingPath: "SCHEDULE",
      status: "IN_QUEUE",
      bookedById: walkInUserId,
      checkedInAt: new Date(),
    },
  });
  const sessionKeeperQueue = await prisma.queue.create({
    data: {
      queueSessionId,
      appointmentId: sessionKeeper.id,
      patientId: walkInAppointment.patientId,
      queueNumber: 999,
      createdById: staffUserId,
    },
  });
  await request(`/doctor/queue-sessions/${queueSessionId}/status`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ status: "PAUSED" }),
  });
  await assert.rejects(
    request(`/staff/appointments/${onlineAppointment.id}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ status: "CHECKED_IN" }),
    }),
    /403: OPD staff can only view appointments/,
  );
  const checkInRolledBack = await prisma.appointment.findUniqueOrThrow({
    where: { id: onlineAppointment.id },
    include: { queue: true },
  });
  assert.equal(checkInRolledBack.status, "CONFIRMED");
  assert.equal(checkInRolledBack.checkedInAt, null);
  assert.equal(checkInRolledBack.queue, null);
  await request(`/doctor/queue-sessions/${queueSessionId}/status`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ status: "OPEN" }),
  });
  await prisma.queue.delete({ where: { id: sessionKeeperQueue.id } });
  await prisma.appointment.delete({ where: { id: sessionKeeper.id } });

  await assert.rejects(
    request(`/staff/appointments/${onlineAppointment.id}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ status: "CHECKED_IN" }),
    }),
    /403: OPD staff can only view appointments/,
  );
  const checkedIn = await request(`/doctor/appointments/${onlineAppointment.id}/queue`, {
    method: "POST",
    headers: secretaryHeaders,
  });
  assert.equal(checkedIn.appointment.status, "IN_QUEUE");
  assert.equal(checkedIn.appointment.bookingPath, "APPOINTMENT");
  assert.equal(checkedIn.appointment.queue.queueNumber, 2);

  // Repeating the secretary action is idempotent and cannot issue a second number.
  const assigned = await request(
    `/doctor/appointments/${onlineAppointment.id}/queue`,
    {
      method: "POST",
      headers: secretaryHeaders,
    },
  );
  assert.equal(assigned.appointment.queue.queueNumber, 2);
  const assignedQueue = assigned.appointment.queue;
  const staffCheckInAudit = await prisma.auditTrail.findFirst({
    where: {
      actorUserId: staffUserId,
      action: "APPOINTMENT_CHECKED_IN",
      entityType: "APPOINTMENT",
      entityId: onlineAppointment.id,
    },
  });
  assert.equal(staffCheckInAudit, null);

  const occupiedTimes = new Set(
    (
      await prisma.appointment.findMany({
        where: {
          patientId: walkInAppointment.patientId,
          doctorId: doctorUser.doctor.id,
          appointmentDate: today,
        },
        select: { startTime: true },
      })
    ).map((appointment) => appointment.startTime),
  );
  const raceStartMinutes = Array.from({ length: 21 }, (_, offset) =>
    Math.max(0, Math.min(23 * 60 + 59, currentMinutes - 10 + offset)),
  ).find((minutes) => {
    const value = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    return !occupiedTimes.has(value);
  });
  assert.notEqual(raceStartMinutes, undefined);
  const raceStartTime = `${String(Math.floor(raceStartMinutes / 60)).padStart(2, "0")}:${String(raceStartMinutes % 60).padStart(2, "0")}`;
  const raceEndMinutes = Math.min(raceStartMinutes + 30, 23 * 60 + 59);
  const raceEndTime = `${String(Math.floor(raceEndMinutes / 60)).padStart(2, "0")}:${String(raceEndMinutes % 60).padStart(2, "0")}`;
  const concurrentCheckInAppointment = await prisma.appointment.create({
    data: {
      patientId: walkInAppointment.patientId,
      doctorId: doctorUser.doctor.id,
      appointmentDate: today,
      startTime: raceStartTime,
      endTime: raceEndTime,
      source: "ONLINE",
      bookingPath: "APPOINTMENT",
      status: "CONFIRMED",
      bookedById: walkInUserId,
    },
  });
  const concurrentTransitions = await Promise.allSettled([
    request(`/staff/appointments/${concurrentCheckInAppointment.id}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ status: "CHECKED_IN" }),
    }),
    request(`/staff/appointments/${concurrentCheckInAppointment.id}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        status: "CANCELLED",
        cancellationReason: "Concurrent transition regression check",
      }),
    }),
  ]);
  assert.equal(
    concurrentTransitions.filter((result) => result.status === "fulfilled")
      .length,
    0,
    "Neither staff cancellation nor staff check-in may change the appointment",
  );
  const savedConcurrentTransition =
    await prisma.appointment.findUniqueOrThrow({
      where: { id: concurrentCheckInAppointment.id },
      include: { queue: true },
    });
  assert.equal(savedConcurrentTransition.status, "CONFIRMED");
  assert.equal(savedConcurrentTransition.queue, null);
  for (const result of concurrentTransitions) {
    assert.match(result.reason.message, /403: OPD staff can only view appointments/);
  }

  await assert.rejects(request(`/doctor/queues/${assignedQueue.id}/status`, {
    method: "PATCH", headers: secretaryHeaders,
    body: JSON.stringify({ status: "SERVING" }),
  }), /409: Call the patient before starting the consultation/);
  for (const headers of [authHeaders, doctorHeaders]) {
    await assert.rejects(request(`/doctor/appointments/${onlineAppointment.id}/call`, {
      method: "POST", headers,
    }), /403:/);
  }
  const directlyCalled = await request(`/doctor/appointments/${onlineAppointment.id}/call`, {
    method: "POST", headers: secretaryHeaders,
  });
  assert.equal(directlyCalled.appointment.queue.status, "CALLED");
  assert.equal(directlyCalled.appointment.status, "IN_QUEUE");
  assert.equal(directlyCalled.message, "Patient called.");
  const repeatedCall = await request(`/doctor/appointments/${onlineAppointment.id}/call`, {
    method: "POST", headers: secretaryHeaders,
  });
  assert.equal(repeatedCall.appointment.queue.id, assignedQueue.id);
  assert.equal(await prisma.notification.count({ where: { appointmentId: onlineAppointment.id, title: "Doctor ready" } }), 1);
  const calledRecord = await prisma.queue.findUniqueOrThrow({ where: { id: assignedQueue.id } });
  assert.equal(calledRecord.serviceStartedAt, null);
  await assert.rejects(request(`/doctor/appointments/${onlineAppointment.id}/diagnosis`, {
    method: "PATCH", headers: doctorHeaders,
    body: JSON.stringify({ diagnosis: "Cannot finish before Serve now", finishConsultation: true }),
  }), /409: Diagnosis can only be recorded for the patient currently being served/);
  for (const headers of [authHeaders, doctorHeaders]) {
    await assert.rejects(request(`/doctor/queues/${assignedQueue.id}/status`, {
      method: "PATCH", headers,
      body: JSON.stringify({ status: "SERVING" }),
    }), /403:/);
  }
  const servedAppointment = await request(`/doctor/queues/${assignedQueue.id}/status`, {
    method: "PATCH", headers: secretaryHeaders,
    body: JSON.stringify({ status: "SERVING" }),
  });
  assert.equal(servedAppointment.queue.status, "SERVING");
  const servedRecord = await prisma.appointment.findUniqueOrThrow({ where: { id: onlineAppointment.id }, include: { queue: true } });
  assert.equal(servedRecord.status, "IN_CONSULTATION");
  assert.ok(servedRecord.queue.serviceStartedAt);

  const waitingAppointment = await prisma.appointment.create({
    data: {
      patientId: walkInAppointment.patientId,
      doctorId: doctorUser.doctor.id,
      appointmentDate: today,
      startTime: "09:30",
      endTime: "10:00",
      source: "ONLINE",
      bookingPath: "SCHEDULE",
      status: "CHECKED_IN",
      bookedById: walkInUserId,
    },
  });
  const waitingQueue = await request(
    `/doctor/appointments/${waitingAppointment.id}/queue`,
    {
      method: "POST",
      headers: secretaryHeaders,
    },
  );
  await assert.rejects(
    request(`/doctor/queues/${waitingQueue.appointment.queue.id}/status`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "CALLED" }),
    }),
    /409: Finish the current patient before calling another patient/,
  );
  const skipped = await request(`/doctor/queues/${waitingQueue.appointment.queue.id}/status`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ status: "SKIPPED" }),
  });
  await assert.rejects(
    request("/doctor/priority-requests", {
      method: "POST",
      headers: secretaryHeaders,
      body: JSON.stringify({
        queueEntryId: waitingQueue.appointment.queue.id,
        category: "SENIOR_CITIZEN",
      }),
    }),
    /409: Priority can only be requested for a waiting or called patient/,
  );

  const confirmedAppointment = await prisma.appointment.create({
    data: {
      patientId: walkInAppointment.patientId,
      doctorId: doctorUser.doctor.id,
      appointmentDate: today,
      startTime: "10:00",
      endTime: "10:30",
      source: "ONLINE",
      bookingPath: "APPOINTMENT",
      status: "CONFIRMED",
      bookedById: walkInUserId,
    },
  });
  const legacyCheckedInAppointment = await prisma.appointment.create({
    data: {
      patientId: walkInAppointment.patientId,
      doctorId: doctorUser.doctor.id,
      appointmentDate: today,
      startTime: "10:30",
      endTime: "11:00",
      source: "ONLINE",
      bookingPath: "APPOINTMENT",
      status: "CHECKED_IN",
      checkedInAt: new Date(),
      bookedById: walkInUserId,
    },
  });
  const autoAssigned = await request("/doctor/queues/auto-assign", {
    method: "POST",
    headers: secretaryHeaders,
    body: JSON.stringify({ date: dateText }),
  });
  const autoAssignedAppointment = autoAssigned.assignedAppointments.find(
    (appointment) => appointment.id === legacyCheckedInAppointment.id,
  );
  assert.ok(autoAssignedAppointment);
  assert.equal(autoAssignedAppointment.status, "IN_QUEUE");
  assert.ok(autoAssignedAppointment.queue.queueNumber);
  assert.equal(
    autoAssigned.assignedAppointments.some(
      (appointment) => appointment.id === confirmedAppointment.id,
    ),
    false,
  );
  const stillConfirmed = await prisma.appointment.findUniqueOrThrow({
    where: { id: confirmedAppointment.id },
    include: { queue: true },
  });
  assert.equal(stillConfirmed.status, "CONFIRMED");
  assert.equal(stillConfirmed.queue, null);
  await request(`/doctor/queues/${autoAssignedAppointment.queue.id}/status`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ status: "CANCELLED" }),
  });

  await assert.rejects(request(`/doctor/queues/${assignedQueue.id}/status`, {
    method: "PATCH", headers: secretaryHeaders,
    body: JSON.stringify({ status: "COMPLETED" }),
  }), /409: The doctor finishes this consultation/);
  const finished = await request(`/doctor/appointments/${onlineAppointment.id}/diagnosis`, {
    method: "PATCH", headers: doctorHeaders,
    body: JSON.stringify({ diagnosis: "Recovered after consultation", finishConsultation: true }),
  });
  assert.equal(finished.appointment.status, "COMPLETED");
  assert.equal(finished.appointment.queue.status, "COMPLETED");
  assert.equal(skipped.queue.status, "SKIPPED");

  const skippedSession = await prisma.queueSession.findUniqueOrThrow({
    where: { id: queueSessionId },
  });
  assert.equal(skippedSession.currentlyServingNumber, null);

  await request(`/doctor/queue-sessions/${queueSessionId}/status`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ status: "PAUSED" }),
  });
  await assert.rejects(
    request(`/doctor/queues/${waitingQueue.appointment.queue.id}/status`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "CALLED" }),
    }),
    /409: Resume the queue session before calling a patient/,
  );

  await assert.rejects(
    request(`/doctor/queue-sessions/${queueSessionId}/status`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "CLOSED" }),
    }),
    /400:/,
  );

  const autoClosedCount = await autoCloseEndedQueueSessions({
    queueSessionId,
    currentDateText: dateText,
    currentTimeText: "23:59",
  });
  assert.equal(autoClosedCount, 1);
  const autoClosedSession = await prisma.queueSession.findUniqueOrThrow({
    where: { id: queueSessionId },
  });
  assert.equal(autoClosedSession.status, "CLOSED");
  assert.equal(autoClosedSession.closedById, null);
  assert.ok(autoClosedSession.closedAt);

  await assert.rejects(
    request(`/doctor/queues/${waitingQueue.appointment.queue.id}/status`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "CALLED" }),
    }),
    /409: A closed queue session cannot be changed/,
  );

  const secretaryCompletedHistory = await request(
    "/doctor/appointments?status=COMPLETED",
    { headers: secretaryHeaders },
  );
  assert.equal(
    secretaryCompletedHistory.appointments.some(
      (appointment) => appointment.id === walkIn.appointmentId,
    ),
    true,
  );

  const skippedAppointment = await prisma.appointment.findUniqueOrThrow({
    where: { id: waitingAppointment.id },
  });
  assert.equal(skippedAppointment.status, "NO_SHOW");

  console.log(
    "Staff intake and secretary-owned queue and priority workflows are correct.",
  );
} finally {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  if (staffUserId) {
    await prisma.auditTrail.deleteMany({ where: { actorUserId: staffUserId } });
  }
  if (secretaryUserId) {
    await prisma.auditTrail.deleteMany({
      where: { actorUserId: secretaryUserId },
    });
  }
  if (walkInUserId) {
    await prisma.notification.deleteMany({ where: { userId: walkInUserId } });
  }
  if (queueSessionId) {
    await prisma.auditTrail.deleteMany({
      where: {
        entityType: "QUEUE_SESSION",
        entityId: queueSessionId,
      },
    });
    await prisma.priorityRequest.deleteMany({
      where: { queue: { queueSessionId } },
    });
    await prisma.queue.deleteMany({ where: { queueSessionId } });
    await prisma.queueSession.deleteMany({ where: { id: queueSessionId } });
  }
  if (doctorUserId) {
    await prisma.appointment.deleteMany({
      where: { doctor: { userId: doctorUserId } },
    });
    await prisma.doctorSchedule.deleteMany({ where: { doctor: { userId: doctorUserId } } });
  }
  if (consultationPriceRuleId) {
    if (consultationPriceRuleSnapshot) {
      await prisma.servicePriceRule.update({
        where: { id: consultationPriceRuleId },
        data: consultationPriceRuleSnapshot,
      });
    } else {
      await prisma.servicePriceRule.deleteMany({
        where: { id: consultationPriceRuleId },
      });
    }
  }
  if (doctorConsultationPriceRuleId) {
    await prisma.doctorServicePriceRule.deleteMany({ where: { id: doctorConsultationPriceRuleId } });
  }
  if (walkInUserId) {
    await prisma.user.deleteMany({ where: { id: walkInUserId } });
  }
  if (nonPatientProfileUserId) {
    await prisma.user.deleteMany({ where: { id: nonPatientProfileUserId } });
  }
  if (staffUserId) {
    await prisma.user.deleteMany({ where: { id: staffUserId } });
  }
  if (secretaryUserId) {
    await prisma.user.deleteMany({ where: { id: secretaryUserId } });
  }
  if (doctorUserId) {
    await prisma.user.deleteMany({ where: { id: doctorUserId } });
  }

  await prisma.$disconnect();
}
