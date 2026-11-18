import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import jwt from "jsonwebtoken";
import { app } from "../../src/app.js";
import {
  getBusinessDateText,
  getBusinessTimeText,
} from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
import { env } from "../../src/config/env.js";
import { getSessionVersion } from "../../src/services/authService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { removePriorityDocument } from "../../src/services/priorityDocumentStorageService.js";

const stamp = Date.now().toString().slice(-8);
const patientEmail = `patient-flow-${stamp}@eopd.test`;
const doctorEmail = `doctor-flow-${stamp}@eopd.test`;
const secretaryEmail = `secretary-flow-${stamp}@eopd.test`;
const password = "PatientFlow123!";
const currentTime = getBusinessTimeText();
const currentMinutes = timeToMinutes(currentTime);
const firstSlotStart = Math.min(
  Math.ceil((currentMinutes + 10) / 5) * 5,
  23 * 60 + 30,
);
const secondSlotStart = firstSlotStart + 10;
const scheduleEnd = secondSlotStart + 10;
const appointmentStartTime = minutesToTime(firstSlotStart);
const manualQueueStartTime = currentTime;
const manualQueueEndTime = minutesToTime(
  Math.min(currentMinutes + 5, 23 * 60 + 59),
);
const appointmentDate = getBusinessDateText();
const followingDay = new Date(`${appointmentDate}T00:00:00.000Z`);
followingDay.setUTCDate(followingDay.getUTCDate() + 1);
const nextAppointmentDate = followingDay.toISOString().slice(0, 10);
const pastQueueDate = new Date(`${appointmentDate}T00:00:00.000Z`);
pastQueueDate.setUTCDate(pastQueueDate.getUTCDate() - 3);
const pastQueueDateText = pastQueueDate.toISOString().slice(0, 10);
const dayNames = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];
const clinicDayOrder = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
];

let server;
let baseUrl;
let patientUserId;
let secondPatientUserId;
let incompleteGooglePatientUserId;
let doctorUserId;
let secretaryUserId;
let originalConsultationPriceRule;
let originalScheduleConsultationPriceRule;
let originalMedicalCertificatePriceRule;
let consultationPriceRuleId;
let scheduleConsultationPriceRuleId;
let medicalCertificatePriceRuleId;
const queueSessionIds = [];

