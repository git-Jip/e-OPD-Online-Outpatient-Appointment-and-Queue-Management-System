import assert from "node:assert/strict";
import test from "node:test";
import { retryAfterApplicationMfaStepUp } from
  "../../client/src/utils/applicationMfaStepUp.js";

test("actions execute once with their arguments and result preserved", async () => {
  const target = { id: "target" };
  const result = { saved: true };
  const calls = [];
  assert.equal(await retryAfterApplicationMfaStepUp({
    args: [target, "updated", 3],
    async action(...args) { calls.push(args); return result; },
    requestCode() { assert.fail("An action must not prompt for another code"); },
    async verifyCode() { assert.fail("An action must not submit another code"); },
  }), result);
  assert.deepEqual(calls, [[target, "updated", 3]]);
  assert.equal(calls[0][0], target);
});

test("errors propagate unchanged without prompting, verifying, or retrying", async () => {
  for (const error of [
    new Error("Permission denied"),
    Object.assign(new Error("Verify authenticator"), {
      response: { status: 403, data: {
        details: { code: "APPLICATION_MFA_STEP_UP_REQUIRED" },
      } },
    }),
    Object.assign(new Error("Session expired"), { response: { status: 401 } }),
  ]) {
    let actions = 0;
    await assert.rejects(retryAfterApplicationMfaStepUp({
      args: [],
      async action() { actions += 1; throw error; },
      requestCode() { assert.fail("A denied action must not open a code prompt"); },
      async verifyCode() { assert.fail("A denied action must not submit a code"); },
    }), (received) => received === error);
    assert.equal(actions, 1);
  }
});

test("synchronous actions and failures retain their behavior", async () => {
  assert.equal(await retryAfterApplicationMfaStepUp({
    args: ["target"], action: (target) => target,
  }), "target");
  const error = new Error("Invalid action input");
  await assert.rejects(retryAfterApplicationMfaStepUp({
    args: [], action() { throw error; },
  }), (received) => received === error);
});
