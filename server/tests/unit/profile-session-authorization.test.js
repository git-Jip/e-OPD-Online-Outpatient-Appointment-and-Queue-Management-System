import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";

// Never load private configuration or connect this authorization proof to a
// database, Google, or Supabase. Only the terminal business handlers are omitted.
process.env.DOTENV_CONFIG_PATH = fileURLToPath(new URL("./missing-test-environment", import.meta.url));
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:1/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
process.env.STORAGE_DRIVER = "local";
process.env.EOPD_OFFSITE_BACKUP_RELEASE = "disabled";

const { authenticate, createAuthenticate, createRequireProfileReverification, createRequireReverification,
  requireProfileReverification, requireReverification } =
  await import("../../src/middleware/auth.js");
const { prisma } = await import("../../src/config/prisma.js");
const { AppError } = await import("../../src/common/utils/AppError.js");
const { errorHandler } = await import("../../src/middleware/errorHandler.js");
const { doctorModuleRouter } = await import("../../src/routes/doctorModuleRoutes.js");
const { staffRouter } = await import("../../src/routes/staffRoutes.js");
const { patientRouter } = await import("../../src/routes/patientRoutes.js");
const { adminRouter } = await import("../../src/routes/adminRoutes.js");
const { authRouter } = await import("../../src/routes/authRoutes.js");
const { doctorProfileSchema, secretaryProfileSchema } = await import("../../src/common/validators/doctorModuleSchemas.js");
const { staffProfileSchema } = await import("../../src/common/validators/staffSchemas.js");

const userId = "53a18b97-d7cb-4e91-aa77-1371846749fa";
const identityId = "1466033e-dc3c-468a-8707-a2f73546c6f5";
const sessionId = "3a1c62e5-b451-4d74-95d2-f1a5c0699b15";

function boundaryHandlers(router, method, path) {
  const shared = [];
  for (const layer of router.stack) {
    if (!layer.route) {
      shared.push(layer.handle);
    } else if (layer.route.path === path && layer.route.methods[method]) {
      return [...shared, ...layer.route.stack.slice(0, -1).map((item) => item.handle)];
    }
  }
  assert.fail(`Missing real route: ${method.toUpperCase()} ${path}`);
}

