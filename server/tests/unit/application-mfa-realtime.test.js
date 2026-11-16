import assert from "node:assert/strict";
import test from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET ??= "test-only-jwt-secret-with-32-characters";

const { emitApplicationMfaDataChanged } = await import("../../src/realtime.js");

const userId = "8f1805a9-149e-45b1-9c07-04258eff2b6e";
const clerkUserId = "1466033e-dc3c-468a-8707-a2f73546c6f5";
const clerkSessionId = "3a1c62e5-b451-4d74-95d2-f1a5c0699b15";
const now = new Date();

test("outbound realtime notices require current Supabase and app MFA assurance", async () => {
  let userStatus = "ACTIVE";
  let roleActive = true;
  let factorVersion = 1;
  let assuranceVersion = 1;
  let assuranceExpiresAt = new Date(now.getTime() + 60_000);
  let assuranceRevokedAt = null;
  let clerkStatus = "active";
  let clerkExpiresAt = now.getTime() / 1000 + 60;
  let databaseFailure = false;
  const database = {
    user: {
      async findUnique({ where }) {
        assert.equal(where.id, userId);
        return {
          firebaseUid: `supabase:${clerkUserId}`,
          status: userStatus,
          role: { code: "DOCTOR", isActive: roleActive },
        };
      },
    },
    userMfaFactor: {
      async findUnique() {
        if (databaseFailure) throw new Error("database unavailable");
        return { confirmedAt: now, version: factorVersion };
      },
    },
    userMfaSession: {
      async findUnique({ where }) {
        assert.deepEqual(where.userId_clerkSessionId, { userId, clerkSessionId });
        return {
          factorVersion: assuranceVersion,
          expiresAt: assuranceExpiresAt,
          revokedAt: assuranceRevokedAt,
        };
      },
    },
  };
  const options = {
    database,
    fetchSession: async (id) => ({
      id,
      userId: clerkUserId,
      status: clerkStatus,
      expireAt: clerkExpiresAt,
    }),
    now: () => now,
  };
  const deliver = async () => {
    const events = [];
    const socket = {
      connected: true,
      data: { userId, role: "DOCTOR", clerkUserId, clerkSessionId },
      emit(event) { events.push(event); },
      disconnect(force) {
        assert.equal(force, true);
        this.connected = false;
      },
    };
    await emitApplicationMfaDataChanged([socket], options);
    return { events, connected: socket.connected };
  };

  assert.deepEqual(await deliver(), { events: ["data:changed"], connected: true });
  assuranceRevokedAt = now;
  assert.deepEqual(await deliver(), { events: [], connected: false });
  assuranceRevokedAt = null;
  assuranceExpiresAt = new Date(now.getTime() - 1);
  assert.deepEqual(await deliver(), { events: [], connected: false });
  assuranceExpiresAt = new Date(now.getTime() + 60_000);
  factorVersion = 2;
  assert.deepEqual(await deliver(), { events: [], connected: false });
  factorVersion = assuranceVersion;
  clerkStatus = "revoked";
  assert.deepEqual(await deliver(), { events: [], connected: false });
  clerkStatus = "active";
  clerkExpiresAt = now.getTime() / 1000 - 1;
  assert.deepEqual(await deliver(), { events: [], connected: false });
  clerkExpiresAt = now.getTime() / 1000 + 60;
  userStatus = "SUSPENDED";
  assert.deepEqual(await deliver(), { events: [], connected: false });
  userStatus = "ACTIVE";
  roleActive = false;
  assert.deepEqual(await deliver(), { events: [], connected: false });
  roleActive = true;
  databaseFailure = true;
  assert.deepEqual(await deliver(), { events: [], connected: false });
});
