import assert from "node:assert/strict";
import { buildPatientSearchWhere } from "../../src/common/utils/patientSearch.js";

// A blank search must not constrain the query at all -- the directory browses.
assert.deepEqual(buildPatientSearchWhere(""), {});
assert.deepEqual(buildPatientSearchWhere("   "), {});
assert.deepEqual(buildPatientSearchWhere(null), {});
assert.deepEqual(buildPatientSearchWhere(undefined), {});

// The bug this replaces: "juan dela cruz" matched nothing as one `contains`.
const fullName = buildPatientSearchWhere("juan dela cruz");
assert.equal(fullName.AND.length, 3, "one AND clause per token");
for (const clause of fullName.AND) {
  const fields = clause.OR.map((entry) => Object.keys(entry)[0]);
  assert.deepEqual(fields, [
    "firstName",
    "middleName",
    "lastName",
    "contactNumber",
  ]);
}

// Email stays out unless asked for, because the secretary lookup must not leak it.
const withEmail = buildPatientSearchWhere("santos", { includeEmail: true });
assert.ok(
  withEmail.AND[0].OR.some((entry) => entry.user?.email),
  "includeEmail adds the account email clause",
);
assert.ok(
  !buildPatientSearchWhere("santos").AND[0].OR.some((entry) => entry.user),
  "default omits the account email clause",
);

// A number typed with the country code still finds one stored without it.
const phone = buildPatientSearchWhere("+639171234567");
const phoneFields = phone.AND[0].OR.map((entry) => Object.keys(entry)[0]);
assert.ok(
  phoneFields.includes("contactNumberNormalized"),
  "a number-shaped token also matches the normalized column",
);
assert.equal(
  phone.AND[0].OR.find((entry) => entry.contactNumberNormalized)
    .contactNumberNormalized.contains,
  "9171234567",
);

// A short token is not number-shaped, so it must not add the normalized clause.
assert.ok(
  !buildPatientSearchWhere("cruz").AND[0].OR.some(
    (entry) => entry.contactNumberNormalized,
  ),
  "a name token adds no normalized-number clause",
);

console.log("patient search tests passed");
