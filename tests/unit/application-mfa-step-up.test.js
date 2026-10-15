import assert from "node:assert/strict";
import test from "node:test";
import { retryAfterApplicationMfaStepUp } from
  "../../client/src/utils/applicationMfaStepUp.js";

const needsStepUp = () => Object.assign(new Error("Verify authenticator"), {
  response: { status: 403, data: {
    details: { code: "APPLICATION_MFA_STEP_UP_REQUIRED" },
  } },
});

test("sensitive action retries once after app authenticator proof", async () => {
  const calls = [];
  const result = await retryAfterApplicationMfaStepUp({
    args: ["target"],
    async action(target) {
      calls.push(`action:${target}`);
      if (calls.length === 1) throw needsStepUp();
      return "completed";
    },
    requestCode() { calls.push("prompt"); return "123456"; },
    async verifyCode(code) { calls.push(`verify:${code}`); },
  });
  assert.equal(result, "completed");
  assert.deepEqual(calls, ["action:target", "prompt", "verify:123456",
    "action:target"]);
});

test("cancelled or invalid proof never performs the action again", async () => {
  for (const input of [null, "wrong"]) {
    let actions = 0;
    let verifications = 0;
    await assert.rejects(retryAfterApplicationMfaStepUp({
      args: [],
      async action() { actions += 1; throw needsStepUp(); },
      requestCode() { return input; },
      async verifyCode() { verifications += 1; },
    }));
    assert.equal(actions, 1);
    assert.equal(verifications, 0);
  }
});

test("unrelated denial does not prompt, and repeated denial does not loop", async () => {
  let prompts = 0;
  await assert.rejects(retryAfterApplicationMfaStepUp({
    args: [],
    async action() { throw new Error("Permission denied"); },
    requestCode() { prompts += 1; return "123456"; },
    async verifyCode() { assert.fail("No step-up was requested"); },
  }), /Permission denied/);
  assert.equal(prompts, 0);

  let actions = 0;
  await assert.rejects(retryAfterApplicationMfaStepUp({
    args: [],
    async action() { actions += 1; throw needsStepUp(); },
    requestCode() { prompts += 1; return "123456"; },
    async verifyCode() {},
  }), /Verify authenticator/);
  assert.equal(actions, 2);
  assert.equal(prompts, 1);
});
