import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET ??= "test-only-jwt-secret-with-32-characters";

const {
  recoverApplicationManagedUserMfa: recoverWithService,
  recoverManagedUserMfa,
  resolveRecoveryVerifier,
} = await import("../../src/services/adminService.js");
const userId = randomUUID();
const actor = { actorUserId: randomUUID(), ipAddress: "127.0.0.1" };
const reason = "Identity checked in person at the OPD counter.";
const verifierUserId = randomUUID();
const verifierEmail = "verifier@example.invalid";
const verifier = { id: verifierUserId, status: "ACTIVE", deletedAt: null,
  role: { code: "OPD_STAFF", isActive: true } };
const verifierDatabase = { user: { async findUnique() { return verifier; } } };
const recoverApplicationManagedUserMfa = (actingUser, targetUserId, clerkUserId,
  verificationReason, options = {}) => recoverWithService(
  actingUser, targetUserId, clerkUserId, verificationReason, verifierEmail,
  { database: verifierDatabase, ...options },
);

test("app MFA recovery route rejects a missing offline verifier", async () => {
  const prior = process.env.EOPD_APPLICATION_MFA_RELEASE;
  process.env.EOPD_APPLICATION_MFA_RELEASE = "enabled";
  try {
    await assert.rejects(
      recoverManagedUserMfa(actor, userId, reason),
      { statusCode: 409 },
    );
  } finally {
    if (prior === undefined) delete process.env.EOPD_APPLICATION_MFA_RELEASE;
    else process.env.EOPD_APPLICATION_MFA_RELEASE = prior;
  }
});

test("current Clerk recovery validates and audits a supplied offline verifier", async () => {
  const calls = [];
  const database = {
    user: {
      async findUnique({ where }) {
        if (where.id === userId) return { id: userId, status: "ACTIVE",
          firebaseUid: "supabase:user_target", role: { code: "DOCTOR", isActive: true } };
        if (where.email === verifierEmail) return verifier;
        return null;
      },
    },
    userSession: { async deleteMany() { calls.push("local-sessions"); } },
  };
  const clerk = {
    sessions: {
      async getSessionList() { calls.push("list"); return { data: [] }; },
    },
    users: { async disableUserMFA() { calls.push("disable-factor"); } },
  };
  const audits = [];
  const result = await recoverManagedUserMfa(
    actor, userId, reason, verifierEmail, {
      database, clerk, clerkConfigured: true,
      applicationMfaEnabled: () => false,
      async audit(entry) { audits.push(entry); },
    },
  );
  assert.deepEqual(result, { userId, revokedSessionCount: 0 });
  assert.deepEqual(calls, ["list", "disable-factor", "local-sessions"]);
  assert.equal(audits[0].newValues.verifierUserId, verifierUserId);
  assert.equal(audits[0].newValues.verifierRole, "OPD_STAFF");

  await assert.rejects(recoverManagedUserMfa(
    actor, userId, reason, "unknown@example.invalid", {
      database, clerk: { sessions: {
        getSessionList() { assert.fail("Invalid verifier must block Clerk"); },
      } },
      clerkConfigured: true,
      applicationMfaEnabled: () => false,
    },
  ), { statusCode: 409 });
});

test("enabled recovery entry validates verifier and revokes sessions before reset", async () => {
  const calls = [];
  const database = {
    user: { async findUnique({ where }) {
      if (where.id === userId) return { id: userId, status: "ACTIVE",
        firebaseUid: "supabase:user_target", role: { code: "DOCTOR", isActive: true } };
      if (where.email === verifierEmail) return verifier;
      return null;
    } },
  };
  const clerk = { sessions: {
    async getSessionList() {
      calls.push("list");
      return calls.filter((entry) => entry === "list").length === 1
        ? { data: [{ id: "sess_one" }], totalCount: 1 }
        : { data: [], totalCount: 0 };
    },
    async revokeSession() { calls.push("revoke"); },
  } };
  const result = await recoverManagedUserMfa(
    actor, userId, reason, verifierEmail, {
      database, clerk, clerkConfigured: true,
      applicationMfaEnabled: () => true,
      async resetFactor(input) {
        calls.push("reset");
        assert.equal(input.verifierUserId, verifierUserId);
      },
    },
  );
  assert.deepEqual(calls, ["list", "revoke", "list", "reset"]);
  assert.deepEqual(result, { userId, revokedSessionCount: 1 });
});

test("app MFA recovery rejects invalid or non-distinct staff verifiers before Clerk", async () => {
  const candidates = [null, { ...verifier, id: actor.actorUserId },
    { ...verifier, id: userId },
    { ...verifier, status: "INACTIVE" },
    { ...verifier, role: { code: "PATIENT", isActive: true } },
    { ...verifier, role: { code: "OPD_STAFF", isActive: false } }];
  for (const candidate of candidates) {
    const database = { user: { async findUnique() { return candidate; } } };
    await assert.rejects(resolveRecoveryVerifier(
      database, actor.actorUserId, userId, verifierEmail,
    ), { statusCode: 409 });
    await assert.rejects(recoverApplicationManagedUserMfa(
      actor, userId, "user_target", reason, {
        database,
        clerk: { sessions: {
          getSessionList() { assert.fail("Clerk must not be called"); },
        } },
      },
    ), { statusCode: 409 });
  }
});

test("app MFA recovery rejects self-reset before contacting Clerk", async () => {
  await assert.rejects(recoverApplicationManagedUserMfa(
    { actorUserId: userId }, userId, "user_target", reason, {
      clerk: { sessions: { getSessionList() { assert.fail("Clerk must not be called"); } } },
    },
  ), { statusCode: 409 });
});

