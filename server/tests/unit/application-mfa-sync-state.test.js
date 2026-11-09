import assert from "node:assert/strict";
import test from "node:test";
import { getApplicationRoleMfaState } from "../../src/security/mfaPolicy.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET ??= "test-only-jwt-secret-with-32-characters";
const { createClerkSync } = await import("../../src/controllers/authController.js");

test("application MFA sync blocks every personnel role until this session verifies", () => {
  for (const role of ["DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF", "ADMIN"]) {
    assert.deepEqual(getApplicationRoleMfaState(role, {
      enrolled: false, sessionVerified: false,
    }), { required: true, enrolled: false, sessionVerified: false, sessionExpired: false,
      accessBlocked: true });
    assert.equal(getApplicationRoleMfaState(role, {
      enrolled: true, sessionVerified: false,
    }).accessBlocked, true);
    assert.equal(getApplicationRoleMfaState(role, {
      enrolled: true, sessionVerified: true,
    }).accessBlocked, false);
  }
});

test("application MFA sync blocks opted-in patients but not others", () => {
  assert.equal(getApplicationRoleMfaState("PATIENT", {
    enrolled: false, sessionVerified: false,
  }).accessBlocked, false);
  assert.equal(getApplicationRoleMfaState("PATIENT", {
    enrolled: true, sessionVerified: false,
  }).accessBlocked, true);
  assert.equal(getApplicationRoleMfaState("PATIENT", {
    enrolled: true, sessionVerified: true,
  }).accessBlocked, false);
});

test("Clerk sync uses app session assurance when enabled and Clerk factor otherwise", async () => {
  const sessionId = `sess_${"A".repeat(24)}`;
  const userId = "11111111-1111-4111-8111-111111111111";
  let appEnabled = true;
  let appStatus = { enrolled: false, sessionVerified: false };
  let response;
  const handler = createClerkSync({
    clerkConfigured: true,
    getClerkAuth: () => ({ isAuthenticated: true, userId: "user_clerk",
      sessionId, factorVerificationAge: [0, 0] }),
    async getClerkUser() { return { totpEnabled: true }; },
    async syncUser() { return { user: { id: userId, role: "DOCTOR" } }; },
    applicationMfaEnabled: () => appEnabled,
    verifyClerkSession: async () => {},
    async getApplicationStatus(identity) {
      assert.deepEqual(identity, { userId, clerkSessionId: sessionId });
      return appStatus;
    },
  });
  const req = { headers: { authorization: "Bearer test", "x-eopd-mfa-mode": "application" }, body: { mode: "sign-in" } };
  const res = { json(value) { response = value; } };
  await handler(req, res);
  assert.equal(response.mfaMode, "application");
  assert.equal(response.user.mfa.accessBlocked, true,
    "native Clerk MFA cannot bypass the app gate");
  appStatus = { enrolled: true, sessionVerified: true };
  await handler(req, res);
  assert.equal(response.user.mfa.accessBlocked, false);
  appEnabled = false;
  req.headers["x-eopd-mfa-mode"] = "clerk";
  await handler(req, res);
  assert.equal(response.mfaMode, "clerk");
  assert.equal(response.user.mfa.accessBlocked, false,
    "the default path preserves current Clerk factor behavior");

  const badSession = createClerkSync({
    clerkConfigured: true,
    getClerkAuth: () => ({ isAuthenticated: true, userId: "user_clerk" }),
    getClerkUser() { assert.fail("No Clerk lookup without a session"); },
  });
  await assert.rejects(badSession(req, res), { statusCode: 401 });
});

test("Clerk sync rejects mismatched MFA modes before account sync", async () => {
  let appEnabled = false;
  let synced = 0;
  let lookedUp = 0;
  let response;
  const handler = createClerkSync({
    clerkConfigured: true,
    getClerkAuth: () => ({ isAuthenticated: true, userId: "user_clerk", sessionId: "sess_123" }),
    async getClerkUser() { lookedUp += 1; return { totpEnabled: false }; },
    async syncUser() { synced += 1; return { user: { id: "user_local", role: "PATIENT" } }; },
    applicationMfaEnabled: () => appEnabled,
    verifyClerkSession: async () => {},
  });
  const req = { headers: { authorization: "Bearer test", "x-eopd-mfa-mode": "application" }, body: { mode: "sign-in" } };
  const res = { json(value) { response = value; } };
  await assert.rejects(handler(req, res), { statusCode: 409, details: { code: "MFA_MODE_MISMATCH" } });
  appEnabled = true;
  req.headers["x-eopd-mfa-mode"] = "clerk";
  await assert.rejects(handler(req, res), { statusCode: 409, details: { code: "MFA_MODE_MISMATCH" } });
  delete req.headers["x-eopd-mfa-mode"];
  await assert.rejects(handler(req, res), { statusCode: 409, details: { code: "MFA_MODE_MISMATCH" } });
  assert.equal(lookedUp, 0);
  assert.equal(synced, 0);
  appEnabled = false;
  await handler(req, res);
  assert.equal(response.mfaMode, "clerk", "old client remains compatible in default mode");
  assert.equal(synced, 1);
});
