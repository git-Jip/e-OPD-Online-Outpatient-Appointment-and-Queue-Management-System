import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";

process.env.DOTENV_CONFIG_PATH = fileURLToPath(new URL("./missing-test-environment", import.meta.url));
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:1/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";

const { createAuthenticate, authenticateMfaIdentity, requirePersonnelMfaRole } =
  await import("../../src/middleware/auth.js");
const { createSupabaseSync } = await import("../../src/controllers/authController.js");
const { authRouter } = await import("../../src/routes/authRoutes.js");
const { errorHandler } = await import("../../src/middleware/errorHandler.js");
const { limitApplicationMfaAttempts } = await import("../../src/security/applicationMfaAttemptBudget.js");
const { recoverManagedUserMfa } = await import("../../src/services/adminService.js");
const { emitApplicationMfaDataChanged } = await import("../../src/realtime.js");

const userId = "8f1805a9-149e-45b1-9c07-04258eff2b6e";
const authUserId = "563f536c-378b-4724-a285-b75dd97f7927";
const sessionId = "a9fb0da9-205b-44af-9199-d69714949a64";
const personnelRoles = ["DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF", "ADMIN"];
const neutralMfa = { required: false, enrolled: false, sessionVerified: false,
  sessionExpired: false, accessBlocked: false };

