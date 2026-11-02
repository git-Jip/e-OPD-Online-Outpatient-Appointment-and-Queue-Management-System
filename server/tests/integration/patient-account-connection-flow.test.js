import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/prisma.js";
import { completeAccountPairing } from "../../src/services/patientAccountConnectionService.js";
import { dismissRecordClaim, rejectRecordClaim } from "../../src/services/patientRecordClaimService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const suffix = randomUUID();
const users = [];
const targets = [];
const password = "CounterConnect123!";
let server;
let removedPermission;

async function user(label, roleCode = "PATIENT", { online = false, shell = false } = {}) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const clerkId = online ? `test_${label}_${suffix}` : null;
  const created = await prisma.user.create({ data: {
    roleId: role.id,
    email: `${label.toLowerCase()}.${suffix}@example.invalid`,
    passwordHash: await hash(password, 4),
    firebaseUid: clerkId ? `supabase:${clerkId}` : null,
    accountOrigin: shell ? "STAFF_REGISTERED" : "SELF_SIGNUP",
    status: "ACTIVE", emailVerifiedAt: online ? new Date() : null,
    termsAcceptedAt: new Date(), termsVersion: "1.0",
  } });
  users.push(created.id);
  return { ...created, clerkId };
}

async function counterPatient(shell, label) {
  const patient = await prisma.patient.create({ data: {
    userId: shell.id, firstName: label, lastName: "Counter",
    contactNumber: `09${randomBytes(5).toString("hex")}`,
    addressLine: "Balayan", dateOfBirth: new Date("1990-01-01"),
  } });
  targets.push(patient.id);
  return patient;
}

async function pairing(staff, target, claimant, legacyClaim = null, overrides = {}) {
  const now = new Date();
  return prisma.patientAccountPairing.create({ data: {
    codeHash: randomBytes(32).toString("hex"),
    initiatedByUserId: staff.id, targetPatientId: target.id,
    claimantUserId: claimant?.id ?? null,
    clerkUserId: claimant?.clerkId ?? null,
    clerkSessionId: claimant ? `session_${claimant.clerkId}` : null,
    boundAt: claimant ? now : null,
    legacyClaimId: legacyClaim?.id ?? null,
    legacyClaimUpdatedAt: legacyClaim?.updatedAt ?? null,
    expiresAt: new Date(now.getTime() + 300_000),
    ...overrides,
  } });
}

async function pendingClaim(claimant, target) {
  return prisma.patientRecordClaim.create({ data: {
    claimantUserId: claimant.id, targetPatientId: target.id,
    status: "PENDING", submittedFullName: "Online Claimant",
    submittedContactNumber: "09171234567",
    submittedDateOfBirth: new Date("1990-01-01"),
  } });
}

function sessionFor(claimant) {
  return async (id) => ({ id, userId: claimant.clerkId,
    status: "active", expireAt: Math.floor(Date.now() / 1000) + 3600 });
}

function clerkUserFor(claimant) {
  return async () => ({
    id: claimant.clerkId,
    email: claimant.email,
    email_confirmed_at: new Date().toISOString(),
    legalAcceptedAt: new Date().toISOString(),
  });
}

function complete(staff, context, claimant, input = {}, options = {}) {
  return completeAccountPairing(
    { actorUserId: staff.id, ipAddress: "127.0.0.1", userAgent: "connection-test" },
    context.id, { physicalIdChecked: true, ...input },
    { fetchSession: sessionFor(claimant), fetchClerkUser: clerkUserFor(claimant), ...options },
  );
}

async function rejection(promise, statusCode) {
  const error = await promise.then(() => null, (failure) => failure);
  assert.equal(error?.statusCode, statusCode);
}

async function api(path, token, body) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function getApi(path, token) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return { status: response.status, body: await response.json() };
}

async function tokenFor(account) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: account.email, password }),
  });
  assert.equal(response.status, 200);
  return (await response.json()).accessToken;
}