function timeToMinutes(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function minutesToTime(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60)
    .toString()
    .padStart(2, "0");
  const minutes = (totalMinutes % 60).toString().padStart(2, "0");
  return `${hours}:${minutes}`;
}

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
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
  const doctorRole = await prisma.role.findUniqueOrThrow({
    where: { code: "DOCTOR" },
  });
  const secretaryRole = await prisma.role.findUniqueOrThrow({
    where: { code: "DOCTOR_SECRETARY" },
  });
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
          firstName: "Flow",
          lastName: "Doctor",
          contactNumber: `0918${stamp}`,
          licenseNumber: `FLOW-${stamp}`,
          specialization: "General Medicine",
          roomNumber: "OPD-1",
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
          employeeNumber: `SEC-FLOW-${stamp}`,
          firstName: "Flow",
          lastName: "Secretary",
          contactNumber: `0916${stamp}`,
        },
      },
    },
  });

  secretaryUserId = secretaryUser.id;

  originalConsultationPriceRule = await prisma.servicePriceRule.findUnique({
    where: { code: "OPD_CONSULTATION" },
  });
  const consultationPriceRule = originalConsultationPriceRule
    ? await prisma.servicePriceRule.update({
        where: { id: originalConsultationPriceRule.id },
        data: {
          name: "OPD consultation",
          description: "Standard outpatient appointment consultation fee.",
          amount: 650,
          isActive: true,
          updatedById: doctorUser.id,
        },
      })
    : await prisma.servicePriceRule.create({
        data: {
          code: "OPD_CONSULTATION",
          name: "OPD consultation",
          description: "Standard outpatient appointment consultation fee.",
          amount: 650,
          isActive: true,
          createdById: doctorUser.id,
          updatedById: doctorUser.id,
        },
      });
  consultationPriceRuleId = consultationPriceRule.id;

  originalScheduleConsultationPriceRule = await prisma.servicePriceRule.findUnique({
    where: { code: "OPD_SCHEDULE_CONSULTATION" },
  });
  const scheduleConsultationPriceRule = originalScheduleConsultationPriceRule
    ? await prisma.servicePriceRule.update({
        where: { id: originalScheduleConsultationPriceRule.id },
        data: {
          name: "By schedule consultation",
          description: "Standard consultation fee for clinic schedule bookings.",
          amount: 450,
          isActive: true,
          updatedById: doctorUser.id,
        },
      })
    : await prisma.servicePriceRule.create({
        data: {
          code: "OPD_SCHEDULE_CONSULTATION",
          name: "By schedule consultation",
          description: "Standard consultation fee for clinic schedule bookings.",
          amount: 450,
          isActive: true,
          createdById: doctorUser.id,
          updatedById: doctorUser.id,
        },
      });
  scheduleConsultationPriceRuleId = scheduleConsultationPriceRule.id;

  originalMedicalCertificatePriceRule = await prisma.servicePriceRule.findUnique({
    where: { code: "REQUEST_MEDICAL_CERTIFICATE" },
  });
  const certificatePriceRule = originalMedicalCertificatePriceRule
    ? await prisma.servicePriceRule.update({
        where: { id: originalMedicalCertificatePriceRule.id },
        data: {
          name: "Medical certificate",
          description: "Fee for preparing a medical certificate request.",
          amount: 125,
          isActive: true,
          updatedById: doctorUser.id,
        },
      })
    : await prisma.servicePriceRule.create({
        data: {
          code: "REQUEST_MEDICAL_CERTIFICATE",
          name: "Medical certificate",
          description: "Fee for preparing a medical certificate request.",
          amount: 125,
          isActive: true,
          createdById: doctorUser.id,
          updatedById: doctorUser.id,
        },
      });
  medicalCertificatePriceRuleId = certificatePriceRule.id;

  // These doctors are inserted directly by the test, bypassing the administrator
  // account workflow that normally seeds their private copies.
  await prisma.doctorServicePriceRule.createMany({
    data: [
      { code: "OPD_CONSULTATION", name: "OPD consultation", amount: 650 },
      { code: "OPD_SCHEDULE_CONSULTATION", name: "By schedule consultation", amount: 450 },
      { code: "REQUEST_MEDICAL_CERTIFICATE", category: "MEDICAL_REQUEST", name: "Medical certificate", amount: 125 },
    ].map((rule) => ({ ...rule, doctorId: doctorUser.doctor.id, createdById: doctorUser.id, updatedById: doctorUser.id })),
  });

  await prisma.doctorSchedule.createMany({
    data: [
      new Date(`${appointmentDate}T00:00:00.000Z`),
      followingDay,
    ].map((scheduleDate) => ({
      doctorId: doctorUser.doctor.id,
      dayOfWeek: dayNames[scheduleDate.getUTCDay()],
      startTime: appointmentStartTime,
      endTime: minutesToTime(scheduleEnd),
      patientBookingOpensAt: "00:00",
      slotDurationMinutes: 10,
      maxPatients: 2,
      effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      createdById: doctorUser.id,
    })),
  });

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  const signup = await request("/auth/signup", {
    method: "POST",
    body: JSON.stringify({
      firstName: "Flow",
      middleName: "Middle",
      lastName: "Patient",
      suffix: "",
      contactNumber: `091${stamp}`,
      addressLine: "Balayan, Batangas",
      city: "Balayan",
      province: "Batangas",
      postalCode: "4213",
      dateOfBirth: "1995-05-15",
      email: patientEmail,
      password,
      termsAccepted: true,
    }),
  });

  patientUserId = signup.user.id;
  assert.equal(signup.user.displayName, "Flow Patient");
  assert.equal(signup.user.firstName, "Flow");
  assert.equal(signup.user.lastName, "Patient");
  const authHeaders = { Authorization: `Bearer ${signup.accessToken}` };

  const patientRecord = await prisma.patient.findUniqueOrThrow({
    where: { userId: patientUserId },
    select: { id: true },
  });
  const staleAppointment = await prisma.appointment.create({
    data: {
      patientId: patientRecord.id,
      doctorId: doctorUser.doctor.id,
      appointmentDate: pastQueueDate,
      startTime: "07:00",
      endTime: "07:10",
      reasonForVisit: "Past queue should only appear in history",
      source: "ONLINE",
      status: "IN_QUEUE",
      bookedById: patientUserId,
      reviewedById: secretaryUserId,
      reviewedAt: new Date(),
      confirmedAt: new Date(),
      checkedInAt: new Date(),
    },
  });
  const staleQueueSession = await prisma.queueSession.create({
    data: {
      doctorId: doctorUser.doctor.id,
      queueDate: pastQueueDate,
      status: "OPEN",
      lastIssuedNumber: 1,
      currentlyServingNumber: 1,
      openedById: secretaryUserId,
    },
  });
  queueSessionIds.push(staleQueueSession.id);
  await prisma.queue.create({
    data: {
      queueSessionId: staleQueueSession.id,
      appointmentId: staleAppointment.id,
      patientId: patientRecord.id,
      queueNumber: 1,
      status: "CALLED",
      createdById: secretaryUserId,
      calledAt: new Date(),
    },
  });

  const patientRole = await prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } });
  const incompletePatient = await prisma.user.create({ data: {
    email: `patient-flow-incomplete-${stamp}@eopd.test`,
    roleId: patientRole.id,
    termsAcceptedAt: new Date(), termsVersion: "1.0",
  } });
  incompleteGooglePatientUserId = incompletePatient.id;
  assert.equal(await prisma.patient.findUnique({ where: { userId: incompletePatient.id } }), null);
  const incompletePatientToken = jwt.sign({
    role: "PATIENT", sessionVersion: getSessionVersion(null),
  }, env.JWT_SECRET, { subject: incompletePatient.id, expiresIn: "1h" });

  const incompleteGoogleHeaders = {
    Authorization: `Bearer ${incompletePatientToken}`,
  };
  const incompleteProfile = await request("/patient/profile", {
    headers: incompleteGoogleHeaders,
  });
  assert.equal(incompleteProfile.profile.needsCompletion, true);
  await assert.rejects(
    request("/dashboard/patient", { headers: incompleteGoogleHeaders }),
    /403: Complete your patient profile before continuing\./,
  );
  const completedGoogleProfile = await request("/patient/profile", {
    method: "PUT",
    headers: incompleteGoogleHeaders,
    body: JSON.stringify({
      ...incompleteProfile.profile,
      firstName: "Google",
      middleName: "",
      lastName: "Patient",
      suffix: "",
      contactNumber: `092${stamp}`,
      addressLine: "Existing Patient Address",
      city: "Balayan",
      province: "Batangas",
      postalCode: "4213",
      dateOfBirth: "1992-03-20",
      isExistingHospitalPatient: true,
      lastHospitalVisitDate: "2025-03-12",
      previousHospitalDoctor: "Dr. Maria Santos",
    }),
  });
  assert.equal(completedGoogleProfile.profile.needsCompletion, undefined);
  assert.equal(completedGoogleProfile.profile.isExistingHospitalPatient, true);
  assert.equal(completedGoogleProfile.profile.lastHospitalVisitDate, "2025-03-12");
  assert.equal(
    completedGoogleProfile.profile.previousHospitalDoctor,
    "Dr. Maria Santos",
  );
  const completedGoogleDashboard = await request("/dashboard/patient", {
    headers: incompleteGoogleHeaders,
  });
  assert.equal(
    completedGoogleDashboard.message,
    "Patient dashboard access granted.",
  );

  const profile = await request("/patient/profile", { headers: authHeaders });
  assert.equal(profile.profile.city, "Balayan");

  const updatedProfile = await request("/patient/profile", {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify({
      ...profile.profile,
      city: "Balayan Municipality",
      priorityCategory: "SENIOR_CITIZEN",
    }),
  });
  assert.equal(updatedProfile.profile.city, "Balayan Municipality");
  assert.equal(updatedProfile.profile.priorityCategory, "");
  const ignoredProfilePriority = await request("/patient/profile", {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify({
      ...updatedProfile.profile,
      priorityCategory: "VIP",
    }),
  });
  assert.equal(ignoredProfilePriority.profile.priorityCategory, "");

  const doctors = await request("/doctors", { headers: authHeaders });
  assert.equal(doctors.doctors.length >= 1, true);
  const listedDoctor = doctors.doctors.find(
    (doctor) => doctor.id === doctorUser.doctor.id,
  );
  const expectedClinicDays = [
    dayNames[new Date(`${appointmentDate}T00:00:00.000Z`).getUTCDay()],
    dayNames[followingDay.getUTCDay()],
  ].sort(
    (left, right) =>
      clinicDayOrder.indexOf(left) - clinicDayOrder.indexOf(right),
  );
  assert.deepEqual(listedDoctor.clinicDays, expectedClinicDays);
  assert.deepEqual(
    listedDoctor.clinicSchedule.map(({ dayOfWeek, bookingOpensAt }) => ({ dayOfWeek, bookingOpensAt })),
    expectedClinicDays.map((dayOfWeek) => ({
      dayOfWeek,
      bookingOpensAt: "00:00",
    })),
  );
  assert.ok(listedDoctor.clinicSchedule.every((schedule) => schedule.sessions.length > 0));
  assert.equal(listedDoctor.consultationPriceRule.code, "OPD_CONSULTATION");
  assert.equal(listedDoctor.consultationPriceRule.amount, 650);
  assert.equal(
    listedDoctor.scheduleConsultationPriceRule.code,
    "OPD_SCHEDULE_CONSULTATION",
  );
  assert.equal(listedDoctor.scheduleConsultationPriceRule.amount, 450);

  const availability = await request(
    `/doctors/${doctorUser.doctor.id}/availability?date=${appointmentDate}`,
    { headers: authHeaders },
  );
  assert.equal(availability.bookingStatus, "OPEN");
  assert.equal(availability.slots[0].startTime, appointmentStartTime);

  const monthlyAvailability = await request(
    `/doctors/${doctorUser.doctor.id}/monthly-availability?month=${appointmentDate.slice(0, 7)}`,
    { headers: authHeaders },
  );
  const highlightedDate = monthlyAvailability.days.find(
    (day) => day.date === appointmentDate,
  );
  assert.equal(highlightedDate.available, true);
  assert.equal(highlightedDate.slotCount, 2);

  await assert.rejects(
    () =>
      request("/patient/appointments", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          doctorId: doctorUser.doctor.id,
          appointmentDate,
          startTime: appointmentStartTime,
          reasonForVisit: "",
        }),
      }),
    /400: Please check the submitted information\./,
  );

  const priorityBooking = new FormData();
  for (const [name, value] of Object.entries({
    doctorId: doctorUser.doctor.id, appointmentDate, bookingPath: "SCHEDULE",
    reasonForVisit: "General outpatient consultation", priorityCategory: "SENIOR_CITIZEN",
  })) priorityBooking.append(name, value);
  priorityBooking.append("priorityId", new Blob(["%PDF-1.4\nFictional priority ID for an isolated integration test."], { type: "application/pdf" }), "synthetic-priority-id.pdf");
  const booking = await request("/patient/appointments", {
    method: "POST",
    headers: authHeaders,
    body: priorityBooking,
  });
  assert.equal(booking.appointment.status, "IN_QUEUE");
  assert.equal(booking.appointment.bookingPath, "SCHEDULE");
  assert.equal(booking.appointment.queue.queueNumber, 1);
  const declaredPriorityClaim = await prisma.priorityRequest.findUniqueOrThrow({
    where: { appointmentId: booking.appointment.id },
  });
  assert.equal(declaredPriorityClaim.category, "SENIOR_CITIZEN");
  assert.equal(declaredPriorityClaim.status, "PENDING");
  assert.ok(declaredPriorityClaim.queueEntryId);
  assert.equal(declaredPriorityClaim.documentFileName, "synthetic-priority-id.pdf");

  const secondPatientSignup = await request("/auth/signup", {
    method: "POST",
    body: JSON.stringify({
      firstName: "Second",
      lastName: "Patient",
      contactNumber: `0915${stamp}`,
      addressLine: "Balayan, Batangas",
      city: "Balayan",
      province: "Batangas",
      postalCode: "4213",
      dateOfBirth: "1992-08-20",
      email: `patient-flow-second-${stamp}@eopd.test`,
      password,
      termsAccepted: true,
    }),
  });
  secondPatientUserId = secondPatientSignup.user.id;
  const secondBooking = await request("/patient/appointments", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secondPatientSignup.accessToken}`,
    },
    body: JSON.stringify({
      doctorId: doctorUser.doctor.id,
      appointmentDate,
      bookingPath: "SCHEDULE",
      reasonForVisit: "Second clinic arrival",
    }),
  });
  assert.equal(secondBooking.appointment.status, "IN_QUEUE");
  assert.equal(secondBooking.appointment.queue.queueNumber, 2);
  assert.equal(
    await prisma.priorityRequest.count({
      where: { appointmentId: secondBooking.appointment.id },
    }),
    0,
  );

  await assert.rejects(
    () =>
      request("/patient/appointments", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          doctorId: doctorUser.doctor.id,
          appointmentDate,
          startTime: "15:00",
          bookingPath: "APPOINTMENT",
          reasonForVisit: "Appointment request on a clinic-list day",
        }),
      }),
    /409: The doctor does not accept appointment requests on this date\./,
  );

  await assert.rejects(
    () =>
      request("/patient/appointments", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          doctorId: doctorUser.doctor.id,
          appointmentDate: nextAppointmentDate,
          startTime: appointmentStartTime,
          reasonForVisit: "Follow-up outpatient consultation",
        }),
      }),
    /409: Registration opens on the clinic day only\./,
  );

  /* Opening the by-appointment path is entirely a matter of adding a window
   * whose bookingMethod serves appointments on that weekday. */
  await assert.rejects(
    () =>
      request("/patient/appointments", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          doctorId: doctorUser.doctor.id,
          appointmentDate: nextAppointmentDate,
          startTime: "15:00",
          bookingPath: "APPOINTMENT",
          reasonForVisit: "Request before any appointment window exists",
        }),
      }),
    /409: The doctor does not accept appointment requests on this date./,
  );

  await prisma.doctorSchedule.create({
    data: {
      doctorId: doctorUser.doctor.id,
      dayOfWeek: dayNames[followingDay.getUTCDay()],
      startTime: "14:00",
      endTime: "17:00",
      patientBookingOpensAt: "00:00",
      bookingMethod: "APPOINTMENT",
      slotDurationMinutes: 30,
      maxPatients: 2,
      effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      createdById: doctorUser.id,
    },
  });

  // A time outside the configured window is refused before it reaches review.
  await assert.rejects(
    () =>
      request("/patient/appointments", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          doctorId: doctorUser.doctor.id,
          appointmentDate: nextAppointmentDate,
          startTime: "09:00",
          bookingPath: "APPOINTMENT",
          reasonForVisit: "Request outside the appointment window",
        }),
      }),
    /409: Select a time inside the appointment hours for this date/,
  );

  // The appointment window must not generate clinic-list slots.
  const appointmentDayAvailability = await request(
    `/doctors/${doctorUser.doctor.id}/availability?date=${nextAppointmentDate}`,
    { headers: authHeaders },
  );
  assert.ok(appointmentDayAvailability.methods.includes("APPOINTMENT"));
  assert.deepEqual(appointmentDayAvailability.appointmentWindows, [
    { startTime: "14:00", endTime: "17:00", slotDurationMinutes: 30 },
  ]);

  const bothModeBooking = await request("/patient/appointments", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      doctorId: doctorUser.doctor.id,
      appointmentDate: nextAppointmentDate,
      startTime: "15:00",
      bookingPath: "APPOINTMENT",
      reasonForVisit: "Preferred appointment request",
    }),
  });
  assert.equal(bothModeBooking.appointment.status, "CONFIRMED");
  assert.equal(bothModeBooking.appointment.startTime, "15:00");
  assert.equal(bothModeBooking.appointment.endTime, "15:30");

  await assert.rejects(
    () =>
      request("/patient/appointments", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          doctorId: doctorUser.doctor.id,
          appointmentDate,
          bookingPath: "SCHEDULE",
          reasonForVisit: "Duplicate clinic-list request",
        }),
      }),
    /409: You already have a visit on this date\. You can book another day\./,
  );

  const appointments = await request("/patient/appointments", {
    headers: authHeaders,
  });
  assert.equal(appointments.appointments[0].id, bothModeBooking.appointment.id);
  assert.ok(appointments.appointments[0].createdAt);
  const staleListedAppointment = appointments.appointments.find(
    (appointment) => appointment.id === staleAppointment.id,
  );
  assert.equal(staleListedAppointment.appointmentDate, pastQueueDateText);
  assert.equal(staleListedAppointment.queue.queueNumber, 1);
  assert.equal(staleListedAppointment.queue.status, "SKIPPED");
  assert.equal(staleListedAppointment.status, "NO_SHOW");
  const listedAppointment = appointments.appointments.find(
    (appointment) => appointment.id === booking.appointment.id,
  );
  assert.equal(listedAppointment.status, "IN_QUEUE");
  assert.equal(listedAppointment.queue.queueNumber, 1);

  const expiredQueueSession = await prisma.queueSession.findUniqueOrThrow({
    where: { id: staleQueueSession.id },
  });
  assert.equal(expiredQueueSession.currentlyServingNumber, null);

  const queue = await request("/patient/queue", { headers: authHeaders });
  assert.equal(queue.queues.length, 1);
  assert.equal(queue.queues[0].queueNumber, 1);
  assert.deepEqual(queue.queues[0].priority, {
    category: "SENIOR_CITIZEN",
    verificationStatus: "PENDING",
  });

  const secretaryLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: secretaryEmail, password }),
  });
  const secretaryHeaders = {
    Authorization: `Bearer ${secretaryLogin.accessToken}`,
  };

  const secondPatientRecord = await prisma.patient.findUniqueOrThrow({
    where: { userId: secondPatientUserId },
  });
  const concurrentReviewAppointment = await prisma.appointment.create({
    data: {
      patientId: secondPatientRecord.id,
      doctorId: doctorUser.doctor.id,
      appointmentDate: followingDay,
      startTime: "16:00",
      endTime: "16:30",
      reasonForVisit: "Retired review transition check",
      source: "ONLINE",
      bookingPath: "APPOINTMENT",
      status: "CONFIRMED",
      bookedById: secondPatientUserId,
    },
  });
  const concurrentReviews = await Promise.allSettled([
    request(`/doctor/appointments/${concurrentReviewAppointment.id}/review`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "CONFIRMED" }),
    }),
    request(`/doctor/appointments/${concurrentReviewAppointment.id}/review`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({
        status: "REJECTED",
        rejectionReason: "Conflicting review regression check",
      }),
    }),
  ]);
  const successfulReviews = concurrentReviews.filter(
    (result) => result.status === "fulfilled",
  );
  assert.equal(successfulReviews.length, 0);
  assert.ok(concurrentReviews.every((result) => result.status === "rejected" && /410:/.test(result.reason.message)));
  const savedConcurrentReview = await prisma.appointment.findUniqueOrThrow({
    where: { id: concurrentReviewAppointment.id },
  });
  assert.equal(
    savedConcurrentReview.status,
    "CONFIRMED",
  );

  const sameDayAppointmentRequest = await prisma.appointment.create({
    data: {
      patientId: secondPatientRecord.id,
      doctorId: doctorUser.doctor.id,
      appointmentDate: new Date(`${appointmentDate}T00:00:00.000Z`),
      startTime: manualQueueStartTime,
      endTime: manualQueueEndTime,
      reasonForVisit: "Same-day confirmed booking must wait for check-in",
      source: "ONLINE",
      bookingPath: "APPOINTMENT",
      status: "CONFIRMED",
      bookedById: secondPatientUserId,
    },
  });

  const doctorLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: doctorEmail, password }),
  });
  await assert.rejects(
    request(`/doctor/appointments/${sameDayAppointmentRequest.id}/review`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${doctorLogin.accessToken}` },
      body: JSON.stringify({ status: "CONFIRMED" }),
    }),
    /403:/,
  );

  await assert.rejects(request(`/doctor/appointments/${sameDayAppointmentRequest.id}/review`, {
    method: "PATCH", headers: secretaryHeaders, body: JSON.stringify({ status: "CONFIRMED" }),
  }), /410:/);
  assert.equal(await prisma.queue.count({ where: { appointmentId: sameDayAppointmentRequest.id } }), 0);

  const pendingPriorityClaims = await request(
    "/doctor/priority-requests?status=PENDING",
    { headers: secretaryHeaders },
  );
  assert.ok(
    pendingPriorityClaims.requests.some(
      (claim) => claim.id === declaredPriorityClaim.id,
    ),
  );
  await request(`/doctor/priority-requests/${declaredPriorityClaim.id}/verify`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ status: "APPROVED" }),
  });
  const priorityNotification = await prisma.notification.findFirst({
    where: {
      userId: patientUserId,
      queueEntryId: declaredPriorityClaim.queueEntryId,
      title: "Priority approved",
    },
  });
  assert.ok(priorityNotification);
  const queueAfterPriority = await request("/patient/queue", {
    headers: authHeaders,
  });
  assert.equal(
    queueAfterPriority.queues[0].priority.verificationStatus,
    "APPROVED",
  );

  assert.equal(bothModeBooking.appointment.status, "CONFIRMED");
  assert.equal(bothModeBooking.appointment.queue, null);
  await assert.rejects(
    () =>
      request(`/doctor/appointments/${bothModeBooking.appointment.id}/queue`, {
        method: "POST",
        headers: secretaryHeaders,
      }),
    /409: Patients can only be checked in on the appointment date\./,
  );

  const assignedQueue = await prisma.queue.findUniqueOrThrow({
    where: { appointmentId: booking.appointment.id },
    select: { queueSessionId: true },
  });
  queueSessionIds.push(assignedQueue.queueSessionId);

  const queueAfterBooking = await request("/patient/queue", {
    headers: authHeaders,
  });
  assert.equal(queueAfterBooking.queues.length, 1);
  assert.equal(queueAfterBooking.queues[0].queueNumber, 1);

  const manualQueueAppointment = await prisma.appointment.create({
    data: {
      patientId: patientRecord.id,
      doctorId: doctorUser.doctor.id,
      appointmentDate: new Date(`${appointmentDate}T00:00:00.000Z`),
      startTime: manualQueueStartTime,
      endTime: manualQueueEndTime,
      reasonForVisit: "Secretary queue assignment check",
      source: "ONLINE",
      status: "CONFIRMED",
      bookedById: patientUserId,
      reviewedById: secretaryUserId,
      reviewedAt: new Date(),
      confirmedAt: new Date(),
    },
  });
  const manuallyQueuedAppointment = await request(
    `/doctor/appointments/${manualQueueAppointment.id}/queue`,
    {
      method: "POST",
      headers: secretaryHeaders,
    },
  );
  assert.equal(manuallyQueuedAppointment.appointment.status, "IN_QUEUE");
  assert.equal(manuallyQueuedAppointment.appointment.queue.queueNumber, 3);
  assert.ok(
    await prisma.appointment.findFirst({
      where: { id: manualQueueAppointment.id, checkedInAt: { not: null } },
    }),
  );
  const manuallyAssignedQueue = await prisma.queue.findUniqueOrThrow({
    where: { appointmentId: manualQueueAppointment.id },
    select: { queueSessionId: true },
  });
  assert.ok(
    await prisma.auditTrail.findFirst({
      where: {
        actorUserId: secretaryUserId,
        action: "APPOINTMENT_CHECKED_IN",
        entityType: "QUEUE",
        entityId: manuallyQueuedAppointment.appointment.queue.id,
      },
    }),
  );
  queueSessionIds.push(manuallyAssignedQueue.queueSessionId);

  /* Dated yesterday on purpose. This appointment exists only so an unposted
     bill can hang off it; nothing asserts on its date or time. Dated today with
     a hardcoded 22:45 it collided with the slot the scheduler picks whenever
     this suite runs between 22:31 and 22:35 -- firstSlotStart lands on 22:45
     then, and the unique key is (patient, doctor, date, startTime). */
  const draftBillingDate = new Date(`${appointmentDate}T00:00:00.000Z`);
  draftBillingDate.setUTCDate(draftBillingDate.getUTCDate() - 1);
  const draftBillingAppointment = await prisma.appointment.create({
    data: {
      patientId: patientRecord.id,
      doctorId: doctorUser.doctor.id,
      appointmentDate: draftBillingDate,
      startTime: "22:45",
      endTime: "23:15",
      reasonForVisit: "Draft billing visibility check",
      source: "ONLINE",
      status: "COMPLETED",
      bookedById: patientUserId,
      reviewedById: secretaryUserId,
      reviewedAt: new Date(),
      confirmedAt: new Date(),
      completedAt: new Date(),
    },
  });
  const draftPaymentRecord = await prisma.paymentRecord.create({
    data: {
      appointmentId: draftBillingAppointment.id,
      subtotal: 1000,
      totalDiscount: 0,
      amountDue: 1000,
      amountPaid: 0,
      method: "CASH",
      status: "UNPAID",
      recordedById: null,
      isPosted: false,
    },
  });

  const paymentRecord = await prisma.paymentRecord.create({
    data: {
      appointmentId: booking.appointment.id,
      subtotal: 750,
      totalDiscount: 50,
      amountDue: 700,
      amountPaid: 0,
      method: "ONLINE",
      status: "UNPAID",
      recordedById: secretaryUserId,
      isPosted: true,
    },
  });

  const payments = await request("/patient/payments", {
    headers: authHeaders,
  });
  assert.equal(payments.payments[0].id, paymentRecord.id);
  assert.equal(payments.payments[0].amountDue, 700);
  assert.equal(
    payments.payments.some((payment) => payment.id === draftPaymentRecord.id),
    false,
  );

  if (!process.env.PAYMONGO_SECRET_KEY) {
    await assert.rejects(
      () =>
        request(`/patient/payments/${paymentRecord.id}/paymongo-checkout`, {
          method: "POST",
          headers: authHeaders,
        }),
      /503: Online payment is not configured yet\. Add the payment gateway keys first\./,
    );
    const unchangedBill = await prisma.paymentRecord.findUniqueOrThrow({
      where: { id: paymentRecord.id },
    });
    assert.equal(unchangedBill.gatewayOperationToken, null);
    assert.equal(
      await prisma.paymentCheckoutSession.count({
        where: { paymentId: paymentRecord.id },
      }),
      0,
    );
  }

  await assert.rejects(
    () =>
      request(`/patient/payments/${draftPaymentRecord.id}/pay`, {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({
          amountPaid: 1000,
          method: "E_WALLET",
          paymentProvider: "GCash",
          externalReference: `DRAFT-PAY-${stamp}`,
        }),
      }),
    /404: Payment record not found\./,
  );

  const onsiteRequest = await request(
    `/patient/payments/${paymentRecord.id}/pay`,
    {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        amountPaid: 0,
        method: "CASH",
        paymentProvider: "",
        externalReference: "",
      }),
    },
  );
  assert.equal(onsiteRequest.payment.status, "UNPAID");
  assert.equal(onsiteRequest.payment.amountPaid, 0);
  assert.ok(onsiteRequest.payment.onsitePaymentRequestedAt);

  const paymentsAfterOnsiteRequest = await request("/patient/payments", {
    headers: authHeaders,
  });
  assert.ok(paymentsAfterOnsiteRequest.payments[0].onsitePaymentRequestedAt);
  // The secretary worklist holds bills for completed visits only, because
  // appointment payments happen after consultation. This visit is still in the
  // queue, so its bill must stay out of the worklist even with an onsite request.
  const secretaryPaymentWorklist = await request(
    "/doctor/payments?status=UNPAID",
    { headers: secretaryHeaders },
  );
  assert.equal(
    secretaryPaymentWorklist.payments.some(
      (payment) => payment.id === paymentRecord.id,
    ),
    false,
  );

  // A completed visit with a posted bill and an onsite request must appear.
  const completedWorklistDate = new Date(`${appointmentDate}T00:00:00.000Z`);
  completedWorklistDate.setUTCDate(completedWorklistDate.getUTCDate() - 2);
  const completedWorklistAppointment = await prisma.appointment.create({
    data: {
      patientId: patientRecord.id,
      doctorId: doctorUser.doctor.id,
      appointmentDate: completedWorklistDate,
      startTime: "08:30",
      endTime: "09:00",
      reasonForVisit: "Completed visit worklist check",
      source: "ONLINE",
      status: "COMPLETED",
      bookedById: patientUserId,
      reviewedById: secretaryUserId,
      reviewedAt: new Date(),
      confirmedAt: new Date(),
      completedAt: new Date(),
    },
  });
  const completedWorklistPayment = await prisma.paymentRecord.create({
    data: {
      appointmentId: completedWorklistAppointment.id,
      subtotal: 500,
      totalDiscount: 0,
      amountDue: 500,
      amountPaid: 0,
      method: "CASH",
      status: "UNPAID",
      recordedById: secretaryUserId,
      isPosted: true,
      onsitePaymentRequestedAt: new Date(),
    },
  });
  const completedWorklist = await request(
    "/doctor/payments?status=UNPAID",
    { headers: secretaryHeaders },
  );
  assert.equal(
    completedWorklist.payments.some(
      (payment) =>
        payment.id === completedWorklistPayment.id && payment.onsitePaymentRequestedAt,
    ),
    true,
  );

  const onlinePaymentChoice = await request(
    `/patient/payments/${paymentRecord.id}/pay`,
    {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        amountPaid: 0,
        method: "ONLINE",
        paymentProvider: "",
        externalReference: "",
      }),
    },
  );
  assert.equal(onlinePaymentChoice.payment.status, "UNPAID");
  assert.equal(onlinePaymentChoice.payment.method, "ONLINE");
  assert.equal(onlinePaymentChoice.payment.onsitePaymentRequestedAt, null);

  const secretaryWorklistAfterOnlineChoice = await request(
    "/doctor/payments?status=UNPAID",
    { headers: secretaryHeaders },
  );
  assert.equal(
    secretaryWorklistAfterOnlineChoice.payments.some(
      (payment) =>
        payment.id === paymentRecord.id && payment.onsitePaymentRequestedAt,
    ),
    false,
  );

  const onlineSyncAppointment = await prisma.appointment.create({
    data: {
      patientId: patientRecord.id,
      doctorId: doctorUser.doctor.id,
      appointmentDate: pastQueueDate,
      startTime: "23:15",
      endTime: "23:45",
      reasonForVisit: "Online payment sync check",
      source: "ONLINE",
      status: "COMPLETED",
      bookedById: patientUserId,
      reviewedById: secretaryUserId,
      reviewedAt: new Date(),
      confirmedAt: new Date(),
      completedAt: new Date(),
    },
  });
  const onlineSyncPayment = await prisma.paymentRecord.create({
    data: {
      appointmentId: onlineSyncAppointment.id,
      subtotal: 125,
      totalDiscount: 0,
      amountDue: 125,
      amountPaid: 0,
      method: "ONLINE",
      status: "UNPAID",
      recordedById: secretaryUserId,
      isPosted: true,
      paymongoCheckoutSessionId: `cs_patient_flow_${stamp}`,
      paymongoStatus: "active",
    },
  });
  await prisma.paymentCheckoutSession.create({
    data: {
      paymentId: onlineSyncPayment.id,
      gatewaySessionId: onlineSyncPayment.paymongoCheckoutSessionId,
      expectedAmountCentavos: 12500,
      expectedCurrency: "PHP",
      billRevision: onlineSyncPayment.billRevision,
      lifecycle: "ACTIVE",
    },
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url).includes(onlineSyncPayment.paymongoCheckoutSessionId)) {
      return new Response(
        JSON.stringify({
          data: {
            id: onlineSyncPayment.paymongoCheckoutSessionId,
            type: "checkout_session",
            attributes: {
              status: "active",
              metadata: {
                payment_record_id: onlineSyncPayment.id,
                patient_id: patientRecord.id,
              },
              payment_intent: {
                attributes: {
                  status: "succeeded",
                  payments: [
                    {
                      id: `pay_patient_flow_${stamp}`,
                      type: "payment",
                      attributes: {
                        amount: 12500,
                        currency: "PHP",
                        paid_at: Math.floor(Date.now() / 1000),
                        payment_intent_id: `pi_patient_flow_${stamp}`,
                        source: { type: "gcash" },
                        status: "paid",
                      },
                    },
                  ],
                },
              },
            },
          },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    return originalFetch(url, options);
  };
  try {
    const syncRequest = () => request(
      `/patient/payments/${onlineSyncPayment.id}/online-payment-sync`,
      { method: "POST", headers: authHeaders },
    );
    if (!process.env.PAYMONGO_SECRET_KEY) {
      await assert.rejects(
        syncRequest,
        /503: Online payment is not configured yet\. Add the payment gateway keys first\./,
      );
      assert.equal(
        (await prisma.paymentRecord.findUniqueOrThrow({
          where: { id: onlineSyncPayment.id },
        })).status,
        "UNPAID",
      );
    } else {
      const syncedPayment = await syncRequest();
      assert.equal(syncedPayment.payment.status, "VERIFIED");
      assert.equal(syncedPayment.payment.amountPaid, 125);
      assert.equal(syncedPayment.payment.method, "E_WALLET");
    }
  } finally {
    globalThis.fetch = originalFetch;
  }

  const medicalRequestPrices = await request(
    "/patient/medical-request-price-rules",
    {
      headers: authHeaders,
    },
  );
  const certificatePrice = medicalRequestPrices.priceRules.find(
    (entry) => entry.requestType === "MEDICAL_CERTIFICATE",
  );
  assert.equal(certificatePrice.priceRule.amount, 125);

  await assert.rejects(
    () =>
      request("/patient/medical-requests", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          appointmentId: draftBillingAppointment.id,
          requestType: "MEDICAL_CERTIFICATE",
          purpose: "School requirement",
          details: "This should not accept an unsupported delivery choice.",
          deliveryMethod: "EMAIL",
        }),
      }),
    /400:/,
  );

  await assert.rejects(
    request(`/patient/payments/${paymentRecord.id}/pay`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        amountPaid: 700,
        method: "E_WALLET",
        paymentProvider: "GCash",
        externalReference: `PAY-${stamp}`,
      }),
    }),
    /409: Patients can only choose online payment or cash onsite\./,
  );

  const medicalRequest = await request("/patient/medical-requests", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      appointmentId: draftBillingAppointment.id,
      requestType: "MEDICAL_CERTIFICATE",
      purpose: "School requirement",
      details: "Please prepare a certificate for this OPD visit.",
      deliveryMethod: "HOSPITAL_PICKUP",
    }),
  });
  assert.equal(medicalRequest.request.status, "PENDING");
  assert.equal(medicalRequest.request.deliveryMethod, "HOSPITAL_PICKUP");
  assert.equal(medicalRequest.request.appointment.id, draftBillingAppointment.id);
  assert.equal(medicalRequest.request.priceRule.amount, 125);
  assert.equal(medicalRequest.request.payment.status, "UNPAID");
  assert.equal(medicalRequest.request.payment.isPosted, false);

  const medicalRequests = await request("/patient/medical-requests", {
    headers: authHeaders,
  });
  const listedMedicalRequest = medicalRequests.requests.find(
    (requestRecord) => requestRecord.id === medicalRequest.request.id,
  );
  assert.equal(Boolean(listedMedicalRequest), true);
  assert.equal(listedMedicalRequest.priceRule.amount, 125);

  const cancelledMedicalRequest = await request(
    `/patient/medical-requests/${medicalRequest.request.id}/cancel`,
    {
      method: "PATCH",
      headers: authHeaders,
    },
  );
  assert.equal(cancelledMedicalRequest.request.status, "CANCELLED");

  const cancellation = await request(
    `/patient/appointments/${booking.appointment.id}/cancel`,
    {
      method: "PATCH",
      headers: authHeaders,
    },
  );
  assert.equal(cancellation.appointment.status, "CANCELLED");

  const passwordReset = await request("/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email: patientEmail }),
  });
  const newPassword = "PatientFlow456!";
  await request("/auth/reset-password", {
    method: "POST",
    body: JSON.stringify({
      token: passwordReset.resetToken,
      password: newPassword,
    }),
  });
  await assert.rejects(
    request("/patient/profile", { headers: authHeaders }),
    /401: Your session is invalid or expired/,
  );

  const newLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: patientEmail, password: newPassword }),
  });
  const newAuthHeaders = {
    Authorization: `Bearer ${newLogin.accessToken}`,
  };
  await prisma.user.update({
    where: { id: patientUserId },
    data: { status: "SUSPENDED" },
  });
  await assert.rejects(
    request("/patient/profile", { headers: newAuthHeaders }),
    /401: Your session is invalid or expired/,
  );

  console.log(
    "Patient profile, automatic clinic queueing, appointment expiry, medical requests, cancellation, and queue viewing are correct.",
  );
} finally {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  if (doctorUserId) {
    const priorityDocuments = await prisma.priorityRequest.findMany({
      where: { appointment: { doctor: { userId: doctorUserId } } }, select: { documentStoragePath: true },
    });
    for (const document of priorityDocuments) await removePriorityDocument(document.documentStoragePath);
  }

  const fixtureQueueSessions = doctorUserId
    ? await prisma.queueSession.findMany({
        where: { doctor: { userId: doctorUserId } },
        select: { id: true },
      })
    : [];
  const allQueueSessionIds = [
    ...new Set([...queueSessionIds, ...fixtureQueueSessions.map((session) => session.id)]),
  ];
  if (allQueueSessionIds.length > 0) {
    await prisma.queue.deleteMany({
      where: { queueSessionId: { in: allQueueSessionIds } },
    });
    await prisma.queueSession.deleteMany({
      where: { id: { in: allQueueSessionIds } },
    });
  }

  if (patientUserId) {
    await prisma.notification.deleteMany({
      where: { userId: patientUserId },
    });
    const patient = await prisma.patient.findUnique({
      where: { userId: patientUserId },
      select: { id: true },
    });
    if (patient) {
      await prisma.medicalRequest.deleteMany({
        where: { patientId: patient.id },
      });
    }
  }

  const appointmentFilters = [];
  if (patientUserId) {
    appointmentFilters.push({ bookedById: patientUserId });
  }
  if (secondPatientUserId) {
    appointmentFilters.push({ bookedById: secondPatientUserId });
  }
  if (doctorUserId) {
    appointmentFilters.push({ doctor: { userId: doctorUserId } });
  }
  if (appointmentFilters.length > 0) {
    await prisma.appointment.deleteMany({
      where: { OR: appointmentFilters },
    });
  }

  if (patientUserId) {
    await prisma.user.deleteMany({ where: { id: patientUserId } });
  }

  if (secondPatientUserId) {
    await prisma.user.deleteMany({ where: { id: secondPatientUserId } });
  }

  if (incompleteGooglePatientUserId) {
    await prisma.user.deleteMany({ where: { id: incompleteGooglePatientUserId } });
  }

  if (secretaryUserId) {
    await prisma.user.deleteMany({ where: { id: secretaryUserId } });
  }

  if (doctorUserId) {
    if (consultationPriceRuleId) {
      if (originalConsultationPriceRule) {
        await prisma.servicePriceRule.update({
          where: { id: originalConsultationPriceRule.id },
          data: {
            name: originalConsultationPriceRule.name,
            description: originalConsultationPriceRule.description,
            amount: originalConsultationPriceRule.amount,
            isActive: originalConsultationPriceRule.isActive,
            updatedById: originalConsultationPriceRule.updatedById,
          },
        });
      } else {
        await prisma.servicePriceRule.deleteMany({
          where: { id: consultationPriceRuleId },
        });
      }
    }

    if (scheduleConsultationPriceRuleId) {
      if (originalScheduleConsultationPriceRule) {
        await prisma.servicePriceRule.update({
          where: { id: originalScheduleConsultationPriceRule.id },
          data: {
            name: originalScheduleConsultationPriceRule.name,
            description: originalScheduleConsultationPriceRule.description,
            amount: originalScheduleConsultationPriceRule.amount,
            isActive: originalScheduleConsultationPriceRule.isActive,
            updatedById: originalScheduleConsultationPriceRule.updatedById,
          },
        });
      } else {
        await prisma.servicePriceRule.deleteMany({
          where: { id: scheduleConsultationPriceRuleId },
        });
      }
    }

    if (medicalCertificatePriceRuleId) {
      if (originalMedicalCertificatePriceRule) {
        await prisma.servicePriceRule.update({
          where: { id: originalMedicalCertificatePriceRule.id },
          data: {
            name: originalMedicalCertificatePriceRule.name,
            description: originalMedicalCertificatePriceRule.description,
            amount: originalMedicalCertificatePriceRule.amount,
            isActive: originalMedicalCertificatePriceRule.isActive,
            updatedById: originalMedicalCertificatePriceRule.updatedById,
          },
        });
      } else {
        await prisma.servicePriceRule.deleteMany({
          where: { id: medicalCertificatePriceRuleId },
        });
      }
    }

    await prisma.doctorSchedule.deleteMany({
      where: { createdById: doctorUserId },
    });
    await prisma.doctorServicePriceRule.deleteMany({ where: { doctor: { userId: doctorUserId } } });
    await prisma.user.deleteMany({ where: { id: doctorUserId } });
  }

  await prisma.$disconnect();
}
