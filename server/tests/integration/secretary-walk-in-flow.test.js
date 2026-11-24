import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { getBusinessDateText, getBusinessTimeText } from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const stamp = Date.now().toString().slice(-8);
const password = "SecretaryWalkIn123!";
const patientEmail = `secretary-walkin-patient-${stamp}@eopd.test`;
const outsidePatientEmail = `secretary-walkin-outside-${stamp}@eopd.test`;
const doctorEmail = `secretary-walkin-doctor-${stamp}@eopd.test`;
const otherDoctorEmail = `secretary-walkin-other-doctor-${stamp}@eopd.test`;
const secretaryEmail = `secretary-walkin-secretary-${stamp}@eopd.test`;
const staffEmail = `secretary-walkin-staff-${stamp}@eopd.test`;

const today = getBusinessDateText();
const tomorrow = getBusinessDateText(new Date(Date.now() + 24 * 60 * 60 * 1000));
const yesterday = getBusinessDateText(new Date(Date.now() - 24 * 60 * 60 * 1000));

let server;
let baseUrl;
let doctorId;
let otherDoctorId;
let secretaryUserId;
let createdUserIds = [];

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
    const error = new Error(`${response.status}: ${body.message}`);
    error.status = response.status;
    error.details = body.details ?? null;
    throw error;
  }

  return body;
}

function newPatientPayload(suffix) {
  return {
    firstName: "Walkin",
    lastName: `Secretary${String.fromCharCode(65 + Number(suffix))}`,
    contactNumber: `092${stamp.slice(-7)}${suffix}`,
    addressLine: "Balayan, Batangas",
    dateOfBirth: "1990-01-15",
  };
}

