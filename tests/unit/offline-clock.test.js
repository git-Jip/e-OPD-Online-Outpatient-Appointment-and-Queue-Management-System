import assert from "node:assert/strict";
import test from "node:test";
import { createOfflineClock } from "../../client/src/offline/offlineClock.js";

const start = Date.parse("2026-10-19T00:00:00Z");
const grant = { issuedAt: new Date(start).toISOString(), expiresAt: new Date(start + 3600000).toISOString() };

test("offline clock enforces exact expiry and monotonic progress", () => {
  const clock = createOfflineClock(grant, { wall: start, monotonic: 0 });
  assert.equal(clock.observe({ wall: start + 60000, monotonic: 60000 }), new Date(start + 60000).toISOString());
  assert.throws(() => clock.observe({ wall: start + 3600000, monotonic: 3600000 }), /expired/);
});
test("rollback, drift, invalid anchors and restart below high water require online verification", () => {
  const clock = createOfflineClock(grant, { wall: start, monotonic: 0 });
  clock.observe({ wall: start + 300000, monotonic: 300000 });
  assert.throws(() => clock.observe({ wall: start, monotonic: 300001 }), /clock changed/);
  const restart = createOfflineClock({ ...grant, lastObservedAt: new Date(start + 300000).toISOString() }, { wall: start, monotonic: 0 });
  assert.throws(() => restart.observe({ wall: start, monotonic: 1 }), /clock changed/);
  assert.throws(() => createOfflineClock({ ...grant, expiresAt: "invalid" }), /verification failed/);
  assert.throws(() => createOfflineClock(grant, { wall: start, monotonic: 0 }).observe({ wall: start + 300000, monotonic: 1 }), /clock changed/);
});
