import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";

const secretHex = "2".repeat(64); // Disposable fixture key; no real Clerk request.
process.env.PATIENT_ACCOUNT_PAIRING_SECRET = secretHex;

const [{ app }, { prisma }, { ensureSystemRoles }, pairingService] = await Promise.all([
  import("../../src/app.js"),
  import("../../src/config/prisma.js"),
  import("../../src/services/roleService.js"),
  import("../../src/services/patientAccountPairingService.js"),
]);

const suffix = randomUUID();
const password = "PairingApi123!";
const users = [];
let server;
let target;
let doctor;
let appointment;
let queueSession;
let queue;
let claim;
let notification;
let ownedPatient;
let removedPermission;

async function createUser(label, roleCode, { online = false, shell = false } = {}) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const clerkId = online ? `test_${label}_${suffix}` : null;
  const user = await prisma.user.create({
    data: {
      roleId: role.id,
      email: `${label.toLowerCase()}.${suffix}@example.invalid`,
      passwordHash: await hash(password, 4),
      firebaseUid: clerkId ? `clerk:${clerkId}` : null,
      accountOrigin: shell ? "STAFF_REGISTERED" : "SELF_SIGNUP",
      status: "ACTIVE",
      emailVerifiedAt: online ? new Date() : null,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
    },
  });
  users.push(user);
  return { ...user, clerkId };
}

function provider(account) {
  return async (id) => ({
    id,
    primaryEmailAddress: {
      emailAddress: account.email,
      verification: { status: "verified" },
    },
    legalAcceptedAt: new Date().toISOString(),
  });
}

function patientContext(account) {
  return {
    actorUserId: account.id,
    clerkUserId: account.clerkId,
    clerkSessionId: `session_${account.clerkId}`,
  };
}

async function api(path, method = "GET", token, body) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let responseBody;
  try { responseBody = JSON.parse(text); } catch { responseBody = text; }
  return { status: response.status, body: responseBody };
}

async function tokenFor(account) {
  const result = await api("/auth/login", "POST", null, {
    email: account.email, password,
  });
  assert.equal(result.status, 200);
  return result.body.accessToken;
}

async function assertCareUnchanged(shellId) {
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: target.id } })).userId, shellId);
  assert.deepEqual(await prisma.appointment.findUniqueOrThrow({
    where: { id: appointment.id }, select: { id: true, patientId: true },
  }), { id: appointment.id, patientId: target.id });
  assert.deepEqual(await prisma.queue.findUniqueOrThrow({
    where: { id: queue.id }, select: { id: true, patientId: true, appointmentId: true },
  }), { id: queue.id, patientId: target.id, appointmentId: appointment.id });
  assert.deepEqual(await prisma.notification.findUniqueOrThrow({
    where: { id: notification.id }, select: { id: true, userId: true },
  }), { id: notification.id, userId: shellId });
}

