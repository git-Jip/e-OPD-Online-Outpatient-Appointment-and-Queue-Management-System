import assert from "node:assert/strict";
import test from "node:test";
import { isOfflineClinicReleaseEnabled, offlineClinicReleaseSchema } from "../../src/config/offlineClinic.js";
import {
  assertOfflineActionRole,
  calculateOfflineAccessWindow,
  getOfflineRolePolicy,
} from "../../src/security/offlineClinicPolicy.js";

const permitted = {
  OPD_STAFF: ["patient.registration"],
  DOCTOR_SECRETARY: ["queue.history", "bill.draft", "cash.capture"],
  DOCTOR: ["diagnosis.draft"],
};
const actions = [...Object.values(permitted).flat(), "payment.qr", "refund", "patient.link", ""];

for (const [role, allowed] of Object.entries(permitted)) {
  test(`${role} is restricted to its offline action kinds`, () => {
    assert.deepEqual(getOfflineRolePolicy(role).supportedActionKinds, allowed);
    for (const actionKind of actions) {
      if (allowed.includes(actionKind)) assert.doesNotThrow(() => assertOfflineActionRole(role, actionKind));
      else assert.throws(() => assertOfflineActionRole(role, actionKind), {
        statusCode: 403, details: { code: "OFFLINE_ACTION_NOT_ALLOWED" },
      });
    }
    getOfflineRolePolicy(role).supportedActionKinds.push("refund");
    assert.throws(() => assertOfflineActionRole(role, "refund"), { statusCode: 403 });
  });
}

test("patients, administrators, unknown and malformed roles fail closed", () => {
  for (const role of ["PATIENT", "ADMIN", "ADMINISTRATOR", "doctor", "", null, undefined,
    "__proto__", "constructor", ["DOCTOR"], { toString: () => "DOCTOR" }]) {
    assert.throws(() => getOfflineRolePolicy(role), {
      statusCode: 403, details: { code: "OFFLINE_ROLE_NOT_ALLOWED" },
    });
  }
});

test("release requires the exact enabled value and defaults to disabled", () => {
  assert.equal(offlineClinicReleaseSchema.parse(undefined), "disabled");
  assert.equal(isOfflineClinicReleaseEnabled("enabled"), true);
  for (const value of ["disabled", "true", "ENABLED", " enabled ", "", true, 1, null]) {
    assert.equal(isOfflineClinicReleaseEnabled(value), false);
  }
  assert.equal(offlineClinicReleaseSchema.safeParse("true").success, false);
});

function access(role, preparedAt, clinicEndsAt) {
  return calculateOfflineAccessWindow({
    role, preparedAt: new Date(preparedAt),
    ...(clinicEndsAt ? { clinicEndsAt: new Date(clinicEndsAt) } : {}),
  });
}

for (const role of ["DOCTOR", "DOCTOR_SECRETARY"]) {
  test(`${role} access ends at clinic close or 12 hours, whichever is earlier`, () => {
    const short = access(role, "2026-10-19T08:00:00+08:00", "2026-10-19T17:00:00+08:00");
    assert.equal(short.expiresAt.toISOString(), "2026-10-19T09:00:00.000Z");
    const capped = access(role, "2026-10-19T00:00:00+08:00", "2026-10-19T23:00:00+08:00");
    assert.equal(capped.expiresAt.toISOString(), "2026-10-19T04:00:00.000Z");
    assert.equal(capped.clinicDate, "2026-10-19");
    assert.throws(() => access(role, "2026-10-19T08:00:00+08:00"), { statusCode: 400 });
    assert.throws(() => access(role, "2026-10-19T08:00:00+08:00", "invalid"), { statusCode: 400 });
    for (const ended of ["2026-10-19T08:00:00+08:00", "2026-10-18T17:00:00+08:00"]) {
      assert.throws(() => access(role, "2026-10-19T08:00:00+08:00", ended), {
        statusCode: 409, details: { code: "OFFLINE_CLINIC_DAY_ENDED" },
      });
    }
    assert.throws(() => access(role, "2026-10-19T08:00:00+08:00", "2026-10-20T00:00:01+08:00"), {
      statusCode: 400,
    });
  });
}

test("staff grants end at hospital midnight, capped at 12 hours", () => {
  assert.equal(access("OPD_STAFF", "2026-10-19T00:00:00+08:00").expiresAt.toISOString(), "2026-10-19T04:00:00.000Z");
  const late = access("OPD_STAFF", "2026-10-19T23:59:59.999+08:00");
  assert.equal(late.clinicDate, "2026-10-19");
  assert.equal(late.expiresAt.toISOString(), "2026-10-19T16:00:00.000Z");
  assert.equal(access("OPD_STAFF", late.expiresAt).clinicDate, "2026-10-20");
  assert.equal(access("OPD_STAFF", "2026-12-31T23:00:00+08:00").expiresAt.toISOString(), "2026-12-31T16:00:00.000Z");
  assert.equal(access("OPD_STAFF", "2028-02-29T23:00:00+08:00").expiresAt.toISOString(), "2028-02-29T16:00:00.000Z");
});

test("access calculation rejects invalid dates and returns independent Date values", () => {
  for (const preparedAt of [undefined, null, "2026-10-19", new Date("invalid"), new Date(8.64e15)]) {
    assert.throws(() => calculateOfflineAccessWindow({ role: "OPD_STAFF", preparedAt }), { statusCode: 400 });
  }
  const preparedAt = new Date("2026-10-19T00:00:00Z");
  const clinicEndsAt = new Date("2026-10-19T09:00:00Z");
  const result = calculateOfflineAccessWindow({ role: "DOCTOR", preparedAt, clinicEndsAt });
  result.preparedAt.setTime(0);
  result.expiresAt.setTime(0);
  assert.equal(preparedAt.toISOString(), "2026-10-19T00:00:00.000Z");
  assert.equal(clinicEndsAt.toISOString(), "2026-10-19T09:00:00.000Z");
});
