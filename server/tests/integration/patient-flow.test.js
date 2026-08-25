import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import {
  getBusinessDateText,
  getBusinessTimeText,
} from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
import { syncClerkUser } from "../../src/services/authService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const stamp = Date.now().toString().slice(-8);
const patientEmail = `patient-flow-${stamp}@eopd.test`;
const doctorEmail = `doctor-flow-${stamp}@eopd.test`;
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
const nextAppointmentStartTime = minutesToTime(secondSlotStart);
const appointmentDate = getBusinessDateText();
const followingDay = new Date(`${appointmentDate}T00:00:00.000Z`);
followingDay.setUTCDate(followingDay.getUTCDate() + 1);
const nextAppointmentDate = followingDay.toISOString().slice(0, 10);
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
let patientUserId;
let incompleteGooglePatientUserId;
let doctorUserId;
let originalMedicalCertificatePriceRule;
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
  const doctorRole = await prisma.role.findUniqueOrThrow({
    where: { code: "DOCTOR" },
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
      maxPatients: 1,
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
      contactNumber: `0917${stamp}`,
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
  const authHeaders = { Authorization: `Bearer ${signup.accessToken}` };

  const incompleteGooglePatient = await syncClerkUser(
    {
      id: `patient-flow-google-${stamp}`,
      primaryEmailAddress: {
        emailAddress: `patient-flow-google-${stamp}@eopd.test`,
      },
      emailAddresses: [],
    },
    { mode: "sign-up" },
  );
  incompleteGooglePatientUserId = incompleteGooglePatient.user.id;
  assert.equal(incompleteGooglePatient.redirectPath, "/patient/profile");
  assert.equal(incompleteGooglePatient.user.profileComplete, false);

  const incompleteGoogleHeaders = {
    Authorization: `Bearer ${incompleteGooglePatient.accessToken}`,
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
      contactNumber: `0920${stamp}`,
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
    }),
  });
  assert.equal(updatedProfile.profile.city, "Balayan Municipality");

  const doctors = await request("/doctors", { headers: authHeaders });
  assert.equal(doctors.doctors.length >= 1, true);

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

  const booking = await request("/patient/appointments", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      doctorId: doctorUser.doctor.id,
      appointmentDate,
      startTime: appointmentStartTime,
      reasonForVisit: "General outpatient consultation",
    }),
  });
  assert.equal(booking.appointment.status, "IN_QUEUE");
  assert.equal(booking.appointment.queue.queueNumber, 1);

  const bookedQueue = await prisma.queue.findUniqueOrThrow({
    where: { id: booking.appointment.queue.id },
  });
  queueSessionIds.push(bookedQueue.queueSessionId);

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
    /409: Patient booking opens on the clinic day only\./,
  );

  const secondBooking = await request("/patient/appointments", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      doctorId: doctorUser.doctor.id,
      appointmentDate,
      startTime: nextAppointmentStartTime,
      reasonForVisit: "Follow-up outpatient consultation",
    }),
  });
  assert.equal(secondBooking.appointment.queue.queueNumber, 2);

  const appointments = await request("/patient/appointments", {
    headers: authHeaders,
  });
  const listedAppointment = appointments.appointments.find(
    (appointment) => appointment.id === booking.appointment.id,
  );
  assert.equal(listedAppointment.queue.queueNumber, 1);

  const queue = await request("/patient/queue", { headers: authHeaders });
  const listedQueue = queue.queues.find(
    (entry) => entry.appointment.id === booking.appointment.id,
  );
  assert.equal(listedQueue.queueNumber, 1);
  assert.equal(listedQueue.peopleAhead, 0);

  const paymentRecord = await prisma.paymentRecord.create({
    data: {
      appointmentId: booking.appointment.id,
      subtotal: 750,
      totalDiscount: 50,
      amountDue: 700,
      amountPaid: 0,
      method: "ONLINE",
      status: "UNPAID",
    },
  });

  const payments = await request("/patient/payments", {
    headers: authHeaders,
  });
  assert.equal(payments.payments[0].id, paymentRecord.id);
  assert.equal(payments.payments[0].amountDue, 700);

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

  const submittedPayment = await request(
    `/patient/payments/${paymentRecord.id}/pay`,
    {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        amountPaid: 700,
        method: "E_WALLET",
        paymentProvider: "GCash",
        externalReference: `PAY-${stamp}`,
      }),
    },
  );
  assert.equal(submittedPayment.payment.status, "PENDING_VERIFICATION");
  assert.equal(submittedPayment.payment.amountPaid, 700);

  const medicalRequest = await request("/patient/medical-requests", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      appointmentId: booking.appointment.id,
      requestType: "MEDICAL_CERTIFICATE",
      purpose: "School requirement",
      details: "Please prepare a certificate for this OPD visit.",
      preferredDate: appointmentDate,
    }),
  });
  assert.equal(medicalRequest.request.status, "PENDING");
  assert.equal(medicalRequest.request.appointment.id, booking.appointment.id);
  assert.equal(medicalRequest.request.priceRule.amount, 125);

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
    /401: Your account is unavailable/,
  );

  console.log(
    "Patient profile, booking, medical requests, cancellation, and queue viewing are correct.",
  );
} finally {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  if (queueSessionIds.length > 0) {
    await prisma.queue.deleteMany({
      where: { queueSessionId: { in: queueSessionIds } },
    });
    await prisma.queueSession.deleteMany({
      where: { id: { in: queueSessionIds } },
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

  if (incompleteGooglePatientUserId) {
    await prisma.user.deleteMany({ where: { id: incompleteGooglePatientUserId } });
  }

  if (doctorUserId) {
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
    await prisma.user.deleteMany({ where: { id: doctorUserId } });
  }

  await prisma.$disconnect();
}
