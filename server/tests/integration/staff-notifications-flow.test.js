import assert from "node:assert/strict";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { checkStaffNotifications, notifyMedicalRequestPaymentVerified } from "../../src/services/staffNotificationService.js";

const databaseUrl = new URL(process.env.DATABASE_URL);
assert.ok(["localhost", "127.0.0.1"].includes(databaseUrl.hostname));
assert.match(databaseUrl.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/, "Use the disposable integration test runner.");

const stamp = Date.now();
const startedAt = new Date(Date.now() - 1000);
const users = [];
let claimAuditId;
let sourceNotificationId;
let appointmentId;
let paymentId;
let medicalRequestId;
let doctorCreatedRequestId;
let doctorCreatedAuditId;
let priorityRequestId;
const standaloneRequests = [];
const standalonePayments = [];

async function makeUser(roleId, label, profile) {
  const user = await prisma.user.create({
    data: {
      email: `${label}-${stamp}@eopd.test`, roleId,
      termsAcceptedAt: new Date(), termsVersion: "1.0", ...profile,
    },
    include: { patient: true, doctor: true, doctorSecretary: true, opdStaff: true },
  });
  users.push(user.id);
  return user;
}

try {
  await ensureSystemRoles();
  const [patientRole, doctorRole, secretaryRole, staffRole, adminRole] = await Promise.all(
    ["PATIENT", "DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF", "ADMIN"]
      .map((code) => prisma.role.findUniqueOrThrow({ where: { code } })),
  );
  const patient = await makeUser(patientRole.id, "alert-patient", {
    patient: { create: {
      firstName: "Alert", lastName: "Patient", contactNumber: `0917${String(stamp).slice(-7)}`,
      addressLine: "Test", dateOfBirth: new Date("1990-01-01"),
    } },
  });
  const doctor = await makeUser(doctorRole.id, "alert-doctor", {
    doctor: { create: {
      firstName: "Alert", lastName: "Doctor", contactNumber: `0918${String(stamp).slice(-7)}`,
      licenseNumber: `ALERT-${stamp}`, specialization: "General Medicine",
    } },
  });
  const otherDoctor = await makeUser(doctorRole.id, "alert-other-doctor", {
    doctor: { create: {
      firstName: "Other", lastName: "Doctor", contactNumber: `0919${String(stamp).slice(-7)}`,
      licenseNumber: `OTHER-ALERT-${stamp}`, specialization: "General Medicine",
    } },
  });
  const secretary = await makeUser(secretaryRole.id, "alert-secretary", {
    doctorSecretary: { create: {
      assignedDoctorId: doctor.doctor.id, employeeNumber: `ALERT-SEC-${stamp}`,
      firstName: "Assigned", lastName: "Secretary", contactNumber: `0920${String(stamp).slice(-7)}`,
    } },
  });
  const unrelatedSecretary = await makeUser(secretaryRole.id, "alert-other-secretary", {
    doctorSecretary: { create: {
      assignedDoctorId: otherDoctor.doctor.id, employeeNumber: `OTHER-SEC-${stamp}`,
      firstName: "Other", lastName: "Secretary", contactNumber: `0921${String(stamp).slice(-7)}`,
    } },
  });
  const staff = await makeUser(staffRole.id, "alert-opd", {
    opdStaff: { create: {
      employeeNumber: `ALERT-OPD-${stamp}`, firstName: "Active", lastName: "Staff",
      contactNumber: `0922${String(stamp).slice(-7)}`, position: "OPD Staff",
    } },
  });
  const inactiveStaff = await makeUser(staffRole.id, "alert-inactive-opd", {
    opdStaff: { create: {
      employeeNumber: `INACTIVE-OPD-${stamp}`, firstName: "Inactive", lastName: "Staff",
      contactNumber: `0923${String(stamp).slice(-7)}`, position: "OPD Staff", isActive: false,
    } },
  });
  const admin = await makeUser(adminRole.id, "alert-admin");

  const appointment = await prisma.appointment.create({
    data: {
      patientId: patient.patient.id, doctorId: doctor.doctor.id,
      appointmentDate: new Date("2026-11-20T00:00:00.000Z"),
      startTime: "09:00", endTime: "09:30", source: "ONLINE", status: "CANCELLED",
      bookedById: patient.id, cancelledById: patient.id, cancelledAt: new Date(),
    },
  });
  appointmentId = appointment.id;
  const payment = await prisma.paymentRecord.create({
    data: {
      appointmentId, subtotal: 100, totalDiscount: 0, amountDue: 100, amountPaid: 100,
      method: "CASH", status: "VERIFIED", verifiedAt: new Date(), isPosted: true,
    },
  });
  paymentId = payment.id;
  const medicalRequest = await prisma.medicalRequest.create({
    data: {
      patientId: patient.patient.id, appointmentId,
      requestType: "MEDICAL_CERTIFICATE", purpose: "Test request",
    },
  });
  medicalRequestId = medicalRequest.id;
  const doctorCreated = await prisma.medicalRequest.create({
    data: {
      patientId: patient.patient.id, appointmentId,
      requestType: "MEDICAL_CERTIFICATE", purpose: "Doctor-created certificate", status: "IN_REVIEW",
    },
  });
  doctorCreatedRequestId = doctorCreated.id;
  doctorCreatedAuditId = (await prisma.auditTrail.create({
    data: {
      actorUserId: doctor.id, action: "MEDICAL_CERTIFICATE_CREATED_BY_DOCTOR",
      entityType: "MEDICAL_REQUEST", entityId: doctorCreated.id,
    },
  })).id;
  const priorityRequest = await prisma.priorityRequest.create({
    data: { patientId: patient.patient.id, appointmentId, category: "SENIOR_CITIZEN" },
  });
  priorityRequestId = priorityRequest.id;
  const source = await prisma.notification.create({
    data: {
      userId: patient.id, appointmentId, type: "DOCTOR_CANCELLATION",
      channel: "IN_APP", status: "SENT", title: "Doctor cancelled",
      message: "Your appointment was cancelled.", sentAt: new Date(),
    },
  });
  sourceNotificationId = source.id;
  const claimAudit = await prisma.auditTrail.create({
    data: {
      actorUserId: patient.id, action: "PATIENT_RECORD_CLAIM_SUBMITTED",
      entityType: "PATIENT_RECORD_CLAIM", entityId: patient.patient.id,
    },
  });
  claimAuditId = claimAudit.id;

  const now = new Date(Date.now() + 1000);
  await checkStaffNotifications(prisma, now, startedAt);
  await checkStaffNotifications(prisma, now, startedAt);
  const secretaryAlerts = await prisma.notification.findMany({
    where: { userId: secretary.id, deduplicationKey: { startsWith: "staff:" } },
  });
  assert.deepEqual(new Set(secretaryAlerts.map((alert) => alert.title)), new Set([
    "Patient cancelled an appointment", "Patient payment verified",
    "Doctor cancelled an appointment", "New medical request",
  ]));
  assert.equal(secretaryAlerts.length, 4);
  assert.equal(secretaryAlerts.some((alert) => alert.title === "New priority request"), false,
    "Cancelled visits must not produce a pending priority alert.");
  const doctorAlerts = await prisma.notification.findMany({
    where: { userId: doctor.id, deduplicationKey: { startsWith: "staff:" } },
  });
  assert.equal(doctorAlerts.length, 1);
  assert.equal(doctorAlerts[0].title, "New medical request");
  assert.equal(doctorAlerts[0].medicalRequestId, medicalRequestId);
  assert.equal(await prisma.notification.count({ where: {
    medicalRequestId: doctorCreatedRequestId, deduplicationKey: { startsWith: "staff:medical-request:" },
  } }), 0, "A doctor-created certificate must not be described as a patient-submitted request.");
  assert.match(secretaryAlerts.find((alert) => alert.title === "Patient cancelled an appointment").message, /Alert Patient/);
  const opdAlerts = await prisma.notification.findMany({
    where: { userId: staff.id, deduplicationKey: { startsWith: "staff:" } },
  });
  assert.deepEqual(new Set(opdAlerts.map((alert) => alert.title)), new Set([
    "Doctor cancelled an appointment", "Patient record link request",
  ]));
  assert.equal(opdAlerts.length, 2);
  for (const id of [otherDoctor.id, unrelatedSecretary.id, inactiveStaff.id, admin.id, patient.id]) {
    assert.equal(await prisma.notification.count({
      where: { userId: id, deduplicationKey: { startsWith: "staff:" } },
    }), 0);
  }
  for (const [label, paid, fullDiscount] of [
    ["Standalone", true, false],
    ["Guest discount", true, true],
    ["Unpaid", false, false],
  ]) {
    const request = await prisma.medicalRequest.create({
      data: {
        ...(fullDiscount ? { recipientName: "Guest Recipient", deliveryMethod: "HOSPITAL_PICKUP" }
          : { patientId: patient.patient.id, deliveryMethod: "ONLINE" }),
        doctorId: doctor.doctor.id, isDoctorCreated: true, requestType: "MEDICAL_CERTIFICATE",
        status: "IN_REVIEW", purpose: `${label} certificate`,
        paymentRecord: { create: {
          subtotal: 100, totalDiscount: fullDiscount ? 100 : 0,
          amountDue: fullDiscount ? 0 : 100, amountPaid: paid && !fullDiscount ? 100 : 0,
          method: fullDiscount ? "FULL_DISCOUNT" : "CASH", status: paid ? "VERIFIED" : "UNPAID",
          verifiedAt: paid ? new Date() : null, isPosted: true,
        } },
      },
      include: { patient: true, paymentRecord: true },
    });
    standaloneRequests.push(request.id);
    standalonePayments.push(request.paymentRecord.id);
    if (fullDiscount) continue;
    assert.equal(await notifyMedicalRequestPaymentVerified(prisma, request), paid ? 1 : 0);
    assert.equal(await notifyMedicalRequestPaymentVerified(prisma, request), 0, "An immediate paid notice must be idempotent.");
  }
  const recoveryNow = new Date(Date.now() + 1000);
  await checkStaffNotifications(prisma, recoveryNow, startedAt);
  await checkStaffNotifications(prisma, recoveryNow, startedAt);
  const standaloneAlerts = await prisma.notification.findMany({
    where: { medicalRequestId: { in: standaloneRequests } },
  });
  assert.equal(standaloneAlerts.length, 2, "Immediate payment and full-discount recovery each notify once.");
  assert.ok(standaloneAlerts.every(alert => alert.userId === secretary.id));
  assert.ok(standaloneAlerts.some(alert => alert.title === "Medical request bill settled" && /Guest Recipient/.test(alert.message)));
  assert.ok(standaloneAlerts.some(alert => alert.title === "Patient payment verified" && /PHP 100.00/.test(alert.message)));
  console.log("Doctor, secretary and OPD alerts reach only the intended active roles once per event.");
} finally {
  await prisma.notification.deleteMany({
    where: { deduplicationKey: { startsWith: "staff:" }, createdAt: { gte: startedAt } },
  });
  if (sourceNotificationId) await prisma.notification.delete({ where: { id: sourceNotificationId } });
  await prisma.paymentRecord.deleteMany({ where: { id: { in: standalonePayments } } });
  await prisma.medicalRequest.deleteMany({ where: { id: { in: standaloneRequests } } });
  if (claimAuditId) await prisma.auditTrail.delete({ where: { id: claimAuditId } });
  if (priorityRequestId) await prisma.priorityRequest.delete({ where: { id: priorityRequestId } });
  if (medicalRequestId) await prisma.medicalRequest.delete({ where: { id: medicalRequestId } });
  if (doctorCreatedAuditId) await prisma.auditTrail.delete({ where: { id: doctorCreatedAuditId } });
  if (doctorCreatedRequestId) await prisma.medicalRequest.delete({ where: { id: doctorCreatedRequestId } });
  if (paymentId) await prisma.paymentRecord.delete({ where: { id: paymentId } });
  if (appointmentId) await prisma.appointment.delete({ where: { id: appointmentId } });
  for (const id of users.toReversed()) await prisma.user.delete({ where: { id } });
  await prisma.$disconnect();
}
