import assert from "node:assert/strict";
import test from "node:test";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET ??= "test-only-jwt-secret-with-32-characters";

const { createAuthenticate } = await import("../../src/middleware/auth.js");
const { errorHandler } = await import("../../src/middleware/errorHandler.js");

const roles = ["PATIENT", "DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF", "ADMIN"];
const userId = "8f1805a9-149e-45b1-9c07-04258eff2b6e";
const sessionA = `sess_${"A".repeat(24)}`;
const sessionB = `sess_${"B".repeat(24)}`;

test("application MFA authorization covers five roles before a protected handler", async () => {
  let protectedCalls = 0;
  let factor = null;
  let session = null;
  let databaseFailure = false;
  let accountStatus = "ACTIVE";
  let roleActive = true;
  let applicationMfaEnabled = true;
  let clerkFactorAge = [0, 0];
  const database = {
    user: {
      async findUnique({ where }) {
        assert.equal(where.firebaseUid, "clerk:user_verified");
        return {
          id: userId,
          status: accountStatus,
          role: { code: currentRole, isActive: roleActive },
        };
      },
    },
    userMfaFactor: {
      async findUnique({ where }) {
        assert.equal(where.userId, userId);
        if (databaseFailure) throw new Error("database unavailable");
        return factor;
      },
    },
    userMfaSession: {
      async findUnique({ where }) {
        assert.equal(where.userId_clerkSessionId.userId, userId);
        return where.userId_clerkSessionId.clerkSessionId === sessionA ? session : null;
      },
    },
  };
  let currentRole = "PATIENT";
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const auth = {
      isAuthenticated: true,
      userId: "user_verified",
      sessionId: req.get("x-session") === "missing" ? null : req.get("x-session") ?? sessionA,
      factorVerificationAge: clerkFactorAge,
    };
    req.auth = () => auth;
    next();
  });
  const authenticate = createAuthenticate({
    database,
    clerkConfigured: true,
    legacyEnabled: () => false,
    applicationMfaEnabled: () => applicationMfaEnabled,
    verifyClerkSession: async ({ clerkUserId, clerkSessionId }) => {
      assert.equal(clerkUserId, "user_verified");
      if (!clerkSessionId) throw new Error("A Clerk session is required.");
    },
    getClerkAuth(req, options) {
      assert.deepEqual(options, { acceptsToken: "session_token" });
      return req.auth();
    },
  });
  app.post("/protected", authenticate, (req, res) => {
    protectedCalls += 1;
    res.json({ userId: req.auth.userId, role: req.auth.role });
  });
  app.use(errorHandler);
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  const url = `http://127.0.0.1:${server.address().port}/protected`;
  const request = async (headers = {}) => {
    const before = protectedCalls;
    const response = await fetch(url, {
      method: "POST",
      headers: { authorization: "Bearer simulated-clerk-session", "content-type": "application/json", ...headers },
      body: JSON.stringify({ userId: "attacker-user", role: "ADMIN", clerkSessionId: sessionA }),
    });
    assert.equal(protectedCalls - before, response.status === 200 ? 1 : 0);
    return response;
  };
  try {
    assert.equal((await request({ authorization: "" })).status, 401);
    assert.equal((await request({ "x-session": "missing" })).status, 401);

    factor = { confirmedAt: new Date(), version: 1 };
    session = {
      factorVersion: 1,
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
    };
    for (const role of roles) {
      currentRole = role;
      assert.equal((await request()).status, 200, role);
      assert.equal((await request({ "x-session": sessionB })).status, 403, role);
    }

    currentRole = "PATIENT";
    factor = null;
    session = null;
    assert.equal((await request()).status, 200, "patient without optional MFA");
    for (const role of roles.slice(1)) {
      currentRole = role;
      assert.equal((await request()).status, 403, `${role} without enrollment`);
    }

    currentRole = "DOCTOR";
    factor = { confirmedAt: new Date(), version: 2 };
    session = { factorVersion: 1, expiresAt: new Date(Date.now() + 60_000), revokedAt: null };
    assert.equal((await request()).status, 403, "stale factor version");
    session.factorVersion = 2;
    session.expiresAt = new Date(Date.now() - 1);
    assert.equal((await request()).status, 403, "expired assurance");
    session.expiresAt = new Date(Date.now() + 60_000);
    session.revokedAt = new Date();
    assert.equal((await request()).status, 403, "revoked assurance");

    databaseFailure = true;
    assert.equal((await request()).status, 500, "database failure denies access");
    databaseFailure = false;
    accountStatus = "SUSPENDED";
    assert.equal((await request()).status, 401, "suspended account");
    accountStatus = "ACTIVE";
    roleActive = false;
    assert.equal((await request()).status, 401, "inactive role");
    roleActive = true;

    applicationMfaEnabled = false;
    clerkFactorAge = [0, -1];
    assert.equal((await request()).status, 403, "existing Clerk gate remains active");
    clerkFactorAge = [0, 0];
    assert.equal((await request()).status, 200, "existing Clerk gate still works");
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()));
  }
});
