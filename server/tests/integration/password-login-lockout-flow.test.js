import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createTestDatabase } from "./support/test-database.js";

const migrationUrl = new URL("../../prisma/migrations/20261025010000_password_login_lockout/migration.sql", import.meta.url);

function providerSession(authUserId = randomUUID(), sessionId = randomUUID()) {
  const user = { id: authUserId, email: "password-fixture@test.invalid" };
  const claims = { sub: authUserId, session_id: sessionId, role: "authenticated",
    iss: `${process.env.SUPABASE_AUTH_URL.replace(/\/$/, "")}/auth/v1`,
    exp: Math.floor(Date.UTC(2035, 0, 1) / 1000), amr: [{ method: "password", timestamp: 1700000000 }] };
  const token = [Buffer.from('{"alg":"HS256"}').toString("base64url"),
    Buffer.from(JSON.stringify(claims)).toString("base64url"), "fixture-signature"].join(".");
  return { authUserId, sessionId, data: {
    user, session: { access_token: token, refresh_token: "fixture-refresh-token", token_type: "bearer",
      expires_in: 3600, user },
  }, error: null };
}

test("durable password lockout and rollout use only an owned disposable database", { timeout: 120000 }, async (t) => {
  const fixture = await createTestDatabase();
  let prisma;
  let independent;
  const originalUrl = process.env.DATABASE_URL;
  try {
    process.env.DATABASE_URL = fixture.url;
    process.env.NODE_ENV = "test";
    ({ prisma } = await import("../../src/config/prisma.js"));
    const { PrismaClient } = await import("../../src/generated/prisma/client.ts");
    const { PrismaPg } = await import("@prisma/adapter-pg");
    independent = new PrismaClient({ adapter: new PrismaPg(fixture.url) });

    await t.test("migration preserves current sessions and backfills only eligible Supabase sessions", async () => {
      const role = await prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } });
      const providerUser = randomUUID();
      const linked = await prisma.user.create({ data: { roleId: role.id,
        email: "lockout-linked@test.invalid", firebaseUid: `supabase:${providerUser}`,
        termsAcceptedAt: new Date(), termsVersion: "fixture" } });
      const legacy = await prisma.user.create({ data: { roleId: role.id,
        email: "lockout-legacy@test.invalid", firebaseUid: "user_old_identity",
        termsAcceptedAt: new Date(), termsVersion: "fixture" } });
      const malformed = await prisma.user.create({ data: { roleId: role.id,
        email: "lockout-malformed@test.invalid", firebaseUid: "supabase:not-a-uuid",
        termsAcceptedAt: new Date(), termsVersion: "fixture" } });
      const future = new Date(Date.now() + 3600000);
      const past = new Date(Date.now() - 3600000);
      const sessions = [
        { id: randomUUID(), userId: linked.id, expiresAt: future },
        { id: randomUUID(), userId: linked.id, expiresAt: future, revokedAt: new Date() },
        { id: randomUUID(), userId: linked.id, expiresAt: past },
        { id: randomUUID(), userId: legacy.id, expiresAt: future },
        { id: randomUUID(), userId: malformed.id, expiresAt: future },
      ];
      await prisma.userAuthSession.createMany({ data: sessions });
      const before = await prisma.userAuthSession.findMany({ orderBy: { id: "asc" } });
      // Recreate just the two new tables to exercise the rollout SQL against
      // pre-existing sessions; all tables belong to this disposable fixture.
      await fixture.client.query('DROP TABLE "PasswordLoginAttempt", "PasswordLoginGrant"');
      await fixture.client.query(await readFile(migrationUrl, "utf8"));
      assert.deepEqual(await prisma.userAuthSession.findMany({ orderBy: { id: "asc" } }), before);
      const grants = await prisma.passwordLoginGrant.findMany();
      assert.equal(grants.length, 1);
      assert.equal(grants[0].sessionId, sessions[0].id);
      assert.equal(grants[0].authUserId, providerUser);
      await prisma.passwordLoginGrant.deleteMany();
    });

    const { signInWithPassword, requirePasswordLoginGrant } = await import("../../src/services/passwordLoginService.js");
    const secondService = (await import("../../src/services/passwordLoginService.js?independent-fixture")).signInWithPassword;
    const start = new Date("2030-01-01T00:00:00.000Z");
    const invalidCredentials = () => ({ data: { user: null, session: null },
      error: { code: "invalid_credentials", status: 400, message: "Invalid login credentials" } });
    const input = (email) => ({ email, password: "FixturePassword123!" });
    const call = (email, options = {}, service = signInWithPassword) => service(input(email), {
      database: prisma, verifyCredentials: invalidCredentials, now: () => start, ...options,
    });
    const rows = () => prisma.passwordLoginAttempt.findMany();
    const clear = () => prisma.passwordLoginAttempt.deleteMany();

    await t.test("five wrong passwords persist a temporary block shared by separate service instances", async () => {
      let providerCalls = 0;
      const verifyCredentials = () => { providerCalls++; return invalidCredentials(); };
      for (let attempt = 1; attempt <= 5; attempt++) {
        const result = await call(attempt % 2 ? "  PATIENT@test.invalid  " : "patient@test.invalid", {
          database: attempt % 2 ? prisma : independent, verifyCredentials,
        }, attempt % 2 ? signInWithPassword : secondService);
        assert.equal(result.statusCode, attempt < 5 ? 401 : 429);
        assert.equal(result.body.details.code, attempt < 5 ? "INVALID_CREDENTIALS" : "PASSWORD_LOGIN_BLOCKED");
        if (attempt < 5) assert.equal(result.body.details.attemptsRemaining, 5 - attempt);
      }
      assert.equal(providerCalls, 5);
      const [stored] = await rows();
      assert.equal((await rows()).length, 1, "Email case and surrounding whitespace share one counter");
      assert.match(stored.emailHash, /^[a-f0-9]{64}$/);
      assert.equal(stored.failureCount, 5);
      assert.equal(stored.blockedUntil.getTime(), start.getTime() + 15 * 60 * 1000);
      const blocked = await call("patient@test.invalid", {
        database: independent, verifyCredentials: () => { providerCalls++; return providerSession(); },
      }, secondService);
      assert.equal(blocked.statusCode, 429, "Correct credentials cannot bypass an active account block");
      assert.equal(blocked.body.details.code, "PASSWORD_LOGIN_BLOCKED");
      assert.equal(blocked.retryAfter, 900);
      assert.equal(providerCalls, 5, "Blocked attempts never reach the identity provider");
      assert.equal(await prisma.passwordLoginGrant.count(), 0);
      const other = await call("other@test.invalid");
      assert.equal(other.statusCode, 401, "A separate account keeps its own allowance");
      await clear();
    });

    await t.test("concurrent requests cannot exceed the five provider checks", async () => {
      let providerCalls = 0;
      const verifyCredentials = async () => {
        providerCalls++;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return invalidCredentials();
      };
      const results = await Promise.all(Array.from({ length: 8 }, (_, index) => call("race@test.invalid", {
        database: index % 2 ? independent : prisma, verifyCredentials,
      }, index % 2 ? secondService : signInWithPassword)));
      assert.equal(providerCalls, 5);
      assert.equal(results.filter((result) => result.statusCode === 401).length, 4);
      assert.equal(results.filter((result) => result.statusCode === 429).length, 4);
      const [stored] = await rows();
      assert.equal(stored.failureCount, 5);
      assert.ok(stored.blockedUntil);
      await clear();
    });

    await t.test("expiry restores sign-in and success clears failures while issuing a session-bound grant", async () => {
      for (let attempt = 0; attempt < 5; attempt++) await call("expiry@test.invalid");
      const session = providerSession();
      const recovered = await call("expiry@test.invalid", {
        now: () => new Date(start.getTime() + 15 * 60 * 1000), verifyCredentials: () => session,
      });
      assert.equal(recovered.statusCode, 200);
      assert.equal((await rows()).length, 0, "A verified sign-in removes previous failures");
      const grant = await prisma.passwordLoginGrant.findUniqueOrThrow({ where: { sessionId: session.sessionId } });
      assert.equal(grant.authUserId, session.authUserId);
      assert.equal(recovered.body.session.access_token, session.data.session.access_token);
      await prisma.passwordLoginGrant.deleteMany();

      await call("partial@test.invalid");
      await call("partial@test.invalid");
      assert.equal((await rows())[0].failureCount, 2);
      assert.equal((await call("partial@test.invalid", { verifyCredentials: () => providerSession() })).statusCode, 200);
      assert.equal((await rows()).length, 0, "Success also clears failures before reaching the limit");
      await prisma.passwordLoginGrant.deleteMany();
    });

    await t.test("an inactive attempt window starts a fresh counter", async () => {
      for (let attempt = 0; attempt < 4; attempt++) assert.equal((await call("window@test.invalid")).statusCode, 401);
      const result = await call("window@test.invalid", { now: () => new Date(start.getTime() + 15 * 60 * 1000) });
      assert.equal(result.statusCode, 401);
      const [stored] = await rows();
      assert.equal(stored.failureCount, 1);
      assert.equal(stored.blockedUntil, null);
      await clear();
    });

    await t.test("provider outages and non-password errors do not count as wrong passwords", async () => {
      assert.equal((await call("outage@test.invalid")).statusCode, 401);
      const cases = [
        [429, "PASSWORD_PROVIDER_LIMIT", () => ({ data: { user: null, session: null }, error: { code: "over_request_rate_limit", status: 429 } })],
        [503, "PASSWORD_LOGIN_UNAVAILABLE", () => ({ data: { user: null, session: null }, error: { code: "unexpected_failure", status: 503 } })],
        [403, "EMAIL_NOT_CONFIRMED", () => ({ data: { user: null, session: null }, error: { code: "email_not_confirmed", status: 400 } })],
        [503, "PASSWORD_LOGIN_UNAVAILABLE", () => { throw new Error("Fixture network unavailable"); }],
      ];
      for (const [status, code, verifyCredentials] of cases) {
        const result = await call("outage@test.invalid", { verifyCredentials });
        assert.equal(result.statusCode, status);
        assert.equal(result.body.details.code, code);
        const [stored] = await rows();
        assert.equal(stored.failureCount, 1, "Unrelated provider failures preserve the previous wrong-password count");
        assert.equal(stored.blockedUntil, null);
      }
      assert.equal(await prisma.passwordLoginGrant.count(), 0);
      await clear();
    });

    await t.test("password sessions require the exact relay grant while other sign-in methods stay available", async () => {
      const sessionId = randomUUID();
      const authUserId = randomUUID();
      const passwordClaims = { session_id: sessionId, amr: [{ method: "password", timestamp: 1700000000 }] };
      const missingGrant = (error) => error.statusCode === 401 && error.details?.code === "PASSWORD_LOGIN_REQUIRED";
      await assert.rejects(requirePasswordLoginGrant(passwordClaims, authUserId, prisma), missingGrant,
        "A direct provider password sign-in cannot bypass the application counter");
      await prisma.passwordLoginGrant.create({ data: { sessionId, authUserId } });
      await assert.doesNotReject(requirePasswordLoginGrant(passwordClaims, authUserId, independent));
      await assert.rejects(requirePasswordLoginGrant(passwordClaims, randomUUID(), independent), missingGrant,
        "Another subject cannot reuse a session grant");
      await assert.rejects(requirePasswordLoginGrant({ ...passwordClaims, session_id: randomUUID() }, authUserId, prisma), missingGrant,
        "Another session for the same subject needs its own approved sign-in");
      await assert.doesNotReject(requirePasswordLoginGrant({ ...passwordClaims, amr: [
        ...passwordClaims.amr, { method: "token_refresh", timestamp: 1700000300 },
      ] }, authUserId, independent), "Refreshing an approved password session preserves its grant");
      const noGrantLookup = { passwordLoginGrant: { findUnique() { throw new Error("Unneeded password grant lookup"); } } };
      for (const method of ["oauth", "recovery", "invite", "otp"]) {
        await assert.doesNotReject(requirePasswordLoginGrant({ session_id: randomUUID(), amr: [{ method }] }, randomUUID(), noGrantLookup));
      }
      await prisma.passwordLoginGrant.deleteMany();
    });

    await t.test("invalid provider sessions never clear prior failures or receive password grants", async () => {
      await call("invalid-session@test.invalid");
      const malformed = providerSession();
      malformed.data.session.access_token = "malformed-fixture-token";
      const mismatch = providerSession();
      mismatch.data.user.id = randomUUID();
      const anonymous = providerSession();
      anonymous.data.user.is_anonymous = true;
      const missingRefresh = providerSession();
      delete missingRefresh.data.session.refresh_token;
      for (const session of [malformed, mismatch, anonymous, missingRefresh]) {
        const result = await call("invalid-session@test.invalid", { verifyCredentials: () => session });
        assert.equal(result.statusCode, 503);
        assert.equal((await rows())[0].failureCount, 1);
        assert.equal(await prisma.passwordLoginGrant.count(), 0);
      }
      const session = providerSession();
      await prisma.passwordLoginGrant.create({ data: { sessionId: session.sessionId, authUserId: randomUUID() } });
      assert.equal((await call("invalid-session@test.invalid", { verifyCredentials: () => session })).statusCode, 503,
        "An existing grant cannot be reassigned to a different identity");
      assert.equal((await rows())[0].failureCount, 1);
      await prisma.passwordLoginGrant.deleteMany();
      await clear();
    });
  } finally {
    await independent?.$disconnect();
    await prisma?.$disconnect();
    if (originalUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalUrl;
    await fixture.close();
  }
});
