import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const stamp = Date.now().toString().slice(-8);
const adminEmail = `admin-users-${stamp}@eopd.test`;
const doctorEmail = `managed-doctor-${stamp}@eopd.test`;
const secretaryEmail = `doctor-secretary-${stamp}@eopd.test`;
const patientToDoctorEmail = `promote-patient-${stamp}@eopd.test`;
const password = "AdminUsers123!";

let server;
let baseUrl;
let adminUserId;
let managedUserId;
let secretaryUserId;
let assignedUserId;
let scopedAppointmentId;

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
  const adminRole = await prisma.role.findUniqueOrThrow({
    where: { code: "ADMIN" },
  });
  const patientRole = await prisma.role.findUniqueOrThrow({
    where: { code: "PATIENT" },
  });
  const passwordHash = await hash(password, 4);

  const admin = await prisma.user.create({
    data: {
      email: adminEmail,
      passwordHash,
      roleId: adminRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      administrator: {
        create: {
          employeeNumber: `ADMIN-${stamp}`,
          firstName: "User",
          lastName: "Administrator",
          contactNumber: `0918${stamp.slice(-7)}`,
          position: "System Administrator",
        },
      },
    },
  });
  adminUserId = admin.id;

  const existingPatient = await prisma.user.create({
    data: {
      email: patientToDoctorEmail,
      passwordHash,
      roleId: patientRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      patient: {
        create: {
          firstName: "Promote",
          lastName: "Patient",
          contactNumber: `0928${stamp.slice(-7)}`,
          addressLine: "Role Assignment Test Address",
          dateOfBirth: new Date("1992-02-02"),
        },
      },
    },
  });
  assignedUserId = existingPatient.id;

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  const login = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: adminEmail, password }),
  });
  const adminHeaders = {
    Authorization: `Bearer ${login.accessToken}`,
  };

  const created = await request("/admin/users", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      role: "DOCTOR",
      email: doctorEmail,
      password,
      firstName: "Managed",
      middleName: "",
      lastName: "Doctor",
      suffix: "",
      contactNumber: `0917${stamp.slice(-7)}`,
      employeeNumber: "",
      position: "",
      licenseNumber: `LICENSE-${stamp}`,
      specialization: "INTERNAL MEDICINE",
      roomNumber: "OPD-10",
    }),
  });
  managedUserId = created.user.id;
  assert.equal(created.user.role, "DOCTOR");
  assert.equal(created.user.name, "Managed Doctor, MD");
  assert.equal(created.user.suffix, "");
  assert.equal(created.user.status, "ACTIVE");
  assert.equal(Boolean(created.user.doctorProfileId), true);

  const secretary = await request("/admin/users", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      role: "DOCTOR_SECRETARY",
      email: secretaryEmail,
      password,
      firstName: "Doctor",
      middleName: "",
      lastName: "Secretary",
      suffix: "",
      contactNumber: `0957${stamp.slice(-7)}`,
      employeeNumber: `SEC-${stamp}`,
      position: "Doctor Secretary",
      assignedDoctorId: created.user.doctorProfileId,
    }),
  });
  secretaryUserId = secretary.user.id;
  assert.equal(secretary.user.role, "DOCTOR_SECRETARY");
  assert.equal(secretary.user.assignedDoctor.id, created.user.doctorProfileId);
  assert.equal(secretary.user.assignedDoctor.name, "Managed Doctor, MD");
  assert.equal(secretary.user.name, "Doctor Secretary");

  const secretaryLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: secretaryEmail, password }),
  });
  assert.equal(secretaryLogin.user.role, "DOCTOR_SECRETARY");
  assert.equal(secretaryLogin.user.displayName, "Doctor Secretary");
  assert.equal(secretaryLogin.redirectPath, "/secretary/dashboard");

  const assignedPatient = await prisma.patient.findUniqueOrThrow({
    where: { userId: assignedUserId },
  });
  const secretaryScopedAppointment = await prisma.appointment.create({
    data: {
      patientId: assignedPatient.id,
      doctorId: created.user.doctorProfileId,
      appointmentDate: new Date("2026-07-22T00:00:00.000Z"),
      startTime: "08:00",
      endTime: "08:30",
      reasonForVisit: "Secretary patient visibility check",
      source: "ONLINE",
      status: "CONFIRMED",
      bookedById: assignedUserId,
    },
  });
  scopedAppointmentId = secretaryScopedAppointment.id;

  const appointmentPatientPath = `/doctor/appointments/${scopedAppointmentId}/patient`;
  const secretaryHeaders = { Authorization: `Bearer ${secretaryLogin.accessToken}` };
  const { patient: firstVisitPatient } = await request(appointmentPatientPath, { headers: secretaryHeaders });
  assert.equal(firstVisitPatient.id, assignedPatient.id);
  assert.equal(firstVisitPatient.addressLine, assignedPatient.addressLine);
  assert.equal(firstVisitPatient.latestAppointment.id, scopedAppointmentId);
  assert.deepEqual(firstVisitPatient.visitHistory, []);
  await assert.rejects(request(appointmentPatientPath, { headers: adminHeaders }), /^Error: 403:/);

  const secretaryPatients = await request("/doctor/patients", {
    headers: { Authorization: `Bearer ${secretaryLogin.accessToken}` },
  });
  assert.equal(
    secretaryPatients.patients.some(
      (patient) => patient.id === assignedPatient.id,
    ),
    true,
  );

  const pendingDoctorRecords = await request(
    "/doctor/patients?records=COMPLETED",
    { headers: { Authorization: `Bearer ${secretaryLogin.accessToken}` } },
  );
  assert.equal(
    pendingDoctorRecords.patients.some(
      (patient) => patient.id === assignedPatient.id,
    ),
    false,
  );

  await prisma.appointment.update({
    where: { id: secretaryScopedAppointment.id },
    data: {
      status: "COMPLETED",
      diagnosis: "Completed consultation record check",
    },
  });

  const managedDoctorLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: doctorEmail, password }),
  });
  const { patient: completedVisitPatient } = await request(appointmentPatientPath, {
    headers: { Authorization: `Bearer ${managedDoctorLogin.accessToken}` },
  });
  assert.equal(completedVisitPatient.visitHistory[0].diagnosis, "Completed consultation record check");
  const doctorRecords = await request(
    `/doctor/patients?records=COMPLETED&search=${encodeURIComponent(
      assignedPatient.lastName,
    )}`,
    { headers: { Authorization: `Bearer ${managedDoctorLogin.accessToken}` } },
  );
  const doctorRecord = doctorRecords.patients.find(
    (patient) => patient.id === assignedPatient.id,
  );
  assert.equal(Boolean(doctorRecord), true);
  assert.equal(doctorRecord.latestAppointment.status, "COMPLETED");
  assert.equal(
    doctorRecord.visitHistory.some(
      (visit) => visit.diagnosis === "Completed consultation record check",
    ),
    true,
  );

  const secretaryPatientRecords = await request(
    `/doctor/patients?search=${encodeURIComponent(assignedPatient.lastName)}`,
    { headers: { Authorization: `Bearer ${secretaryLogin.accessToken}` } },
  );
  const secretaryPatientRecord = secretaryPatientRecords.patients.find(
    (patient) => patient.id === assignedPatient.id,
  );
  assert.equal(Boolean(secretaryPatientRecord), true);
  assert.equal(
    secretaryPatientRecord.visitHistory.some(
      (visit) => visit.diagnosis === "Completed consultation record check",
    ),
    true,
  );

  const secretaryCompletedRecords = await request(
    "/doctor/patients?records=COMPLETED",
    { headers: { Authorization: `Bearer ${secretaryLogin.accessToken}` } },
  );
  assert.equal(
    secretaryCompletedRecords.patients.some(
      (patient) =>
        patient.id === assignedPatient.id &&
        patient.latestAppointment.status === "COMPLETED",
    ),
    true,
  );

  const specialtyUpdate = await request(`/admin/users/${managedUserId}/role`, {
    method: "PATCH",
    headers: adminHeaders,
    body: JSON.stringify({ role: "DOCTOR", specialization: "ENT" }),
  });
  assert.equal(specialtyUpdate.user.position, "ENT");
  assert.equal(specialtyUpdate.user.doctorProfileId, created.user.doctorProfileId);
  const updatedDoctorProfile = await request("/doctor/profile", {
    headers: { Authorization: `Bearer ${managedDoctorLogin.accessToken}` },
  });
  assert.equal(updatedDoctorProfile.profile.specialization, "ENT");
  assert.equal(updatedDoctorProfile.profile.licenseNumber, `LICENSE-${stamp}`);
  assert.equal(updatedDoctorProfile.profile.roomNumber, "OPD-10");
  const refreshedSecretaryProfile = await request("/doctor/profile", {
    headers: { Authorization: `Bearer ${secretaryLogin.accessToken}` },
  });
  assert.equal(refreshedSecretaryProfile.profile.assignedDoctor.specialization, "ENT");
  const patientLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: patientToDoctorEmail, password }),
  });
  const patientHeaders = { Authorization: `Bearer ${patientLogin.accessToken}` };
  const refreshedAppointments = await request("/patient/appointments", {
    headers: patientHeaders,
  });
  assert.equal(refreshedAppointments.appointments.find(
    (appointment) => appointment.id === scopedAppointmentId,
  ).doctor.specialization, "ENT");
  const directory = await request("/doctors", { headers: patientHeaders });
  assert.equal(directory.doctors.find(
    (doctor) => doctor.id === created.user.doctorProfileId,
  ).specialization, "ENT");
  assert.equal(directory.doctors.find(doctor => doctor.id === created.user.doctorProfileId).name, "Managed Doctor, MD");
  assert.equal(refreshedAppointments.appointments.find(appointment => appointment.id === scopedAppointmentId).doctor.name, "Managed Doctor, MD");
  const unchangedAssignment = await request(`/admin/users/${managedUserId}/role`, {
    method: "PATCH",
    headers: adminHeaders,
    body: JSON.stringify({ role: "DOCTOR" }),
  });
  assert.equal(unchangedAssignment.user.specialization, "ENT");

  await prisma.appointment.delete({
    where: { id: secretaryScopedAppointment.id },
  });

  const secretaryProfile = await request("/doctor/profile", {
    headers: { Authorization: `Bearer ${secretaryLogin.accessToken}` },
  });
  assert.equal(secretaryProfile.profile.role, "DOCTOR_SECRETARY");
  assert.equal(secretaryProfile.profile.assignedDoctor.id, created.user.doctorProfileId);

  const updatedSecretaryProfile = await request("/doctor/profile", {
    method: "PUT",
    headers: { Authorization: `Bearer ${secretaryLogin.accessToken}` },
    body: JSON.stringify({
      firstName: secretaryProfile.profile.firstName,
      middleName: secretaryProfile.profile.middleName,
      lastName: secretaryProfile.profile.lastName,
      suffix: secretaryProfile.profile.suffix,
      email: secretaryProfile.profile.email,
      contactNumber: secretaryProfile.profile.contactNumber,
      position: "Clinic Secretary",
    }),
  });
  assert.equal(updatedSecretaryProfile.profile.position, "Clinic Secretary");

  const secretarySchedules = await request("/doctor/schedules", {
    headers: { Authorization: `Bearer ${secretaryLogin.accessToken}` },
  });
  assert.equal(Array.isArray(secretarySchedules.schedules), true);

  const listed = await request(
    `/admin/users?search=${encodeURIComponent(doctorEmail)}&role=DOCTOR`,
    { headers: adminHeaders },
  );
  assert.equal(listed.users.length, 1);
  assert.equal(listed.users[0].id, managedUserId);

  const patientSearch = await request(
    `/admin/users?search=${encodeURIComponent(patientToDoctorEmail)}`,
    { headers: adminHeaders },
  );
  assert.equal(patientSearch.users.length, 1);
  assert.equal(patientSearch.users[0].id, assignedUserId);
  assert.equal(patientSearch.users[0].role, "PATIENT");

  const assignedDoctor = await request(`/admin/users/${assignedUserId}/role`, {
    method: "PATCH",
    headers: adminHeaders,
    body: JSON.stringify({
      role: "DOCTOR",
      firstName: "Promoted",
      middleName: "",
      lastName: "Doctor",
      suffix: "",
      contactNumber: `0938${stamp.slice(-7)}`,
      employeeNumber: "",
      position: "",
      licenseNumber: `PROMOTED-MD-${stamp}`,
      specialization: "PEDIATRICIAN",
      roomNumber: "OPD-20",
    }),
  });
  assert.equal(assignedDoctor.user.role, "DOCTOR");
  assert.equal(assignedDoctor.user.hasDoctorProfile, true);

  const doctorProfileCount = await prisma.doctor.count({
    where: { userId: assignedUserId },
  });
  assert.equal(doctorProfileCount, 1);

  const reassignedDoctor = await request(`/admin/users/${assignedUserId}/role`, {
    method: "PATCH",
    headers: adminHeaders,
    body: JSON.stringify({
      role: "DOCTOR",
    }),
  });
  assert.equal(reassignedDoctor.user.role, "DOCTOR");
  assert.equal(
    await prisma.doctor.count({ where: { userId: assignedUserId } }),
    1,
  );

  const assignedLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: patientToDoctorEmail, password }),
  });
  assert.equal(assignedLogin.user.role, "DOCTOR");
  assert.equal(assignedLogin.redirectPath, "/doctor/dashboard");

  const inactive = await request(`/admin/users/${managedUserId}/status`, {
    method: "PATCH",
    headers: adminHeaders,
    body: JSON.stringify({ status: "INACTIVE" }),
  });
  assert.equal(inactive.user.status, "INACTIVE");

  await assert.rejects(
    request("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: doctorEmail, password }),
    }),
    /403: Your account is not active yet\. Please contact the hospital administrator or OPD staff\./,
  );

  const active = await request(`/admin/users/${managedUserId}/status`, {
    method: "PATCH",
    headers: adminHeaders,
    body: JSON.stringify({ status: "ACTIVE" }),
  });
  assert.equal(active.user.status, "ACTIVE");

  const doctorLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: doctorEmail, password }),
  });
  await assert.rejects(
    request("/admin/users", {
      headers: { Authorization: `Bearer ${doctorLogin.accessToken}` },
    }),
    /403: You do not have permission/,
  );

  await assert.rejects(
    request(`/admin/users/${adminUserId}/status`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ status: "INACTIVE" }),
    }),
    /409: You cannot change your own account status/,
  );

  await assert.rejects(
    request(`/admin/users/${adminUserId}/role`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({
        role: "OPD_STAFF",
        firstName: "Blocked",
        lastName: "Admin",
        contactNumber: `0948${stamp.slice(-7)}`,
        employeeNumber: `BLOCK-${stamp}`,
      }),
    }),
    /409: You cannot change your own role/,
  );

  await assert.rejects(
    request(`/admin/users/${adminUserId}/mfa-recovery`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        reason: "Identity checked in person at the OPD desk.",
      }),
    }),
    /409: You cannot reset your own MFA methods/,
  );

  const auditActions = await prisma.auditTrail.findMany({
    where: {
      actorUserId: adminUserId,
      entityId: { in: [managedUserId, secretaryUserId, assignedUserId] },
    },
    select: { action: true, entityId: true, oldValues: true, newValues: true },
  });
  assert.equal(
    auditActions.some((entry) => entry.action === "USER_CREATED"),
    true,
  );
  assert.equal(
    auditActions.some((entry) => entry.action === "USER_STATUS_CHANGED"),
    true,
  );
  const roleAssignmentAudit = auditActions.find(
    (entry) =>
      entry.action === "USER_ROLE_ASSIGNED" &&
      entry.entityId === assignedUserId &&
      entry.oldValues.role === "PATIENT" &&
      entry.newValues.role === "DOCTOR",
  );
  assert.equal(Boolean(roleAssignmentAudit), true);
  assert.equal(auditActions.some((entry) =>
    entry.entityId === managedUserId &&
    entry.oldValues?.specialization === "INTERNAL MEDICINE" &&
    entry.newValues?.specialization === "ENT",
  ), true);

  console.log(
    "Administrator user creation, doctor secretary access, role assignment, filtering, RBAC, status control, and auditing are correct.",
  );
} finally {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  if (scopedAppointmentId) {
    await prisma.appointment.deleteMany({ where: { id: scopedAppointmentId } });
  }

  if (adminUserId || managedUserId) {
    await prisma.auditTrail.deleteMany({
      where: {
        OR: [
          adminUserId ? { actorUserId: adminUserId } : undefined,
          managedUserId ? { entityId: managedUserId } : undefined,
          secretaryUserId ? { entityId: secretaryUserId } : undefined,
          assignedUserId ? { entityId: assignedUserId } : undefined,
        ].filter(Boolean),
      },
    });
  }
  if (secretaryUserId) {
    await prisma.user.deleteMany({ where: { id: secretaryUserId } });
  }
  if (managedUserId) {
    await prisma.user.deleteMany({ where: { id: managedUserId } });
  }
  if (assignedUserId) {
    await prisma.user.deleteMany({ where: { id: assignedUserId } });
  }
  if (adminUserId) {
    await prisma.user.deleteMany({ where: { id: adminUserId } });
  }

  await prisma.$disconnect();
}
