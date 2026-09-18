import { clerkClient } from "@clerk/express";
import { clerkEnv } from "../src/config/env.js";
import { prisma } from "../src/config/prisma.js";

const applyChanges = process.argv.includes("--apply");
const includeDemo = process.argv.includes("--include-demo");
const includeTestIdentities = process.argv.includes("--include-test-identities");
const clerkIdentityPrefix = "clerk:";

if (!clerkEnv.isConfigured) {
  throw new Error("Configure valid Clerk keys before migrating accounts.");
}

function getProfile(user) {
  return (
    user.patient ??
    user.doctor ??
    user.doctorSecretary ??
    user.opdStaff ??
    user.administrator
  );
}

function matchingVerifiedEmail(clerkUser, email) {
  return clerkUser.emailAddresses.some(
    (address) =>
      address.emailAddress.trim().toLowerCase() === email &&
      address.verification?.status === "verified",
  );
}

function isTestIdentity(email) {
  const domain = email.split("@")[1]?.toLowerCase();
  return (
    domain === "example.com" ||
    domain?.endsWith(".test") ||
    domain?.endsWith(".local")
  );
}

const summary = {
  scanned: 0,
  wouldCreate: 0,
  wouldLink: 0,
  created: 0,
  linked: 0,
  skipped: 0,
  skippedTestIdentities: 0,
  failed: 0,
};

try {
  const users = await prisma.user.findMany({
    where: {
      firebaseUid: null,
      passwordHash: { not: null },
      status: { not: "ARCHIVED" },
      isDemo: includeDemo ? undefined : false,
    },
    include: {
      role: true,
      patient: true,
      doctor: true,
      doctorSecretary: true,
      opdStaff: true,
      administrator: true,
    },
    orderBy: { createdAt: "asc" },
  });

  summary.scanned = users.length;

  for (const user of users) {
    const email = user.email.trim().toLowerCase();
    const profile = getProfile(user);

    if (!includeTestIdentities && isTestIdentity(email)) {
      summary.skippedTestIdentities += 1;
      continue;
    }

    try {
      const matches = await clerkClient.users.getUserList({
        emailAddress: [email],
        limit: 2,
      });
      const existing = matches.data.find((candidate) =>
        candidate.emailAddresses.some(
          (address) =>
            address.emailAddress.trim().toLowerCase() === email,
        ),
      );

      if (existing && !matchingVerifiedEmail(existing, email)) {
        summary.skipped += 1;
        continue;
      }

      if (!applyChanges) {
        if (existing) {
          summary.wouldLink += 1;
        } else {
          summary.wouldCreate += 1;
        }
        continue;
      }

      let clerkUser = existing;
      let createdInClerk = false;

      if (!clerkUser) {
        clerkUser = await clerkClient.users.createUser({
          emailAddress: [email],
          passwordDigest: user.passwordHash,
          passwordHasher: "bcrypt",
          firstName: profile?.firstName || undefined,
          lastName: profile?.lastName || undefined,
          legalAcceptedAt: user.termsAcceptedAt,
          createdAt: user.createdAt,
          skipPasswordChecks: true,
          privateMetadata: {
            eopdUserId: user.id,
            eopdRole: user.role.code,
          },
        });
        createdInClerk = true;
      }

      try {
        await prisma.user.update({
          where: { id: user.id },
          data: {
            firebaseUid: `${clerkIdentityPrefix}${clerkUser.id}`,
            passwordHash: null,
            emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
          },
        });
      } catch (error) {
        if (createdInClerk) {
          await clerkClient.users.deleteUser(clerkUser.id).catch(() => {});
        }
        throw error;
      }

      if (createdInClerk) {
        summary.created += 1;
      } else {
        summary.linked += 1;
      }
    } catch {
      summary.failed += 1;
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: applyChanges ? "apply" : "dry-run",
        includesTestIdentities: includeTestIdentities,
        ...summary,
      },
      null,
      2,
    ),
  );

  if (summary.failed > 0) {
    process.exitCode = 1;
  }
} finally {
  await prisma.$disconnect();
}
