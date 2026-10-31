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
      lastName: `Patient${index}${stamp}`,
      contactNumber: `0917${String(index).padStart(2, "0")}${stamp.slice(0, 6).replace(/[^0-9]/g, "0")}`,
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
          lastName: `Patient${stamp}`,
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
          lastName: `Patient${stamp}`,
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
          candidate.isInvitationEligible === true,
      ),
  );
  const search = await request(`/staff/patients?search=Invitation`, { headers: staffHeaders });
  assert.equal(search.patients.find((entry) => entry.id === shell.patientId)?.isInvitationEligible, true);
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
  await assert.rejects(
    issueAccountPairing({ actorUserId: staff.id }, {
      targetPatientId: optedIn.patientId,
      registrationProof: optedIn.registrationHandoff.proof,
    }),
    (error) => error.statusCode === 409,
  );

  const audits = await prisma.auditTrail.findMany({
    where: { actorUserId: staff.id, action: "PATIENT_INVITATION_ATTEMPT" },
  });
  assert.equal(audits.length, 4);
  assert.ok(audits.every((entry) => !JSON.stringify(entry).includes(invitationEmail)));

  let requestPayload;
  const accepted = await sendPatientInvitation({
    email: invitationEmail,
    clientOrigin: "http://localhost:5173",
    configured: true,
    createInvitation: async (payload) => { requestPayload = payload; },
  });
  assert.equal(accepted.sent, true);
  assert.deepEqual(requestPayload, {
    emailAddress: invitationEmail,
    notify: true,
    redirectUrl: "http://localhost:5173/auth/complete?mode=invitation",
  });
  const rejected = await sendPatientInvitation({
    email: invitationEmail,
    clientOrigin: "http://localhost:5173",
    configured: true,
    createInvitation: async () => { throw new Error(`Existing account: ${invitationEmail}`); },
  });
  assert.deepEqual(rejected, { sent: false, reason: "unavailable" });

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
    appointmentId: optedIn.appointmentId,
    eligible: true,
    sendInvitation: async () => ({ sent: true }),
    writeAudit: async () => { throw new Error("audit unavailable"); },
  });
  assert.equal(afterAuditFailure.invitationSent, true);
  console.log("Walk-in invitation validation, eligibility, privacy and outcomes passed.");
}

main()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await prisma.auditTrail.deleteMany({ where: { actorUserId: { in: userIds } } });
    await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.patientAccountPairing.deleteMany({ where: { initiatedByUserId: { in: userIds } } });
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
