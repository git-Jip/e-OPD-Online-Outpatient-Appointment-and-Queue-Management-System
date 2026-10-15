import assert from "node:assert/strict";
import test from "node:test";
import { assertMatchingMfaMode } from "../../client/src/utils/mfaMode.js";

test("client rejects server MFA mode mismatch and missing application mode", () => {
  assert.doesNotThrow(() => assertMatchingMfaMode("application", "application"));
  assert.doesNotThrow(() => assertMatchingMfaMode("clerk", "clerk"));
  assert.doesNotThrow(() => assertMatchingMfaMode(undefined, "clerk"));
  for (const [server, client] of [["clerk", "application"], ["application", "clerk"], [undefined, "application"]]) {
    assert.throws(() => assertMatchingMfaMode(server, client), {
      code: "MFA_MODE_MISMATCH",
    });
  }
});
