import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { getBusinessDateText } from "../../src/common/utils/date.js";
process.env.PATIENT_ACCOUNT_PAIRING_SECRET = "3".repeat(64); // Disposable fixture key.
const [{ app }, { prisma }, { toDatabaseDate }, invitation, { ensureSystemRoles }, pairing] =
  await Promise.all([
    import("../../src/app.js"),
    import("../../src/config/prisma.js"),
    import("../../src/services/doctorService.js"),
    import("../../src/services/patientInvitationService.js"),
    import("../../src/services/roleService.js"),
    import("../../src/services/patientAccountPairingService.js"),
  ]);
const { attemptPatientInvitation, sendPatientInvitation } = invitation;
const { issueAccountPairing } = pairing;
const { seedWalkInClinicSchedule } = await import("./support/patient-directory-archive-fixtures.js");

const stamp = randomUUID().slice(0, 8);
const nameStamp = [...stamp].map((character) => String.fromCharCode(97 + parseInt(character, 16))).join("");
const password = "WalkInInvite123!";
const userIds = [];
let doctorId;
let server;
let baseUrl;

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const body = await response.json();
  if (!response.ok) {
    const error = new Error(`${response.status}: ${body.message}`);
    error.status = response.status;
    error.details = body.details;
    throw error;
  }
  return body;
}

function visit(patient, startTime, extras = {}) {
  const [hours, minutes] = startTime.split(":").map(Number);
  const endMinutes = hours * 60 + minutes + 30;
  return {
    doctorId,
    appointmentDate: getBusinessDateText(),
    startTime,
    endTime: `${String(Math.floor(endMinutes / 60)).padStart(2, "0")}:${String(endMinutes % 60).padStart(2, "0")}`,
    reasonForVisit: "Invitation flow check",
    ...patient,
    ...extras,
  };
}

function newPatient(index) {
  return {
    newPatient: {
      firstName: "Invitation",
      middleName: "Grace",
      lastName: `Patient${String.fromCharCode(64 + index)}${nameStamp}`,
      contactNumber: `0917${String(index).padStart(2, "0")}${stamp.slice(0, 5).replace(/[^0-9]/g, "0")}`,
      addressLine: "Balayan, Batangas",
      dateOfBirth: "1980-01-01",
    },
  };
}

