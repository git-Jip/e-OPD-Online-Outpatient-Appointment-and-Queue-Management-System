import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptCodeSession, acceptFragmentSession } from "../../client/src/utils/supabaseCallback.js";

function callbackWindow(hash, search = "?mode=invitation") {
  const calls = [];
  return {
    location: { pathname: "/auth/complete", search, hash },
    history: { state: null, replaceState: (...args) => calls.push(args) },
    calls,
  };
}

test("overlapping callbacks never reuse another auth client's session exchange", async () => {
  const calls = [];
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const first = { async exchangeCodeForSession() { calls.push("first"); await pending; return { error: null }; } };
  const second = { async exchangeCodeForSession() { calls.push("second"); return { error: null }; } };
  const attempts = [acceptCodeSession(first, callbackWindow(""), "same-code"),
    acceptCodeSession(second, callbackWindow(""), "same-code")];
  try { assert.deepEqual(calls, ["first", "second"]); }
  finally { release(); await Promise.all(attempts); }
});

test("Supabase invitation tokens are accepted and removed from browser history", async () => {
  const browserWindow = callbackWindow("#access_token=access&refresh_token=refresh&type=invite");
  let supplied;
  const accepted = await acceptFragmentSession({
    async setSession(session) { supplied = session; return { error: null }; },
  }, browserWindow);
  assert.equal(accepted, true);
  assert.deepEqual(supplied, { access_token: "access", refresh_token: "refresh" });
  assert.equal(browserWindow.calls[0][2], "/auth/complete?mode=invitation");
});

test("an incomplete invitation is refused after clearing its fragment", async () => {
  const browserWindow = callbackWindow("#access_token=access&type=invite");
  await assert.rejects(acceptFragmentSession({ setSession() {
    throw new Error("should not run");
  } }, browserWindow), /incomplete or expired/);
  assert.equal(browserWindow.calls.length, 1);
});

test("normal PKCE code callbacks do not consume a fragment session", async () => {
  const browserWindow = callbackWindow("");
  assert.equal(await acceptFragmentSession({}, browserWindow), false);
  assert.equal(browserWindow.calls.length, 0);
});

test("the callback removes the single-use code while passing the exact flow ID to Supabase", async () => {
  const browserWindow = callbackWindow("", "?code=fixture-code&mode=sign-in&sb_flow_id=fixture-flow");
  const auth = {
    async exchangeCodeForSession(code, options) {
      assert.equal(code, "fixture-code");
      assert.deepEqual(options, { flowId: "fixture-flow" });
      assert.equal(browserWindow.calls[0][2], "/auth/complete?mode=sign-in");
      return { error: null };
    },
  };
  await acceptCodeSession(auth, browserWindow, "fixture-code", "fixture-flow");
});

test("missing verifier fails with restart guidance and coalesces overlapping exchanges", async () => {
  const browserWindow = callbackWindow("", "?mode=sign-in&code=stale-code");
  let exchanges = 0;
  const auth = {
    async exchangeCodeForSession() {
      exchanges++;
      return { error: { code: "pkce_code_verifier_not_found", message: "Technical SDK error" } };
    },
  };
  const results = await Promise.allSettled([
    acceptCodeSession(auth, browserWindow, "stale-code"),
    acceptCodeSession(auth, browserWindow, "stale-code"),
  ]);
  assert.equal(exchanges, 1);
  for (const result of results) {
    assert.equal(result.status, "rejected");
    assert.match(result.reason.message, /Return to sign in and try again in this browser/u);
  }
  assert.ok(browserWindow.calls.every(([, , url]) => url === "/auth/complete?mode=sign-in"));
});
