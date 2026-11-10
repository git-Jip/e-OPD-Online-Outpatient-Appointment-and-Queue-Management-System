import assert from "node:assert/strict";
import test from "node:test";
import { getApplicationRoleMfaState } from "../../server/src/security/mfaPolicy.js";

test("every personnel role distinguishes an expired session from first-time verification", () => {
  for (const role of ["ADMIN", "DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF"]) {
    const fresh = getApplicationRoleMfaState(role, { enrolled: true, sessionVerified: false });
    assert.equal(fresh.accessBlocked, true, role);
    assert.equal(fresh.sessionExpired, false, role);
    const expired = getApplicationRoleMfaState(role, {
      enrolled: true, sessionVerified: false, sessionExpired: true,
    });
    assert.equal(expired.accessBlocked, true, role);
    assert.equal(expired.sessionExpired, true, role);
  }
});

test("patient access ignores historical authenticator enrollment and expiry", () => {
  for (const status of [
    { enrolled: false, sessionVerified: false },
    { enrolled: true, sessionVerified: false, sessionExpired: true },
    { enrolled: true, sessionVerified: true },
  ]) {
    assert.deepEqual(getApplicationRoleMfaState("PATIENT", status), {
      required: false, enrolled: false, sessionVerified: false,
      sessionExpired: false, accessBlocked: false,
    });
  }
});
