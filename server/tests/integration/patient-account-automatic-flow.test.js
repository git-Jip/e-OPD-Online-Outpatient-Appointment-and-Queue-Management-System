import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/prisma.js";
import { createRegistrationHandoff } from "../../src/security/patientRegistrationHandoff.js";
import {
  bindAccountPairing,
  getPatientAccountPairing,
  issueAccountPairing,
} from "../../src/services/patientAccountPairingService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const secretHex = "3".repeat(64);
const suffix = randomUUID();
const password = "AutomaticPair123!";
const userIds = [];
const patientIds = [];
let doctor;
let server;

async function user(label, roleCode = "PATIENT", { online = false, shell = false } = {}) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const clerkId = online ? `test_${label}_${suffix}` : null;
  const created = await prisma.user.create({ data: {
    roleId: role.id, email: `${label.toLowerCase()}.${suffix}@example.invalid`,
    passwordHash: await hash(password, 4),
    firebaseUid: clerkId ? `clerk:${clerkId}` : null,
    accountOrigin: shell ? "STAFF_REGISTERED" : "SELF_SIGNUP",
    status: "ACTIVE", emailVerifiedAt: online ? new Date() : null,
    termsAcceptedAt: new Date(), termsVersion: "1.0",
  } });
  userIds.push(created.id);
  return { ...created, clerkId };
}

async function registration(staff, label, createdAt = new Date()) {
  const shell = await user(`${label}Shell`, "PATIENT", { shell: true });
  const target = await prisma.patient.create({ data: {
    userId: shell.id, firstName: label, lastName: "Counter",
    contactNumber: `09${randomBytes(5).toString("hex")}`,
    addressLine: "Disposable counter record", dateOfBirth: new Date("1990-01-01"),
  } });
  patientIds.push(target.id);
  const appointment = await prisma.appointment.create({ data: {
    patientId: target.id, doctorId: doctor.id, bookedById: staff.id,
    appointmentDate: new Date("2026-10-08T00:00:00Z"),
    startTime: "09:00", endTime: "09:30", source: "WALK_IN",
    status: "IN_QUEUE", createdAt,
  } });
  const proof = createRegistrationHandoff({
    appointmentId: appointment.id, patientId: target.id,
    staffUserId: staff.id, createdAt: appointment.createdAt,
  }, secretHex).proof;
  return { shell, target, appointment, proof };
}

function patientContext(account) {
  return {
    actorUserId: account.id, clerkUserId: account.clerkId,
    clerkSessionId: `session_${account.clerkId}`,
    ipAddress: "127.0.0.1", userAgent: "automatic-test",
  };
}

function provider(account) {
  return async () => ({
    id: account.clerkId,
    primaryEmailAddress: {
      emailAddress: account.email, verification: { status: "verified" },
    },
    legalAcceptedAt: new Date().toISOString(),
  });
}

function session(account) {
  return async (id) => ({
    id, userId: account.clerkId, status: "active",
    expireAt: Math.floor(Date.now() / 1000) + 3600,
  });
}

async function issue(staff, record, now = new Date()) {
  return issueAccountPairing({ actorUserId: staff.id }, {
    targetPatientId: record.target.id, registrationProof: record.proof,
  }, { secretHex, currentTime: () => now });
}

function redeem(account, code, options = {}) {
  return bindAccountPairing(patientContext(account), { code }, {
    secretHex, fetchClerkUser: provider(account), fetchSession: session(account),
    ...options,
  });
}

async function rejectsWith(promise, statusCode) {
  const error = await promise.then(() => null, (failure) => failure);
  assert.equal(error?.statusCode, statusCode);
}

async function owner(record) {
  return (await prisma.patient.findUniqueOrThrow({ where: { id: record.target.id } })).userId;
}

