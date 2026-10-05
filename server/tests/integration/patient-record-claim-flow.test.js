import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
import { auditMatchSurfaced } from "../../src/services/patientMatchService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

/* The scenario this whole feature exists for: somebody is registered at the OPD
   counter, then later discovers the portal and signs up. Without a link they
   end up with two records, and nothing in the system can join them. */

const stamp = Date.now().toString().slice(-8);
const password = "RecordClaim123!";
const prefix = `record-claim-${stamp}`;
const staffEmail = `${prefix}-staff@eopd.test`;
const doctorEmail = `${prefix}-doctor@eopd.test`;
const claimantEmail = `${prefix}-claimant@eopd.test`;
const dismisserEmail = `${prefix}-dismisser@eopd.test`;
const latecomerEmail = `${prefix}-latecomer@eopd.test`;

// The same number written the way the counter takes it and the way a patient
// types it. Matching these is the point of the normalized column.
const counterNumber = `0917${stamp}`;
const onlineNumber = `+63917${stamp}`;
const secondCounterNumber = `0918${stamp}`;

const today = getBusinessDateText();

let server;
let baseUrl;
let doctorId;
let createdUserIds = [];
let counterPaymentId;
let counterMedicalRequestId;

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
    lastName: `Santos${stamp}`,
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
    const error = await expectRejection(request(path, { headers }));
    assert.equal(error?.status, 403, `${path} must be gated before linking`);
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
  async function createBareAccount(email) {
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        roleId: patientRole.id,
        termsAcceptedAt: new Date(),
        termsVersion: "1.0",
      },
    });
    createdUserIds.push(user.id);
    return user;
  }

  const claimantUser = await createBareAccount(claimantEmail);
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

  // 1. The counter registers a walk-in, which creates a claimable shell.
  const walkIn = await request("/staff/walk-ins", {
    method: "POST",
    headers: staffHeaders,
    body: JSON.stringify({
      doctorId,
      newPatient: {
        firstName: "Maria",
        lastName: `Santos${stamp}`,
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
  const counterMedicalRequest = await prisma.medicalRequest.create({
    data: {
      patientId: shellPatient.id,
      requestType: "MEDICAL_CERTIFICATE",
      purpose: "Pre-link ownership check",
      status: "RELEASED",
      documentFileName: "counter-record.pdf",
      documentStoragePath: "test/counter-record.pdf",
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
  const matchError = await expectRejection(
    request("/patient/profile", {
      method: "PUT",
      headers: claimantHeaders,
      body: JSON.stringify(profilePayload()),
    }),
  );
  assert.ok(matchError, "a matching record must stop a second one being made");
  assert.equal(matchError.status, 409);
  assert.equal(matchError.details?.code, "PATIENT_RECORD_MATCH_FOUND");

  const [candidate] = matchError.details.candidates;
  assert.equal(candidate.id, shellPatient.id);
  assert.equal(candidate.matchReason, "PHONE_AND_NAME_DOB");
  assert.equal(candidate.birthYear, 1960);
  assert.equal(candidate.contactNumberSuffix, counterNumber.slice(-4));
  // Enough to recognise, not enough to harvest.
  for (const leaked of [
    "addressLine",
    "email",
    "dateOfBirth",
    "contactNumber",
    "hospitalPatientNumber",
  ]) {
    assert.ok(
      !(leaked in candidate),
      `the candidate must not carry ${leaked}`,
    );
  }

  // 3. Nothing was written: the whole point is that no duplicate exists yet.
  assert.equal(
    await prisma.patient.count({ where: { userId: claimantUser.id } }),
    0,
  );

  // 4. And the portal stays closed until this is settled one way or the other.
  const gatedError = await expectRejection(
    request("/patient/appointments", { headers: claimantHeaders }),
  );
  assert.equal(gatedError.status, 403);

  // 5. The patient says the record is theirs.
  const submitted = await request("/patient/record-claims", {
    method: "POST",
    headers: claimantHeaders,
    body: JSON.stringify({
      ...profilePayload(),
      targetPatientId: shellPatient.id,
    }),
  });
  assert.equal(submitted.claim.status, "PENDING");

  const pendingSession = await request("/auth/me", { headers: claimantHeaders });
  assert.equal(pendingSession.user.pendingRecordClaim, true);
  assert.equal(pendingSession.user.profileComplete, false);
  assert.equal(pendingSession.redirectPath, "/patient/link-record");
  await assertCounterDataHidden(
    claimantHeaders,
    counterMedicalRequestId,
    counterNotifications[0].id,
  );

  // 6. Saving the profile again while waiting says so, rather than repeating
  //    the match prompt the patient has already answered.
  const pendingError = await expectRejection(
    request("/patient/profile", {
      method: "PUT",
      headers: claimantHeaders,
      body: JSON.stringify(profilePayload()),
    }),
  );
  assert.equal(pendingError.details?.code, "PATIENT_RECORD_CLAIM_PENDING");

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
  assert.equal(staffClaim.claimant.submitted.fullName, `Maria Santos${stamp}`);
  assert.equal(staffClaim.claimant.submitted.dateOfBirth, "1960-03-12");
  assert.equal(staffClaim.record.contactNumber, counterNumber);
  assert.equal(staffClaim.record.isClaimable, true);

  // 8. The clerk checks the ID and approves.
  const approved = await request(
    `/staff/record-claims/${submitted.claim.id}/approve`,
    {
      method: "POST",
      headers: staffHeaders,
      body: JSON.stringify({ reviewNote: "PhilSys ID checked at counter." }),
    },
  );
  assert.equal(approved.claim.status, "APPROVED");

  const linkedPatient = await prisma.patient.findUniqueOrThrow({
    where: { id: shellPatient.id },
  });
  assert.equal(
    linkedPatient.userId,
    claimantUser.id,
    "the record now belongs to the online account",
  );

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
    where: { action: "PATIENT_RECORD_CLAIM_APPROVED" },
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

  // 10. A second approval has nothing left to do.
  const reapproveError = await expectRejection(
    request(`/staff/record-claims/${submitted.claim.id}/approve`, {
      method: "POST",
      headers: staffHeaders,
      body: JSON.stringify({}),
    }),
  );
  assert.equal(reapproveError.status, 409);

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
        lastName: `Reyes${stamp}`,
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
    lastName: `Reyes${stamp}`,
    contactNumber: secondCounterNumber,
    dateOfBirth: "1975-07-04",
  });

  const secondMatch = await expectRejection(
    request("/patient/profile", {
      method: "PUT",
      headers: dismisserHeaders,
      body: JSON.stringify(dismisserProfile),
    }),
  );
  assert.equal(secondMatch.details?.code, "PATIENT_RECORD_MATCH_FOUND");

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

  /* 14. A profile save and claim submission can arrive together from two tabs
         or a retried mobile request. They must never leave both a Patient row
         and a pending claim on the same account. */
  const raceUser = await createBareAccount(`${prefix}-race@eopd.test`);
  const raceCounterNumber = `0919${stamp}`;
  const raceOnlineNumber = `+63919${stamp}`;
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
          lastName: `Concurrent${stamp}`,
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
    lastName: `Concurrent${stamp}`,
    contactNumber: raceOnlineNumber,
    dateOfBirth: "1985-05-08",
  });

  const raceResults = await Promise.allSettled([
    request("/patient/profile", {
      method: "PUT",
      headers: raceHeaders,
      body: JSON.stringify(raceProfile),
    }),
    request("/patient/record-claims", {
      method: "POST",
      headers: raceHeaders,
      body: JSON.stringify({
        ...raceProfile,
        targetPatientId: raceShellUser.patient.id,
      }),
    }),
  ]);

  assert.equal(
    raceResults[1].status,
    "fulfilled",
    "the claim request should win or follow the serialized profile check",
  );
  assert.equal(
    await prisma.patient.count({ where: { userId: raceUser.id } }),
    0,
    "a concurrent profile save must not create a second patient record",
  );
  assert.equal(
    await prisma.patientRecordClaim.count({
      where: { claimantUserId: raceUser.id, status: "PENDING" },
    }),
    1,
  );

  console.log(
    "Counter record claiming, staff verification, duplicate flagging, dismissal, and concurrent profile protection are correct.",
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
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
    }

    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
    server?.close();
  });
