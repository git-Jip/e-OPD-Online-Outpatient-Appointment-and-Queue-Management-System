import assert from "node:assert/strict";
import { test } from "node:test";
import { createPasswordRecoveryClient } from "../../client/src/utils/passwordRecoveryClient.js";

const origin = "https://recovery.invalid";
const primaryKey = "sb-recovery-auth-token";
const user = { id: "recovery-user", email: "patient@example.test", aud: "authenticated", role: "authenticated" };
const jwt = (sessionId) => [
  { alg: "HS256", typ: "JWT" },
  { sub: user.id, aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600, session_id: sessionId },
].map(value => Buffer.from(JSON.stringify(value)).toString("base64url")).concat("fixture-signature").join(".");
const session = (sessionId) => ({ access_token: jwt(sessionId), refresh_token: `fixture-${sessionId}`,
  token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user });

test("recovery sessions stay in memory and legacy callbacks only migrate PKCE verifiers", async () => {
  const savedFetch = globalThis.fetch;
  const savedStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const disk = new Map();
  const reads = [];
  const requests = [];
  const storage = {
    getItem: (key) => { reads.push(key); return disk.get(key) ?? null; },
    setItem: (key, value) => disk.set(key, value),
    removeItem: (key) => disk.delete(key),
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin, origin, "Recovery checks must not contact live services.");
    const body = options.body ? JSON.parse(options.body) : null;
    requests.push({ path: url.pathname, body });
    if (["/auth/v1/verify", "/auth/v1/token"].includes(url.pathname)) {
      return new Response(JSON.stringify(session("recovery")), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.pathname === "/auth/v1/user") return new Response(JSON.stringify(user), { status: 200 });
    if (url.pathname === "/auth/v1/logout") return new Response("{}", { status: 200 });
    throw new Error(`Unexpected auth request: ${url.pathname}`);
  };
  const clients = [];
  try {
    const normalSession = JSON.stringify(session("ordinary"));
    disk.set(primaryKey, normalSession);
    const recovery = createPasswordRecoveryClient(origin, "fixture-publishable-key");
    clients.push(recovery);
    const { data, error } = await recovery.auth.verifyOtp({ email: user.email, token: "00123456", type: "recovery" });
    assert.equal(error, null);
    assert.equal(data.session.user.id, user.id);
    assert.equal((await recovery.auth.getSession()).data.session.user.id, user.id);
    assert.deepEqual([...disk.keys()], [primaryKey], "Recovery must not persist any new session or token.");
    assert.equal(disk.get(primaryKey), normalSession, "Recovery must not replace a normal sign-in.");
    assert.deepEqual(reads, [], "Code recovery must not read the normal client's storage.");
    await recovery.auth.signOut({ scope: "local" });
    assert.equal((await recovery.auth.getSession()).data.session, null);
    assert.equal(disk.get(primaryKey), normalSession, "Cancellation must not sign out another ordinary session.");

    const verifierKey = `${primaryKey}-code-verifier`;
    disk.set(verifierKey, JSON.stringify("fixture-code-verifier/PASSWORD_RECOVERY"));
    const legacy = createPasswordRecoveryClient(origin, "fixture-publishable-key", { legacyPkce: true });
    clients.push(legacy);
    const exchanged = await legacy.auth.exchangeCodeForSession("fixture-code");
    assert.equal(exchanged.error, null);
    assert.equal(exchanged.data.session.user.id, user.id);
    assert.equal(requests.find(request => request.path === "/auth/v1/token").body.code_verifier, "fixture-code-verifier");
    assert.equal(disk.has(verifierKey), false, "The consumed legacy verifier must be removed.");
    assert.equal(reads.includes(primaryKey), false, "Legacy recovery must not read the normal session.");
    await legacy.auth.signOut({ scope: "local" });
    assert.equal(disk.get(primaryKey), normalSession);
    assert.deepEqual([...disk.keys()], [primaryKey]);
  } finally {
    for (const client of clients) await client.auth.dispose();
    globalThis.fetch = savedFetch;
    if (savedStorage) Object.defineProperty(globalThis, "localStorage", savedStorage);
    else delete globalThis.localStorage;
  }
});
