import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { totpAtStep } from "../../src/security/applicationMfaCrypto.js";

process.env.NODE_ENV = "development";
process.env.DATABASE_URL ??= "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET ??= "test-only-jwt-secret-with-32-characters";
process.env.MFA_ENCRYPTION_KEY = "b7".repeat(32);

const mfaService = await import("../../src/services/applicationMfaService.js");
const { configureClinicWriter } = await import("../../src/clinic-outage/writerContext.js");
// This suite injects an in-memory MFA repository with no LAN schema. The
// ownership integration suite exercises the real protected database boundary.
configureClinicWriter({ database: { $queryRaw: async () => [{ installed: false }] } });
const { getApplicationMfaStatus } = mfaService;
const withAudit = (options) => ({
  ...options,
  auditContext: { actorUserId: options.userId, ipAddress: "127.0.0.1" },
});
const beginApplicationMfaEnrollment = (options, database) =>
  mfaService.beginApplicationMfaEnrollment(withAudit(options), database);
const confirmApplicationMfaEnrollment = (options, database) =>
  mfaService.confirmApplicationMfaEnrollment(withAudit(options), database);
const verifyApplicationMfaCode = (options, database) =>
  mfaService.verifyApplicationMfaCode(withAudit(options), database);
const verifyApplicationMfaRecoveryCode = (options, database) =>
  mfaService.verifyApplicationMfaRecoveryCode(withAudit(options), database);
const verifyApplicationMfaStepUp = (options, database) =>
  mfaService.verifyApplicationMfaStepUp(withAudit(options), database);
const revokeCurrentApplicationMfaSession = (options, database) =>
  mfaService.revokeCurrentApplicationMfaSession(withAudit(options), database);

const userId = randomUUID();
const sessionId = `sess_${"A".repeat(24)}`;
const anotherSessionId = `sess_${"B".repeat(24)}`;

function makeStore() {
  let factor = null;
  let recoveryCodes = [];
  let sessions = new Map();
  let auditRows = [];
  const store = {
    auditTrail: {
      async create({ data }) {
        auditRows.push(data);
        return data;
      },
    },
    userMfaFactor: {
      async findUnique({ where }) {
        return where.userId === userId ? factor && { ...factor } : null;
      },
      async create({ data }) {
        factor = {
          ...data,
          confirmedAt: null,
          lastAcceptedStep: null,
          version: 1,
        };
        return factor;
      },
      async updateMany({ where, data }) {
        const confirmedMatches = where.confirmedAt === undefined ||
          (where.confirmedAt === null ? factor?.confirmedAt === null :
            factor?.confirmedAt !== null);
        const stepMatches = !where.OR || where.OR.some((part) =>
          part.lastAcceptedStep === null
            ? factor?.lastAcceptedStep === null
            : factor?.lastAcceptedStep < part.lastAcceptedStep.lt);
        if (!factor || where.userId !== userId ||
            (where.version !== undefined && where.version !== factor.version) ||
            !confirmedMatches || !stepMatches) {
          return { count: 0 };
        }
        factor = {
          ...factor,
          ...data,
          version: data.version?.increment
            ? factor.version + data.version.increment : factor.version,
        };
        return { count: 1 };
      },
      async deleteMany({ where }) {
        if (where.userId !== userId || !factor) return { count: 0 };
        factor = null;
        return { count: 1 };
      },
    },
    userMfaRecoveryCode: {
      async createMany({ data }) {
        recoveryCodes = data;
        return { count: data.length };
      },
      async updateMany({ where, data }) {
        const index = recoveryCodes.findIndex((row) =>
          row.userId === where.userId && row.codeHash === where.codeHash &&
          !row.usedAt);
        if (index < 0) return { count: 0 };
        recoveryCodes[index] = { ...recoveryCodes[index], ...data };
        return { count: 1 };
      },
      async deleteMany({ where }) {
        if (where.userId !== userId) return { count: 0 };
        const count = recoveryCodes.length;
        recoveryCodes = [];
        return { count };
      },
    },
    userMfaSession: {
      async findUnique({ where }) {
        const { userId: targetUserId, clerkSessionId } = where.userId_clerkSessionId;
        return targetUserId === userId ? sessions.get(clerkSessionId) ?? null : null;
      },
      async updateMany({ where, data }) {
        if (where.clerkSessionId === undefined && where.userId === userId) {
          let count = 0;
          for (const [id, row] of sessions) {
            if (where.revokedAt === null && row.revokedAt !== null) continue;
            sessions.set(id, { ...row, ...data });
            count += 1;
          }
          return { count };
        }
        const row = sessions.get(where.clerkSessionId);
        if (where.userId !== userId || !row ||
            (where.revokedAt === null && row.revokedAt !== null)) {
          return { count: 0 };
        }
        sessions.set(where.clerkSessionId, { ...row, ...data });
        return { count: 1 };
      },
      async create({ data }) {
        const clerkSessionId = data.clerkSessionId;
        if (sessions.has(clerkSessionId)) {
          const error = new Error("duplicate session");
          error.code = "P2002";
          throw error;
        }
        sessions.set(clerkSessionId, { ...data, revokedAt: null });
        return sessions.get(clerkSessionId);
      },
    },
    async $transaction(action) {
      const snapshot = {
        factor: structuredClone(factor),
        recoveryCodes: structuredClone(recoveryCodes),
        sessions: structuredClone(sessions),
        auditRows: structuredClone(auditRows),
      };
      try {
        return await action(store);
      } catch (error) {
        factor = snapshot.factor;
        recoveryCodes = snapshot.recoveryCodes;
        sessions = snapshot.sessions;
        auditRows = snapshot.auditRows;
        throw error;
      }
    },
    inspect() { return { factor, recoveryCodes, sessions, auditRows }; },
  };
  return store;
}

