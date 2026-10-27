import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";

// Keep this authorization proof isolated from private settings, real accounts,
// invitation delivery, and the development database.
process.env.DOTENV_CONFIG_PATH = fileURLToPath(new URL("./missing-test-environment", import.meta.url));
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:1/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
process.env.STORAGE_DRIVER = "local";
process.env.EOPD_OFFSITE_BACKUP_RELEASE = "disabled";

const { authenticate, createAuthenticate, createRequireReverification, requireReverification } =
  await import("../../src/middleware/auth.js");
const { adminRouter } = await import("../../src/routes/adminRoutes.js");
const { createUser } = await import("../../src/controllers/adminController.js");
const { prisma } = await import("../../src/config/prisma.js");
const { AppError } = await import("../../src/common/utils/AppError.js");
const { errorHandler } = await import("../../src/middleware/errorHandler.js");

const userId = "53a18b97-d7cb-4e91-aa77-1371846749fa";
const identityId = "1466033e-dc3c-468a-8707-a2f73546c6f5";
const sessionId = "3a1c62e5-b451-4d74-95d2-f1a5c0699b15";
const past = () => new Date(Date.now() - 30 * 60_000);
const future = () => new Date(Date.now() + 60 * 60_000);

function registeredRoute(method, path) {
  const shared = [];
  for (const layer of adminRouter.stack) {
    if (!layer.route) {
      shared.push(layer.handle);
    } else if (layer.route.path === path && layer.route.methods[method]) {
      return {
        guards: [...shared, ...layer.route.stack.slice(0, -1).map((item) => item.handle)],
        controller: layer.route.stack.at(-1).handle,
      };
    }
  }
  assert.fail(`Missing real administrator route: ${method.toUpperCase()} ${path}`);
}