try {
  await ensureSystemRoles();
  const staff = await createUser("pairStaff", "OPD_STAFF");
  const otherStaff = await createUser("pairOtherStaff", "OPD_STAFF");
  for (const [user, label] of [[staff, "initiator"], [otherStaff, "other"]]) {
    await prisma.oPDStaff.create({
      data: {
        userId: user.id, employeeNumber: `PAIR-${label}-${suffix.slice(0, 8)}`,
        firstName: "Pairing", lastName: label,
        contactNumber: `pair-${label}-${suffix.slice(0, 8)}`,
        position: "OPD Staff",
      },
    });
  }
  const shell = await createUser("pairShell", "PATIENT", { shell: true });
  const online = await createUser("pairOnline", "PATIENT", { online: true });
  const second = await createUser("pairSecond", "PATIENT", { online: true });
  const doctorUser = await createUser("pairDoctor", "DOCTOR");
  doctor = await prisma.doctor.create({
    data: {
      userId: doctorUser.id,
      firstName: "Pairing", lastName: "Doctor",
      contactNumber: `doctor-${suffix.slice(0, 8)}`,
      licenseNumber: `pair-${suffix}`,
      specialization: "General Medicine",
    },
  });
  target = await prisma.patient.create({
    data: {
      userId: shell.id,
      firstName: "Pairing", lastName: "Patient",
      contactNumber: `patient-${suffix.slice(0, 8)}`,
      addressLine: "Disposable counter record",
      dateOfBirth: new Date("2000-01-01T00:00:00Z"),
    },
  });
  const visitDate = new Date("2026-10-06T00:00:00.000Z");
  appointment = await prisma.appointment.create({
    data: {
      patientId: target.id, doctorId: doctor.id, bookedById: staff.id,
      appointmentDate: visitDate, startTime: "09:00", endTime: "09:30",
      source: "WALK_IN", status: "IN_QUEUE",
    },
  });
  queueSession = await prisma.queueSession.create({
    data: { doctorId: doctor.id, queueDate: visitDate, openedById: staff.id },
  });
  queue = await prisma.queue.create({
    data: {
      queueSessionId: queueSession.id, appointmentId: appointment.id,
      patientId: target.id, queueNumber: 1, createdById: staff.id,
    },
  });
  notification = await prisma.notification.create({
    data: {
      userId: shell.id, appointmentId: appointment.id, queueEntryId: queue.id,
      type: "QUEUE_UPDATE", channel: "IN_APP",
      title: "Queue place", message: "Disposable fixture notification",
    },
  });
  claim = await prisma.patientRecordClaim.create({
    data: {
      claimantUserId: online.id, targetPatientId: target.id,
      submittedFullName: "Pairing Patient",
      submittedContactNumber: `patient-${suffix.slice(0, 8)}`,
      submittedDateOfBirth: target.dateOfBirth,
    },
  });

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const staffToken = await tokenFor(staff);
  const otherStaffToken = await tokenFor(otherStaff);
  const patientToken = await tokenFor(online);
  const secondToken = await tokenFor(second);

  assert.equal((await api(`/staff/patients/${target.id}/account-pairings`, "POST")).status, 401);
  assert.equal((await api(`/staff/patients/${target.id}/account-pairings`, "POST", patientToken, {})).status, 403);
  assert.equal((await api("/patient/account-pairings/current", "GET", patientToken)).body.pairing, null);
  const issued = await api(`/staff/patients/${target.id}/account-pairings`, "POST", staffToken, { physicalIdChecked: true });
  assert.equal(issued.status, 201);
  assert.match(issued.body.code, /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.equal(issued.body.pairing.status, "ISSUED");
  const id = issued.body.pairing.id;
  const stored = await prisma.patientAccountPairing.findUniqueOrThrow({ where: { id } });
  assert.notEqual(stored.codeHash, issued.body.code);
  assert.equal(stored.codeHash.length, 64);
  assert.equal(stored.registrationAppointmentId, null);
  assert.equal(stored.automaticUntil, null);
  assert.equal((await api(`/staff/account-pairings/${id}`, "GET", otherStaffToken)).status, 404);
  const staffPreview = await api(`/staff/account-pairings/${id}`, "GET", staffToken);
  assert.equal(staffPreview.status, 200);
  assert.equal(staffPreview.body.target.id, target.id);
  assert.equal(staffPreview.body.receivingAccount, null);
  assert.equal(JSON.stringify(staffPreview.body).includes(issued.body.code), false);
  assert.equal((await api(`/staff/account-pairings/${id}`, "DELETE", otherStaffToken)).status, 404);
  assert.equal((await api("/patient/account-pairings/bind", "POST", patientToken, {
    code: issued.body.code, claimantUserId: second.id,
  })).status, 400);
  assert.equal((await api("/patient/account-pairings/bind", "POST", patientToken, {
    code: issued.body.code,
  })).status, 401); // Legacy test token cannot impersonate a Clerk session.
  assert.equal((await prisma.patientAccountPairing.findUniqueOrThrow({ where: { id } })).boundAt, null);
  await assert.rejects(
    pairingService.issueAccountPairing({ actorUserId: staff.id }, {
      targetPatientId: target.id,
    }, { secretHex: null }),
    (error) => error.statusCode === 503,
  );
  await assert.rejects(
    pairingService.bindAccountPairing({
      ...patientContext(online), clerkSessionId: null,
    }, { code: issued.body.code }, { secretHex, fetchClerkUser: provider(online) }),
    (error) => error.statusCode === 401,
  );
  await assert.rejects(
    pairingService.bindAccountPairing(patientContext(online), { code: issued.body.code }, {
      secretHex,
      fetchClerkUser: async (clerkId) => ({
        id: clerkId,
        primaryEmailAddress: { emailAddress: online.email, verification: { status: "unverified" } },
        legalAcceptedAt: new Date().toISOString(),
      }),
    }),
    (error) => error.statusCode === 403,
  );
  await assert.rejects(
    pairingService.bindAccountPairing(patientContext(online), { code: issued.body.code }, {
      secretHex,
      fetchClerkUser: async (clerkId) => ({
        id: clerkId,
        primaryEmailAddress: {
          emailAddress: online.email, verification: { status: "verified" },
        },
        legalAcceptedAt: null,
      }),
    }),
    (error) => error.statusCode === 403,
  );

  await assert.rejects(
    pairingService.bindAccountPairing(patientContext(online), { code: issued.body.code }, {
      secretHex, fetchClerkUser: async () => { throw new Error("Provider unavailable"); },
    }),
    (error) => error.statusCode === 503,
  );
  assert.equal((await prisma.patientAccountPairing.findUniqueOrThrow({ where: { id } })).boundAt, null);
  const bound = await pairingService.bindAccountPairing(patientContext(online), {
    code: issued.body.code,
  }, { secretHex, fetchClerkUser: provider(online) });
  assert.equal(bound.pairing.status, "BOUND");
  assert.equal(await prisma.notification.count({
    where: { userId: staff.id, title: "Patient record link awaiting verification" },
  }), 1);
  assert.equal(await prisma.notification.count({
    where: { userId: otherStaff.id, title: "Patient record link awaiting verification" },
  }), 0);
  const attached = await prisma.patientAccountPairing.findUniqueOrThrow({ where: { id } });
  assert.equal(attached.legacyClaimId, claim.id);
  assert.equal(attached.legacyClaimUpdatedAt.getTime(), claim.updatedAt.getTime());
  assert.equal((await api("/patient/appointments", "GET", patientToken)).status, 403);
  const current = await api("/patient/account-pairings/current", "GET", patientToken);
  assert.equal(current.status, 200);
  assert.deepEqual(Object.keys(current.body.pairing).sort(), ["expiresAt", "id", "status"]);
  assert.equal(current.body.pairing.status, "BOUND");
  assert.equal((await api("/patient/account-pairings/current", "GET", await tokenFor(online))).body.pairing.id, id);
  const boundPreview = await api(`/staff/account-pairings/${id}`, "GET", staffToken);
  assert.equal(boundPreview.body.receivingAccount.userId, online.id);
  assert.equal(boundPreview.body.receivingAccount.email, online.email);
  assert.equal(boundPreview.body.legacyEvidence.id, claim.id);
  assert.equal(JSON.stringify(boundPreview.body).includes(attached.clerkSessionId), false);
  await assertCareUnchanged(shell.id);

  const cancelled = await api("/patient/account-pairings/current", "DELETE", patientToken);
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.pairing.status, "CANCELLED");
  assert.equal((await api("/patient/account-pairings/current", "DELETE", patientToken)).body.pairing.status, "CANCELLED");
  assert.equal((await api("/patient/account-pairings/current", "GET", patientToken)).body.pairing.status, "CANCELLED");
  await assert.rejects(
    pairingService.bindAccountPairing(patientContext(second), { code: issued.body.code }, {
      secretHex, fetchClerkUser: provider(second),
    }),
    (error) => error.statusCode === 404,
  );

  const reissued = await api(`/staff/patients/${target.id}/account-pairings`, "POST", staffToken, { physicalIdChecked: true });
  assert.equal(reissued.status, 201);
  await assert.rejects(
    pairingService.cancelStaffAccountPairing({ actorUserId: staff.id }, reissued.body.pairing.id, {
      audit: async () => { throw new Error("Forced audit failure"); },
    }),
    /Forced audit failure/,
  );
  assert.equal((await prisma.patientAccountPairing.findUniqueOrThrow({
    where: { id: reissued.body.pairing.id },
  })).cancelledAt, null);
  assert.equal((await api(`/staff/account-pairings/${reissued.body.pairing.id}`, "DELETE", staffToken)).body.pairing.status, "CANCELLED");
  assert.equal((await api(`/staff/account-pairings/${reissued.body.pairing.id}`, "DELETE", staffToken)).body.pairing.status, "CANCELLED");

  const stale = await api(`/staff/patients/${target.id}/account-pairings`, "POST", staffToken, { physicalIdChecked: true });
  assert.equal(stale.status, 201);
  await prisma.user.update({ where: { id: shell.id }, data: { status: "INACTIVE" } });
  assert.equal((await api(`/staff/account-pairings/${stale.body.pairing.id}`, "GET", staffToken)).body.pairing.status, "STALE");
  await prisma.user.update({ where: { id: shell.id }, data: { status: "ACTIVE" } });
  assert.equal((await api(`/staff/account-pairings/${stale.body.pairing.id}`, "DELETE", staffToken)).body.pairing.status, "CANCELLED");

  const staffContext = { actorUserId: staff.id };
  const otherStaffContext = { actorUserId: otherStaff.id };
  const firstTab = await pairingService.issueAccountPairing(staffContext, {
    targetPatientId: target.id, physicalIdChecked: true,
  }, { secretHex });
  const secondTab = await pairingService.issueAccountPairing(otherStaffContext, {
    targetPatientId: target.id, physicalIdChecked: true,
  }, { secretHex });
  await pairingService.bindAccountPairing(patientContext(online), {
    code: firstTab.code,
  }, { secretHex, fetchClerkUser: provider(online) });
  await assert.rejects(
    pairingService.bindAccountPairing(patientContext(online), { code: secondTab.code }, {
      secretHex, fetchClerkUser: provider(online),
    }),
    (error) => error.statusCode === 409,
  );
  await pairingService.cancelPatientAccountPairing({ actorUserId: online.id });
  await pairingService.bindAccountPairing(patientContext(online), {
    code: secondTab.code,
  }, { secretHex, fetchClerkUser: provider(online) });
  const race = await Promise.allSettled([
    pairingService.cancelStaffAccountPairing(otherStaffContext, secondTab.pairing.id),
    prisma.patientAccountPairing.updateMany({
      where: {
        id: secondTab.pairing.id, boundAt: { not: null },
        cancelledAt: null, consumedAt: null,
      },
      data: { consumedAt: new Date() },
    }),
  ]);
  assert.equal(race.some((result) => result.status === "fulfilled"), true);
  const racedRow = await prisma.patientAccountPairing.findUniqueOrThrow({
    where: { id: secondTab.pairing.id },
  });
  assert.equal(Boolean(racedRow.cancelledAt) !== Boolean(racedRow.consumedAt), true);
  assert.equal((await api(`/staff/account-pairings/${secondTab.pairing.id}`, "DELETE", otherStaffToken)).body.pairing.status,
    racedRow.cancelledAt ? "CANCELLED" : "CONSUMED");

  const guarded = await pairingService.issueAccountPairing(staffContext, {
    targetPatientId: target.id, physicalIdChecked: true,
  }, { secretHex });
  ownedPatient = await prisma.patient.create({
    data: {
      userId: second.id, firstName: "Owned", lastName: "Record",
      contactNumber: `owned-${suffix.slice(0, 8)}`,
      addressLine: "Disposable online record",
      dateOfBirth: new Date("2001-01-01T00:00:00Z"),
    },
  });
  const bindSecond = () => pairingService.bindAccountPairing(
    patientContext(second), { code: guarded.code },
    { secretHex, fetchClerkUser: provider(second) },
  );
  await assert.rejects(bindSecond, (error) => error.statusCode === 409);
  await prisma.patient.delete({ where: { id: ownedPatient.id } });
  ownedPatient = null;
  await prisma.user.update({ where: { id: second.id }, data: { status: "INACTIVE" } });
  await assert.rejects(bindSecond, (error) => error.statusCode === 409);
  await prisma.user.update({ where: { id: second.id }, data: { status: "ACTIVE", deletedAt: new Date() } });
  await assert.rejects(bindSecond, (error) => error.statusCode === 409);
  await prisma.user.update({ where: { id: second.id }, data: { deletedAt: null } });
  await pairingService.cancelStaffAccountPairing(staffContext, guarded.pairing.id);

  const expires = await pairingService.issueAccountPairing(staffContext, {
    targetPatientId: target.id, physicalIdChecked: true,
  }, { secretHex });
  async function unavailableMessage(code, currentTime) {
    try {
      await pairingService.bindAccountPairing(patientContext(second), { code }, {
        secretHex, fetchClerkUser: provider(second), currentTime,
      });
      assert.fail("A code should be unavailable.");
    } catch (error) {
      assert.equal(error.statusCode, 404);
      return error.message;
    }
  }
  const expiredMessage = await unavailableMessage(expires.code,
    () => new Date(new Date(expires.pairing.expiresAt).getTime() + 1));
  assert.equal(await unavailableMessage("0000-0000-0000"), expiredMessage);
  assert.equal(await unavailableMessage(guarded.code), expiredMessage);
  await pairingService.cancelStaffAccountPairing(staffContext, expires.pairing.id);
  await assert.rejects(
    pairingService.issueAccountPairing(staffContext, {
      targetPatientId: target.id, legacyClaimId: randomUUID(), physicalIdChecked: true,
    }, { secretHex }),
    (error) => error.statusCode === 409,
  );
  const lostResponse = await pairingService.issueAccountPairing(staffContext, {
    targetPatientId: target.id, physicalIdChecked: true,
  }, { secretHex });
  const replacement = await pairingService.issueAccountPairing(staffContext, {
    targetPatientId: target.id, physicalIdChecked: true,
  }, { secretHex });
  assert.equal((await prisma.patientAccountPairing.findUniqueOrThrow({
    where: { id: lostResponse.pairing.id },
  })).cancelledAt !== null, true);
  assert.equal(await unavailableMessage(lostResponse.code), expiredMessage);
  const competing = await Promise.allSettled([
    pairingService.bindAccountPairing(patientContext(online), { code: replacement.code }, {
      secretHex, fetchClerkUser: provider(online),
    }),
    pairingService.bindAccountPairing(patientContext(second), { code: replacement.code }, {
      secretHex, fetchClerkUser: provider(second),
    }),
  ]);
  assert.equal(competing.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(competing.filter((result) => result.status === "rejected").length, 1);
  assert.equal(competing.find((result) => result.status === "rejected").reason.statusCode, 404);
  const winner = await prisma.patientAccountPairing.findUniqueOrThrow({
    where: { id: replacement.pairing.id },
  });
  assert.equal([online.id, second.id].includes(winner.claimantUserId), true);
  assert.equal(winner.boundAt !== null, true);
  await assertCareUnchanged(shell.id);

  removedPermission = await prisma.rolePermission.findFirstOrThrow({
    where: { role: { code: "OPD_STAFF" }, permission: { code: "PATIENT_RECORD_CLAIM_REVIEW" } },
  });
  await prisma.rolePermission.delete({
    where: { roleId_permissionId: {
      roleId: removedPermission.roleId, permissionId: removedPermission.permissionId,
    } },
  });
  assert.equal((await api(`/staff/account-pairings/${id}`, "GET", staffToken)).status, 403);
  assert.equal((await api(`/staff/patients/${target.id}/account-pairings`, "POST", staffToken, { physicalIdChecked: true })).status, 403);
  await prisma.rolePermission.create({ data: removedPermission });
  removedPermission = null;

  for (let index = 0; index < 10; index += 1) {
    assert.equal((await api(`/staff/patients/${randomUUID()}/account-pairings`, "POST", otherStaffToken, { physicalIdChecked: true })).status, 409);
  }
  assert.equal((await api(`/staff/patients/${randomUUID()}/account-pairings`, "POST", otherStaffToken, { physicalIdChecked: true })).status, 429);
  for (let index = 0; index < 10; index += 1) {
    assert.equal((await api("/patient/account-pairings/bind", "POST", secondToken, { code: "0000-0000-0000" })).status, 401);
  }
  assert.equal((await api("/patient/account-pairings/bind", "POST", secondToken, { code: "0000-0000-0000" })).status, 429);
  assert.equal((await api("/patient/appointments", "GET", secondToken)).status, 403);
  let ipBlocked = false;
  for (let index = 0; index < 61; index += 1) {
    const result = await api(`/staff/account-pairings/${randomUUID()}`, "DELETE", staffToken);
    if (result.status === 429) { ipBlocked = true; break; }
    assert.equal(result.status, 404);
  }
  assert.equal(ipBlocked, true);
  await assertCareUnchanged(shell.id);
  const audits = await prisma.auditTrail.findMany({
    where: { actorUserId: { in: users.map(({ id: userId }) => userId) } },
  });
  assert.equal(JSON.stringify(audits).includes(issued.body.code), false);
  assert.equal(JSON.stringify(audits).includes(attached.clerkSessionId), false);
  assert.equal((await prisma.patientRecordClaim.findUniqueOrThrow({ where: { id: claim.id } })).status, "PENDING");
  console.log("Pairing APIs, isolation, cancellation, permission, limits and care preservation passed.");
} finally {
  if (removedPermission) await prisma.rolePermission.create({ data: removedPermission });
  if (server) await new Promise((resolve) => server.close(resolve));
  const userIds = users.map(({ id }) => id);
  if (target) await prisma.patientAccountPairing.deleteMany({ where: { targetPatientId: target.id } });
  await prisma.auditTrail.deleteMany({ where: { actorUserId: { in: userIds } } });
  await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
  if (queue) await prisma.queue.delete({ where: { id: queue.id } });
  if (appointment) await prisma.appointment.delete({ where: { id: appointment.id } });
  if (queueSession) await prisma.queueSession.delete({ where: { id: queueSession.id } });
  if (claim) await prisma.patientRecordClaim.delete({ where: { id: claim.id } });
  if (ownedPatient) await prisma.patient.delete({ where: { id: ownedPatient.id } });
  if (target) await prisma.patient.delete({ where: { id: target.id } });
  if (doctor) await prisma.doctor.delete({ where: { id: doctor.id } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
}
