import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
import { auditMatchSurfaced } from "../../src/services/patientMatchService.js";
import { identityClient } from "../../src/security/supabaseIdentity.js";
import { completeAccountPairing } from "../../src/services/patientAccountConnectionService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { checkStaffNotifications } from "../../src/services/staffNotificationService.js";
import { medicalRequestDocumentDirectory } from "../../src/services/documentStorageService.js";
import { seedWalkInClinicSchedule } from "./support/patient-directory-archive-fixtures.js";

/* The scenario this whole feature exists for: somebody is registered at the OPD
   counter, then later discovers the portal and signs up. Without a link they
   end up with two records, and nothing in the system can join them. */

const stamp = Date.now().toString().slice(-7);
const nameStamp = stamp.replace(/\d/g, digit => "abcdefghij"[Number(digit)]);
const password = "RecordClaim123!";
const prefix = `record-claim-${stamp}`;
const staffEmail = `${prefix}-staff@eopd.test`;
const doctorEmail = `${prefix}-doctor@eopd.test`;
const claimantEmail = `${prefix}-claimant@eopd.test`;
const dismisserEmail = `${prefix}-dismisser@eopd.test`;
const latecomerEmail = `${prefix}-latecomer@eopd.test`;

const counterNumber = `0917${stamp}`;
const onlineNumber = counterNumber;
const secondCounterNumber = `0918${stamp}`;

const today = getBusinessDateText();

let server;
let baseUrl;
let doctorId;
let createdUserIds = [];
let counterPaymentId;
let counterMedicalRequestId;
let documentFixturePath;
let removedReviewPermission;

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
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

function expectRejection(promise) {
  return promise.then(
    () => null,
    (error) => error,
  );
}

async function authHeaders(email) {
  const { accessToken } = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });

  return { Authorization: `Bearer ${accessToken}` };
}

function profilePayload(overrides = {}) {
  return {
    firstName: "Maria",
    lastName: `Santos${nameStamp}`,
    contactNumber: onlineNumber,
    addressLine: "Poblacion, Balayan, Batangas",
    dateOfBirth: "1960-03-12",
    ...overrides,
  };
}

async function assertCounterDataHidden(headers, medicalRequestId, notificationId) {
  for (const path of [
    "/patient/appointments",
    "/patient/queue",
    "/patient/payments",
    "/patient/medical-requests",
    `/patient/medical-requests/${medicalRequestId}/document`,
  ]) {
    const result = await request(path, { headers }).then(body => ({body}), error => ({error}));
    if (result.error) assert.ok([403, 404].includes(result.error.status), `${path} must hide previous data`);
    else assert.ok(Object.values(result.body).filter(Array.isArray).every(rows => rows.length === 0), `${path} exposes no previous records`);
  }

  const inbox = await request("/notifications", { headers });
  assert.ok(
    inbox.notifications.every((entry) => entry.id !== notificationId),
    "counter notifications must stay on the counter shell before approval",
  );
}