async function postWalkIn(headers, body) {
  return request("/staff/walk-ins", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

async function main() {
  await ensureSystemRoles();
  const [staffRole, doctorRole, secretaryRole, patientRole] = await Promise.all(
    ["OPD_STAFF", "DOCTOR", "DOCTOR_SECRETARY", "PATIENT"].map((code) =>
      prisma.role.findUniqueOrThrow({ where: { code } }),
    ),
  );
  const passwordHash = await hash(password, 4);
  const staff = await prisma.user.create({
    data: {
      email: `invite-staff-${stamp}@eopd.test`,
      passwordHash,
      roleId: staffRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      opdStaff: {
        create: {
          employeeNumber: `INV-${stamp}`,
          firstName: "Invite",
          lastName: "Staff",
          contactNumber: "09170000001",
          position: "OPD Clerk",
        },
      },
    },
  });
  userIds.push(staff.id);
  const doctor = await prisma.user.create({
    data: {
      email: `invite-doctor-${stamp}@eopd.test`,
      passwordHash,
      roleId: doctorRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctor: {
        create: {
          licenseNumber: `INV-${stamp}`,
          firstName: "Invite",
          lastName: "Doctor",
          contactNumber: "09170000002",
          specialization: "General Medicine",
        },
      },
    },
    include: { doctor: true },
  });
  userIds.push(doctor.id);
  doctorId = doctor.doctor.id;
  await seedWalkInClinicSchedule({ doctorId, clinicDate: getBusinessDateText(), createdById: doctor.id });
  const secretary = await prisma.user.create({
    data: {
      email: `invite-secretary-${stamp}@eopd.test`,
      passwordHash,
      roleId: secretaryRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctorSecretary: {
        create: {
          assignedDoctorId: doctorId,
          employeeNumber: `INV-${stamp}`,
          firstName: "Invite",
          lastName: "Secretary",
          contactNumber: "09170000003",
          position: "Doctor Secretary",
        },
      },
    },
  });
  userIds.push(secretary.id);
  const legacy = await prisma.user.create({
    data: {
      email: `invite-legacy-${stamp}@eopd.test`,
      passwordHash,
      roleId: patientRole.id,
      accountOrigin: "SELF_SIGNUP",
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      patient: {
        create: {
          firstName: "Legacy",
          lastName: `Patient${nameStamp}`,
          contactNumber: "09170000004",
          addressLine: "Balayan, Batangas",
          dateOfBirth: toDatabaseDate("1980-01-01"),
        },
      },
    },
    include: { patient: true },
  });
  userIds.push(legacy.id);
  const linked = await prisma.user.create({
    data: {
      email: `invite-linked-${stamp}@eopd.test`,
      firebaseUid: `test-${stamp}`,
      roleId: patientRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      patient: {
        create: {
          firstName: "Linked",
          lastName: `Patient${nameStamp}`,
          contactNumber: "09170000005",
          addressLine: "Balayan, Batangas",
          dateOfBirth: toDatabaseDate("1980-01-01"),
        },
      },
    },
    include: { patient: true },
  });
  userIds.push(linked.id);

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const staffToken = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: staff.email, password }),
  });
  const secretaryToken = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: secretary.email, password }),
  });
  const staffHeaders = { Authorization: `Bearer ${staffToken.accessToken}` };
  const secretaryHeaders = {
    Authorization: `Bearer ${secretaryToken.accessToken}`,
  };
  const invitationEmail = `invited-${stamp}@example.test`;

  for (const field of [
    { invitePatient: true },
    { invitePatient: false },
    { inviteEmail: invitationEmail },
  ]) {
    const response = await fetch(`${baseUrl}/doctor/walk-ins`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...secretaryHeaders },
      body: JSON.stringify(visit({ existingPatientId: legacy.patient.id }, "08:00", field)),
    });
    assert.equal(response.status, 400, "secretary invitation fields are rejected");
  }

  await assert.rejects(
    postWalkIn(staffHeaders, visit(newPatient(1), "08:00", { invitePatient: true })),
    (error) => error.status === 400,
  );
  const baseline = await postWalkIn(staffHeaders, visit(newPatient(1), "08:00"));
  assert.equal(baseline.invitationSent, false);
  assert.ok(baseline.patientId);
  assert.equal(baseline.accountConnectionEligible, true);
  assert.ok(baseline.registrationHandoff?.proof);
  const newCode = await issueAccountPairing({ actorUserId: staff.id }, {
    targetPatientId: baseline.patientId,
    registrationProof: baseline.registrationHandoff.proof,
  });
  const newPairing = await prisma.patientAccountPairing.findUniqueOrThrow({
    where: { id: newCode.pairing.id },
  });
  assert.equal(newPairing.registrationAppointmentId, baseline.appointmentId);
  assert.equal(newPairing.automaticUntil.toISOString(),
    new Date(baseline.registrationHandoff.expiresAt).toISOString());
  assert.ok(newPairing.expiresAt <= newPairing.automaticUntil);
  assert.ok(!JSON.stringify(newPairing).includes(newCode.code));
  const nearDeadline = new Date(newPairing.automaticUntil.getTime() - 1000);
  const reissued = await issueAccountPairing({ actorUserId: staff.id }, {
    targetPatientId: baseline.patientId,
    registrationProof: baseline.registrationHandoff.proof,
  }, { currentTime: () => nearDeadline });
  assert.equal(reissued.pairing.expiresAt.toISOString(), newPairing.automaticUntil.toISOString());
  assert.ok((await prisma.patientAccountPairing.findUniqueOrThrow({
    where: { id: newPairing.id },
  })).cancelledAt);
  let clockReads = 0;
  await assert.rejects(
    issueAccountPairing({ actorUserId: staff.id }, {
      targetPatientId: baseline.patientId,
      registrationProof: baseline.registrationHandoff.proof,
    }, { currentTime: () => clockReads++ ? newPairing.automaticUntil : nearDeadline }),
    (error) => error.statusCode === 409,
  );
  assert.equal((await prisma.patientAccountPairing.findUniqueOrThrow({
    where: { id: reissued.pairing.id },
  })).cancelledAt, null, "failed deadline crossing must roll back reissue cancellation");
  await assert.rejects(
    issueAccountPairing({ actorUserId: staff.id }, {
      targetPatientId: baseline.patientId,
      registrationProof: baseline.registrationHandoff.proof + "A",
    }),
    (error) => error.statusCode === 409,
  );
  await assert.rejects(
    issueAccountPairing({ actorUserId: staff.id }, {
      targetPatientId: baseline.patientId,
      registrationProof: baseline.registrationHandoff.proof,
    }, { currentTime: () => new Date(baseline.registrationHandoff.expiresAt) }),
    (error) => error.statusCode === 409,
  );
  const optedOut = await postWalkIn(
    staffHeaders,
    visit(newPatient(2), "08:30", { invitePatient: false, inviteEmail: invitationEmail }),
  );
  assert.equal(optedOut.invitationSent, false);
  assert.ok(optedOut.registrationHandoff?.proof);
  await assert.rejects(
    issueAccountPairing({ actorUserId: staff.id }, {
      targetPatientId: optedOut.patientId,
      registrationProof: baseline.registrationHandoff.proof,
    }),
    (error) => error.statusCode === 409,
  );
  const optedIn = await postWalkIn(
    staffHeaders,
    visit(newPatient(3), "09:00", { invitePatient: true, inviteEmail: invitationEmail }),
  );
  assert.ok(optedIn.queueNumber);
  assert.equal(optedIn.accountConnectionEligible, true);
  assert.equal(optedIn.invitationSent, false);
  assert.equal(optedIn.invitationError, "not-configured");
  assert.equal(optedIn.registrationHandoff, undefined, "email invitations do not issue a counter code handoff");
  assert.ok(!JSON.stringify(optedIn).includes(invitationEmail));
  const shell = await prisma.appointment.findUniqueOrThrow({
    where: { id: optedIn.appointmentId },
    include: { patient: { include: { user: true } } },
  });
  assert.equal(optedIn.patientId, shell.patientId);
  assert.equal(shell.patient.middleName, "Grace");
  userIds.push(shell.patient.userId);
  const otherShells = await prisma.appointment.findMany({
    where: { id: { in: [baseline.appointmentId, optedOut.appointmentId] } },
    select: { patient: { select: { userId: true } } },
  });
  userIds.push(...otherShells.map((entry) => entry.patient.userId));
  assert.match(shell.patient.user.email, /^walkin\..+@local\.eopd$/);
  assert.equal(shell.patient.user.firebaseUid, null);
  assert.equal(await prisma.patientRecordClaim.count({ where: { targetPatientId: shell.patientId } }), 0);
  await assert.rejects(
    postWalkIn(staffHeaders, visit(newPatient(3), "11:00")),
    (error) =>
      error.status === 409 &&
      error.details?.code === "WALK_IN_DUPLICATE_CANDIDATES" &&
      error.details.candidates.some(
        (candidate) =>
          candidate.patientId === shell.patientId &&
          candidate.isInvitationEligible === true &&
          candidate.hasEmailInvitation === true &&
          candidate.canResendInvitation === true,
      ),
  );
  const search = await request(`/staff/patients?search=Invitation`, { headers: staffHeaders });
  assert.equal(search.patients.find((entry) => entry.id === shell.patientId)?.isInvitationEligible, true);
  assert.equal(search.patients.find((entry) => entry.id === shell.patientId)?.hasEmailInvitation, true);
  assert.equal(search.patients.find((entry) => entry.id === shell.patientId)?.canResendInvitation, true);
  const resendPath = (id) => `/staff/patients/${id}/invitation/resend`;
  const resendRequest = (path, headers, body = {}) => request(path, {
    method: "POST", headers, body: JSON.stringify(body),
  });
  await assert.rejects(resendRequest(resendPath(baseline.patientId), secretaryHeaders),
    (error) => error.status === 403, "Only OPD staff may resend a patient invitation.");
  await assert.rejects(resendRequest(resendPath(baseline.patientId), staffHeaders, { email: invitationEmail }),
    (error) => error.status === 400, "The caller cannot choose another destination.");
  await assert.rejects(resendRequest(resendPath(optedOut.patientId), staffHeaders),
    (error) => error.status === 409, "A patient without an invitation email has nothing to resend.");
  await assert.rejects(resendRequest(resendPath(shell.patientId), staffHeaders),
    (error) => error.status === 503, "Provider failure must not be reported as a sent invitation.");
  await assert.rejects(resendRequest(resendPath(shell.patientId), staffHeaders),
    (error) => error.status === 429, "Repeated resends to the same patient are limited.");
  const olderInvitation = await prisma.user.create({ data: {
    email: `older-invitation-${stamp}@counter.invalid`, accountOrigin: "STAFF_REGISTERED", roleId: patientRole.id,
    termsAcceptedAt: new Date(), termsVersion: "1.0",
    patient: { create: { firstName: "Earlier", lastName: "Invitation", contactNumber: "09170009999",
      addressLine: "Balayan, Batangas", dateOfBirth: toDatabaseDate("1980-01-01") } },
  }, include: { patient: true } });
  userIds.push(olderInvitation.id);
  const olderRegistration = await prisma.appointment.create({ data: {
    patientId: olderInvitation.patient.id, doctorId, bookedById: staff.id, source: "WALK_IN",
    appointmentDate: toDatabaseDate("2026-11-01"), startTime: "08:00", endTime: "08:30", status: "COMPLETED",
  } });
  await prisma.auditTrail.create({ data: { actorUserId: staff.id, action: "PATIENT_INVITATION_ATTEMPT",
    entityType: "APPOINTMENT", entityId: olderRegistration.id, newValues: { outcome: "failed" } } });
  await assert.rejects(resendRequest(resendPath(olderInvitation.patient.id), staffHeaders, {
    email: "confirmed@example.invalid", physicalIdChecked: true, emailConfirmed: true,
  }), (error) => error.status === 503 && error.details?.code === "INVITATION_EMAIL_SAVED",
  "A failed delivery returns the safe saved-email flag through the real API.");
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: olderRegistration.id } }))
    .patientInvitationEmail, "confirmed@example.invalid");
  const legacySearch = await request("/staff/patients?search=Legacy", { headers: staffHeaders });
  const linkedSearch = await request("/staff/patients?search=Linked", { headers: staffHeaders });
  assert.equal(legacySearch.patients.find((entry) => entry.id === legacy.patient.id)?.isInvitationEligible, false);
  assert.equal(linkedSearch.patients.find((entry) => entry.id === linked.patient.id)?.isInvitationEligible, false);
  for (const patient of [legacy.patient, linked.patient]) {
    await assert.rejects(
      postWalkIn(
        staffHeaders,
        visit(
          {
            newPatient: {
              firstName: patient.firstName,
              lastName: patient.lastName,
              contactNumber: patient.contactNumber,
              addressLine: patient.addressLine,
              dateOfBirth: "1980-01-01",
            },
          },
          "11:30",
        ),
      ),
      (error) =>
        error.status === 409 &&
        error.details?.candidates.some(
          (candidate) =>
            candidate.patientId === patient.id &&
            candidate.isInvitationEligible === false,
        ),
    );
  }

  // The existing-record path is an independent later visit. Retire this
  // fixture's original queue entry instead of inventing another arrival slot
  // within the same server minute and colliding with the visit uniqueness key.
  await prisma.$transaction([
    prisma.queue.updateMany({ where: { appointmentId: optedIn.appointmentId }, data: { status: "CANCELLED" } }),
    prisma.appointment.update({ where: { id: optedIn.appointmentId }, data: {
      status: "CANCELLED", cancelledAt: new Date(), cancelledById: staff.id,
    } }),
  ]);
  for (const [patientId, time, reason] of [
    [shell.patientId, "09:30", "not-configured"],
    [legacy.patient.id, "10:00", "ineligible"],
    [linked.patient.id, "10:30", "ineligible"],
  ]) {
    const response = await postWalkIn(
      staffHeaders,
      visit({ existingPatientId: patientId }, time, {
        invitePatient: true,
        inviteEmail: invitationEmail,
      }),
    );
    assert.ok(response.queueNumber);
    assert.equal(response.patientId, patientId);
    assert.equal(response.accountConnectionEligible, patientId === shell.patientId);
    assert.equal(response.invitationSent, false);
    assert.equal(response.invitationError, reason);
    assert.equal(response.registrationHandoff, undefined);
  }
  const audits = await prisma.auditTrail.findMany({
    where: { actorUserId: staff.id, action: "PATIENT_INVITATION_ATTEMPT", entityId: { not: olderRegistration.id } },
  });
  assert.equal(audits.length, 4);
  assert.ok(audits.every((entry) => !JSON.stringify(entry).includes(invitationEmail)));

  let requestPayload;
  const invitedAuthUserId = randomUUID();
  const invitationContext = {
    email: invitationEmail,
    clientOrigin: "http://localhost:5173",
    actorUserId: staff.id,
    patientId: optedIn.patientId,
    appointmentId: optedIn.appointmentId,
    configured: true,
  };
  const accepted = await sendPatientInvitation({
    ...invitationContext,
    email: `  ${invitationEmail.toUpperCase()}  `,
    createInvitation: async (payload) => {
      requestPayload = payload;
      return { id: invitedAuthUserId, email: invitationEmail };
    },
  });
  assert.equal(accepted.sent, true);
  assert.deepEqual(requestPayload, {
    emailAddress: invitationEmail,
    notify: true,
    redirectUrl: "http://localhost:5173/auth/complete?mode=invitation",
  });
  const binding = await prisma.patientInvitation.findUniqueOrThrow({
    where: { authUserId: invitedAuthUserId },
  });
  assert.equal(binding.invitedEmail, invitationEmail);
  assert.equal(binding.targetPatientId, optedIn.patientId);
  assert.equal(binding.issuedByUserId, staff.id);
  assert.equal(binding.appointmentId, optedIn.appointmentId);
  assert.equal(binding.consumedAt, null);
  assert.equal(binding.consumedByUserId, null);
  assert.equal(binding.revokedAt, null);
  assert.equal(binding.expiresAt.getTime() - binding.createdAt.getTime(), 24 * 60 * 60 * 1000);
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: optedIn.patientId } })).userId,
    shell.patient.userId, "sending an invitation does not claim the record");

  const beforeFailures = await prisma.patientInvitation.count();
  const wrongEmailAuthUserId = randomUUID();
  for (const returnedUser of [
    { email: invitationEmail },
    { id: wrongEmailAuthUserId, email: "another-patient@example.test" },
  ]) {
    const invalidResponse = await sendPatientInvitation({
      ...invitationContext,
      createInvitation: async () => returnedUser,
    });
    assert.deepEqual(invalidResponse, { sent: false, reason: "unavailable" });
    assert.equal(await prisma.patientInvitation.count(), beforeFailures,
      "invalid provider responses cannot create a record binding");
  }
  assert.equal(await prisma.patientInvitation.findUnique({ where: { authUserId: wrongEmailAuthUserId } }), null);
  const rejected = await sendPatientInvitation({
    ...invitationContext,
    createInvitation: async () => { throw new Error(`Existing account: ${invitationEmail}`); },
  });
  assert.deepEqual(rejected, { sent: false, reason: "unavailable" });
  assert.equal(await prisma.patientInvitation.count(), beforeFailures,
    "a provider failure cannot create a record binding");

  const attemptedRetarget = await sendPatientInvitation({
    ...invitationContext,
    patientId: baseline.patientId,
    appointmentId: baseline.appointmentId,
    createInvitation: async () => ({ id: invitedAuthUserId, email: invitationEmail }),
  });
  assert.deepEqual(attemptedRetarget, { sent: false, reason: "unavailable" });
  assert.equal(await prisma.patientInvitation.count(), beforeFailures);
  assert.deepEqual(await prisma.patientInvitation.findUniqueOrThrow({
    where: { authUserId: invitedAuthUserId },
  }), binding, "a repeated provider identity cannot overwrite the original target");

  const refreshTime = new Date(binding.createdAt.getTime() + 60 * 1000);
  await prisma.patientInvitation.update({ where: { id: binding.id }, data: {
    expiresAt: new Date(binding.createdAt.getTime() - 1000),
  } });
  const resend = () => sendPatientInvitation({
    ...invitationContext,
    currentTime: () => refreshTime,
    createInvitation: async () => ({ id: invitedAuthUserId, email: invitationEmail }),
  });
  assert.deepEqual(await resend(), { sent: true });
  const refreshed = await prisma.patientInvitation.findUniqueOrThrow({
    where: { authUserId: invitedAuthUserId },
  });
  assert.equal(refreshed.id, binding.id, "a safe re-invite refreshes the existing binding");
  assert.equal(refreshed.createdAt.getTime(), binding.createdAt.getTime(),
    "refresh preserves the original issuance time used to detect later claim decisions");
  assert.equal(refreshed.expiresAt.getTime(), refreshTime.getTime() + 24 * 60 * 60 * 1000);
  assert.equal(refreshed.targetPatientId, binding.targetPatientId);
  assert.equal(refreshed.appointmentId, binding.appointmentId);
  assert.equal(refreshed.issuedByUserId, binding.issuedByUserId);
  assert.equal(await prisma.patientInvitation.count(), beforeFailures);

  const consumedBinding = await prisma.patientInvitation.update({
    where: { id: binding.id },
    data: { consumedAt: refreshTime, consumedByUserId: legacy.id },
  });
  assert.deepEqual(await resend(), { sent: false, reason: "unavailable" });
  assert.deepEqual(await prisma.patientInvitation.findUniqueOrThrow({ where: { id: binding.id } }),
    consumedBinding, "a consumed invitation cannot be refreshed");
  const revokedBinding = await prisma.patientInvitation.update({
    where: { id: binding.id },
    data: { consumedAt: null, consumedByUserId: null, revokedAt: refreshTime },
  });
  assert.deepEqual(await resend(), { sent: false, reason: "unavailable" });
  assert.deepEqual(await prisma.patientInvitation.findUniqueOrThrow({ where: { id: binding.id } }),
    revokedBinding, "a revoked invitation cannot be refreshed");

  const auditSamples = [];
  let slowCalls = 0;
  for (const sender of [
    async () => ({ sent: true }),
    async () => ({ sent: false, reason: "unavailable" }),
    async () => { slowCalls += 1; return new Promise(() => {}); },
  ]) {
    const result = await attemptPatientInvitation({
      email: invitationEmail,
      clientOrigin: "http://localhost:5173",
      actorUserId: staff.id,
      patientId: optedIn.patientId,
      appointmentId: optedIn.appointmentId,
      eligible: true,
      sendInvitation: sender,
      writeAudit: async (entry) => { auditSamples.push(entry); },
      timeoutMs: 1,
    });
    assert.equal(typeof result.invitationSent, "boolean");
  }
  assert.deepEqual(auditSamples.map((entry) => entry.newValues.outcome), [
    "accepted", "failed", "unknown",
  ]);
  assert.equal(slowCalls, 1, "a timeout must not retry the request");
  assert.ok(auditSamples.every((entry) => !JSON.stringify(entry).includes(invitationEmail)));
  const afterAuditFailure = await attemptPatientInvitation({
    email: invitationEmail,
    clientOrigin: "http://localhost:5173",
    actorUserId: staff.id,
    patientId: optedIn.patientId,
    appointmentId: optedIn.appointmentId,
    eligible: true,
    sendInvitation: async () => ({ sent: true }),
    writeAudit: async () => { throw new Error("audit unavailable"); },
  });
  assert.equal(afterAuditFailure.invitationSent, true);
  console.log("Walk-in invitation validation, eligibility, provider identity binding, no-code opt-in, privacy and outcomes passed.");
}

main()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await prisma.auditTrail.deleteMany({ where: { actorUserId: { in: userIds } } });
    await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.patientAccountPairing.deleteMany({ where: { initiatedByUserId: { in: userIds } } });
    await prisma.patientInvitation.deleteMany({ where: { issuedByUserId: { in: userIds } } });
    if (doctorId) {
      await prisma.priorityRequest.deleteMany({ where: { queue: { queueSession: { doctorId } } } });
      await prisma.queue.deleteMany({ where: { queueSession: { doctorId } } });
      await prisma.queueSession.deleteMany({ where: { doctorId } });
      await prisma.appointment.deleteMany({ where: { doctorId } });
      await prisma.doctorSchedule.deleteMany({ where: { doctorId } });
    }
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });
