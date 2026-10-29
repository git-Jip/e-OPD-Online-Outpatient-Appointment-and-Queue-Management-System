import assert from "node:assert/strict";
import { test } from "node:test";
import { getAuthSyncRetryAt } from "../../client/src/contexts/authSyncCooldown.js";

test("only a 429 creates an account synchronization cooldown", () => {
  for (const status of [400, 401, 403, 409, 500, 503]) {
    assert.equal(getAuthSyncRetryAt({ response: { status } }, 1_000), 0);
  }
  assert.equal(getAuthSyncRetryAt(new Error("Disconnected"), 1_000), 0);
});

test("the server retry header takes precedence over fallback details", () => {
  const response = { status: 429, headers: { "retry-after": "900" }, data: { details: { retryAfterSeconds: 60 } } };
  assert.equal(getAuthSyncRetryAt({ response }, 1_000), 901_000);
  response.headers = { get: () => "45" };
  assert.equal(getAuthSyncRetryAt({ response }, 1_000), 46_000);
});

test("retry dates, body-only limits, provider limits and malformed values have a bounded retry time", () => {
  const now = Date.parse("2026-10-29T00:00:00Z");
  assert.equal(getAuthSyncRetryAt({ response: { status: 429, headers: { "Retry-After": "Thu, 29 Oct 2026 00:01:30 GMT" } } }, now), now + 90_000);
  assert.equal(getAuthSyncRetryAt({ response: { status: 429, data: { details: { retryAfterSeconds: 15 } } } }, now), now + 15_000);
  assert.equal(getAuthSyncRetryAt({ status: 429 }, now), now + 60_000);
  assert.equal(getAuthSyncRetryAt({ response: { status: 429, headers: { "retry-after": "bad" }, data: { details: { retryAfterSeconds: "bad" } } } }, now), now + 60_000);
  assert.equal(getAuthSyncRetryAt({ response: { status: 429, headers: { "retry-after": "0" } } }, now), now + 1_000);
});
