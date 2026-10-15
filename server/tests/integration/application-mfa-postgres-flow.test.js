import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import pg from "pg";

const require = createRequire(import.meta.url);
const serverDirectory = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const prismaCli = require.resolve("prisma/build/index.js");
const sourceUrl = process.env.EOPD_TEST_DATABASE_SOURCE_URL;
if (!sourceUrl) throw new Error("EOPD_TEST_DATABASE_SOURCE_URL is required.");
const adminUrl = new URL(sourceUrl);
if (!["localhost", "127.0.0.1", "[::1]"].includes(adminUrl.hostname)) {
  throw new Error("MFA integration test requires a loopback PostgreSQL server.");
}
adminUrl.pathname = "/postgres";
const disposableName = `eopd_mfa_verify_${randomBytes(6).toString("hex")}`;
const databaseUrl = new URL(sourceUrl);
databaseUrl.pathname = `/${disposableName}`;

process.env.NODE_ENV = "test";
process.env.JWT_SECRET ??= "test-only-jwt-secret-with-32-characters";
process.env.MFA_ENCRYPTION_KEY = "b7".repeat(32);
process.env.DATABASE_URL = databaseUrl.toString();

test("PostgreSQL serializes MFA attempts and prevents concurrent TOTP replay", async () => {
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  let created = false;
  let prisma;
  try {
    // The identifier is generated here and cannot contain SQL syntax.
    await admin.query(`CREATE DATABASE "${disposableName}"`);
    created = true;
    const pushed = spawnSync(process.execPath,
      [prismaCli, "migrate", "deploy"], {
        cwd: serverDirectory,
        env: { ...process.env, DATABASE_URL: databaseUrl.toString() },
        encoding: "utf8",
        timeout: 120_000,
      });
    if (pushed.status !== 0) {
      throw new Error(`Disposable schema creation failed (exit ${pushed.status ?? "unknown"}).`);
    }

    ({ prisma } = await import("../../src/config/prisma.js"));
    const {
      beginApplicationMfaEnrollment,
      confirmApplicationMfaEnrollment,
      getApplicationMfaStepUpStatus,
      resetApplicationMfaFactor,
      verifyApplicationMfaCode,
      verifyApplicationMfaRecoveryCode,
    } = await import("../../src/services/applicationMfaService.js");
    const { reserveApplicationMfaAttempt } = await import(
      "../../src/security/applicationMfaAttemptBudget.js"
    );
    const { totpAtStep } = await import("../../src/security/applicationMfaCrypto.js");
    const { enforceSessionMfa } = await import("../../src/middleware/auth.js");
    const role = await prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } });
    const user = await prisma.user.create({
      data: {
        roleId: role.id,
        email: `mfa-${randomBytes(6).toString("hex")}@example.invalid`,
        termsAcceptedAt: new Date(),
        termsVersion: "1.0",
      },
    });
    const auditContext = { actorUserId: user.id, ipAddress: "127.0.0.1" };
    const enrolledAt = new Date(Date.now() - 61_000);
    const sessionA = `sess_${randomBytes(18).toString("base64url")}`;
    const sessionB = `sess_${randomBytes(18).toString("base64url")}`;
    const started = await beginApplicationMfaEnrollment({
      userId: user.id, email: user.email, auditContext,
    });
    const confirmed = await confirmApplicationMfaEnrollment({
      userId: user.id, clerkSessionId: sessionA, auditContext,
      code: totpAtStep(started.secret, Math.floor(enrolledAt.getTime() / 30_000)),
      now: enrolledAt,
    });
    const doctorIdentity = { id: user.id, role: { code: "DOCTOR" } };
    assert.deepEqual(await getApplicationMfaStepUpStatus({
      userId: user.id, clerkSessionId: sessionA, now: new Date(enrolledAt.getTime() + 60_000),
    }, prisma), { enrolled: true, recentlySteppedUp: true });
    const assertDoctorSession = (clerkSessionId) => enforceSessionMfa({
      clerkAuth: { sessionId: clerkSessionId, factorVerificationAge: [0, -1] },
      user: doctorIdentity,
      database: prisma,
      applicationMfaEnabled: true,
    });
    await assertDoctorSession(sessionA);
    await assert.rejects(assertDoctorSession(sessionB),
      (error) => error.statusCode === 403);
    const now = new Date();
    const currentCode = totpAtStep(started.secret, Math.floor(now.getTime() / 30_000));
    const verifications = await Promise.allSettled([
      verifyApplicationMfaCode({
        userId: user.id, clerkSessionId: sessionB, code: currentCode,
        auditContext, now,
      }),
      verifyApplicationMfaCode({
        userId: user.id, clerkSessionId: sessionB, code: currentCode,
        auditContext, now,
      }),
    ]);
    assert.equal(verifications.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(verifications.filter((result) =>
      result.status === "rejected" && result.reason.statusCode === 400).length, 1);
    await assertDoctorSession(sessionB);

    const recoveryAttempts = await Promise.allSettled([
      verifyApplicationMfaRecoveryCode({
        userId: user.id, clerkSessionId: `sess_${randomBytes(18).toString("base64url")}`,
        code: confirmed.recoveryCodes[0], auditContext,
      }),
      verifyApplicationMfaRecoveryCode({
        userId: user.id, clerkSessionId: `sess_${randomBytes(18).toString("base64url")}`,
        code: confirmed.recoveryCodes[0], auditContext,
      }),
    ]);
    assert.equal(recoveryAttempts.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(recoveryAttempts.filter((result) =>
      result.status === "rejected" && result.reason.statusCode === 400).length, 1);
    assert.equal(await prisma.userMfaRecoveryCode.count({
      where: { userId: user.id, usedAt: { not: null } },
    }), 1);

    await prisma.userMfaSession.updateMany({
      where: { userId: user.id, clerkSessionId: sessionA },
      data: { revokedAt: new Date() },
    });
    await assert.rejects(assertDoctorSession(sessionA),
      (error) => error.statusCode === 403);
    assert.deepEqual(await getApplicationMfaStepUpStatus({
      userId: user.id, clerkSessionId: sessionA,
    }, prisma), { enrolled: true, recentlySteppedUp: false });
    const stepBeforeRevokedAttempt = (await prisma.userMfaFactor.findUniqueOrThrow({
      where: { userId: user.id },
    })).lastAcceptedStep;
    const later = new Date(now.getTime() + 61_000);
    await assert.rejects(
      verifyApplicationMfaCode({
        userId: user.id, clerkSessionId: sessionA, auditContext, now: later,
        code: totpAtStep(started.secret, Math.floor(later.getTime() / 30_000)),
      }),
      (error) => error.statusCode === 401,
    );
    assert.equal((await prisma.userMfaFactor.findUniqueOrThrow({
      where: { userId: user.id },
    })).lastAcceptedStep, stepBeforeRevokedAttempt);

    const blockedAudits = [];
    const attempts = await Promise.allSettled(Array.from({ length: 12 }, () =>
      reserveApplicationMfaAttempt(user.id, prisma,
        async (count) => blockedAudits.push(count))));
    assert.equal(attempts.filter((result) => result.status === "fulfilled").length, 8);
    assert.equal(attempts.filter((result) =>
      result.status === "rejected" && result.reason.statusCode === 429).length, 4);
    assert.deepEqual(blockedAudits, [9]);
    await prisma.$executeRaw`
      UPDATE "UserMfaAttempt"
      SET "windowStartedAt" = CURRENT_TIMESTAMP - INTERVAL '16 minutes'
      WHERE "userId" = ${user.id}::uuid
    `;
    await reserveApplicationMfaAttempt(user.id, prisma);
    const refreshed = await prisma.$queryRaw`
      SELECT "attemptCount" FROM "UserMfaAttempt" WHERE "userId" = ${user.id}::uuid
    `;
    assert.equal(refreshed[0].attemptCount, 1);

    const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: "ADMIN" } });
    const adminUser = await prisma.user.create({
      data: {
        roleId: adminRole.id,
        email: `mfa-admin-${randomBytes(6).toString("hex")}@example.invalid`,
        termsAcceptedAt: new Date(),
        termsVersion: "1.0",
      },
    });
    const verifierRole = await prisma.role.findUniqueOrThrow({
      where: { code: "OPD_STAFF" },
    });
    const verifierUser = await prisma.user.create({
      data: {
        roleId: verifierRole.id,
        email: `mfa-verifier-${randomBytes(6).toString("hex")}@example.invalid`,
        termsAcceptedAt: new Date(),
        termsVersion: "1.0",
      },
    });
    await resetApplicationMfaFactor({
      userId: user.id,
      actor: { actorUserId: adminUser.id, ipAddress: "127.0.0.1" },
      reason: "Identity verified in person.",
      verifierUserId: verifierUser.id,
      revokedSessionCount: 2,
    }, prisma);
    assert.equal(await prisma.userMfaFactor.count({ where: { userId: user.id } }), 0);
    assert.equal(await prisma.userMfaRecoveryCode.count({ where: { userId: user.id } }), 0);
    assert.equal(await prisma.userMfaSession.count({
      where: { userId: user.id, revokedAt: null },
    }), 0);
    const recoveryAudit = await prisma.auditTrail.findFirstOrThrow({
      where: { actorUserId: adminUser.id, entityId: user.id,
        action: "USER_MFA_RECOVERY_COMPLETED" },
    });
    assert.equal(recoveryAudit.newValues.verifierUserId, verifierUser.id);
    assert.equal(recoveryAudit.newValues.verifierRole, "OPD_STAFF");
  } finally {
    try {
      await prisma?.$disconnect();
    } finally {
      try {
        if (created) {
          await admin.query(`DROP DATABASE "${disposableName}" WITH (FORCE)`);
        }
      } finally {
        await admin.end();
      }
    }
  }
});
