import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Exercise the real service and route boundaries without a database or email.
process.env.DOTENV_CONFIG_PATH = fileURLToPath(new URL("./missing-test-environment", import.meta.url));
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:1/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
process.env.STORAGE_DRIVER = "local";
process.env.EOPD_OFFSITE_BACKUP_RELEASE = "disabled";

const { createInvitedPersonnelPassword } = await import("../../src/services/personnelInvitationService.js");
const { enforcePersonnelPasswordSetup, createAuthenticate, authenticateMfaIdentity,
  requirePersonnelPasswordSetupComplete } = await import("../../src/middleware/auth.js");
const { authRouter } = await import("../../src/routes/authRoutes.js");
const { personnelInvitationPasswordSchema } = await import("../../src/common/validators/authSchemas.js");

const localId = "436be147-0136-4b86-ac65-c5bd6a7730a8";
const authId = "a166ab0a-ab35-435b-9e4c-a4923d4a4590";
const auth = { userId: localId, authUserId: authId, role: "DOCTOR",
  authIdentityEmail: "doctor@example.test", authIdentityEmailConfirmedAt: new Date().toISOString() };

function invitedAccount() {
  const state = {
    user: { id: localId, email: "doctor@example.test", firebaseUid: `supabase:${authId}`, status: "ACTIVE",
      personnelPasswordSetupRequired: true, role: { code: "DOCTOR", isActive: true } },
    updates: 0, claimedAt: null, providerCalls: [], providerError: null,
  };
  const database = { user: {
    async findUnique({ where }) { assert.equal(where.id, localId); return state.user; },
    async updateMany({ where, data }) {
      assert.equal(where.id, localId);
      assert.equal(where.personnelPasswordSetupRequired, true);
      if (data.personnelPasswordSetupClaimedAt instanceof Date) {
        assert.equal(where.firebaseUid, `supabase:${authId}`);
        if (state.claimedAt && state.claimedAt > where.OR[1].personnelPasswordSetupClaimedAt.lt) {
          return { count: 0 };
        }
        state.claimedAt = data.personnelPasswordSetupClaimedAt;
      } else if (data.personnelPasswordSetupRequired === false) {
        assert.equal(where.firebaseUid, `supabase:${authId}`);
        assert.equal(where.personnelPasswordSetupClaimedAt, state.claimedAt);
        state.updates += 1;
        state.user.personnelPasswordSetupRequired = false;
        state.claimedAt = null;
      } else if (state.claimedAt === where.personnelPasswordSetupClaimedAt) {
        state.claimedAt = null;
      }
      return { count: 1 };
    },
  } };
  const setAuthPassword = async (identityId, password) => {
    state.providerCalls.push({ identityId, password });
    return { error: state.providerError };
  };
  return { state, database, setAuthPassword };
}

test("an invited personnel member sets a password on the exact linked Supabase identity before access opens", async () => {
  const { state, database, setAuthPassword } = invitedAccount();
  await createInvitedPersonnelPassword(auth, "private-password-123", { database, setAuthPassword });
  assert.deepEqual(state.providerCalls, [{ identityId: authId, password: "private-password-123" }]);
  assert.equal(state.updates, 1);
  assert.equal(state.user.personnelPasswordSetupRequired, false);
  assert.doesNotThrow(() => enforcePersonnelPasswordSetup(state.user));
});

test("a failed Supabase password update keeps protected access closed", async () => {
  const { state, database, setAuthPassword } = invitedAccount();
  state.providerError = { status: 400, message: "invalid-password" };
  await assert.rejects(
    createInvitedPersonnelPassword(auth, "private-password-123", { database, setAuthPassword }),
    (error) => error.statusCode === 400 && !error.message.includes("private-password-123"),
  );
  assert.equal(state.updates, 0);
  assert.equal(state.claimedAt, null, "failed setup releases the claim for a retry");
  assert.equal(state.user.personnelPasswordSetupRequired, true);
  assert.throws(() => enforcePersonnelPasswordSetup(state.user),
    (error) => error.statusCode === 403 && error.details.code === "PERSONNEL_PASSWORD_SETUP_REQUIRED");
});