test("profile saves keep session authentication and MFA without a fresh sign-in prompt", async (t) => {
  const state = {
    role: "DOCTOR", email: "doctor@example.test", active: true, roleActive: true, permission: true,
    enrolled: true, verified: true, revoked: false,
    authenticatedAt: new Date(Date.now() - 30 * 60_000),
    stepUpAt: new Date(Date.now() - 30 * 60_000),
    calls: 0,
  };
  const database = {
    user: { async findUnique({ where }) {
      assert.equal(where.firebaseUid, `supabase:${identityId}`);
      return { id: userId, email: state.email, status: state.active ? "ACTIVE" : "SUSPENDED",
        role: { code: state.role, isActive: state.roleActive } };
    } },
    userMfaFactor: { async findUnique() {
      return state.enrolled ? { confirmedAt: new Date(), version: 2 } : null;
    } },
    userMfaSession: { async findUnique({ where }) {
      assert.deepEqual(where.userId_clerkSessionId, { userId, clerkSessionId: sessionId });
      return state.verified ? { factorVersion: 2, revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000), stepUpAt: state.stepUpAt } : null;
    } },
  };
  const sessionAuthentication = createAuthenticate({
    database, authConfigured: true, legacyEnabled: () => false,
    async verifyIdentity(token) {
      if (token !== "verified-test-session") throw new AppError("Your session is invalid or expired.", 401);
      return { user: { id: identityId }, sessionId, authenticatedAt: state.authenticatedAt };
    },
    async rememberSession(identity, localUserId) {
      assert.equal(identity.sessionId, sessionId);
      assert.equal(localUserId, userId);
      if (state.revoked) throw new AppError("Your session is invalid or expired.", 401);
    },
  });
  const recentProof = createRequireReverification({ database, legacyEnabled: () => false });
  const profileProof = createRequireProfileReverification({ database, legacyEnabled: () => false });
  const permissionLookup = prisma.rolePermission.findFirst;
  prisma.rolePermission.findFirst = async ({ where }) => {
    assert.equal(where.role.code, state.role);
    return state.permission ? { roleId: "role-test" } : null;
  };
  t.after(() => { prisma.rolePermission.findFirst = permissionLookup; });

  const app = express();
  app.use(express.json());
  function mount(name, router, method, path, schema) {
    const guards = boundaryHandlers(router, method, path);
    assert.ok(guards.includes(authenticate), `${name} must still authenticate the session`);
    app[method](`/${name}`, ...guards.map((guard) => guard === authenticate
      ? sessionAuthentication : guard === requireReverification ? recentProof
        : guard === requireProfileReverification ? profileProof : guard), (req, res) => {
      schema?.parse(req.body);
      state.calls += 1;
      res.json({ userId: req.auth.userId, role: req.auth.role });
    });
    return guards;
  }
  const profiles = [
    { name: "doctor", role: "DOCTOR", router: doctorModuleRouter, schema: doctorProfileSchema },
    { name: "secretary", role: "DOCTOR_SECRETARY", router: doctorModuleRouter, schema: secretaryProfileSchema },
    { name: "staff", role: "OPD_STAFF", router: staffRouter, schema: staffProfileSchema },
  ];
  for (const profile of profiles) {
    const guards = mount(profile.name, profile.router, "put", "/profile", profile.schema);
    assert.ok(!guards.includes(requireReverification),
      `${profile.role} own-profile editing must not request fresh credentials`);
    assert.ok(guards.includes(requireProfileReverification),
      `${profile.role} must still protect a changed email address`);
  }
  assert.ok(boundaryHandlers(patientRouter, "put", "/profile").includes(requireReverification),
    "Patient profile editing must retain its existing record-disclosure protection");
  const sensitive = [
    { name: "document-delete", role: "DOCTOR", router: doctorModuleRouter,
      method: "delete", path: "/medical-requests/:id/document" },
    { name: "admin-role", role: "ADMIN", router: adminRouter,
      method: "patch", path: "/users/:id/role" },
    { name: "revoke-session", role: "DOCTOR", router: authRouter,
      method: "post", path: "/sessions/:id/revoke" },
  ];
  for (const action of sensitive) {
    assert.ok(mount(action.name, action.router, action.method, action.path).includes(requireReverification),
      `${action.name} must retain recent credential and authenticator proof`);
  }
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  async function request(name, method = "PUT", token = "verified-test-session", fields = {}) {
    const callsBefore = state.calls;
    const response = await fetch(`${origin}/${name}`, {
      method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ userId: "untrusted-body-id", role: "ADMIN", firstName: "Maria", lastName: "Santos",
        email: "doctor@example.test", contactNumber: "09171234567", position: "Personnel",
        specialization: "INTERNAL MEDICINE", isAcceptingAppointments: true, ...fields }),
    });
    const body = await response.json();
    assert.equal(state.calls - callsBefore, response.status === 200 ? 1 : 0,
      "Denied requests must never reach the profile or sensitive action handler");
    return { status: response.status, body };
  }
  try {
    await t.test("routine saves accept an older, still-verified session for personnel roles", async () => {
      for (const profile of profiles) {
        state.role = profile.role;
        const response = await request(profile.name);
        assert.equal(response.status, 200, profile.role);
        assert.deepEqual(response.body, { userId, role: profile.role });
        assert.equal((await request(profile.name, "PUT", "verified-test-session",
          { email: " Doctor@EXAMPLE.test " })).status, 200, `${profile.role} email normalization`);
      }
    });
    await t.test("invalid, revoked, suspended, wrong-role, and unpermitted sessions still fail", async () => {
      state.role = "DOCTOR";
      for (const token of [null, "invalid-token"]) assert.equal((await request("doctor", "PUT", token)).status, 401);
      for (const field of ["revoked", "active", "roleActive", "permission"]) {
        state[field] = field === "revoked";
        assert.equal((await request("doctor")).status, field === "permission" ? 403 : 401, field);
        state[field] = field !== "revoked";
      }
      state.role = "PATIENT";
      assert.equal((await request("doctor")).status, 403);
      state.role = "DOCTOR";
      assert.equal((await request("staff")).status, 403);
    });
    await t.test("profile editing still needs personnel enrollment and session MFA", async () => {
      state.verified = false;
      for (const profile of profiles) {
        state.role = profile.role;
        const response = await request(profile.name);
        assert.equal(response.status, 403, profile.role);
        assert.equal(response.body.details.code, "PERSONNEL_MFA_REQUIRED");
      }
      state.enrolled = false;
      for (const profile of profiles) {
        state.role = profile.role;
        assert.equal((await request(profile.name)).status, 403, profile.role);
      }
      state.enrolled = true;
      state.verified = true;
    });
    await t.test("email changes still require fresh sign-in and authenticator proof", async () => {
      for (const profile of profiles) {
        state.role = profile.role;
        state.authenticatedAt = new Date(Date.now() - 30 * 60_000);
        const changed = { email: "updated@example.test" };
        const staleSignIn = await request(profile.name, "PUT", "verified-test-session", changed);
        assert.equal(staleSignIn.status, 403, profile.role);
        assert.equal(staleSignIn.body.details.code, "FIRST_FACTOR_REAUTH_REQUIRED");
        state.authenticatedAt = new Date();
        const staleMfa = await request(profile.name, "PUT", "verified-test-session", changed);
        assert.equal(staleMfa.status, 403, profile.role);
        assert.equal(staleMfa.body.details.code, "APPLICATION_MFA_STEP_UP_REQUIRED");
        state.stepUpAt = new Date();
        assert.equal((await request(profile.name, "PUT", "verified-test-session", changed)).status, 200, profile.role);
        state.stepUpAt = new Date(Date.now() - 30 * 60_000);
      }
      state.authenticatedAt = new Date(Date.now() - 30 * 60_000);
      state.email = undefined;
      assert.equal((await request("staff")).body.details.code, "FIRST_FACTOR_REAUTH_REQUIRED",
        "An unavailable current email must not bypass sensitive-change proof");
      state.email = "doctor@example.test";
    });
    await t.test("missing or non-string email reaches real field validation and cannot save", async () => {
      for (const profile of profiles) {
        state.role = profile.role;
        for (const email of [undefined, null, 12345, { value: "doctor@example.test" }]) {
          const response = await request(profile.name, "PUT", "verified-test-session", { email });
          assert.equal(response.status, 400, profile.role);
          assert.ok(response.body.errors.some((error) => error.field === "email"));
        }
      }
    });
    await t.test("sensitive actions still reject stale sign-in and stale authenticator proof", async () => {
      for (const action of sensitive) {
        state.role = action.role;
        state.authenticatedAt = new Date(Date.now() - 30 * 60_000);
        const staleSignIn = await request(action.name, action.method.toUpperCase());
        assert.equal(staleSignIn.status, 403, action.name);
        assert.equal(staleSignIn.body.details.code, "FIRST_FACTOR_REAUTH_REQUIRED");
        state.authenticatedAt = new Date();
        const staleAuthenticator = await request(action.name, action.method.toUpperCase());
        assert.equal(staleAuthenticator.status, 403, action.name);
        assert.equal(staleAuthenticator.body.details.code, "APPLICATION_MFA_STEP_UP_REQUIRED");
        state.stepUpAt = new Date();
        assert.equal((await request(action.name, action.method.toUpperCase())).status, 200, action.name);
        state.stepUpAt = new Date(Date.now() - 30 * 60_000);
      }
    });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("the profile guard cannot bypass missing authenticated account or session identity", async () => {
  const guard = createRequireProfileReverification({ legacyEnabled: () => false });
  for (const auth of [undefined, {}, { userId }, { authSessionId: sessionId }]) {
    await assert.rejects(guard({ auth, body: { email: "doctor@example.test" } }, {}, () => {
      assert.fail("Missing identity must never continue to profile updates");
    }), (error) => error.statusCode === 401);
  }
});
