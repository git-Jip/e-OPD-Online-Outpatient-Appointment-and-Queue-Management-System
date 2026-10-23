import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptFragmentSession } from "../../client/src/utils/supabaseCallback.js";

function callbackWindow(hash) {
  const calls = [];
  return {
    location: { pathname: "/auth/complete", search: "?mode=invitation", hash },
    history: { state: null, replaceState: (...args) => calls.push(args) },
    calls,
  };
}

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
