import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
import {
  classifyInvitationFailure,
  processPatientInvitation,
} from "../../src/services/walkInService.js";

const stamp = Date.now().toString().slice(-8);
const walkInFirstName = `Walkin${randomUUID().slice(0, 12)}`;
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
let consultationPriceRuleSnapshot;
const additionalPatientUserIds = [];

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
  const duplicateReason = classifyInvitationFailure({
    errors: [{ code: "duplicate_record", longMessage: "private details" }],
  });
  assert.equal(duplicateReason, "address-already-registered-or-invited");
  assert.equal(classifyInvitationFailure({ errors: [{ code: "unknown" }] }), "delivery-failed");
  const invitationAudits = [];
  const invitationArguments = {
    actorUserId: randomUUID(),
    appointmentId: randomUUID(),
    email: "invite-probe@example.test",
    eligible: true,
    writeAudit: async (data) => invitationAudits.push(data),
  };
  const accepted = await processPatientInvitation({
    ...invitationArguments,
    send: async () => ({ sent: true }),
  });
  const rejected = await processPatientInvitation({
    ...invitationArguments,
    send: async () => ({ sent: false, reason: duplicateReason }),
  });
  assert.deepEqual(accepted, rejected);
  assert.deepEqual(accepted, { invitationRequested: true });
  assert.deepEqual(
    invitationAudits.map((audit) => audit.action),
    ["PATIENT_INVITATION_SENT", "PATIENT_INVITATION_FAILED"],
  );
  assert.equal(invitationAudits[0].newValues.email, invitationArguments.email);
  assert.equal(invitationAudits[1].newValues.reason, duplicateReason);
  assert.deepEqual(
    await processPatientInvitation({
      ...invitationArguments,
      send: async () => ({ sent: true }),
      writeAudit: async () => {
        throw new Error("Injected audit failure");
      },
    }),
    { invitationRequested: true },
  );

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

  const walkInInput = {
      existingPatientId: "",
      newPatient: {
        firstName: walkInFirstName,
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
  };
  await assert.rejects(
    request("/staff/walk-ins", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ ...walkInInput, invitePatient: true }),
    }),
    /400:/,
  );
  const walkIn = await request("/staff/walk-ins", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      ...walkInInput,
      invitePatient: true,
      inviteEmail: `walk-in-invite-${stamp}@example.com`,
    }),
  });
  assert.equal(walkIn.queueNumber, 1);

  const walkInAppointment = await prisma.appointment.findUniqueOrThrow({
    where: { id: walkIn.appointmentId },
    include: { patient: true, queue: true, priorityRequest: true },
  });
  walkInUserId = walkInAppointment.patient.userId;
  queueSessionId = walkInAppointment.queue.queueSessionId;
  assert.equal(walkIn.invitationRequested, true);
  assert.equal("invitationSent" in walkIn, false);
  assert.equal("invitationError" in walkIn, false);
  const skippedInvitationAudit = await prisma.auditTrail.findFirst({
    where: {
      actorUserId: staffUserId,
      action: "PATIENT_INVITATION_SKIPPED",
      entityId: walkIn.appointmentId,
    },
  });
  assert.equal(skippedInvitationAudit.newValues.reason, "not-configured");
  const counterAccount = await prisma.user.findUniqueOrThrow({
    where: { id: walkInUserId },
  });
  assert.match(counterAccount.email, /^walkin\..+@local\.eopd$/);
  assert.equal(counterAccount.firebaseUid, null);
  assert.equal(
    await prisma.patientRecordClaim.count({
      where: { targetPatientId: walkInAppointment.patientId },
    }),
    0,
  );
  await assert.rejects(
    request("/doctor/walk-ins", {
      method: "POST",
      headers: secretaryHeaders,
      body: JSON.stringify({
        ...walkInInput,
        existingPatientId: walkInAppointment.patientId,
        newPatient: undefined,
        invitePatient: true,
        inviteEmail: `walk-in-invite-${stamp}@example.com`,
      }),
    }),
    /400:/,
  );
  queueSessionId = walkInAppointment.queue.queueSessionId;
  assert.equal(walkInAppointment.status, "IN_QUEUE");
  assert.equal(walkInAppointment.priorityRequest.status, "PENDING");

  const patientSearch = await request(
    `/staff/patients?search=${walkInFirstName}`,
    { headers: authHeaders },
  );
  const searchedWalkIn = patientSearch.patients.find(
    (patient) => patient.id === walkInAppointment.patientId,
  );
  assert.ok(searchedWalkIn);
  /* A counter-created record's address is a synthetic walkin.<uuid>@local.eopd
     placeholder that reaches no mailbox. Showing it to staff reads as an
     address the patient actually gave. */
  assert.equal(searchedWalkIn.email, null);
  assert.equal(searchedWalkIn.hasOnlineAccount, false);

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
  const pendingClaim = pendingPriority.requests.find(
    (item) => item.patient.id === walkInAppointment.patientId,
  );
  assert.equal(pendingClaim.canReview, true);
  const priorityId = pendingClaim.id;
  const verified = await request(
    `/doctor/priority-requests/${priorityId}/verify`,
    {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({
        status: "APPROVED",
        verificationNote: "Senior citizen ID verified",
      }),
    },
  );
  assert.equal(verified.request.status, "APPROVED");
  const priorityDecisionNotice = await prisma.notification.findFirst({
    where: { userId: walkInUserId, title: "Priority approved" },
  });
  assert.match(priorityDecisionNotice.message, /senior citizen priority was verified/);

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
    /409: The doctor must record a diagnosis before the appointment can be completed\./,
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

  const completed = await request(`/doctor/queues/${queueId}/status`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ status: "COMPLETED" }),
  });
  assert.equal(completed.queue.status, "COMPLETED");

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
    /409: This patient is no longer waiting/,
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
  assert.equal(completedAppointment.paymentRecord.status, "UNPAID");
  assert.equal(Number(completedAppointment.paymentRecord.amountDue), 650);
  assert.equal(
    completedAppointment.paymentRecord.servicePriceRuleId,
    consultationPriceRuleId,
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
    `/staff/patients?search=${walkInFirstName}`,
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

  await assert.rejects(
    request(`/staff/appointments/${onlineAppointment.id}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ status: "CONFIRMED" }),
    }),
    /400:/,
  );
  const confirmed = await request(
    `/doctor/appointments/${onlineAppointment.id}/review`,
    {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "CONFIRMED" }),
    },
  );
  assert.equal(confirmed.appointment.status, "CONFIRMED");
  assert.equal(confirmed.appointment.queue, null);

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
    /409: The doctor's queue is paused and cannot accept new entries/,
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

  const checkedIn = await request(
    `/staff/appointments/${onlineAppointment.id}`,
    {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ status: "CHECKED_IN" }),
    },
  );
  assert.equal(checkedIn.appointment.status, "IN_QUEUE");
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
  assert.ok(staffCheckInAudit);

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
    1,
  );
  const savedConcurrentTransition =
    await prisma.appointment.findUniqueOrThrow({
      where: { id: concurrentCheckInAppointment.id },
      include: { queue: true },
    });
  assert.ok(["CANCELLED", "IN_QUEUE"].includes(savedConcurrentTransition.status));
  assert.equal(
    savedConcurrentTransition.status === "CANCELLED" &&
      ["WAITING", "CALLED", "SERVING"].includes(
        savedConcurrentTransition.queue?.status,
      ),
    false,
  );
  if (savedConcurrentTransition.status === "IN_QUEUE") {
    await request(
      `/doctor/queues/${savedConcurrentTransition.queue.id}/status`,
      {
        method: "PATCH",
        headers: secretaryHeaders,
        body: JSON.stringify({ status: "CANCELLED" }),
      },
    );
  }

  await request(`/doctor/queues/${assignedQueue.id}/status`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ status: "CALLED" }),
  });

  const waitingAppointment = await prisma.appointment.create({
    data: {
      patientId: walkInAppointment.patientId,
      doctorId: doctorUser.doctor.id,
      appointmentDate: today,
      startTime: "09:30",
      endTime: "10:00",
      source: "ONLINE",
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
    /409: Finish queue number 2 before calling another patient/,
  );
  await request(`/doctor/queues/${waitingQueue.appointment.queue.id}/status`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ status: "CANCELLED" }),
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

  const skipped = await request(
    `/doctor/queues/${assignedQueue.id}/status`,
    {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "SKIPPED" }),
    },
  );
  assert.equal(skipped.queue.status, "SKIPPED");

  const skippedSession = await prisma.queueSession.findUniqueOrThrow({
    where: { id: queueSessionId },
  });
  assert.equal(skippedSession.currentlyServingNumber, null);

  for (const [offset, fields] of [
    [0, {}],
    [1, { invitePatient: false, inviteEmail: "stale-invalid-address" }],
  ]) {
    const registration = await request("/staff/walk-ins", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        ...walkInInput,
        newPatient: {
          ...walkInInput.newPatient,
          firstName: `NoInvite${offset}${stamp}`,
          contactNumber: `091${5 + offset}${stamp}`,
        },
        startTime: `${13 + offset}:00`,
        endTime: `${13 + offset}:30`,
        priorityCategory: "",
        ...fields,
      }),
    });
    assert.equal(registration.invitationRequested, false);
    const registeredAppointment = await prisma.appointment.findUniqueOrThrow({
      where: { id: registration.appointmentId },
      include: { patient: true, queue: true },
    });
    additionalPatientUserIds.push(registeredAppointment.patient.userId);
    assert.equal(
      await prisma.auditTrail.count({
        where: {
          entityId: registration.appointmentId,
          action: { startsWith: "PATIENT_INVITATION_" },
        },
      }),
      0,
    );
    await request(`/doctor/queues/${registeredAppointment.queue.id}/status`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "CANCELLED" }),
    });
  }

  const patientRole = await prisma.role.findUniqueOrThrow({
    where: { code: "PATIENT" },
  });
  const linkedUser = await prisma.user.create({
    data: {
      email: `linked-staff-flow-${stamp}@eopd.test`,
      firebaseUid: `clerk-linked-${randomUUID()}`,
      roleId: patientRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      patient: {
        create: {
          firstName: "Linked",
          lastName: "Walkin",
          contactNumber: `0917${stamp}`,
          addressLine: "Balayan, Batangas",
          dateOfBirth: toDatabaseDate("1990-01-01"),
        },
      },
    },
    include: { patient: true },
  });
  additionalPatientUserIds.push(linkedUser.id);
  const linkedRegistration = await request("/staff/walk-ins", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      ...walkInInput,
      existingPatientId: linkedUser.patient.id,
      newPatient: undefined,
      invitePatient: true,
      inviteEmail: `linked-invite-${stamp}@example.test`,
      startTime: "15:00",
      endTime: "15:30",
      priorityCategory: "",
    }),
  });
  assert.equal(linkedRegistration.invitationRequested, true);
  const linkedInviteAudit = await prisma.auditTrail.findFirstOrThrow({
    where: {
      entityId: linkedRegistration.appointmentId,
      action: "PATIENT_INVITATION_SKIPPED",
    },
  });
  assert.equal(linkedInviteAudit.newValues.reason, "already-linked");
  const linkedAppointment = await prisma.appointment.findUniqueOrThrow({
    where: { id: linkedRegistration.appointmentId },
    include: { queue: true },
  });
  await request(`/doctor/queues/${linkedAppointment.queue.id}/status`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ status: "CANCELLED" }),
  });

  await request(`/doctor/queue-sessions/${queueSessionId}/status`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ status: "PAUSED" }),
  });
  await assert.rejects(
    request(`/doctor/queues/${assignedQueue.id}/status`, {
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
    request(`/doctor/queues/${assignedQueue.id}/status`, {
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
    where: { id: onlineAppointment.id },
  });
  assert.equal(skippedAppointment.status, "NO_SHOW");

  console.log(
    "Staff intake and secretary-owned queue and priority workflows are correct.",
  );
} catch (error) {
  console.error("Staff flow assertion failed:", error);
  throw error;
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
  if (walkInUserId) {
    await prisma.user.deleteMany({ where: { id: walkInUserId } });
  }
  if (additionalPatientUserIds.length > 0) {
    await prisma.user.deleteMany({
      where: { id: { in: additionalPatientUserIds } },
    });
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