try {
  await ensureSystemRoles();
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const staff = await user("autoStaff", "OPD_STAFF");
  const doctorUser = await user("autoDoctor", "DOCTOR");
  doctor = await prisma.doctor.create({ data: {
    userId: doctorUser.id, firstName: "Automatic", lastName: "Doctor",
    contactNumber: `doctor-${suffix.slice(0, 8)}`,
    licenseNumber: `auto-${suffix}`, specialization: "General Medicine",
  } });
  const account = await user("autoPatient", "PATIENT", { online: true });
  const record = await registration(staff, "New");
  const notice = await prisma.notification.create({ data: {
    userId: record.shell.id, appointmentId: record.appointment.id,
    type: "QUEUE_UPDATE", channel: "IN_APP", title: "Queue place",
    message: "Disposable fixture notification",
  } });
  const login = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: account.email, password }),
  });
  assert.equal(login.status, 200);
  const token = (await login.json()).accessToken;
  const appointments = () => fetch(`http://127.0.0.1:${server.address().port}/api/patient/appointments`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.notEqual((await appointments()).status, 200);
  const offered = await issue(staff, record);
  assert.equal(await owner(record), record.shell.id);
  const connected = await redeem(account, offered.code);
  assert.equal(connected.pairing.status, "CONSUMED");
  assert.equal(connected.connection.patientId, record.target.id);
  assert.equal(await owner(record), account.id);
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: record.appointment.id } })).patientId,
    record.target.id);
  assert.equal((await prisma.notification.findUniqueOrThrow({ where: { id: notice.id } })).userId,
    account.id);
  const after = await appointments();
  assert.equal(after.status, 200);
  assert.ok(JSON.stringify(await after.json()).includes(record.appointment.id));
  const stored = await prisma.patientAccountPairing.findUniqueOrThrow({ where: { id: offered.pairing.id } });
  assert.ok(stored.boundAt && stored.consumedAt);
  assert.equal((await getPatientAccountPairing(account.id)).pairing.status, "CONSUMED");
  const audit = await prisma.auditTrail.findFirstOrThrow({
    where: { entityType: "PATIENT_ACCOUNT_PAIRING", entityId: stored.id,
      action: "PATIENT_ACCOUNT_CONNECTED" },
  });
  assert.equal(audit.actorUserId, account.id);
  assert.equal(audit.newValues.connectionMode, "SAME_REGISTRATION_CODE");
  assert.equal(audit.newValues.physicalIdChecked, false);
  await rejectsWith(redeem(account, offered.code), 409);

  const unavailable = await registration(staff, "Unavailable");
  const unavailableCode = await issue(staff, unavailable);
  await rejectsWith(redeem(account, unavailableCode.code, {
    fetchSession: async () => { throw new Error("provider down"); },
  }), 503);
  await rejectsWith(redeem(account, unavailableCode.code), 409);
  assert.equal(await owner(unavailable), unavailable.shell.id);
  assert.equal((await prisma.patientAccountPairing.findUniqueOrThrow({
    where: { id: unavailableCode.pairing.id },
  })).boundAt, null);

  const lateAccount = await user("latePatient", "PATIENT", { online: true });
  const createdAt = new Date(Date.now() - 14 * 60 * 1000);
  const late = await registration(staff, "Late", createdAt);
  const lateCode = await issue(staff, late, new Date(createdAt.getTime() + 14 * 60 * 1000));
  await rejectsWith(redeem(lateAccount, lateCode.code, {
    fetchSession: async (id) => ({
      id, userId: "another_clerk_user", status: "active",
      expireAt: Math.floor(Date.now() / 1000) + 3600,
    }),
  }), 404);
  await rejectsWith(redeem(lateAccount, lateCode.code, {
    currentTime: () => new Date(createdAt.getTime() + 15 * 60 * 1000),
  }), 404);
  assert.equal(await owner(late), late.shell.id);

  const firstRacer = await user("firstRacer", "PATIENT", { online: true });
  const secondRacer = await user("secondRacer", "PATIENT", { online: true });
  const raced = await registration(staff, "Raced");
  const raceCode = await issue(staff, raced);
  const race = await Promise.allSettled([
    redeem(firstRacer, raceCode.code), redeem(secondRacer, raceCode.code),
  ]);
  assert.equal(race.filter((result) => result.status === "fulfilled").length, 1);
  assert.ok([firstRacer.id, secondRacer.id].includes(await owner(raced)));
  assert.ok((await prisma.patientAccountPairing.findUniqueOrThrow({
    where: { id: raceCode.pairing.id },
  })).consumedAt);

  const extraAccount = await user("extraPatient", "PATIENT", { online: true });
  const extra = await registration(staff, "ExtraVisit");
  const extraCode = await issue(staff, extra);
  await prisma.appointment.create({ data: {
    patientId: extra.target.id, doctorId: doctor.id, bookedById: staff.id,
    appointmentDate: new Date("2026-10-08T00:00:00Z"),
    startTime: "10:00", endTime: "10:30", source: "WALK_IN", status: "IN_QUEUE",
  } });
  await rejectsWith(redeem(extraAccount, extraCode.code), 404);
  assert.equal(await owner(extra), extra.shell.id);

  const conflictAccount = await user("conflictPatient", "PATIENT", { online: true });
  const competing = await user("competingPatient", "PATIENT", { online: true });
  const conflict = await registration(staff, "Conflict");
  const conflictCode = await issue(staff, conflict);
  const request = await prisma.patientRecordClaim.create({ data: {
    claimantUserId: competing.id, targetPatientId: conflict.target.id,
    status: "PENDING", submittedFullName: "Different person",
  } });
  await rejectsWith(redeem(conflictAccount, conflictCode.code), 409);
  assert.equal(await owner(conflict), conflict.shell.id);
  assert.equal((await prisma.patientRecordClaim.findUniqueOrThrow({ where: { id: request.id } })).status,
    "PENDING");

  const rollbackAccount = await user("rollbackPatient", "PATIENT", { online: true });
  const rollback = await registration(staff, "Rollback");
  const rollbackCode = await issue(staff, rollback);
  await assert.rejects(redeem(rollbackAccount, rollbackCode.code, {
    audit: async (entry) => {
      if (entry.action === "PATIENT_ACCOUNT_CONNECTED") throw new Error("audit unavailable");
    },
  }), /audit unavailable/);
  assert.equal(await owner(rollback), rollback.shell.id);
  const rolledBack = await prisma.patientAccountPairing.findUniqueOrThrow({
    where: { id: rollbackCode.pairing.id },
  });
  assert.equal(rolledBack.boundAt, null);
  assert.equal(rolledBack.consumedAt, null);
  console.log("Same-registration transfer, access boundary, replay, provider failure, deadline, conflict and rollback passed.");
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  await prisma.patientAccountPairing.deleteMany({ where: { targetPatientId: { in: patientIds } } });
  await prisma.auditTrail.deleteMany({ where: { actorUserId: { in: userIds } } });
  await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.patientRecordClaim.deleteMany({ where: { targetPatientId: { in: patientIds } } });
  await prisma.queue.deleteMany({ where: { patientId: { in: patientIds } } });
  await prisma.appointment.deleteMany({ where: { patientId: { in: patientIds } } });
  await prisma.patient.deleteMany({ where: { id: { in: patientIds } } });
  if (doctor) await prisma.doctor.delete({ where: { id: doctor.id } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
}