test("simultaneous setup requests cannot overwrite the first saved password", async () => {
  const { state, database } = invitedAccount();
  let releaseProvider;
  let providerEntered;
  const entered = new Promise((resolve) => { providerEntered = resolve; });
  const provider = new Promise((resolve) => { releaseProvider = resolve; });
  const setAuthPassword = async (identityId, password) => {
    state.providerCalls.push({ identityId, password });
    providerEntered();
    await provider;
    return { error: null };
  };
  const first = createInvitedPersonnelPassword(auth, "first-password-123", { database, setAuthPassword });
  await entered;
  await assert.rejects(
    createInvitedPersonnelPassword(auth, "second-password-123", { database, setAuthPassword }),
    (error) => error.statusCode === 409 && /already in progress/.test(error.message),
  );
  releaseProvider();
  await first;
  assert.deepEqual(state.providerCalls, [{ identityId: authId, password: "first-password-123" }]);
  assert.equal(state.updates, 1);
});

test("the protected API rejects invited personnel before checking authenticator state", async () => {
  const middleware = createAuthenticate({
    database: { user: { async findUnique() {
      return { id: localId, email: "doctor@example.test", status: "ACTIVE",
        personnelPasswordSetupRequired: true,
        role: { code: "DOCTOR", isActive: true } };
    } } },
    authConfigured: true,
    legacyEnabled: () => false,
    verifyIdentity: async () => ({ user: { id: authId }, sessionId: "session-id" }),
    rememberSession: async () => {},
  });
  await assert.rejects(
    middleware({ headers: { authorization: "Bearer invited-session" } }, {}, () => {
      assert.fail("Protected handler must not run during password setup.");
    }),
    (error) => error.statusCode === 403 &&
      error.details.code === "PERSONNEL_PASSWORD_SETUP_REQUIRED",
  );
});

test("an unrelated identity, a patient, and an existing linked account cannot use invite setup", async () => {
  for (const invalidCase of [
    (user) => { user.firebaseUid = "supabase:someone-else"; },
    (user) => { user.role.code = "PATIENT"; },
    (user) => { user.personnelPasswordSetupRequired = false; },
  ]) {
    const { state, database, setAuthPassword } = invitedAccount();
    invalidCase(state.user);
    await assert.rejects(
      createInvitedPersonnelPassword(auth, "private-password-123", { database, setAuthPassword }),
      (error) => [403, 409].includes(error.statusCode),
    );
    assert.equal(state.providerCalls.length, 0);
    assert.equal(state.updates, 0);
  }
});

test("a Supabase identity with an unverified or changed email cannot set the linked personnel password", async () => {
  const { state, database, setAuthPassword } = invitedAccount();
  for (const changedAuth of [
    { ...auth, authIdentityEmailConfirmedAt: null },
    { ...auth, authIdentityEmail: "other@example.test" },
  ]) {
    await assert.rejects(
      createInvitedPersonnelPassword(changedAuth, "private-password-123", { database, setAuthPassword }),
      (error) => error.statusCode === 403,
    );
  }
  assert.equal(state.providerCalls.length, 0);
  assert.equal(state.updates, 0);
});

test("setup accepts the invitation identity before MFA and MFA mutations wait for password setup", () => {
  assert.equal(personnelInvitationPasswordSchema.safeParse({ password: "short" }).success, false);
  assert.equal(personnelInvitationPasswordSchema.safeParse({ password: "long-enough" }).success, false);
  assert.equal(personnelInvitationPasswordSchema.safeParse({ password: "Abcdef1!" }).success, true);
  const route = (path) => authRouter.stack.find((layer) => layer.route?.path === path &&
    layer.route.methods.post)?.route;
  const setupHandlers = route("/personnel/setup-password")?.stack.map((layer) => layer.handle);
  assert.ok(setupHandlers?.includes(authenticateMfaIdentity));
  assert.ok(!setupHandlers.includes(requirePersonnelPasswordSetupComplete));
  for (const path of ["/mfa/enroll", "/mfa/confirm", "/mfa/verify", "/mfa/recover", "/mfa/step-up"]) {
    const handlers = route(path)?.stack.map((layer) => layer.handle);
    assert.ok(handlers?.includes(requirePersonnelPasswordSetupComplete), `${path} must wait for password setup`);
  }
});