test("app MFA recovery revokes every Clerk page before resetting local factor", async () => {
  const active = new Set(Array.from({ length: 501 }, (_, index) => `sess_${index}`));
  let concurrent = 0;
  let peakConcurrent = 0;
  let resetCalls = 0;
  const clerk = {
    sessions: {
      async getSessionList({ userId: clerkUserId, status, limit, offset }) {
        assert.equal(clerkUserId, "user_target");
        assert.equal(status, "active");
        const data = [...active].slice(offset, offset + limit).map((id) => ({ id }));
        return { data, totalCount: active.size };
      },
      async revokeSession(id) {
        concurrent += 1;
        peakConcurrent = Math.max(peakConcurrent, concurrent);
        await new Promise((resolve) => setImmediate(resolve));
        active.delete(id);
        concurrent -= 1;
      },
    },
  };
  const result = await recoverApplicationManagedUserMfa(
    actor, userId, "user_target", reason, {
      clerk,
      async resetFactor(input) {
        resetCalls += 1;
        assert.equal(active.size, 0);
        assert.equal(input.revokedSessionCount, 501);
        assert.equal(input.reason, reason);
        assert.equal(input.verifierUserId, verifierUserId);
      },
      async audit() { assert.fail("success must audit in reset transaction"); },
    },
  );
  assert.deepEqual(result, { userId, revokedSessionCount: 501 });
  assert.equal(resetCalls, 1);
  assert.ok(peakConcurrent <= 10);
});

test("app MFA recovery keeps the factor when a Clerk revocation fails", async () => {
  let resetCalls = 0;
  const audits = [];
  const clerk = {
    sessions: {
      async getSessionList() {
        return { data: [{ id: "sess_one" }, { id: "sess_two" }], totalCount: 2 };
      },
      revokeSession(id) {
        if (id === "sess_two") throw new Error("Clerk unavailable");
      },
    },
  };
  await assert.rejects(recoverApplicationManagedUserMfa(
    actor, userId, "user_target", reason, {
      clerk,
      async resetFactor() { resetCalls += 1; },
      async audit(entry) { audits.push(entry); },
    },
  ), { statusCode: 502 });
  assert.equal(resetCalls, 0);
  assert.equal(audits[0].action, "USER_MFA_RECOVERY_PARTIAL");
  assert.equal(audits[0].outcome, "FAILED");
  assert.deepEqual(audits[0].newValues, {
    identityVerificationReason: reason,
    verifierUserId,
    verifierRole: "OPD_STAFF",
    revokedSessionCount: 1,
    failedSessionCount: 1,
    failureStage: "SESSION_REVOCATION",
  });
});

test("app MFA recovery refuses reset while Clerk still reports an active session", async () => {
  let listCalls = 0;
  let resetCalls = 0;
  const audits = [];
  const clerk = {
    sessions: {
      async getSessionList() {
        listCalls += 1;
        return listCalls === 1
          ? { data: [], totalCount: 0 }
          : { data: [{ id: "sess_new" }], totalCount: 1 };
      },
      async revokeSession() { assert.fail("No initial sessions to revoke"); },
    },
  };
  await assert.rejects(recoverApplicationManagedUserMfa(
    actor, userId, "user_target", reason, {
      clerk,
      async resetFactor() { resetCalls += 1; },
      async audit(entry) { audits.push(entry); },
    },
  ), { statusCode: 502 });
  assert.equal(resetCalls, 0);
  assert.equal(audits[0].newValues.failedSessionCount, 1);
  assert.equal(audits[0].outcome, "FAILED");
});

test("app MFA recovery audits a failed final Clerk check after revocation", async () => {
  let listCalls = 0;
  const audits = [];
  await assert.rejects(recoverApplicationManagedUserMfa(
    actor, userId, "user_target", reason, {
      clerk: {
        sessions: {
          async getSessionList() {
            listCalls += 1;
            if (listCalls === 2) throw new Error("Clerk check unavailable");
            return { data: [{ id: "sess_one" }], totalCount: 1 };
          },
          async revokeSession() {},
        },
      },
      async resetFactor() { assert.fail("The factor must remain active"); },
      async audit(entry) { audits.push(entry); },
    },
  ), { statusCode: 502 });
  assert.equal(audits.length, 1);
  assert.equal(audits[0].outcome, "FAILED");
  assert.deepEqual(audits[0].newValues, {
    identityVerificationReason: reason,
    verifierUserId,
    verifierRole: "OPD_STAFF",
    revokedSessionCount: 1,
    failedSessionCount: 0,
    failureStage: "FINAL_SESSION_CHECK",
  });
});

test("app MFA recovery audits a failed local reset after Clerk revocation", async () => {
  let listCalls = 0;
  const audits = [];
  await assert.rejects(recoverApplicationManagedUserMfa(
    actor, userId, "user_target", reason, {
      clerk: {
        sessions: {
          async getSessionList() {
            listCalls += 1;
            return listCalls === 1
              ? { data: [{ id: "sess_one" }], totalCount: 1 }
              : { data: [], totalCount: 0 };
          },
          async revokeSession() {},
        },
      },
      async resetFactor() { throw new Error("Database reset rolled back"); },
      async audit(entry) { audits.push(entry); },
    },
  ), { statusCode: 503 });
  assert.equal(audits.length, 1);
  assert.equal(audits[0].outcome, "FAILED");
  assert.deepEqual(audits[0].newValues, {
    identityVerificationReason: reason,
    verifierUserId,
    verifierRole: "OPD_STAFF",
    revokedSessionCount: 1,
    failedSessionCount: 0,
    failureStage: "LOCAL_RESET",
  });
});
