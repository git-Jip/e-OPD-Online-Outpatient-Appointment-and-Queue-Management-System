import assert from "node:assert/strict";
import { prisma } from "../../src/config/prisma.js";
import { syncClerkUser } from "../../src/services/authService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const domain = "identity-transfer-test.local";
const verifiedIdentity = (id, email, publicMetadata) => ({
  id,
  primaryEmailAddress: {
    emailAddress: email,
    verification: { status: "verified" },
  },
  ...(publicMetadata ? { publicMetadata } : {}),
});

try {
  await ensureSystemRoles();
  const patientRole = await prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } });
  const historicalPatient = await prisma.user.create({
    data: {
      email: `historical-patient@${domain}`,
      passwordHash: null,
      roleId: patientRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      patient: {
        create: {
          firstName: "Historical",
          lastName: "Patient",
          contactNumber: "09170000020",
          addressLine: "Test Address",
          dateOfBirth: new Date("1990-01-01"),
        },
      },
    },
  });
  await assert.rejects(
    syncClerkUser(verifiedIdentity("historical-patient", historicalPatient.email)),
    /needs a verified account transfer/,
  );
  assert.equal(
    (await prisma.user.findUniqueOrThrow({ where: { id: historicalPatient.id } })).firebaseUid,
    null,
  );

  const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: "ADMIN" } });
  const pendingAdmin = await prisma.user.create({
    data: {
      email: `pending-admin@${domain}`,
      passwordHash: null,
      roleId: adminRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      administrator: {
        create: {
          employeeNumber: "IDENTITY-TRANSFER-ADMIN",
          firstName: "Pending",
          lastName: "Administrator",
          contactNumber: "09170000021",
        },
      },
    },
  });
  const adminIdentity = verifiedIdentity("pending-admin", pendingAdmin.email);
  await assert.rejects(syncClerkUser(adminIdentity), /needs a verified account transfer/);
  await assert.rejects(
    syncClerkUser({ ...adminIdentity, publicMetadata: { eopdRole: "DOCTOR" } }),
    /needs a verified account transfer/,
  );
  const invitedAdmin = await syncClerkUser({
    ...adminIdentity,
    publicMetadata: { eopdRole: "ADMIN" },
  });
  assert.equal(invitedAdmin.user.role, "ADMIN");
  assert.equal(
    (await prisma.user.findUniqueOrThrow({ where: { id: pendingAdmin.id } })).firebaseUid,
    `clerk:${adminIdentity.id}`,
  );
  console.log("Historical email matches cannot grant access; invited personnel can link.");
} finally {
  await prisma.user.deleteMany({ where: { email: { endsWith: `@${domain}` } } });
  await prisma.$disconnect();
}