async function serve(app, work) {
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    await work(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test("patient APIs ignore old MFA records while enforcing identity and account access", async () => {
  let role = "PATIENT";
  let status = "ACTIVE";
  let roleActive = true;
  let factorReads = 0;
  let remembered = 0;
  const database = {
    user: { async findUnique() {
      return { id: userId, email: "patient@example.invalid", status,
        role: { code: role, isActive: roleActive } };
    } },
    userMfaFactor: { async findUnique() { factorReads += 1; return { confirmedAt: new Date(), version: 1 }; } },
    userMfaSession: { async findUnique() {
      return { factorVersion: 1, revokedAt: new Date(), expiresAt: new Date(0) };
    } },
  };
  const app = express();
  app.get("/protected", createAuthenticate({
    authConfigured: true, legacyEnabled: () => false, database,
    async verifyIdentity(token) {
      assert.equal(token, "valid");
      return { user: { id: authUserId }, sessionId };
    },
    async rememberSession() { remembered += 1; },
  }), (req, res) => res.json({ role: req.auth.role }));
  await serve(app, async (origin) => {
    const request = (headers = { authorization: "Bearer valid" }) => fetch(`${origin}/protected`, { headers });
    assert.equal((await request()).status, 200);
    assert.equal(factorReads, 0, "patient authentication must not read historical factor/session rows");
    assert.equal(remembered, 1, "the active identity session must still be tracked");
    assert.equal((await request({})).status, 401);
    status = "SUSPENDED";
    assert.equal((await request()).status, 401);
    status = "ACTIVE";
    roleActive = false;
    assert.equal((await request()).status, 401);
    roleActive = true;
    for (role of personnelRoles) {
      const response = await request();
      assert.equal(response.status, 403, role);
      assert.equal((await response.json()).details.code, "PERSONNEL_MFA_REQUIRED", role);
    }
    assert.equal(factorReads, personnelRoles.length);
  });
});

test("patient session sync skips historic MFA state; personnel still need session assurance", async () => {
  let role = "PATIENT";
  let response;
  let statusReads = 0;
  let audits = 0;
  let remembered = 0;
  let verified = false;
  const sync = createSupabaseSync({
    async verifyIdentity(token) { assert.equal(token, "valid"); return { sessionId }; },
    async syncUser() { return { user: { id: userId, role } }; },
    async rememberSession() { remembered += 1; },
    async getMfaStatus() { statusReads += 1; return { enrolled: true, sessionVerified: verified, sessionExpired: !verified }; },
    async auditSession() { audits += 1; },
    async recordAdminSession() {},
  });
  const request = () => sync({ headers: { authorization: "Bearer valid" }, body: { mode: "sign-in" } },
    { json(value) { response = value; } });
  await request();
  assert.deepEqual(response.user.mfa, neutralMfa);
  assert.equal(statusReads, 0);
  assert.equal(remembered, 1);
  assert.equal(audits, 1);
  for (role of personnelRoles) {
    await request();
    assert.equal(response.user.mfa.required, true, role);
    assert.equal(response.user.mfa.accessBlocked, true, role);
    verified = true;
    await request();
    assert.equal(response.user.mfa.accessBlocked, false, role);
    verified = false;
  }
  assert.equal(statusReads, personnelRoles.length * 2);
});

test("every patient MFA endpoint is denied before enrollment, attempts or factor mutations", async () => {
  const app = express();
  for (const [method, path] of [
    ["get", "/mfa/status"], ["post", "/mfa/enroll"], ["post", "/mfa/confirm"],
    ["post", "/mfa/verify"], ["post", "/mfa/recover"], ["post", "/mfa/step-up"], ["post", "/mfa/revoke"],
  ]) {
    const registered = authRouter.stack.find((layer) => layer.route?.path === path && layer.route.methods[method]);
    assert.ok(registered, path);
    const handlers = registered.route.stack.map((layer) => layer.handle);
    const roleIndex = handlers.indexOf(requirePersonnelMfaRole);
    assert.ok(roleIndex > handlers.indexOf(authenticateMfaIdentity), `${path} must check the verified role`);
    const budgetIndex = handlers.indexOf(limitApplicationMfaAttempts);
    assert.ok(budgetIndex === -1 || roleIndex < budgetIndex, `${path} must refuse patients before consuming attempts`);
    app[method](path, ...handlers.map((handler) => handler === authenticateMfaIdentity
      ? (req, _res, next) => { req.auth = { role: "PATIENT", userId, authSessionId: sessionId }; next(); }
      : handler));
  }
  await serve(app, async (origin) => {
    for (const path of ["status", "enroll", "confirm", "verify", "recover", "step-up", "revoke"]) {
      const response = await fetch(`${origin}/mfa/${path}`, { method: path === "status" ? "GET" : "POST" });
      assert.equal(response.status, 403, path);
      assert.equal((await response.json()).details.code, "PERSONNEL_ONLY_MFA", path);
    }
  });
  for (const role of personnelRoles) {
    let allowed = false;
    requirePersonnelMfaRole({ auth: { role } }, {}, () => { allowed = true; });
    assert.equal(allowed, true, role);
  }
  for (const path of ["/session/revoke", "/sessions/revoke-all", "/sessions", "/sessions/:id/revoke"]) {
    const registered = authRouter.stack.find((layer) => layer.route?.path === path);
    assert.ok(registered, path);
    assert.ok(!registered.route.stack.some((layer) => layer.handle === requirePersonnelMfaRole),
      `${path} must remain available to patient sessions`);
  }
});

test("administrators cannot recover a patient's retired authenticator", async () => {
  await assert.rejects(recoverManagedUserMfa(
    { actorUserId: "a618044e-48e8-4765-8689-05466651da2b" }, userId,
    "Identity checked at the hospital.", "verifier@example.invalid", {
      clerkConfigured: true,
      applicationMfaEnabled: () => true,
      database: { user: { async findUnique({ select }) {
        assert.equal(select.role.select.code, true);
        return { id: userId, status: "ACTIVE", firebaseUid: `supabase:${authUserId}`,
          role: { code: "PATIENT", isActive: true } };
      } } },
      clerk: { sessions: { getSessionList() { assert.fail("Patient sessions must not be revoked"); } } },
      resetFactor() { assert.fail("Historic patient factors must remain untouched"); },
      audit() { assert.fail("No successful recovery audit must be created"); },
    },
  ), { statusCode: 409, message: "Authenticator recovery is available only for hospital personnel." });
});

test("patient realtime updates ignore old factors while keeping identity-session checks", async () => {
  let role = "PATIENT";
  let active = true;
  let factorReads = 0;
  const database = {
    user: { async findUnique() { return { firebaseUid: `supabase:${authUserId}`, status: "ACTIVE",
      role: { code: role, isActive: true } }; } },
    userMfaFactor: { async findUnique() { factorReads += 1; return null; } },
    userMfaSession: { async findUnique() { return null; } },
  };
  const deliver = async () => {
    const events = [];
    const socket = { connected: true, data: { userId, role, clerkUserId: authUserId, clerkSessionId: sessionId },
      emit(event) { events.push(event); }, disconnect() { this.connected = false; } };
    await emitApplicationMfaDataChanged([socket], { database,
      async fetchSession() { return { id: sessionId, userId: authUserId,
        status: active ? "active" : "revoked", expireAt: Date.now() / 1000 + 60 }; } });
    return { events, connected: socket.connected };
  };
  assert.deepEqual(await deliver(), { events: ["data:changed"], connected: true });
  assert.equal(factorReads, 0);
  active = false;
  assert.deepEqual(await deliver(), { events: [], connected: false });
  active = true;
  role = "DOCTOR";
  assert.deepEqual(await deliver(), { events: [], connected: false });
  assert.equal(factorReads, 1);
});
