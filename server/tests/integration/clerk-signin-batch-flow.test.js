import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/config/prisma.js";
import { syncClerkUser } from "../../src/services/authService.js";

const suffix = randomUUID();
const email = `doctor-${suffix}@example.invalid`;
const clerkUser = {
  id: `doctor-${suffix}`,
  primaryEmailAddress: {
    emailAddress: email,
    verification: { status: "verified" },
  },
  emailAddresses: [],
};
let user;

async function createLegacyCredentials(label) {
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  await Promise.all([
    prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: `reset-${label}-${suffix}`, expiresAt },
    }),
    prisma.userSession.create({
      data: { userId: user.id, refreshTokenHash: `session-${label}-${suffix}`, expiresAt },
    }),
  ]);
}

try {
  const doctorRole = await prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } });
  user = await prisma.user.create({
    data: {
      roleId: doctorRole.id,
      email,
      passwordHash: "legacy-password-hash",
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctor: {
        create: {
          firstName: "Batch",
          lastName: "Doctor",
          contactNumber: "09170000001",
          licenseNumber: `BATCH-${suffix}`,
          specialization: "General Medicine",
        },
      },
    },
  });

  await createLegacyCredentials("first");
  const firstSignIn = await syncClerkUser(clerkUser, { mode: "sign-in" });
  assert.equal(firstSignIn.user.id, user.id);
  assert.equal(firstSignIn.user.role, "DOCTOR");
  assert.equal(await prisma.passwordResetToken.count({ where: { userId: user.id } }), 0);
  assert.equal(await prisma.userSession.count({ where: { userId: user.id } }), 0);

  await createLegacyCredentials("rollback");
  const before = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  await assert.rejects(
    syncClerkUser({
      ...clerkUser,
      primaryEmailAddress: {
        emailAddress: `${"x".repeat(260)}@example.invalid`,
        verification: { status: "verified" },
      },
    }, { mode: "sign-in" }),
    (error) => error.code === "P2000" ||
      (error.code === "P2010" && error.meta?.driverAdapterError?.cause?.originalCode === "22001"),
  );
  assert.equal(await prisma.passwordResetToken.count({ where: { userId: user.id } }), 1);
  assert.equal(await prisma.userSession.count({ where: { userId: user.id } }), 1);
  const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  for (const field of ["email", "firebaseUid", "passwordHash", "lastLoginAt"]) {
    assert.deepEqual(after[field], before[field]);
  }

  await syncClerkUser(clerkUser, { mode: "sign-in" });
  assert.equal(await prisma.passwordResetToken.count({ where: { userId: user.id } }), 0);
  assert.equal(await prisma.userSession.count({ where: { userId: user.id } }), 0);
  console.log("Doctor Clerk sign-in batch rollback and retry passed.");
} finally {
  if (user) {
    await prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });
    await prisma.userSession.deleteMany({ where: { userId: user.id } });
    await prisma.doctor.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
  }
  await prisma.$disconnect();
}
