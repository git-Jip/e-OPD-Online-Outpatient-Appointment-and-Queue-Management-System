import assert from "node:assert/strict";
import { test } from "node:test";
import { isAuthConnectionFailure, watchAuthConnectionRecovery } from "../../client/src/contexts/authConnectionRetry.js";

function createClock() {
  let now = 0;
  let nextId = 1;
  const tasks = new Map();
  return {
    setTimer(callback, delay) {
      const id = nextId++;
      tasks.set(id, { at: now + delay, callback });
      return id;
    },
    clearTimer(id) { tasks.delete(id); },
    async advance(milliseconds) {
      const target = now + milliseconds;
      while (true) {
        const next = [...tasks].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > target) break;
        now = next[1].at;
        tasks.delete(next[0]);
        next[1].callback();
        await new Promise(setImmediate);
      }
      now = target;
    },
    pending() { return [...tasks.values()].map((task) => task.at - now); },
  };
}

function healthyResponse() {
  return { ok: true, headers: { get: () => "application/json" },
    json: async () => ({ status: "ok", service: "e-OPD API" }) };
}

test("only a failed account request without an HTTP response starts connection recovery", () => {
  assert.equal(isAuthConnectionFailure({ request: {}, code: "ERR_NETWORK" }), true);
  assert.equal(isAuthConnectionFailure({ request: {}, code: "ECONNABORTED" }), true);
  assert.equal(isAuthConnectionFailure({ request: {}, response: { status: 503 } }), false);
  assert.equal(isAuthConnectionFailure({ response: { status: 401 } }), false);
  assert.equal(isAuthConnectionFailure(new Error("Invalid account")), false);
});

test("retries the account sync once the clinic API recovers, with backoff", async () => {
  const clock = createClock();
  const windowTarget = new EventTarget();
  const documentTarget = new EventTarget();
  documentTarget.hidden = false;
  let probes = 0;
  let recovered = 0;
  const stop = watchAuthConnectionRecovery({ healthUrl: "/api/health",
    windowTarget, documentTarget,
    setTimer: clock.setTimer, clearTimer: clock.clearTimer,
    fetchHealth: async () => (++probes === 1 ? { ok: false } : healthyResponse()),
    onRecovered: () => { recovered += 1; } });

  assert.deepEqual(clock.pending(), [5_000]);
  await clock.advance(5_000);
  assert.equal(probes, 1);
  assert.equal(recovered, 0);
  assert.deepEqual(clock.pending(), [10_000]);
  await clock.advance(10_000);
  assert.equal(probes, 2);
  assert.equal(recovered, 1);
  assert.deepEqual(clock.pending(), []);
  windowTarget.dispatchEvent(new Event("online"));
  assert.equal(probes, 2);
  stop();
});

test("stopping recovery prevents an in-flight clinic probe from restoring a changed session", async () => {
  const clock = createClock();
  const windowTarget = new EventTarget();
  const documentTarget = new EventTarget();
  documentTarget.hidden = false;
  let resolveProbe;
  let recovered = 0;
  const stop = watchAuthConnectionRecovery({ healthUrl: "/api/health",
    windowTarget, documentTarget,
    setTimer: clock.setTimer, clearTimer: clock.clearTimer,
    fetchHealth: () => new Promise((resolve) => { resolveProbe = resolve; }),
    onRecovered: () => { recovered += 1; } });

  windowTarget.dispatchEvent(new Event("online"));
  stop();
  resolveProbe(healthyResponse());
  await new Promise(setImmediate);
  assert.equal(recovered, 0);
  assert.deepEqual(clock.pending(), []);
});