async function main() {
  await ensureSystemRoles();

  const [patientRole, doctorRole, staffRole] = await Promise.all([
    prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "OPD_STAFF" } }),
  ]);
  const passwordHash = await hash(password, 4);

  // Patient accounts with no record yet -- exactly what a fresh sign-up is.
  async function createBareAccount(email, clerkId = null) {
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        roleId: patientRole.id,
        firebaseUid: clerkId ? `supabase:${clerkId}` : null,
        emailVerifiedAt: clerkId ? new Date() : null,
        termsAcceptedAt: new Date(),
        termsVersion: "1.0",
      },
    });
    createdUserIds.push(user.id);
    return user;
  }

  const claimantClerkId = `record_claim_${stamp}`;
  const claimantUser = await createBareAccount(claimantEmail, claimantClerkId);
  const dismisserUser = await createBareAccount(dismisserEmail);
  const latecomerUser = await createBareAccount(latecomerEmail);

  const doctorUser = await prisma.user.create({
    data: {
      email: doctorEmail,
      passwordHash,
      roleId: doctorRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctor: {
        create: {
          licenseNumber: `CLAIM-${stamp}`,
          firstName: "Claim",
          lastName: "Doctor",
          contactNumber: `0930${stamp}`,
          specialization: "General Medicine",
          isAcceptingAppointments: true,
        },
      },
    },
    include: { doctor: true },
  });
  createdUserIds.push(doctorUser.id);
  doctorId = doctorUser.doctor.id;
  await seedWalkInClinicSchedule({ doctorId, clinicDate: today, createdById: doctorUser.id });

  const staffUser = await prisma.user.create({
    data: {
      email: staffEmail,
      passwordHash,
      roleId: staffRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      opdStaff: {
        create: {
          employeeNumber: `CLAIM-${stamp}`,
          firstName: "Front",
          lastName: "Desk",
          contactNumber: `0931${stamp}`,
          position: "OPD Clerk",
        },
      },
    },
  });
  createdUserIds.push(staffUser.id);

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  const staffHeaders = await authHeaders(staffEmail);
  const doctorHeaders = await authHeaders(doctorEmail);
  const claimantHeaders = await authHeaders(claimantEmail);

  const reviewPermission = await prisma.permission.findUniqueOrThrow({
    where: { code: "PATIENT_RECORD_CLAIM_REVIEW" },
  });
  removedReviewPermission = await prisma.rolePermission.delete({
    where: { roleId_permissionId: {
      roleId: staffRole.id, permissionId: reviewPermission.id,
    } },
  });
  const unavailableId = randomUUID();
  for (const route of [
    `/staff/account-pairings/${unavailableId}`,
    `/staff/patients/${unavailableId}/pending-record-claims`,
    "/staff/duplicate-flags",
  ]) {
    assert.equal((await expectRejection(request(route, { headers: staffHeaders }))).status, 403);
  }
  assert.equal((await expectRejection(request(
    `/staff/patients/${unavailableId}/pending-record-claims/${randomUUID()}/refuse`,
    { method: "POST", headers: staffHeaders,
      body: JSON.stringify({ reviewNote: "Physical ID did not match" }) },
  ))).status, 403);
  await request("/staff/patients", { headers: staffHeaders });

  // 1. The counter registers a walk-in, which creates a claimable shell.
  const walkIn = await request("/staff/walk-ins", {
    method: "POST",
    headers: staffHeaders,
    body: JSON.stringify({
      doctorId,
      newPatient: {
        firstName: "Maria",
        lastName: `Santos${nameStamp}`,
        contactNumber: counterNumber,
        addressLine: "Poblacion, Balayan, Batangas",
        dateOfBirth: "1960-03-12",
      },
      appointmentDate: today,
      startTime: "09:00",
      endTime: "09:30",
    }),
  });
  assert.ok(walkIn.queueNumber, "the walk-in is queued");
  await prisma.rolePermission.create({ data: removedReviewPermission });
  removedReviewPermission = null;

  const shellPatient = await prisma.patient.findFirstOrThrow({
    where: { contactNumber: counterNumber },
    include: { user: true },
  });
  createdUserIds.push(shellPatient.userId);
  assert.equal(shellPatient.user.accountOrigin, "STAFF_REGISTERED");
  assert.equal(shellPatient.user.firebaseUid, null);
  assert.equal(shellPatient.user.claimedAt, null);
  assert.equal(
    shellPatient.contactNumberNormalized,
    counterNumber.replace(/\D/g, "").slice(-10),
  );

  const counterNotifications = await prisma.notification.findMany({
    where: { userId: shellPatient.userId },
  });
  assert.equal(counterNotifications.length, 1, "the queue number was notified");
  assert.equal(counterNotifications[0].type, "QUEUE_UPDATE");

  const counterPayment = await prisma.paymentRecord.create({
    data: {
      appointmentId: walkIn.appointmentId,
      subtotal: 650,
      amountDue: 650,
      method: "CASH",
      isPosted: true,
    },
  });
  counterPaymentId = counterPayment.id;
  await fs.mkdir(medicalRequestDocumentDirectory, { recursive: true });
  documentFixturePath = path.join(medicalRequestDocumentDirectory, `${randomUUID()}.pdf`);
  const documentFixture = Buffer.from("%PDF-1.4\n%%EOF\n");
  await fs.writeFile(documentFixturePath, documentFixture);
  const counterMedicalRequest = await prisma.medicalRequest.create({
    data: {
      patientId: shellPatient.id,
      requestType: "MEDICAL_CERTIFICATE",
      purpose: "Pre-link ownership check",
      status: "RELEASED",
      documentFileName: "counter-record.pdf",
      documentMimeType: "application/pdf",
      documentStoragePath: documentFixturePath,
    },
  });
  counterMedicalRequestId = counterMedicalRequest.id;
  await assertCounterDataHidden(
    claimantHeaders,
    counterMedicalRequestId,
    counterNotifications[0].id,
  );

  /* 2. The same person signs up and fills in the profile form, writing their
        number with the country code this time. */
  const currentProfile = await request("/patient/profile", {
    method: "PUT", headers: claimantHeaders, body: JSON.stringify(profilePayload()),
  });
  assert.ok(currentProfile.profile.id);
  assert.notEqual(currentProfile.profile.id, shellPatient.id);
  assert.equal(await prisma.patient.count({ where: { userId: claimantUser.id } }), 1);
  await assertCounterDataHidden(claimantHeaders, counterMedicalRequestId, counterNotifications[0].id);

  // 5. A target outside the server's fresh identity match cannot open a request.
  const claimsBeforeSubmission = await prisma.patientRecordClaim.count();
  const claimRequest = {
    method: "POST",
    headers: claimantHeaders,
    body: JSON.stringify({
      targetPatientId: shellPatient.id,
    }),
  };
  const unknownTargetError = await expectRejection(request("/patient/record-claims/from-profile", {
    ...claimRequest,
    body: JSON.stringify({ targetPatientId: randomUUID() }),
  }));
  assert.equal(unknownTargetError.status, 409);
  assert.equal(await prisma.patientRecordClaim.count(), claimsBeforeSubmission);

  // Opening a request releases no counter history; only staff verification does.
  const requestWindowStartedAt = new Date();
  const submitted = await request("/patient/record-claims/from-profile", claimRequest);
  assert.equal(submitted.claim.status, "PENDING");
  await checkStaffNotifications(prisma, new Date(Date.now() + 1000), requestWindowStartedAt);
  await checkStaffNotifications(prisma, new Date(Date.now() + 1000), requestWindowStartedAt);
  const staffInbox = await request("/notifications", { headers: staffHeaders });
  assert.equal(staffInbox.notifications.filter(entry => entry.title === "Patient record link request").length, 1,
    "immediate notification and repeated backfill must create only one alert for a submission");
  const ownClaims = await request("/patient/record-claims", { headers: claimantHeaders });
  assert.ok(ownClaims.claims.some((claim) => claim.id === submitted.claim.id));

  const pendingSession = await request("/auth/me", { headers: claimantHeaders });
  assert.equal(pendingSession.user.pendingRecordClaim, true);
  assert.equal(pendingSession.user.profileComplete, true);
  assert.equal(pendingSession.redirectPath, "/patient/dashboard");
  await assertCounterDataHidden(
    claimantHeaders,
    counterMedicalRequestId,
    counterNotifications[0].id,
  );

  // A pending connection does not block editing the account's own profile.
  const pendingProfile = await request("/patient/profile", { method: "PUT", headers: claimantHeaders, body: JSON.stringify(profilePayload()) });
  assert.equal(pendingProfile.profile.id, currentProfile.profile.id);

  /* 7. OPD staff are the only reviewers. A doctor is the most plausible wrong
        answer, and the patient themselves is the one that matters most. */
  for (const headers of [doctorHeaders, claimantHeaders]) {
    const forbidden = await expectRejection(
      request(`/staff/record-claims/${submitted.claim.id}/approve`, {
        method: "POST",
        headers,
        body: JSON.stringify({}),
      }),
    );
    assert.equal(forbidden.status, 403);
  }

  const pendingList = await request("/staff/record-claims", {
    headers: staffHeaders,
  });
  const staffClaim = pendingList.claims.find(
    (entry) => entry.id === submitted.claim.id,
  );
  assert.ok(staffClaim, "the request reaches the OPD staff worklist");
  // The clerk compares a physical ID against both columns, so both must be there.
  assert.equal(staffClaim.claimant.submitted.fullName, `Maria Santos${nameStamp}`);
  assert.equal(staffClaim.claimant.submitted.dateOfBirth, "1960-03-12");
  assert.equal(staffClaim.record.contactNumber, counterNumber);
  assert.equal(staffClaim.record.isClaimable, true);
  const pendingPage = await request(`/staff/record-claims?status=PENDING&pageSize=1&search=${encodeURIComponent(claimantEmail)}`, {
    headers: staffHeaders,
  });
  assert.equal(pendingPage.claims[0].id, submitted.claim.id);
  assert.equal(pendingPage.hasMore, false);
  assert.equal(pendingPage.nextCursor, null);

  // 8. A note alone cannot approve an old request. The bound session is required.
  const noteOnly = await expectRejection(request(
    `/staff/record-claims/${submitted.claim.id}/approve`,
    {
      method: "POST",
      headers: staffHeaders,
      body: JSON.stringify({ reviewNote: "PhilSys ID checked at counter." }),
    },
  ));
  assert.equal(noteOnly.status, 400);
  const pendingClaim = await prisma.patientRecordClaim.findUniqueOrThrow({
    where: { id: submitted.claim.id },
  });
  const pairing = await prisma.patientAccountPairing.create({
    data: {
      codeHash: randomBytes(32).toString("hex"),
      targetPatientId: shellPatient.id,
      initiatedByUserId: staffUser.id,
      claimantUserId: claimantUser.id,
      clerkUserId: claimantClerkId,
      clerkSessionId: `session_${claimantClerkId}`,
      legacyClaimId: pendingClaim.id,
      legacyClaimUpdatedAt: pendingClaim.updatedAt,
      expiresAt: new Date(Date.now() + 5 * 60_000),
      boundAt: new Date(),
    },
  });
  const setupDraft = profilePayload({
    needsCompletion: true,
    firstName: "Stale draft",
  });
  const boundSave = await expectRejection(request("/patient/profile", {
    method: "PUT",
    headers: claimantHeaders,
    body: JSON.stringify(setupDraft),
  }));
  assert.equal(boundSave.status, 409);
  assert.equal(boundSave.details?.code, "PATIENT_PROFILE_SETUP_STALE");
  assert.equal(await prisma.patient.count({ where: { userId: claimantUser.id } }), 1);
  const session = async (id) => ({
    id, userId: claimantClerkId, status: "active",
    expireAt: Math.floor(Date.now() / 1000) + 3600,
  });
  // Exercise the real HTTP validator and controller with the exact worklist payload.
  const originalSession = identityClient.sessions.getSession;
  const originalIdentityUser = identityClient.users.getUser;
  let connection;
  try {
    identityClient.sessions.getSession = session;
    identityClient.users.getUser = async () => ({
      id: claimantClerkId,
      email: claimantUser.email,
      email_confirmed_at: new Date().toISOString(),
      legalAcceptedAt: new Date().toISOString(),
    });
    const mismatchedClaim = await expectRejection(request(`/staff/account-pairings/${pairing.id}/complete`, {
      method: "POST", headers: staffHeaders,
      body: JSON.stringify({ physicalIdChecked: true, expectedLegacyClaimId: randomUUID() }),
    }));
    assert.equal(mismatchedClaim.status, 409);
    assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: shellPatient.id } })).userId, shellPatient.userId);
    assert.equal((await prisma.patientAccountPairing.findUniqueOrThrow({ where: { id: pairing.id } })).consumedAt, null);
    assert.equal((await prisma.patientRecordClaim.findUniqueOrThrow({ where: { id: submitted.claim.id } })).status, "PENDING");
    ({ connection } = await request(`/staff/account-pairings/${pairing.id}/complete`, {
      method: "POST", headers: staffHeaders,
      body: JSON.stringify({ physicalIdChecked: true, expectedLegacyClaimId: submitted.claim.id, note: "PhilSys ID checked at counter." }),
    }));
  } finally {
    identityClient.sessions.getSession = originalSession;
    identityClient.users.getUser = originalIdentityUser;
  }
  assert.equal(connection.status, "CONSUMED");
  assert.equal((await prisma.patientRecordClaim.findUniqueOrThrow({
    where: { id: submitted.claim.id },
  })).status, "APPROVED");
  const historyPage = await request(`/staff/record-claims?status=HISTORY&pageSize=10&search=${encodeURIComponent(claimantEmail)}`, {
    headers: staffHeaders,
  });
  assert.equal(historyPage.claims[0].id, submitted.claim.id);
  assert.equal(historyPage.claims[0].status, "APPROVED");
  assert.deepEqual(historyPage.claims[0].reviewedBy, { userId: staffUser.id, name: "Front Desk" });
  assert.ok(historyPage.claims[0].reviewedAt);

  const linkedPatient = await prisma.patient.findUniqueOrThrow({
    where: { id: shellPatient.id },
  });
  assert.equal(
    linkedPatient.userId,
    shellPatient.userId,
    "the previous record stays intact and verified access is separate",
  );
  assert.equal((await prisma.patientRecordAccess.findUniqueOrThrow({ where: { patientId: shellPatient.id } })).userId, claimantUser.id);
  const staleSave = await expectRejection(request("/patient/profile", {
    method: "PUT",
    headers: claimantHeaders,
    body: JSON.stringify(setupDraft),
  }));
  assert.equal(staleSave.status, 409);
  assert.equal(staleSave.details?.code, "PATIENT_PROFILE_SETUP_STALE");
  assert.equal((await prisma.patient.findUniqueOrThrow({
    where: { id: shellPatient.id },
  })).firstName, shellPatient.firstName);

  const retiredShell = await prisma.user.findUniqueOrThrow({
    where: { id: shellPatient.userId },
  });
  assert.equal(retiredShell.status, "ARCHIVED");
  assert.ok(retiredShell.deletedAt, "the shell is retired");

  const claimantAfter = await prisma.user.findUniqueOrThrow({
    where: { id: claimantUser.id },
  });
  assert.ok(claimantAfter.claimedAt, "the surviving account is marked claimed");
  assert.equal(
    claimantAfter.accountOrigin,
    "SELF_SIGNUP",
    "the survivor must not start looking like a claimable shell",
  );

  const movedNotifications = await prisma.notification.findMany({
    where: { userId: claimantUser.id },
    orderBy: { createdAt: "asc" },
  });
  assert.ok(
    movedNotifications.some((entry) => entry.type === "QUEUE_UPDATE"),
    "the counter's queue notification followed the patient",
  );
  assert.ok(
    movedNotifications.some((entry) => entry.title === "Hospital record linked"),
    "the patient is told the link went through",
  );
  assert.equal(
    await prisma.notification.count({ where: { userId: shellPatient.userId } }),
    0,
  );

  const approvalAudit = await prisma.auditTrail.findFirstOrThrow({
    where: { action: "PATIENT_ACCOUNT_CONNECTED", entityId: pairing.id },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(approvalAudit.actorUserId, staffUser.id);
  assert.equal(approvalAudit.oldValues.patientUserId, shellPatient.userId);
  assert.equal(approvalAudit.newValues.patientUserId, claimantUser.id);

  /* 9. The proof that any of this was worth doing: the visit recorded at the
        counter is now in the patient's own account. */
  const appointments = await request("/patient/appointments", {
    headers: claimantHeaders,
  });
  assert.equal(appointments.appointments.length, 1);
  assert.equal(appointments.appointments[0].source, "WALK_IN");
  const queues = await request("/patient/queue", { headers: claimantHeaders });
  assert.ok(queues.queues.some((queue) => queue.queueNumber === walkIn.queueNumber));
  const payments = await request("/patient/payments", { headers: claimantHeaders });
  assert.ok(payments.payments.some((payment) => payment.id === counterPaymentId));
  const medicalRequests = await request("/patient/medical-requests", {
    headers: claimantHeaders,
  });
  assert.ok(medicalRequests.requests.some((entry) => entry.id === counterMedicalRequestId));
  const documentResponse = await fetch(
    `${baseUrl}/patient/medical-requests/${counterMedicalRequestId}/document`,
    { headers: claimantHeaders },
  );
  assert.equal(documentResponse.status, 200);
  assert.deepEqual(Buffer.from(await documentResponse.arrayBuffer()), documentFixture);
  const inboxAfter = await request("/notifications", { headers: claimantHeaders });
  assert.ok(inboxAfter.notifications.some((entry) => entry.id === counterNotifications[0].id));

  // 10. A second approval has nothing left to do.
  const reapproveError = await expectRejection(completeAccountPairing(
    { actorUserId: staffUser.id }, pairing.id,
    { physicalIdChecked: true }, { fetchSession: session },
  ));
  assert.equal(reapproveError.statusCode, 409);

  /* 11. A stranger with the same number is not offered the record, because it
         is no longer a claimable shell -- but the collision is flagged, since
         two records for one person is something only a human can settle. */
  const latecomerHeaders = await authHeaders(latecomerEmail);
  const latecomerProfile = await request("/patient/profile", {
    method: "PUT",
    headers: latecomerHeaders,
    body: JSON.stringify(profilePayload()),
  });
  assert.ok(latecomerProfile.profile.id, "the latecomer is not blocked");

  const duplicateFlag = await prisma.auditTrail.findFirst({
    where: {
      action: "DUPLICATE_PATIENT_RECORD_SUSPECTED",
      actorUserId: latecomerUser.id,
    },
  });
  assert.ok(duplicateFlag, "a possible duplicate is flagged for staff");
  assert.equal(duplicateFlag.newValues.source, "PROFILE_COMPLETION");

  const flags = await request("/staff/duplicate-flags", {
    headers: staffHeaders,
  });
  assert.ok(
    flags.flags.some((entry) => entry.source === "PROFILE_COMPLETION"),
    "the flag reaches the OPD staff view",
  );

  /* 12. The escape hatch. A different person who happens to match must be able
         to say so and carry on, or the match prompt becomes a lockout. */
  await request("/staff/walk-ins", {
    method: "POST",
    headers: staffHeaders,
    body: JSON.stringify({
      doctorId,
      newPatient: {
        firstName: "Pedro",
        lastName: `Reyes${nameStamp}`,
        contactNumber: secondCounterNumber,
        addressLine: "Calzada, Balayan, Batangas",
        dateOfBirth: "1975-07-04",
      },
      appointmentDate: today,
      startTime: "10:00",
      endTime: "10:30",
    }),
  });
  const secondShell = await prisma.patient.findFirstOrThrow({
    where: { contactNumber: secondCounterNumber },
  });
  createdUserIds.push(secondShell.userId);

  const dismisserHeaders = await authHeaders(dismisserEmail);
  const dismisserProfile = profilePayload({
    firstName: "Pedro",
    lastName: `Reyes${nameStamp}`,
    contactNumber: secondCounterNumber,
    dateOfBirth: "1975-07-04",
  });

  const secondMatch = await request("/patient/profile", {
      method: "PUT",
      headers: dismisserHeaders,
      body: JSON.stringify(dismisserProfile),
    });
  assert.ok(secondMatch.profile.id);

  /* Every profile submission that exposes a match must be visible in the audit
     trail. Equal result counts are not evidence that two probes were the same. */
  const surfacedBefore = await prisma.auditTrail.count({
    where: {
      action: "PATIENT_RECORD_MATCH_SURFACED",
      actorUserId: dismisserUser.id,
    },
  });
  await auditMatchSurfaced({ actorUserId: dismisserUser.id }, 1);
  await auditMatchSurfaced({ actorUserId: dismisserUser.id }, 1);
  const surfacedAfter = await prisma.auditTrail.count({
    where: {
      action: "PATIENT_RECORD_MATCH_SURFACED",
      actorUserId: dismisserUser.id,
    },
  });
  assert.equal(surfacedAfter, surfacedBefore + 2);

  await request(`/patient/record-claims/${secondShell.id}`, {
    method: "DELETE",
    headers: dismisserHeaders,
  });

  const dismissalFlag = await prisma.auditTrail.findFirst({
    where: {
      action: "DUPLICATE_PATIENT_RECORD_SUSPECTED",
      actorUserId: dismisserUser.id,
      entityId: secondShell.id,
    },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(
    dismissalFlag?.newValues?.source,
    "PATIENT_DISMISSAL",
    "a dismissed strong match must reach the staff duplicate worklist",
  );

  const ownRecord = await request("/patient/profile", {
    method: "PUT",
    headers: dismisserHeaders,
    body: JSON.stringify(dismisserProfile),
  });
  assert.ok(ownRecord.profile.id, "a dismissal lets the patient continue");

  // 13. And the dismissed record stays dismissed rather than being re-offered.
  const dismissed = await prisma.patientRecordClaim.findFirstOrThrow({
    where: { claimantUserId: dismisserUser.id, targetPatientId: secondShell.id },
  });
  assert.equal(dismissed.status, "DISMISSED");
  assert.equal(
    dismissed.submittedFullName,
    null,
    "a dismissal records no submission it never made",
  );
  const dismissedHistory = await request(`/staff/record-claims?status=HISTORY&pageSize=10&search=${encodeURIComponent(dismisserEmail)}`, {
    headers: staffHeaders,
  });
  assert.deepEqual(dismissedHistory.claims, [], "dismissal-only matches stay outside request history");

  /* 14. Concurrent profile save and request submission must leave one pending
         request and no second patient record. */
  const raceUser = await createBareAccount(`${prefix}-race@eopd.test`);
  const raceCounterNumber = `0919${stamp}`;
  const raceOnlineNumber = raceCounterNumber;
  const raceShellUser = await prisma.user.create({
    data: {
      email: `walkin.race-${stamp}@local.eopd`,
      roleId: patientRole.id,
      accountOrigin: "STAFF_REGISTERED",
      termsAcceptedAt: new Date(),
      termsVersion: "staff-registration-1.0",
      patient: {
        create: {
          firstName: "Rosa",
          lastName: `Concurrent${nameStamp}`,
          contactNumber: raceCounterNumber,
          contactNumberNormalized: raceCounterNumber.replace(/\D/g, "").slice(-10),
          addressLine: "Balayan, Batangas",
          dateOfBirth: new Date("1985-05-08T00:00:00.000Z"),
        },
      },
    },
    include: { patient: true },
  });
  createdUserIds.push(raceShellUser.id);
  const raceHeaders = await authHeaders(raceUser.email);
  const raceProfile = profilePayload({
    firstName: "Rosa",
    lastName: `Concurrent${nameStamp}`,
    contactNumber: raceOnlineNumber,
    dateOfBirth: "1985-05-08",
  });

  await request("/patient/profile", { method: "PUT", headers: raceHeaders, body: JSON.stringify(raceProfile) });
  const raceResults = await Promise.allSettled([
    request("/patient/profile", { method: "PUT", headers: raceHeaders, body: JSON.stringify(raceProfile) }),
    request("/patient/record-claims/from-profile", { method: "POST", headers: raceHeaders, body: JSON.stringify({ targetPatientId: raceShellUser.patient.id }) }),
  ]);
  assert.ok(raceResults.every(result => result.status === "fulfilled"));
  assert.equal(raceResults[1].value.claim.status, "PENDING");
  assert.equal(await prisma.patient.count({ where: { userId: raceUser.id } }), 1);
  assert.equal(await prisma.patientRecordClaim.count({ where: { claimantUserId: raceUser.id, status: "PENDING" } }), 1);

  console.log(
    "Record request submission, staff verification, historical connection, duplicate flagging, dismissal, and concurrent profile protection are correct.",
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (removedReviewPermission) {
      await prisma.rolePermission.create({ data: removedReviewPermission });
    }
    if (documentFixturePath) {
      await fs.unlink(documentFixturePath);
    }
    const fixtureUsers = await prisma.user.findMany({
      where: {
        OR: [
          { email: { startsWith: prefix } },
          { email: { startsWith: "walkin." }, accountOrigin: "STAFF_REGISTERED" },
        ],
      },
      select: { id: true },
    });
    const userIds = [
      ...new Set([...createdUserIds, ...fixtureUsers.map((user) => user.id)]),
    ];

    await prisma.patientAccountPairing.deleteMany({
      where: { OR: [
        { initiatedByUserId: { in: userIds } },
        { claimantUserId: { in: userIds } },
      ] },
    });
    await prisma.patientRecordClaim.deleteMany({
      where: { claimantUserId: { in: userIds } },
    });
    await prisma.auditTrail.deleteMany({
      where: { actorUserId: { in: userIds } },
    });
    await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
    if (counterPaymentId) {
      await prisma.paymentRecord.deleteMany({ where: { id: counterPaymentId } });
    }
    if (counterMedicalRequestId) {
      await prisma.medicalRequest.deleteMany({
        where: { id: counterMedicalRequestId },
      });
    }

    if (doctorId) {
      await prisma.priorityRequest.deleteMany({
        where: { queue: { queueSession: { doctorId } } },
      });
      await prisma.queue.deleteMany({
        where: { queueSession: { doctorId } },
      });
      await prisma.queueSession.deleteMany({ where: { doctorId } });
      await prisma.appointment.deleteMany({ where: { doctorId } });
      await prisma.doctorSchedule.deleteMany({ where: { doctorId } });
    }

    await prisma.patientRecordAccess.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
    server?.close();
  });