async function main() {
  await ensureSystemRoles();

  const [patientRole, doctorRole, secretaryRole, staffRole] = await Promise.all([
    prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR_SECRETARY" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "OPD_STAFF" } }),
  ]);
  const passwordHash = await hash(password, 4);

  const patientUser = await prisma.user.create({
    data: {
      email: patientEmail,
      passwordHash,
      roleId: patientRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      patient: {
        create: {
          firstName: "Existing",
          lastName: "Patient",
          contactNumber: `0922${stamp}`,
          addressLine: "Balayan, Batangas",
          dateOfBirth: new Date("1994-02-02T00:00:00.000Z"),
        },
      },
    },
    include: { patient: true },
  });

  // Never seen by the assigned doctor -- proves the search widening.
  const outsidePatientUser = await prisma.user.create({
    data: {
      email: outsidePatientEmail,
      passwordHash,
      roleId: patientRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      patient: {
        create: {
          firstName: "Outside",
          lastName: `Zzscope${stamp}`,
          contactNumber: `0923${stamp}`,
          addressLine: "Calaca, Batangas",
          dateOfBirth: new Date("1988-06-06T00:00:00.000Z"),
        },
      },
    },
    include: { patient: true },
  });

  // Independent same-day visits need distinct patients. The blocked patient
  // also has no existing visit, so queue-state checks reach the admission guard.
  const [injectedPatientUser, reusedPatientUser, priorityPatientUser, appointmentPatientUser, blockedPatientUser] = await Promise.all(
    ["injected", "reused", "priority", "appointment", "blocked"].map((label, index) => prisma.user.create({
      data: {
        email: `secretary-walkin-${label}-${stamp}@eopd.test`,
        passwordHash,
        roleId: patientRole.id,
        termsAcceptedAt: new Date(),
        termsVersion: "1.0",
        patient: {
          create: {
            firstName: label[0].toUpperCase() + label.slice(1),
            lastName: "Patient",
            contactNumber: index >= 2 ? `093${index - 2}${stamp}` : `092${8 + index}${stamp}`,
            addressLine: "Balayan, Batangas",
            dateOfBirth: new Date("1992-03-03T00:00:00.000Z"),
          },
        },
      },
      include: { patient: true },
    })),
  );

  const doctorUser = await prisma.user.create({
    data: {
      email: doctorEmail,
      passwordHash,
      roleId: doctorRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctor: {
        create: {
          firstName: "Assigned",
          lastName: "Doctor",
          contactNumber: `0924${stamp}`,
          licenseNumber: `SEC-WI-DOC-${stamp}`,
          specialization: "General Medicine",
          roomNumber: "OPD-2",
        },
      },
    },
    include: { doctor: true },
  });
  doctorId = doctorUser.doctor.id;

  const otherDoctorUser = await prisma.user.create({
    data: {
      email: otherDoctorEmail,
      passwordHash,
      roleId: doctorRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctor: {
        create: {
          firstName: "Other",
          lastName: "Doctor",
          contactNumber: `0925${stamp}`,
          licenseNumber: `SEC-WI-OTHER-${stamp}`,
          specialization: "Internal Medicine",
          roomNumber: "OPD-3",
        },
      },
    },
    include: { doctor: true },
  });
  otherDoctorId = otherDoctorUser.doctor.id;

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
          employeeNumber: `SEC-WI-${stamp}`,
          firstName: "Assigned",
          lastName: "Secretary",
          contactNumber: `0926${stamp}`,
        },
      },
    },
  });
  secretaryUserId = secretaryUser.id;

  const staffUser = await prisma.user.create({
    data: {
      email: staffEmail,
      passwordHash,
      roleId: staffRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      opdStaff: {
        create: {
          employeeNumber: `SEC-WI-STAFF-${stamp}`,
          firstName: "OPD",
          lastName: "Staff",
          contactNumber: `0927${stamp}`,
          position: "OPD Clerk",
        },
      },
    },
  });

  createdUserIds = [
    patientUser.id,
    outsidePatientUser.id,
    injectedPatientUser.id,
    reusedPatientUser.id,
    priorityPatientUser.id,
    appointmentPatientUser.id,
    blockedPatientUser.id,
    doctorUser.id,
    otherDoctorUser.id,
    secretaryUser.id,
    staffUser.id,
  ];

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  const [secretaryLogin, staffLogin, doctorLogin] = await Promise.all([
    request("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: secretaryEmail, password }),
    }),
    request("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: staffEmail, password }),
    }),
    request("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: doctorEmail, password }),
    }),
  ]);
  const secretaryHeaders = {
    Authorization: `Bearer ${secretaryLogin.accessToken}`,
  };
  const staffHeaders = { Authorization: `Bearer ${staffLogin.accessToken}` };
  const doctorHeaders = { Authorization: `Bearer ${doctorLogin.accessToken}` };

  // 1. A secretary cannot create the official record of a first-time patient.
  const usersBeforeDeniedNewPatient = await prisma.user.count();
  const deniedNewPatient = await request("/doctor/walk-ins", {
    method: "POST",
    headers: secretaryHeaders,
    body: JSON.stringify({
      newPatient: newPatientPayload("1"),
      appointmentDate: today,
      startTime: "07:00",
      endTime: "07:30",
      reasonForVisit: "Fever",
    }),
  }).then(
    () => null,
    (error) => error,
  );
  assert.equal(deniedNewPatient?.status, 400);
  assert.equal(
    await prisma.user.count(),
    usersBeforeDeniedNewPatient,
    "a secretary request must not create a patient shell",
  );

  // An active doctor with no schedule for today cannot accept a clinic-list
  // registration, even when staff submit valid new-patient details.
  const staffNewPatient = { ...newPatientPayload("2"), middleName: "Maria" };
  const scheduleAdmissionState = () => Promise.all([
    prisma.user.count(),
    prisma.appointment.count({ where: { doctorId } }),
    prisma.queue.count({ where: { queueSession: { doctorId } } }),
    prisma.queueSession.findMany({
      where: { doctorId },
      select: { id: true, lastIssuedNumber: true },
      orderBy: { id: "asc" },
    }),
  ]);
  const beforeUnscheduledRegistration = await scheduleAdmissionState();
  await assert.rejects(
    request("/staff/walk-ins", {
      method: "POST",
      headers: staffHeaders,
      body: JSON.stringify({
        doctorId,
        newPatient: staffNewPatient,
        bookingPath: "SCHEDULE",
        appointmentDate: today,
      }),
    }),
    /409:/,
  );
  assert.deepEqual(
    await scheduleAdmissionState(),
    beforeUnscheduledRegistration,
    "a missing schedule must not create a patient, visit, queue, or consume a queue number",
  );
  await prisma.doctorSchedule.create({
    data: {
      doctorId,
      createdById: doctorUser.id,
      dayOfWeek: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][new Date(`${today}T00:00:00.000Z`).getUTCDay()],
      startTime: "00:00",
      endTime: "23:59",
      bookingMethod: "SCHEDULE",
      effectiveFrom: new Date(`${today}T00:00:00.000Z`),
    },
  });

  // 2. Happy path: an existing registered patient joins the assigned queue.
  const firstWalkIn = await request("/doctor/walk-ins", {
    method: "POST",
    headers: secretaryHeaders,
    body: JSON.stringify({
      existingPatientId: patientUser.patient.id,
      appointmentDate: today,
      reasonForVisit: "Fever",
      priorityCategory: "SENIOR_CITIZEN",
    }),
  });
  assert.equal(firstWalkIn.queueNumber, 1);

  const firstAppointment = await prisma.appointment.findUniqueOrThrow({
    where: { id: firstWalkIn.appointmentId },
    include: { queue: { include: { priorityRequest: true } } },
  });
  assert.equal(firstAppointment.doctorId, doctorId);
  assert.equal(firstAppointment.status, "IN_QUEUE");
  assert.equal(firstAppointment.source, "WALK_IN");
  assert.equal(firstAppointment.bookingPath, "SCHEDULE");
  assert.equal(firstAppointment.endTime, "23:59", "the visit uses the configured clinic closing time");
  assert.ok(firstAppointment.startTime < firstAppointment.endTime);
  assert.equal(firstAppointment.bookedById, secretaryUserId);
  const firstPriority = firstAppointment.queue.priorityRequest;
  assert.equal(firstPriority.status, "APPROVED");
  assert.equal(firstPriority.category, "SENIOR_CITIZEN");
  assert.equal(firstPriority.appointmentId, firstAppointment.id);
  assert.equal(firstPriority.queueEntryId, firstAppointment.queue.id);
  assert.equal(firstPriority.verifiedById, secretaryUserId);
  assert.ok(Number.isFinite(firstPriority.verifiedAt?.getTime()));
  assert.equal(firstPriority.verificationNote, "Verified in person during walk-in registration.");
  const priorityAudit = await prisma.auditTrail.findFirst({
    where: { action: "PRIORITY_REQUEST_VERIFIED", entityId: firstPriority.id },
  });
  assert.ok(priorityAudit, "in-person priority verification is audited");
  assert.equal(priorityAudit.actorUserId, secretaryUserId);
  assert.equal(priorityAudit.newValues.status, "APPROVED");
  assert.equal(priorityAudit.newValues.category, "SENIOR_CITIZEN");
  assert.equal(priorityAudit.newValues.doctorId, doctorId);
  const priorityNotice = await prisma.notification.findFirst({
    where: { userId: patientUser.id, appointmentId: firstAppointment.id, title: "Priority approved" },
  });
  assert.ok(priorityNotice, "the patient receives the priority approval notification");
  assert.equal(priorityNotice.queueEntryId, firstAppointment.queue.id);

  // 3. THE critical test: a posted doctorId must be ignored, not honoured.
  //    Asserting only the 201 would pass with the hole wide open.
  const injected = await request("/doctor/walk-ins", {
    method: "POST",
    headers: secretaryHeaders,
    body: JSON.stringify({
      doctorId: otherDoctorId,
      existingPatientId: injectedPatientUser.patient.id,
      appointmentDate: today,
    }),
  });
  assert.equal(injected.queueNumber, 2);
  const injectedAppointment = await prisma.appointment.findUniqueOrThrow({
    where: { id: injected.appointmentId },
  });
  assert.equal(
    injectedAppointment.doctorId,
    doctorId,
    "a posted doctorId must be stripped, never honoured",
  );
  const otherDoctorSession = await prisma.queueSession.findFirst({
    where: { doctorId: otherDoctorId },
  });
  assert.equal(
    otherDoctorSession,
    null,
    "no queue session may be created for another doctor",
  );

  // 4. An existing patient visit never creates another User row.
  const usersBefore = await prisma.user.count();
  const existingWalkIn = await request("/doctor/walk-ins", {
    method: "POST",
    headers: secretaryHeaders,
    body: JSON.stringify({
      existingPatientId: reusedPatientUser.patient.id,
      appointmentDate: today,
    }),
  });
  assert.equal(existingWalkIn.queueNumber, 3);
  assert.equal(await prisma.user.count(), usersBefore);
  assert.equal(await prisma.priorityRequest.count({
    where: { appointmentId: { in: [injected.appointmentId, existingWalkIn.appointmentId] } },
  }), 0, "secretary registrations without a category must not create a priority claim");

  const allowedStaffWalkIn = await request("/staff/walk-ins", {
    method: "POST",
    headers: staffHeaders,
    body: JSON.stringify({
      doctorId,
      newPatient: staffNewPatient,
      bookingPath: "SCHEDULE",
      appointmentDate: today,
      priorityCategory: "PERSON_WITH_DISABILITY",
      verifyPriorityInPerson: false,
      status: "PENDING",
      verifiedById: secretaryUserId,
    }),
  });
  const allowedStaffAppointment = await prisma.appointment.findUniqueOrThrow({
    where: { id: allowedStaffWalkIn.appointmentId },
    include: { patient: true, queue: { include: { queueSession: true, priorityRequest: true } } },
  });
  createdUserIds.push(allowedStaffAppointment.patient.userId);
  assert.equal(allowedStaffWalkIn.queueNumber, 4);
  assert.equal(allowedStaffAppointment.doctorId, doctorId);
  assert.equal(allowedStaffAppointment.status, "IN_QUEUE");
  assert.equal(allowedStaffAppointment.patient.middleName, "Maria");
  assert.equal(allowedStaffAppointment.queue.queueSession.doctorId, doctorId);
  assert.equal(allowedStaffAppointment.endTime, "23:59");
  const staffPriority = allowedStaffAppointment.queue.priorityRequest;
  assert.equal(staffPriority.category, "PERSON_WITH_DISABILITY");
  assert.equal(staffPriority.status, "APPROVED", "staff registration verifies priority regardless of posted verification fields");
  assert.equal(staffPriority.verifiedById, staffUser.id);
  assert.ok(Number.isFinite(staffPriority.verifiedAt?.getTime()));
  assert.equal(staffPriority.verificationNote, "Verified in person during walk-in registration.");
  const staffPriorityAudit = await prisma.auditTrail.findFirst({
    where: { action: "PRIORITY_REQUEST_VERIFIED", entityId: staffPriority.id },
  });
  assert.equal(staffPriorityAudit.actorUserId, staffUser.id);
  assert.equal(staffPriorityAudit.newValues.doctorId, doctorId);
  assert.equal(await prisma.notification.count({
    where: { appointmentId: allowedStaffWalkIn.appointmentId, title: "Priority approved" },
  }), 1);
  assert.equal(await prisma.notification.count({
    where: { appointmentId: allowedStaffWalkIn.appointmentId, title: "New priority request" },
  }), 0, "already verified staff priority must not request a secretary review");

  // The staff-verified fourth ticket anchors that priority position.
  // A newly approved fifth ticket must not cross the existing anchor.
  const priorityWalkIn = await request("/doctor/walk-ins", {
    method: "POST",
    headers: secretaryHeaders,
    body: JSON.stringify({
      existingPatientId: priorityPatientUser.patient.id,
      appointmentDate: today,
      priorityCategory: "PREGNANT",
    }),
  });
  assert.equal(priorityWalkIn.queueNumber, 5);
  const priorityAppointment = await prisma.appointment.findUniqueOrThrow({
    where: { id: priorityWalkIn.appointmentId },
    include: { queue: { include: { priorityRequest: true } } },
  });
  assert.equal(priorityAppointment.queue.priorityRequest.status, "APPROVED");
  const prioritySession = await prisma.queueSession.findUniqueOrThrow({
    where: { id: priorityAppointment.queue.queueSessionId },
    include: { queues: true },
  });
  const queueNumbers = new Map(prioritySession.queues.map((queue) => [queue.id, queue.queueNumber]));
  assert.deepEqual(prioritySession.scheduleQueueOrder.map((id) => queueNumbers.get(id)), [1, 2, 3, 4, 5],
    "registration must persist the approved priority placement in the same transaction");

  // Future appointments are confirmed outside the queue until check-in.
  // Both personnel roles verify priority during registration.
  const dayNames = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
  await prisma.doctorSchedule.createMany({
    data: [doctorId, otherDoctorId].map((scheduledDoctorId) => ({
      doctorId: scheduledDoctorId,
      dayOfWeek: dayNames[new Date(`${tomorrow}T00:00:00.000Z`).getUTCDay()],
      startTime: "11:00",
      endTime: "11:10",
      bookingMethod: "APPOINTMENT",
      slotDurationMinutes: 10,
      effectiveFrom: new Date(`${tomorrow}T00:00:00.000Z`),
      createdById: doctorUser.id,
    })),
  });
  for (const [headers, scheduledDoctorId] of [
    [secretaryHeaders, doctorId],
    [staffHeaders, otherDoctorId],
  ]) {
    const availability = await request(`/doctors/${scheduledDoctorId}/availability?date=${tomorrow}`, {
      headers,
    });
    assert.ok(availability.appointmentTimes.some((slot) =>
      slot.startTime === "11:00" && slot.endTime === "11:10"));
  }
  for (const [path, headers, extra, verifierId] of [
    ["/doctor/walk-ins", secretaryHeaders, { existingPatientId: patientUser.patient.id }, secretaryUserId],
    ["/staff/walk-ins", staffHeaders, {
      doctorId: otherDoctorId,
      existingPatientId: outsidePatientUser.patient.id,
    }, staffUser.id],
  ]) {
    const result = await request(path, {
      method: "POST",
      headers,
      body: JSON.stringify({
        ...extra,
        bookingPath: "APPOINTMENT",
        appointmentDate: tomorrow,
        startTime: "11:00",
        endTime: "11:10",
        priorityCategory: "SENIOR_CITIZEN",
      }),
    });
    assert.equal(result.queueNumber, null);
    const appointment = await prisma.appointment.findUniqueOrThrow({
      where: { id: result.appointmentId },
      include: { queue: true },
    });
    assert.equal(appointment.status, "CONFIRMED");
    assert.equal(appointment.queue, null);
    assert.equal(appointment.checkedInAt, null);
    const claim = await prisma.priorityRequest.findUniqueOrThrow({
      where: { appointmentId: appointment.id },
    });
    assert.equal(claim.category, "SENIOR_CITIZEN");
    assert.equal(claim.status, "APPROVED");
    assert.equal(claim.queueEntryId, null, "priority approval must not check in a future appointment");
    assert.equal(claim.verifiedById, verifierId);
    assert.ok(Number.isFinite(claim.verifiedAt?.getTime()));
    assert.equal(claim.verificationNote, "Verified in person during walk-in registration.");
  }

  // Both counter forms can submit a future, complete appointment slot for
  // immediate confirmation. Only physical check-in issues a queue number.
  const [hour, minute] = getBusinessTimeText().split(":").map(Number);
  // Keep this physical check-in fixture inside the existing 30-minute early
  // window at every run time; a fixed 11:00 floor is too early in the morning.
  const slotStartMinutes = Math.ceil((hour * 60 + minute + 1) / 10) * 10;
  if (slotStartMinutes + 10 < 24 * 60) {
    const timeText = (minutes) =>
      `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    const startTime = timeText(slotStartMinutes);
    const endTime = timeText(slotStartMinutes + 10);
    const dayNames = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
    await prisma.doctorSchedule.createMany({
      data: [doctorId, otherDoctorId].map((scheduledDoctorId) => ({
        doctorId: scheduledDoctorId,
        dayOfWeek: dayNames[new Date(`${today}T00:00:00.000Z`).getUTCDay()],
        startTime,
        endTime,
        bookingMethod: "APPOINTMENT",
        slotDurationMinutes: 10,
        effectiveFrom: new Date(`${today}T00:00:00.000Z`),
        createdById: doctorUser.id,
      })),
    });

    const secretaryRequest = await request("/doctor/walk-ins", {
      method: "POST",
      headers: secretaryHeaders,
      body: JSON.stringify({
        existingPatientId: appointmentPatientUser.patient.id,
        bookingPath: "APPOINTMENT",
        appointmentDate: today,
        startTime,
        endTime,
      }),
    });
    assert.equal(secretaryRequest.bookingPath, "APPOINTMENT");
    assert.equal(secretaryRequest.queueNumber, null);
    const pending = await prisma.appointment.findUniqueOrThrow({
      where: { id: secretaryRequest.appointmentId },
      include: { queue: true },
    });
    assert.equal(pending.status, "CONFIRMED");
    assert.equal(pending.queue, null);
    assert.equal(pending.checkedInAt, null);
    const requests = await request("/doctor/appointments?scope=ACTIVE", {
      headers: secretaryHeaders,
    });
    assert.ok(requests.appointments.some((item) => item.id === pending.id));

    const staffRequest = await request("/staff/walk-ins", {
      method: "POST",
      headers: staffHeaders,
      body: JSON.stringify({
        doctorId: otherDoctorId,
        existingPatientId: outsidePatientUser.patient.id,
        bookingPath: "APPOINTMENT",
        appointmentDate: today,
        startTime,
        endTime,
      }),
    });
    assert.equal(staffRequest.bookingPath, "APPOINTMENT");
    assert.equal(staffRequest.queueNumber, null);
    assert.equal((await prisma.appointment.findUniqueOrThrow({
      where: { id: staffRequest.appointmentId },
    })).status, "CONFIRMED");

    const checkedIn = await request(`/doctor/appointments/${pending.id}/queue`, {
      method: "POST",
      headers: secretaryHeaders,
    });
    assert.ok(checkedIn.appointment.queue.queueNumber > 0);
    const todayList = await request("/doctor/appointments?view=TODAY", {
      headers: secretaryHeaders,
    });
    assert.equal(
      todayList.appointments.find((item) => item.id === pending.id)?.queue?.lane,
      "APPOINTMENT",
    );
    assert.equal((await prisma.appointment.findUniqueOrThrow({
      where: { id: pending.id },
    })).status, "IN_QUEUE");
  }

  // 5. Schedule walk-ins are same-day only; appointments cannot be in the past.
  await assert.rejects(
    request("/doctor/walk-ins", {
      method: "POST",
      headers: secretaryHeaders,
      body: JSON.stringify({
        existingPatientId: patientUser.patient.id,
        appointmentDate: tomorrow,
        startTime: "08:00",
        endTime: "08:30",
      }),
    }),
    /400:.*today/,
  );
  await assert.rejects(
    request("/staff/walk-ins", {
      method: "POST",
      headers: staffHeaders,
      body: JSON.stringify({
        doctorId: otherDoctorId,
        existingPatientId: outsidePatientUser.patient.id,
        bookingPath: "APPOINTMENT",
        appointmentDate: yesterday,
        startTime: "11:00",
        endTime: "11:10",
      }),
    }),
    /400:.*past/,
  );

  // 6. Non-open sessions reject registration without retaining the visit or
  //    consuming a queue number. The outside patient remains outside scope.
  const session = await prisma.queueSession.findFirstOrThrow({
    where: { doctorId },
  });
  for (const status of ["PAUSED", "CLOSED"]) {
    if (status === "PAUSED") {
      await request(`/doctor/queue-sessions/${session.id}/status`, {
        method: "PATCH",
        headers: secretaryHeaders,
        body: JSON.stringify({ status }),
      });
    } else {
      // Closing is terminal through the public status API. Seed this state
      // directly on the disposable fixture to exercise closed-queue admission.
      await prisma.queueSession.update({ where: { id: session.id }, data: { status } });
    }
    const [usersBeforeBlocked, visitsBeforeBlocked, sessionBeforeBlocked, prioritiesBeforeBlocked] = await Promise.all([
      prisma.user.count(),
      prisma.appointment.count({ where: { doctorId } }),
      prisma.queueSession.findUniqueOrThrow({ where: { id: session.id } }),
      prisma.priorityRequest.count({ where: { appointment: { doctorId } } }),
    ]);
    await assert.rejects(
      request("/doctor/walk-ins", {
        method: "POST",
        headers: secretaryHeaders,
        body: JSON.stringify({
          existingPatientId: blockedPatientUser.patient.id,
          appointmentDate: today,
          priorityCategory: "SENIOR_CITIZEN",
        }),
      }),
      new RegExp(`409:.*${status.toLowerCase()}`),
    );
    assert.equal(await prisma.user.count(), usersBeforeBlocked);
    assert.equal(await prisma.appointment.count({ where: { doctorId } }), visitsBeforeBlocked);
    assert.equal(await prisma.priorityRequest.count({ where: { appointment: { doctorId } } }), prioritiesBeforeBlocked,
      "a rejected queue admission must roll back its approved priority claim");
    const sessionAfterBlocked = await prisma.queueSession.findUniqueOrThrow({ where: { id: session.id } });
    assert.equal(sessionAfterBlocked.lastIssuedNumber, sessionBeforeBlocked.lastIssuedNumber);
    assert.deepEqual(sessionAfterBlocked.scheduleQueueOrder, sessionBeforeBlocked.scheduleQueueOrder);
    if (status === "PAUSED") {
      await request(`/doctor/queue-sessions/${session.id}/status`, {
        method: "PATCH",
        headers: secretaryHeaders,
        body: JSON.stringify({ status: "OPEN" }),
      });
    } else {
      await prisma.queueSession.update({ where: { id: session.id }, data: { status: "OPEN" } });
    }
  }

  // 7 + 8. Role denials. Case 8 pins the secretary-only decision so nobody
  //        silently drops the per-route guard later.
  for (const [label, headers] of [
    ["opd staff", staffHeaders],
    ["doctor", doctorHeaders],
  ]) {
    await assert.rejects(
      request("/doctor/walk-ins", {
        method: "POST",
        headers,
        body: JSON.stringify({
          existingPatientId: patientUser.patient.id,
          appointmentDate: today,
          startTime: "13:00",
          endTime: "13:30",
        }),
      }),
      /403:/,
      `${label} must not reach secretary walk-in registration`,
    );
  }

  // 9. The search reaches outside the assigned doctor -- the deliberate
  //    widening -- but returns a reduced record, and the scoped directory is
  //    unaffected.
  const search = await request(
    `/doctor/walk-in-patients?search=Zzscope${stamp}`,
    { headers: secretaryHeaders },
  );
  assert.equal(search.patients.length, 1);
  const [found] = search.patients;
  assert.equal(found.id, outsidePatientUser.patient.id);
  assert.equal(found.seenByYourDoctor, false);
  assert.equal(found.contactNumberSuffix, `0923${stamp}`.slice(-4));
  for (const leaked of [
    "email",
    "addressLine",
    "visitHistory",
    "latestAppointment",
    "contactNumber",
  ]) {
    assert.equal(
      leaked in found,
      false,
      `walk-in search must not expose ${leaked}`,
    );
  }

  /* 9b. Multi-word terms. The single-token assertions above cannot catch a
     broken tokenizer: "Zzscope..." happens to split into fragments that are
     both substrings of the same last name, so it passes either way. These
     search across the first/last name boundary, which only works when the
     term is split on whitespace. */
  async function searchTerm(term) {
    const result = await request(
      `/doctor/walk-in-patients?search=${encodeURIComponent(term)}`,
      { headers: secretaryHeaders },
    );
    return result.patients;
  }

  const fullName = await searchTerm(`Outside Zzscope${stamp}`);
  assert.equal(fullName.length, 1, "a full name must find the patient");
  assert.equal(fullName[0].id, outsidePatientUser.patient.id);

  const reversedName = await searchTerm(`Zzscope${stamp} Outside`);
  assert.equal(
    reversedName.length,
    1,
    "word order must not matter -- people type names both ways",
  );

  /* Passes before and after the tokenizer fix, so it is not a regression
     catch. It exists to stop a future change flipping the per-token AND to an
     OR, which would quietly turn this scoped lookup into a browsable
     directory. */
  assert.equal(
    (await searchTerm(`Outside Zzznomatch${stamp}`)).length,
    0,
    "every token must match -- more words must narrow, never widen",
  );

  await assert.rejects(
    request("/doctor/walk-in-patients", { headers: secretaryHeaders }),
    /400:/,
    "search term is required -- this endpoint is never a directory",
  );

  const scopedDirectory = await request("/doctor/patients", {
    headers: secretaryHeaders,
  });
  assert.equal(
    scopedDirectory.patients.some(
      (patient) => patient.id === outsidePatientUser.patient.id,
    ),
    false,
    "the scoped patient directory must stay scoped",
  );

  // 11. Audit proves the scoping from the log alone.
  const audit = await prisma.auditTrail.findFirst({
    where: {
      action: "WALK_IN_REGISTERED_BY_SECRETARY",
      entityId: firstWalkIn.appointmentId,
    },
  });
  assert.ok(audit, "secretary walk-ins are audited under their own action");
  assert.equal(audit.actorUserId, secretaryUserId);
  assert.equal(audit.newValues.doctorId, doctorId);
  assert.equal(audit.newValues.patientSource, "EXISTING");

  console.log(
    "Secretary existing-patient walk-ins, forced doctor scoping, and the reduced patient search are correct.",
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    /* Resolve fixtures by email prefix rather than trusting the ids captured
       during the run: if main() throws before they are assigned, the rows
       would leak and pollute later patient searches. */
    const fixtureUsers = await prisma.user.findMany({
      where: {
        email: { startsWith: "secretary-walkin-" },
      },
      select: { id: true },
    });
    const userIds = [
      ...new Set([...createdUserIds, ...fixtureUsers.map((user) => user.id)]),
    ];
    const fixtureDoctors = await prisma.doctor.findMany({
      where: { userId: { in: userIds } },
      select: { id: true },
    });
    const doctorIds = [
      ...new Set([...fixtureDoctors.map((d) => d.id), doctorId, otherDoctorId]),
    ].filter(Boolean);

    await prisma.auditTrail.deleteMany({
      where: { actorUserId: { in: userIds } },
    });
    await prisma.notification.deleteMany({
      where: { userId: { in: userIds } },
    });
    await prisma.priorityRequest.deleteMany({
      where: { OR: [
        { queue: { queueSession: { doctorId: { in: doctorIds } } } },
        { appointment: { doctorId: { in: doctorIds } } },
      ] },
    });
    await prisma.queue.deleteMany({
      where: { queueSession: { doctorId: { in: doctorIds } } },
    });
    await prisma.queueSession.deleteMany({
      where: { doctorId: { in: doctorIds } },
    });
    await prisma.appointment.deleteMany({
      where: { doctorId: { in: doctorIds } },
    });
    await prisma.doctorSchedule.deleteMany({
      where: { doctorId: { in: doctorIds } },
    });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });

    await prisma.$disconnect();
    server?.close();
  });
