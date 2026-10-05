import assert from "node:assert/strict";
import {
  normalizeContactNumber,
  patientContactFields,
} from "../../src/common/utils/phone.js";

/* The whole point of the normalized column is that the same phone written four
   different ways at four different counters compares equal. */
const sameNumber = [
  "09171234567",
  "+639171234567",
  "639171234567",
  "0917-123-4567",
  "(0917) 123 4567",
  "0917 123 4567",
];

for (const value of sameNumber) {
  assert.equal(
    normalizeContactNumber(value),
    "9171234567",
    `${value} should normalize to 9171234567`,
  );
}

assert.equal(normalizeContactNumber("123456789"), null, "9 digits is too short");
assert.equal(normalizeContactNumber(""), null, "empty is null");
assert.equal(normalizeContactNumber(null), null, "null is null");
assert.equal(normalizeContactNumber(undefined), null, "undefined is null");
assert.equal(normalizeContactNumber("not a phone"), null, "letters are null");

assert.notEqual(
  normalizeContactNumber("09171234567"),
  normalizeContactNumber("09171234568"),
  "different numbers stay different",
);

// The raw value is stored as entered; staff read it back to the patient.
assert.deepEqual(patientContactFields("+63 917 123 4567"), {
  contactNumber: "+63 917 123 4567",
  contactNumberNormalized: "9171234567",
});

assert.deepEqual(patientContactFields("bad"), {
  contactNumber: "bad",
  contactNumberNormalized: null,
});

console.log("phone util tests passed");
