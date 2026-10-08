import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/config/prisma.js";
import {
  bindAccountPairing,
  issueAccountPairing,
} from "../../src/services/patientAccountPairingService.js";
import {
  dismissRecordClaim,
  rejectRecordClaim,
} from "../../src/services/patientRecordClaimService.js";

const secretHex = "1".repeat(64); // Disposable test key, never a runtime setting.
const suffix = randomUUID();
const roles = Object.fromEntries(
  (await prisma.role.findMany({ where: { code: { in: ["PATIENT", "OPD_STAFF"] } } }))
    .map(({ code, id }) => [code, id]),
);
const users = [];
let target;

async function createUser(label, roleCode, online = false) {
  const clerkId = online ? `test_${label}_${suffix}` : null;
  const user = await prisma.user.create({
    data: {
      roleId: roles[roleCode],
      email: `${label}.${suffix}@example.invalid`,
      firebaseUid: clerkId ? `clerk:${clerkId}` : null,
      accountOrigin: label === "shell" ? "STAFF_REGISTERED" : "SELF_SIGNUP",
      emailVerifiedAt: online ? new Date() : null,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
    },
  });
  users.push(user);
  return { ...user, clerkId };
}

function clerkProvider(account) {
  return async (id) => ({
    id,
    primaryEmailAddress: {
      emailAddress: account.email,
      verification: { status: "verified" },
    },
    legalAcceptedAt: new Date().toISOString(),
  });
}

function claimantContext(account) {
  return {
    actorUserId: account.id,
    clerkUserId: account.clerkId,
    clerkSessionId: `session_${account.clerkId}`,
  };
}

async function expectUnavailable(account, code, options = {}) {
  await assert.rejects(
    bindAccountPairing(claimantContext(account), { code }, {
      secretHex,
      fetchClerkUser: clerkProvider(account),
      ...options,
    }),
    (error) => error.statusCode === 404,
  );
}

try {
  const staff = await createUser("staff", "OPD_STAFF");
  const shell = await createUser("shell", "PATIENT");
  const first = await createUser("first", "PATIENT", true);
  const second = await createUser("second", "PATIENT", true);
  target = await prisma.patient.create({
    data: {
      userId: shell.id,
      firstName: "Pairing",
      lastName: "Fixture",
      contactNumber: `09${Date.now().toString().slice(-9)}`,
      addressLine: "Disposable test record",
      dateOfBirth: new Date("2000-01-01T00:00:00Z"),
    },
  });
  const staffContext = { actorUserId: staff.id };

  await prisma.archive.create({
    data: {
      entityType: "PATIENT",
      entityId: target.id,
      snapshot: { name: "Pairing Fixture" },
      archivedById: staff.id,
    },
  });
  await assert.rejects(
    issueAccountPairing(staffContext, { targetPatientId: target.id, physicalIdChecked: true }, { secretHex }),
    (error) => error.statusCode === 409,
  );
  await prisma.archive.delete({ where: { entityType_entityId: { entityType: "PATIENT", entityId: target.id } } });

  const issue = await issueAccountPairing(staffContext, { targetPatientId: target.id, physicalIdChecked: true }, { secretHex });
  const beforeExpiry = new Date(issue.pairing.expiresAt.getTime() - 1);
  const afterExpiry = new Date(issue.pairing.expiresAt.getTime() + 1);
  let clock = beforeExpiry;
  const lockWaitDatabase = {
    patientAccountPairing: prisma.patientAccountPairing,
    $transaction: (operation, settings) => prisma.$transaction((transaction) => {
      const wrapped = new Proxy(transaction, {
        get(object, property) {
          if (property !== "$queryRaw") return Reflect.get(object, property);
          return async (...args) => {
            const result = await object.$queryRaw(...args);
            if (String(args[0]).includes("PatientProfile")) clock = afterExpiry;
            return result;
          };
        },
      });
      return operation(wrapped);
    }, settings),
  };
  await expectUnavailable(first, issue.code, {
    database: lockWaitDatabase,
    currentTime: () => clock,
  });
  assert.equal((await prisma.patientAccountPairing.findUnique({ where: { id: issue.pairing.id } })).boundAt, null);

  const withdrawn = await prisma.patientRecordClaim.create({
    data: { claimantUserId: first.id, targetPatientId: target.id, status: "PENDING" },
  });
  const withdrawCode = await issueAccountPairing(staffContext, { targetPatientId: target.id, physicalIdChecked: true }, { secretHex });
  await dismissRecordClaim({ actorUserId: first.id }, target.id);
  await expectUnavailable(first, withdrawCode.code);
  assert.equal((await prisma.patientRecordClaim.findUnique({ where: { id: withdrawn.id } })).status, "DISMISSED");

  const refused = await prisma.patientRecordClaim.create({
    data: { claimantUserId: second.id, targetPatientId: target.id, status: "PENDING" },
  });
  await new Promise((resolve) => setTimeout(resolve, 5));
  const refuseCode = await issueAccountPairing(staffContext, { targetPatientId: target.id, physicalIdChecked: true }, { secretHex });
  await rejectRecordClaim(staffContext, refused.id, "Test refusal");
  await expectUnavailable(second, refuseCode.code);
  assert.equal((await prisma.patientRecordClaim.findUnique({ where: { id: refused.id } })).status, "REJECTED");

  await new Promise((resolve) => setTimeout(resolve, 5));
  const fresh = await issueAccountPairing(staffContext, { targetPatientId: target.id, physicalIdChecked: true }, { secretHex });
  const bound = await bindAccountPairing(claimantContext(second), { code: fresh.code }, {
    secretHex,
    fetchClerkUser: clerkProvider(second),
  });
  assert.equal(bound.pairing.status, "BOUND");
  assert.equal((await prisma.patient.findUnique({ where: { id: target.id } })).userId, shell.id);
  console.log("Pairing expiry after lock, withdrawn/refused request and fresh-code checks passed.");
} finally {
  const userIds = users.map(({ id }) => id);
  if (target) await prisma.archive.deleteMany({ where: { entityType: "PATIENT", entityId: target.id } });
  if (target) await prisma.patientAccountPairing.deleteMany({ where: { targetPatientId: target.id } });
  await prisma.auditTrail.deleteMany({ where: { actorUserId: { in: userIds } } });
  await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
  if (target) await prisma.patientRecordClaim.deleteMany({ where: { targetPatientId: target.id } });
  if (target) await prisma.patient.delete({ where: { id: target.id } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
}