test("enrollment confirms a TOTP code, shows recovery codes once, and binds the session", async () => {
  const store = makeStore();
  const started = await beginApplicationMfaEnrollment({
    userId, email: "staff@example.com",
  }, store);
  assert.match(started.secret, /^[A-Z2-7]{32}$/);
  assert.match(started.uri, /^otpauth:\/\/totp\//);
  assert.deepEqual(await getApplicationMfaStatus({
    userId, clerkSessionId: sessionId,
  }, store), { enrolled: false, sessionVerified: false });

  const now = new Date();
  const code = totpAtStep(started.secret, Math.floor(now.getTime() / 30_000));
  await assert.rejects(
    confirmApplicationMfaEnrollment({ userId, clerkSessionId: sessionId,
      code: "invalid", now }, store),
    { statusCode: 400 },
  );
  const confirmed = await confirmApplicationMfaEnrollment({
    userId, clerkSessionId: sessionId, code, now,
  }, store);
  assert.equal(confirmed.recoveryCodes.length, 10);
  assert.equal(store.inspect().recoveryCodes.length, 10);
  assert.ok(store.inspect().recoveryCodes.every((row) =>
    !confirmed.recoveryCodes.includes(row.codeHash)));
  assert.deepEqual(await getApplicationMfaStatus({
    userId, clerkSessionId: sessionId,
  }, store), { enrolled: true, sessionVerified: true });
  assert.equal(store.inspect().sessions.get(sessionId).factorVersion, 1);
  assert.deepEqual(store.inspect().auditRows.map((row) => row.action), [
    "MFA_ENROLL_SUCCEEDED", "MFA_ENROLL_CONFIRMED",
  ]);
  await assert.rejects(
    confirmApplicationMfaEnrollment({ userId, clerkSessionId: sessionId,
      code, now }, store),
    { statusCode: 409 },
  );
  assert.deepEqual(await getApplicationMfaStatus({
    userId, clerkSessionId: anotherSessionId,
  }, store), { enrolled: true, sessionVerified: false });
});

test("sign-out revokes only the current MFA session and cannot restore its assurance", async () => {
  const store = makeStore();
  const started = await beginApplicationMfaEnrollment({
    userId, email: "staff@example.com",
  }, store);
  const now = new Date();
  await confirmApplicationMfaEnrollment({
    userId, clerkSessionId: sessionId,
    code: totpAtStep(started.secret, Math.floor(now.getTime() / 30_000)), now,
  }, store);
  assert.deepEqual(await revokeCurrentApplicationMfaSession({
    userId, clerkSessionId: sessionId,
  }, store), { revoked: true });
  assert.deepEqual(await getApplicationMfaStatus({
    userId, clerkSessionId: sessionId,
  }, store), { enrolled: true, sessionVerified: false });
  assert.deepEqual(await revokeCurrentApplicationMfaSession({
    userId, clerkSessionId: sessionId,
  }, store), { revoked: false });
  assert.equal(store.inspect().sessions.get(sessionId).revokedAt instanceof Date, true);
  assert.equal(store.inspect().auditRows.filter((row) =>
    row.action === "MFA_SESSION_REVOKED").length, 1);
});

test("verification advances the accepted step and never reuses a code", async () => {
  const store = makeStore();
  const started = await beginApplicationMfaEnrollment({
    userId, email: "staff@example.com",
  }, store);
  const enrolledAt = new Date(Date.now() - 61_000);
  const enrollmentCode = totpAtStep(started.secret,
    Math.floor(enrolledAt.getTime() / 30_000));
  await confirmApplicationMfaEnrollment({
    userId, clerkSessionId: sessionId, code: enrollmentCode, now: enrolledAt,
  }, store);
  const now = new Date();
  const step = Math.floor(now.getTime() / 30_000);
  const code = totpAtStep(started.secret, step);
  await verifyApplicationMfaCode({
    userId, clerkSessionId: anotherSessionId, code, now,
  }, store);
  assert.deepEqual(await getApplicationMfaStatus({
    userId, clerkSessionId: anotherSessionId,
  }, store), { enrolled: true, sessionVerified: true });
  assert.equal(store.inspect().factor.lastAcceptedStep, BigInt(step));
  assert.equal(store.inspect().sessions.get(anotherSessionId).stepUpAt.getTime(),
    now.getTime());
  await assert.rejects(
    verifyApplicationMfaCode({ userId, clerkSessionId: anotherSessionId,
      code, now }, store),
    { statusCode: 400 },
  );
});

test("fresh TOTP step-up is session-bound and expires before sensitive actions", async () => {
  const store = makeStore();
  const started = await beginApplicationMfaEnrollment({
    userId, email: "staff@example.com",
  }, store);
  const enrolledAt = new Date(Date.now() - 61_000);
  await confirmApplicationMfaEnrollment({
    userId, clerkSessionId: sessionId,
    code: totpAtStep(started.secret, Math.floor(enrolledAt.getTime() / 30_000)),
    now: enrolledAt,
  }, store);
  const now = new Date();
  const getStepUp = (clerkSessionId, at = now) =>
    mfaService.getApplicationMfaStepUpStatus({ userId, clerkSessionId, now: at }, store);
  assert.deepEqual(await getStepUp(sessionId), {
    enrolled: true, recentlySteppedUp: true,
  });
  assert.deepEqual(await getStepUp(sessionId, new Date(now.getTime() + 10 * 60_000)), {
    enrolled: true, recentlySteppedUp: false,
  });
  const code = totpAtStep(started.secret, Math.floor(now.getTime() / 30_000));
  await verifyApplicationMfaStepUp({
    userId, clerkSessionId: sessionId, code, now,
  }, store);
  assert.deepEqual(await getStepUp(sessionId), {
    enrolled: true, recentlySteppedUp: true,
  });
  assert.deepEqual(await getStepUp(anotherSessionId), {
    enrolled: true, recentlySteppedUp: false,
  });
  assert.deepEqual(await getStepUp(sessionId, new Date(now.getTime() + 10 * 60_000)), {
    enrolled: true, recentlySteppedUp: false,
  });
  await assert.rejects(verifyApplicationMfaStepUp({
    userId, clerkSessionId: sessionId, code, now,
  }, store), { statusCode: 400 });
  await store.userMfaSession.updateMany({
    where: { userId, clerkSessionId: sessionId },
    data: { revokedAt: now },
  });
  assert.deepEqual(await getStepUp(sessionId), {
    enrolled: true, recentlySteppedUp: false,
  });
});

test("confirmation rolls back if recovery-code persistence fails", async () => {
  const store = makeStore();
  const started = await beginApplicationMfaEnrollment({
    userId, email: "staff@example.com",
  }, store);
  const now = new Date();
  const code = totpAtStep(started.secret, Math.floor(now.getTime() / 30_000));
  const createMany = store.userMfaRecoveryCode.createMany;
  store.userMfaRecoveryCode.createMany = async () => {
    throw new Error("simulated persistence failure");
  };
  await assert.rejects(
    confirmApplicationMfaEnrollment({ userId, clerkSessionId: sessionId,
      code, now }, store),
    /simulated persistence failure/,
  );
  assert.equal(store.inspect().factor.confirmedAt, null);
  assert.equal(store.inspect().sessions.size, 0);
  store.userMfaRecoveryCode.createMany = createMany;
  const completed = await confirmApplicationMfaEnrollment({
    userId, clerkSessionId: sessionId, code, now,
  }, store);
  assert.equal(completed.recoveryCodes.length, 10);
});

test("factor enrollment rolls back if its audit record cannot be written", async () => {
  const store = makeStore();
  store.auditTrail.create = async () => {
    throw new Error("audit unavailable");
  };
  await assert.rejects(
    beginApplicationMfaEnrollment({ userId, email: "staff@example.com" }, store),
    /audit unavailable/,
  );
  assert.equal(store.inspect().factor, null);
});

test("a revoked Clerk session cannot regain MFA assurance with another valid code", async () => {
  const store = makeStore();
  const enrolledAt = new Date(Date.now() - 61_000);
  const started = await beginApplicationMfaEnrollment({
    userId, email: "staff@example.com",
  }, store);
  await confirmApplicationMfaEnrollment({
    userId, clerkSessionId: sessionId, auditContext: { actorUserId: userId },
    code: totpAtStep(started.secret, Math.floor(enrolledAt.getTime() / 30_000)),
    now: enrolledAt,
  }, store);
  await store.userMfaSession.updateMany({
    where: { userId, clerkSessionId: sessionId },
    data: { revokedAt: new Date() },
  });
  assert.deepEqual(await getApplicationMfaStatus({
    userId, clerkSessionId: sessionId,
  }, store), { enrolled: true, sessionVerified: false });
  const acceptedStep = store.inspect().factor.lastAcceptedStep;
  const now = new Date();
  await assert.rejects(
    verifyApplicationMfaCode({
      userId, clerkSessionId: sessionId,
      code: totpAtStep(started.secret, Math.floor(now.getTime() / 30_000)),
      now,
    }, store),
    { statusCode: 401 },
  );
  assert.equal(store.inspect().factor.lastAcceptedStep, acceptedStep);
  assert.equal(store.inspect().sessions.get(sessionId).revokedAt !== null, true);
});

test("a recovery code grants only one session once and rolls back after revocation", async () => {
  const store = makeStore();
  const enrolledAt = new Date(Date.now() - 61_000);
  const started = await beginApplicationMfaEnrollment({
    userId, email: "staff@example.com",
  }, store);
  const { recoveryCodes } = await confirmApplicationMfaEnrollment({
    userId, clerkSessionId: sessionId,
    code: totpAtStep(started.secret, Math.floor(enrolledAt.getTime() / 30_000)),
    now: enrolledAt,
  }, store);
  await verifyApplicationMfaRecoveryCode({
    userId, clerkSessionId: anotherSessionId, code: recoveryCodes[0],
  }, store);
  assert.deepEqual(await getApplicationMfaStatus({
    userId, clerkSessionId: anotherSessionId,
  }, store), { enrolled: true, sessionVerified: true });
  assert.ok(store.inspect().sessions.get(anotherSessionId).stepUpAt instanceof Date);
  assert.equal(store.inspect().recoveryCodes.filter((row) => row.usedAt).length, 1);
  await assert.rejects(
    verifyApplicationMfaRecoveryCode({
      userId, clerkSessionId: sessionId, code: recoveryCodes[0],
    }, store),
    { statusCode: 400 },
  );
  await store.userMfaSession.updateMany({
    where: { userId, clerkSessionId: sessionId },
    data: { revokedAt: new Date() },
  });
  await assert.rejects(
    verifyApplicationMfaRecoveryCode({
      userId, clerkSessionId: sessionId, code: recoveryCodes[1],
    }, store),
    { statusCode: 401 },
  );
  assert.equal(store.inspect().recoveryCodes.filter((row) => row.usedAt).length, 1);
  assert.equal(store.inspect().auditRows.at(-1).action, "MFA_RECOVERY_CODE_USED");
});

test("recovery code remains usable when its success audit cannot be written", async () => {
  const store = makeStore();
  const now = new Date(Date.now() - 61_000);
  const started = await beginApplicationMfaEnrollment({
    userId, email: "staff@example.com",
  }, store);
  const { recoveryCodes } = await confirmApplicationMfaEnrollment({
    userId, clerkSessionId: sessionId,
    code: totpAtStep(started.secret, Math.floor(now.getTime() / 30_000)),
    now,
  }, store);
  const originalAudit = store.auditTrail.create;
  store.auditTrail.create = async ({ data }) => {
    if (data.action === "MFA_RECOVERY_CODE_USED") {
      throw new Error("audit unavailable");
    }
    return originalAudit({ data });
  };
  await assert.rejects(
    verifyApplicationMfaRecoveryCode({
      userId, clerkSessionId: anotherSessionId, code: recoveryCodes[0],
    }, store),
    /audit unavailable/,
  );
  assert.equal(store.inspect().recoveryCodes.filter((row) => row.usedAt).length, 0);
  assert.equal(store.inspect().sessions.has(anotherSessionId), false);
  store.auditTrail.create = originalAudit;
  await verifyApplicationMfaRecoveryCode({
    userId, clerkSessionId: anotherSessionId, code: recoveryCodes[0],
  }, store);
  assert.equal(store.inspect().recoveryCodes.filter((row) => row.usedAt).length, 1);
});

test("administrator recovery removes the factor and rolls back if audit fails", async () => {
  const store = makeStore();
  const started = await beginApplicationMfaEnrollment({
    userId, email: "staff@example.com",
  }, store);
  const now = new Date();
  await confirmApplicationMfaEnrollment({
    userId, clerkSessionId: sessionId,
    code: totpAtStep(started.secret, Math.floor(now.getTime() / 30_000)),
    now,
  }, store);
  const input = {
    userId,
    actor: { actorUserId: randomUUID(), ipAddress: "127.0.0.1" },
    reason: "Identity verified in person at the OPD counter.",
    verifierUserId: randomUUID(),
    revokedSessionCount: 1,
    now,
  };
  store.user = { async findUnique({ where }) {
    return where.id === input.verifierUserId
      ? { status: "ACTIVE", deletedAt: null,
        role: { code: "OPD_STAFF", isActive: true } }
      : null;
  } };
  await assert.rejects(
    mfaService.resetApplicationMfaFactor({ ...input, actor: { actorUserId: userId } }, store),
    { statusCode: 409 },
  );
  await assert.rejects(
    mfaService.resetApplicationMfaFactor({ ...input, verifierUserId: input.actor.actorUserId }, store),
    { statusCode: 409 },
  );
  const activeVerifierLookup = store.user.findUnique;
  store.user.findUnique = async () => ({ status: "INACTIVE", deletedAt: null,
    role: { code: "OPD_STAFF", isActive: true } });
  await assert.rejects(mfaService.resetApplicationMfaFactor(input, store),
    { statusCode: 409 });
  assert.notEqual(store.inspect().factor, null);
  store.user.findUnique = activeVerifierLookup;
  const originalAudit = store.auditTrail.create;
  store.auditTrail.create = async () => { throw new Error("audit unavailable"); };
  await assert.rejects(mfaService.resetApplicationMfaFactor(input, store),
    /audit unavailable/);
  assert.notEqual(store.inspect().factor, null);
  assert.equal(store.inspect().recoveryCodes.length, 10);
  assert.equal(store.inspect().sessions.get(sessionId).revokedAt, null);

  store.auditTrail.create = originalAudit;
  await mfaService.resetApplicationMfaFactor(input, store);
  assert.equal(store.inspect().factor, null);
  assert.equal(store.inspect().recoveryCodes.length, 0);
  assert.equal(store.inspect().sessions.get(sessionId).revokedAt.getTime(), now.getTime());
  assert.equal(store.inspect().auditRows.at(-1).action, "USER_MFA_RECOVERY_COMPLETED");
  assert.equal(store.inspect().auditRows.at(-1).newValues.verifierUserId,
    input.verifierUserId);
  assert.deepEqual(await getApplicationMfaStatus({ userId, clerkSessionId: sessionId }, store),
    { enrolled: false, sessionVerified: false });
});