try {
  await ensureSystemRoles();
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const staff = await user("connectStaff", "OPD_STAFF");
  const anotherStaff = await user("connectOtherStaff", "OPD_STAFF");
  const shell = await user("connectShell", "PATIENT", { shell: true });
  const online = await user("connectOnline", "PATIENT", { online: true });
  const target = await counterPatient(shell, "First");
  const savedNotice = await prisma.notification.create({ data: {
    userId: shell.id, type: "GENERAL", channel: "IN_APP", status: "SENT",
    title: "Counter visit", message: "Saved before connection", sentAt: new Date(),
  } });
  const context = await pairing(staff, target, online);

  const staffToken = await tokenFor(staff);
  const otherToken = await tokenFor(anotherStaff);
  const onlineToken = await tokenFor(online);
  const setupDraft = {
    needsCompletion: true, firstName: "Draft", lastName: "Online",
    contactNumber: "09171234567", addressLine: "Draft address, Balayan",
    dateOfBirth: "1991-01-01",
  };
  async function saveSetupDraft() {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/patient/profile`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${onlineToken}` },
      body: JSON.stringify(setupDraft),
    });
    return { status: response.status, body: await response.json() };
  }
  const boundDraftSave = await saveSetupDraft();
  assert.equal(boundDraftSave.status, 200);
  targets.push(boundDraftSave.body.profile.id);
  assert.equal(await prisma.patient.count({ where: { userId: online.id } }), 1);
  assert.equal((await api(`/staff/account-pairings/${context.id}/complete`, otherToken,
    { physicalIdChecked: true })).status, 409);
  assert.equal((await api(`/staff/account-pairings/${context.id}/complete`, staffToken,
    { physicalIdChecked: false })).status, 400);
  assert.equal((await api(`/staff/record-claims/${randomUUID()}/approve`, staffToken,
    { reviewNote: "ID checked" })).status, 400);
  await rejection(complete(staff, context, online, { physicalIdChecked: false }), 400);
  await rejection(complete(anotherStaff, context, online), 409);
  await rejection(complete(staff, context, online, {}, { fetchSession: async () => {
    throw new Error("provider offline");
  } }), 503);
  await rejection(complete(staff, context, online, {}, { fetchSession: async (id) => ({
    id, userId: online.clerkId, status: "revoked", expireAt: Date.now() / 1000 + 3600,
  }) }), 409);
  await rejection(complete(staff, context, online, {}, { fetchSession: async (id) => ({
    id, userId: "another_account", status: "active", expireAt: Date.now() / 1000 + 3600,
  }) }), 409);
  await rejection(complete(staff, context, online, {}, { fetchSession: async () => ({
    id: "another_session", userId: online.clerkId,
    status: "active", expireAt: Date.now() / 1000 + 3600,
  }) }), 409);
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: target.id } })).userId, shell.id);
  assert.equal((await prisma.notification.findUniqueOrThrow({ where: { id: savedNotice.id } })).userId, shell.id);

  const permission = await prisma.permission.findUniqueOrThrow({
    where: { code: "PATIENT_RECORD_CLAIM_REVIEW" },
  });
  removedPermission = await prisma.rolePermission.delete({
    where: { roleId_permissionId: { roleId: staff.roleId, permissionId: permission.id } },
  });
  assert.equal((await api(`/staff/account-pairings/${context.id}/complete`, staffToken,
    { physicalIdChecked: true })).status, 403);
  await rejection(complete(staff, context, online), 403);
  await prisma.rolePermission.create({ data: removedPermission });
  removedPermission = null;

  const connected = await complete(staff, context, online, { note: "ID checked" });
  assert.deepEqual(connected, { patientId: target.id, status: "CONSUMED" });
  const staleDraftSave = await saveSetupDraft();
  assert.equal(staleDraftSave.status, 409);
  assert.equal(staleDraftSave.body.details?.code, "PATIENT_PROFILE_SETUP_STALE");
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: target.id } })).firstName,
    target.firstName);
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: target.id } })).userId, shell.id);
  assert.equal((await prisma.patientRecordAccess.findUniqueOrThrow({ where: { patientId: target.id } })).userId, online.id);
  assert.equal((await prisma.notification.findUniqueOrThrow({ where: { id: savedNotice.id } })).userId, online.id);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: shell.id } })).status, "ARCHIVED");
  assert.equal((await prisma.patientAccountPairing.findUniqueOrThrow({ where: { id: context.id } })).consumedAt !== null, true);
  assert.equal((await prisma.patientRecordClaim.findUniqueOrThrow({
    where: { claimantUserId_targetPatientId: { claimantUserId: online.id, targetPatientId: target.id } },
  })).status, "APPROVED");
  const directConnectionHistory = await getApi("/staff/record-claims?status=HISTORY&pageSize=10&search=First", staffToken);
  assert.equal(directConnectionHistory.status, 200);
  assert.equal(directConnectionHistory.body.claims[0].record.patientId, target.id);
  assert.equal(directConnectionHistory.body.claims[0].claimant.submitted, null);
  assert.deepEqual(directConnectionHistory.body.claims[0].reviewedBy, { userId: staff.id, name: staff.email });
  await rejection(complete(staff, context, online), 409);
  const ownedShell = await user("ownedShell", "PATIENT", { shell: true });
  const ownedTarget = await counterPatient(ownedShell, "Owned");
  const ownedContext = await pairing(staff, ownedTarget, online);
  await complete(staff, ownedContext, online);
  assert.equal((await prisma.patientRecordAccess.findUniqueOrThrow({ where: { patientId: ownedTarget.id } })).userId, online.id);
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: ownedTarget.id } })).userId,
    ownedShell.id);

  const oldShell = await user("oldShell", "PATIENT", { shell: true });
  const oldOnline = await user("oldOnline", "PATIENT", { online: true });
  const oldTarget = await counterPatient(oldShell, "Old");
  const terminal = await prisma.patientRecordClaim.create({ data: {
    claimantUserId: oldOnline.id, targetPatientId: oldTarget.id,
    status: "REJECTED", reviewedById: staff.id, reviewedAt: new Date(),
    reviewNote: "Earlier request refused", resolvedAt: new Date(),
    updatedAt: new Date(Date.now() - 10_000),
  } });
  const later = await pairing(staff, oldTarget, oldOnline);
  await complete(staff, later, oldOnline);
  const retained = await prisma.patientRecordClaim.findUniqueOrThrow({ where: { id: terminal.id } });
  assert.equal(retained.status, "REJECTED");
  assert.equal(retained.reviewNote, "Earlier request refused");
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: oldTarget.id } })).userId, oldOnline.id);

  const pendingShell = await user("pendingShell", "PATIENT", { shell: true });
  const pendingOnline = await user("pendingOnline", "PATIENT", { online: true });
  const pendingTarget = await counterPatient(pendingShell, "Pending");
  const stale = await pairing(staff, pendingTarget, pendingOnline);
  const claim = await pendingClaim(pendingOnline, pendingTarget);
  await rejection(complete(staff, stale, pendingOnline), 409);
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: pendingTarget.id } })).userId, pendingShell.id);
  const unbound = await pairing(anotherStaff, pendingTarget, null);
  const pendingList = await getApi(`/staff/patients/${pendingTarget.id}/pending-record-claims`, staffToken);
  assert.equal(pendingList.status, 200);
  assert.equal(pendingList.body.claims[0].id, claim.id);
  assert.equal(pendingList.body.claims[0].claimant.submitted.fullName, "Online Claimant");
  assert.equal((await api(`/staff/patients/${oldTarget.id}/pending-record-claims/${claim.id}/refuse`,
    staffToken, { reviewNote: "Physical ID did not match" })).status, 404);
  assert.equal((await api(`/staff/patients/${pendingTarget.id}/pending-record-claims/${claim.id}/refuse`,
    staffToken, { reviewNote: " " })).status, 400);
  assert.equal((await api(`/staff/patients/${pendingTarget.id}/pending-record-claims/${claim.id}/refuse`,
    staffToken, { reviewNote: "Physical ID did not match" })).status, 200);
  for (const id of [stale.id, unbound.id]) {
    assert.ok((await prisma.patientAccountPairing.findUniqueOrThrow({ where: { id } })).cancelledAt);
  }
  assert.equal((await prisma.patientRecordClaim.findUniqueOrThrow({ where: { id: claim.id } })).reviewNote,
    "Physical ID did not match");
  const pendingToken = await tokenFor(pendingOnline);
  const patientClaims = await getApi("/patient/record-claims", pendingToken);
  assert.equal(patientClaims.status, 200);
  assert.equal(patientClaims.body.claims.find((entry) => entry.id === claim.id)?.reviewNote,
    "Physical ID did not match");
  const patientInbox = await getApi("/notifications", pendingToken);
  assert.equal(patientInbox.status, 200);
  assert.ok(patientInbox.body.notifications.some((entry) =>
    entry.title === "Record link request not approved" &&
    entry.message.includes("Physical ID did not match")));
  const refusalAudit = await prisma.auditTrail.findFirstOrThrow({
    where: { action: "PATIENT_RECORD_CLAIM_REJECTED", entityId: claim.id },
  });
  assert.equal(refusalAudit.actorUserId, staff.id);
  assert.ok(refusalAudit.ipAddress);
  assert.ok(refusalAudit.userAgent);
  assert.equal(refusalAudit.newValues.targetPatientId, pendingTarget.id);
  assert.equal(refusalAudit.newValues.claimantUserId, pendingOnline.id);
  assert.equal(refusalAudit.newValues.formerShellUserId, pendingShell.id);
  assert.equal(refusalAudit.newValues.note, "Physical ID did not match");
  assert.ok(!JSON.stringify(refusalAudit.newValues).includes(pendingTarget.contactNumber));
  await rejection(dismissRecordClaim({ actorUserId: pendingOnline.id }, pendingTarget.id), 409);
  await rejection(complete(staff, stale, pendingOnline), 409);

  const withdrawalShell = await user("withdrawShell", "PATIENT", { shell: true });
  const withdrawalOnline = await user("withdrawOnline", "PATIENT", { online: true });
  const withdrawalTarget = await counterPatient(withdrawalShell, "Withdrawal");
  const withdrawalClaim = await pendingClaim(withdrawalOnline, withdrawalTarget);
  const withdrawalPairing = await pairing(staff, withdrawalTarget, withdrawalOnline, withdrawalClaim);
  await dismissRecordClaim({ actorUserId: withdrawalOnline.id }, withdrawalTarget.id);
  assert.ok((await prisma.patientAccountPairing.findUniqueOrThrow({
    where: { id: withdrawalPairing.id },
  })).cancelledAt);
  await rejection(complete(staff, withdrawalPairing, withdrawalOnline), 409);

  const withdrawalRaceShell = await user("withdrawRaceShell", "PATIENT", { shell: true });
  const withdrawalRaceOnline = await user("withdrawRaceOnline", "PATIENT", { online: true });
  const withdrawalRaceTarget = await counterPatient(withdrawalRaceShell, "Withdrawal race");
  const withdrawalRaceClaim = await pendingClaim(withdrawalRaceOnline, withdrawalRaceTarget);
  const withdrawalRacePairing = await pairing(
    staff, withdrawalRaceTarget, withdrawalRaceOnline, withdrawalRaceClaim,
  );
  const withdrawalRace = await Promise.allSettled([
    complete(staff, withdrawalRacePairing, withdrawalRaceOnline),
    dismissRecordClaim({ actorUserId: withdrawalRaceOnline.id }, withdrawalRaceTarget.id),
  ]);
  assert.equal(withdrawalRace.filter((entry) => entry.status === "fulfilled").length, 1);
  const withdrawalRaceAfter = await prisma.patientRecordClaim.findUniqueOrThrow({
    where: { id: withdrawalRaceClaim.id },
  });
  const withdrawalRaceOwner = await prisma.patient.findUniqueOrThrow({
    where: { id: withdrawalRaceTarget.id },
  });
  const withdrawalRacePairingAfter = await prisma.patientAccountPairing.findUniqueOrThrow({
    where: { id: withdrawalRacePairing.id },
  });
  assert.ok(
    (withdrawalRaceAfter.status === "APPROVED" &&
      withdrawalRaceOwner.userId === withdrawalRaceOnline.id &&
      withdrawalRacePairingAfter.consumedAt) ||
    (withdrawalRaceAfter.status === "DISMISSED" &&
      withdrawalRaceOwner.userId === withdrawalRaceShell.id &&
      withdrawalRacePairingAfter.cancelledAt),
  );

  const otherShell = await user("otherShell", "PATIENT", { shell: true });
  const blockedShell = await user("blockedShell", "PATIENT", { shell: true });
  const blockedOnline = await user("blockedOnline", "PATIENT", { online: true });
  const otherTarget = await counterPatient(otherShell, "Other");
  const blockedTarget = await counterPatient(blockedShell, "Blocked");
  await pendingClaim(blockedOnline, otherTarget);
  const blocked = await pairing(staff, blockedTarget, blockedOnline);
  await rejection(complete(staff, blocked, blockedOnline), 409);
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: blockedTarget.id } })).userId,
    blockedShell.id);

  const contestedShell = await user("contestedShell", "PATIENT", { shell: true });
  const winner = await user("winner", "PATIENT", { online: true });
  const loser = await user("loser", "PATIENT", { online: true });
  const contestedTarget = await counterPatient(contestedShell, "Contested");
  const winningClaim = await pendingClaim(winner, contestedTarget);
  const losingClaim = await pendingClaim(loser, contestedTarget);
  const contested = await pairing(staff, contestedTarget, winner, winningClaim);
  await rejection(complete(staff, contested, winner), 409);
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: contestedTarget.id } })).userId,
    contestedShell.id);
  assert.equal((await prisma.patientRecordClaim.findUniqueOrThrow({ where: { id: losingClaim.id } })).status,
    "PENDING");
  await rejectRecordClaim({ actorUserId: staff.id }, losingClaim.id,
    "The counter identity did not match", contestedTarget.id);
  const resolvedPairing = await pairing(staff, contestedTarget, winner, winningClaim);
  await complete(staff, resolvedPairing, winner);
  assert.equal((await prisma.patientRecordClaim.findUniqueOrThrow({
    where: { id: winningClaim.id },
  })).status, "APPROVED");
  assert.equal((await prisma.patientRecordClaim.findUniqueOrThrow({
    where: { id: losingClaim.id },
  })).status, "REJECTED");

  const decisionShell = await user("decisionShell", "PATIENT", { shell: true });
  const decisionOnline = await user("decisionOnline", "PATIENT", { online: true });
  const decisionTarget = await counterPatient(decisionShell, "Decision");
  const decisionClaim = await pendingClaim(decisionOnline, decisionTarget);
  const decisionPairing = await pairing(staff, decisionTarget, decisionOnline, decisionClaim);
  const decisions = await Promise.allSettled([
    complete(staff, decisionPairing, decisionOnline),
    rejectRecordClaim({ actorUserId: staff.id }, decisionClaim.id,
      "Counter ID did not match", decisionTarget.id),
  ]);
  assert.equal(decisions.filter((entry) => entry.status === "fulfilled").length, 1);
  const decided = await prisma.patientRecordClaim.findUniqueOrThrow({
    where: { id: decisionClaim.id },
  });
  const decidedTarget = await prisma.patient.findUniqueOrThrow({
    where: { id: decisionTarget.id },
  });
  assert.ok(
    (decided.status === "APPROVED" && decidedTarget.userId === decisionOnline.id) ||
    (decided.status === "REJECTED" && decidedTarget.userId === decisionShell.id),
  );

  const raceShell = await user("raceShell", "PATIENT", { shell: true });
  const raceOnline = await user("raceOnline", "PATIENT", { online: true });
  const raceTarget = await counterPatient(raceShell, "Race");
  const racing = await pairing(staff, raceTarget, raceOnline);
  const outcomes = await Promise.allSettled([
    complete(staff, racing, raceOnline), complete(staff, racing, raceOnline),
  ]);
  assert.equal(outcomes.filter((entry) => entry.status === "fulfilled").length, 1);
  assert.equal(outcomes.filter((entry) => entry.status === "rejected").length, 1);
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: raceTarget.id } })).userId,
    raceOnline.id);

  const rollbackShell = await user("rollbackShell", "PATIENT", { shell: true });
  const rollbackOnline = await user("rollbackOnline", "PATIENT", { online: true });
  const rollbackTarget = await counterPatient(rollbackShell, "Rollback");
  const rollback = await pairing(staff, rollbackTarget, rollbackOnline);
  const expired = await pairing(staff, rollbackTarget, rollbackOnline, null, {
    createdAt: new Date(Date.now() - 10 * 60_000),
    boundAt: new Date(Date.now() - 9 * 60_000),
    expiresAt: new Date(Date.now() - 5 * 60_000),
  });
  await rejection(complete(staff, expired, rollbackOnline), 409);
  await assert.rejects(complete(staff, rollback, rollbackOnline, {}, {
    audit: async () => { throw new Error("injected audit failure"); },
  }));
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: rollbackTarget.id } })).userId,
    rollbackShell.id);
  assert.equal((await prisma.patientAccountPairing.findUniqueOrThrow({
    where: { id: rollback.id },
  })).consumedAt, null);

  console.log("Counter account connection, stale proof, refusal, withdrawal, race and rollback passed.");
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (removedPermission) await prisma.rolePermission.create({ data: removedPermission });
  await prisma.patientAccountPairing.deleteMany({
    where: { OR: [
      { initiatedByUserId: { in: users } }, { claimantUserId: { in: users } },
    ] },
  });
  await prisma.patientRecordClaim.deleteMany({ where: { claimantUserId: { in: users } } });
  await prisma.patientRecordAccess.deleteMany({ where: { userId: { in: users } } });
  await prisma.notification.deleteMany({ where: { userId: { in: users } } });
  await prisma.auditTrail.deleteMany({ where: { actorUserId: { in: users } } });
  await prisma.patient.deleteMany({ where: { id: { in: targets } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
}
