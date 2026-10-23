import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/config/prisma.js";
import { syncSupabaseUser } from "../../src/services/authService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const domain = "identity-transfer-test.local";
const verifiedIdentity = (id, email, appMetadata) => ({
  user: {
    id,
    email,
    email_confirmed_at: new Date().toISOString(),
    ...(appMetadata ? { app_metadata: appMetadata } : {}),
  },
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
    syncSupabaseUser(verifiedIdentity(randomUUID(), historicalPatient.email)),
    /needs an administrator or OPD staff account connection/,
  );
  await assert.rejects(
    syncSupabaseUser(verifiedIdentity(randomUUID(), historicalPatient.email), {
      mode: "sign-up", termsAccepted: true,
    }),
    /needs an administrator or OPD staff account connection/,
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
  const authId = randomUUID();
  for (const metadata of [undefined, { eopdRole: "DOCTOR" }, { eopdRole: "ADMIN" }]) {
    await assert.rejects(
      syncSupabaseUser(verifiedIdentity(authId, pendingAdmin.email, metadata)),
      /needs an administrator or OPD staff account connection/,
    );
  }
  assert.equal(
    (await prisma.user.findUniqueOrThrow({ where: { id: pendingAdmin.id } })).firebaseUid,
    null,
  );
  // Personnel provisioning must link the exact verified identity before sign-in.
  await prisma.user.update({
    where: { id: pendingAdmin.id },
    data: { firebaseUid: `supabase:${authId}`, emailVerifiedAt: new Date() },
  });
  const invitedAdmin = await syncSupabaseUser(verifiedIdentity(authId, pendingAdmin.email));
  assert.equal(invitedAdmin.user.role, "ADMIN");
  assert.equal(
    (await prisma.user.findUniqueOrThrow({ where: { id: pendingAdmin.id } })).firebaseUid,
    `supabase:${authId}`,
  );
  console.log("Historical email matches cannot grant access; exactly linked personnel can sign in.");
} finally {
  await prisma.user.deleteMany({ where: { email: { endsWith: `@${domain}` } } });
  await prisma.$disconnect();
}