test("personnel creation uses the existing verified administrator session without another sign-in", async (t) => {
  const state = {
    role: "ADMIN", status: "ACTIVE", roleActive: true, linked: true, permission: true,
    enrolled: true, verified: true, revoked: false, mfaRevoked: false, factorVersion: 2,
    authenticatedAt: past(), stepUpAt: past(), expiresAt: future(), mfaExpiresAt: future(),
    calls: 0, permissionCalls: [],
  };
  const database = {
    user: { async findUnique({ where }) {
      assert.equal(where.firebaseUid, `supabase:${identityId}`);
      return state.linked ? { id: userId, email: "administrator@example.test", status: state.status,
        role: { code: state.role, isActive: state.roleActive } } : null;
    } },
    userAuthSession: {
      async updateMany({ where }) {
        assert.deepEqual(where, { id: sessionId, userId, revokedAt: null });
        return { count: state.revoked ? 0 : 1 };
      },
      async create() {
        assert.equal(state.revoked, true, "Only a revoked existing session reaches the create conflict");
        throw Object.assign(new Error("Existing revoked session"), { code: "P2002" });
      },
    },
    userMfaFactor: { async findUnique() {
      return state.enrolled ? { confirmedAt: new Date(), version: 2 } : null;
    } },
    userMfaSession: { async findUnique({ where }) {
      assert.deepEqual(where.userId_clerkSessionId, { userId, clerkSessionId: sessionId });
      return state.verified ? { factorVersion: state.factorVersion,
        revokedAt: state.mfaRevoked ? past() : null, expiresAt: state.mfaExpiresAt,
        stepUpAt: state.stepUpAt } : null;
    } },
  };
  const sessionAuthentication = createAuthenticate({
    database, authConfigured: true, legacyEnabled: () => false,
    async verifyIdentity(token) {
      if (token !== "verified-test-session" || state.expiresAt <= new Date()) {
        throw new AppError("Your session is invalid or expired.", 401);
      }
      return { user: { id: identityId }, sessionId,
        authenticatedAt: state.authenticatedAt, expiresAt: state.expiresAt };
    },
  });
  const currentSessionProof = createRequireReverification({ database, legacyEnabled: () => false });
  const originalPermissionLookup = prisma.rolePermission.findFirst;
  prisma.rolePermission.findFirst = async ({ where }) => {
    assert.equal(where.role.code, state.role);
    assert.equal(where.role.isActive, true);
    state.permissionCalls.push(where.permission.code);
    return state.permission ? { roleId: "administrator-role" } : null;
  };
  t.after(() => { prisma.rolePermission.findFirst = originalPermissionLookup; });

  const app = express();
  app.use(express.json());
  function mount(name, method, path) {
    const route = registeredRoute(method, path);
    assert.ok(route.guards.includes(authenticate), `${path} must authenticate the current session`);
    app[method](`/${name}`, ...route.guards.map((guard) => guard === authenticate
      ? sessionAuthentication : guard === requireReverification ? currentSessionProof : guard), (req, res) => {
      state.calls += 1;
      res.json({ userId: req.auth.userId, role: req.auth.role });
    });
    return route;
  }
  const creation = mount("create-personnel", "post", "/users");
  assert.equal(creation.controller, createUser, "Exercise the registered personnel creation boundary");
  assert.ok(!creation.guards.includes(requireReverification),
    "Personnel creation must not require fresh first-factor or authenticator proof");
  const sensitive = [
    { name: "change-role", method: "patch", path: "/users/:id/role" },
    { name: "change-status", method: "patch", path: "/users/:id/status" },
    { name: "recover-mfa", method: "post", path: "/users/:id/mfa-recovery" },
    { name: "change-privileges", method: "put", path: "/permissions/:roleCode" },
  ];
  for (const action of sensitive) {
    assert.ok(mount(action.name, action.method, action.path).guards.includes(requireReverification),
      `${action.path} must retain current session authorization`);
  }
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  async function request(name = "create-personnel", method = "POST", token = "verified-test-session") {
    const callsBefore = state.calls;
    const response = await fetch(`${origin}/${name}`, {
      method, headers: { "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ userId: "untrusted-body-id", role: "ADMIN" }),
    });
    const body = await response.json();
    assert.equal(state.calls - callsBefore, response.status === 200 ? 1 : 0,
      "Rejected requests must not reach invitation or account creation side effects");
    return { status: response.status, body };
  }
  try {
    await t.test("an older active admin session can create accounts without fresh authenticator proof", async () => {
      for (const stepUpAt of [null, past()]) {
        state.stepUpAt = stepUpAt;
        const response = await request();
        assert.equal(response.status, 200);
        assert.deepEqual(response.body, { userId, role: "ADMIN" });
      }
      assert.deepEqual(state.permissionCalls, ["MANAGE_USERS", "MANAGE_USERS"]);
    });
    await t.test("missing, invalid, expired, and locally revoked sessions remain rejected", async () => {
      for (const token of [null, "invalid-token"]) assert.equal((await request(undefined, undefined, token)).status, 401);
      state.expiresAt = past();
      assert.equal((await request()).status, 401);
      state.expiresAt = future();
      state.revoked = true;
      assert.equal((await request()).status, 401);
      state.revoked = false;
    });
    await t.test("inactive accounts, disabled roles, and missing local links remain rejected", async () => {
      for (const status of ["SUSPENDED", "INACTIVE", "ARCHIVED"]) {
        state.status = status;
        assert.equal((await request()).status, 401, status);
      }
      state.status = "ACTIVE";
      state.roleActive = false;
      assert.equal((await request()).status, 401);
      state.roleActive = true;
      state.linked = false;
      assert.equal((await request()).status, 401);
      state.linked = true;
    });
    await t.test("other personnel roles cannot create accounts despite forged administrator body fields", async () => {
      for (const role of ["DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF", "PATIENT"]) {
        state.role = role;
        assert.equal((await request()).status, 403, role);
      }
      state.role = "ADMIN";
    });
    await t.test("MANAGE_USERS permission is still required", async () => {
      state.permission = false;
      assert.equal((await request()).status, 403);
      state.permission = true;
    });
    await t.test("every administrator action still needs valid current-session MFA", async () => {
      const mutations = [
        ["verified", false], ["enrolled", false], ["mfaRevoked", true],
        ["mfaExpiresAt", past()], ["factorVersion", 1],
      ];
      for (const [field, value] of mutations) {
        const previous = state[field];
        state[field] = value;
        for (const action of [{ name: "create-personnel", method: "post" }, ...sensitive]) {
          const response = await request(action.name, action.method.toUpperCase());
          assert.equal(response.status, 403, `${action.name}: ${field}`);
          assert.equal(response.body.details.code, "PERSONNEL_MFA_REQUIRED", `${action.name}: ${field}`);
        }
        state[field] = previous;
      }
    });
    await t.test("role, status, recovery, and privilege changes reuse existing session verification", async () => {
      for (const action of sensitive) {
        state.authenticatedAt = past();
        for (const stepUpAt of [null, past()]) {
          state.stepUpAt = stepUpAt;
          assert.equal((await request(action.name, action.method.toUpperCase())).status, 200, action.name);
        }
        assert.ok(state.authenticatedAt < new Date(Date.now() - 10 * 60_000),
          `${action.name} must not refresh the original sign-in`);
      }
    });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
