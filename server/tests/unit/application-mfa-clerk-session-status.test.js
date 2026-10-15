import assert from "node:assert/strict";
import test from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET ??= "test-only-jwt-secret-with-32-characters";

const { requireActiveClerkSession } = await import("../../src/security/clerkSessionStatus.js");

const clerkUserId = "user_test";
const clerkSessionId = `sess_${"A".repeat(24)}`;
const localUserId = "11111111-1111-4111-8111-111111111111";
const now = new Date("2026-10-15T00:00:00.000Z");
const active = () => ({
  id: clerkSessionId,
  userId: clerkUserId,
  status: "active",
  expireAt: now.getTime() / 1000 + 60,
});
const request = { ip: "127.0.0.1", get: () => "test-agent" };

test("live Clerk session permits bound MFA only while active and unexpired", async () => {
  let revocations = 0;
  const options = {
    clerkUserId, clerkSessionId, localUserId, request, now,
    fetchSession: async () => active(),
    revokeAssurance: async () => { revocations += 1; },
  };
  await requireActiveClerkSession(options);
  assert.equal(revocations, 0);

  for (const session of [
    { ...active(), status: "revoked" },
    { ...active(), userId: "user_other" },
    { ...active(), id: `sess_${"B".repeat(24)}` },
    { ...active(), expireAt: now.getTime() / 1000 - 1 },
    null,
  ]) {
    let revokedIdentity;
    await assert.rejects(requireActiveClerkSession({
      ...options,
      fetchSession: async () => session,
      revokeAssurance: async (identity) => { revokedIdentity = identity; },
    }), { statusCode: 401 });
    assert.equal(revokedIdentity.userId, localUserId);
    assert.equal(revokedIdentity.clerkSessionId, clerkSessionId);
    assert.equal(revokedIdentity.auditContext.actorUserId, localUserId);
  }
});

test("missing Clerk session fails closed; upstream failure cannot become a login denial", async () => {
  const options = { clerkUserId, clerkSessionId, localUserId, request, now };
  let revoked = false;
  await assert.rejects(requireActiveClerkSession({
    ...options,
    fetchSession: async () => { throw { status: 404 }; },
    revokeAssurance: async () => { revoked = true; },
  }), { statusCode: 401 });
  assert.equal(revoked, true);

  await assert.rejects(requireActiveClerkSession({
    ...options,
    fetchSession: async () => { throw new Error("Clerk unavailable"); },
    revokeAssurance: async () => { assert.fail("Do not revoke on an upstream outage."); },
  }), { statusCode: 503 });
});
