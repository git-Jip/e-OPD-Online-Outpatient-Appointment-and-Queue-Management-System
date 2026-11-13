import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDoctorName } from "../../shared/doctorName.js";

test("doctor display names include the complete name and preserve personal suffixes", () => {
  const profile = { firstName: "  Jose ", middleName: "De  Leon", lastName: "Reyes", suffix: "Jr." };
  const original = structuredClone(profile);
  assert.equal(formatDoctorName(profile), "Jose De Leon Reyes Jr., MD");
  assert.deepEqual(profile, original, "Formatting must not change stored name fields");
  assert.equal(formatDoctorName({ firstName: "Ana", lastName: "Cruz", suffix: "III" }), "Ana Cruz III, MD");
});

test("existing prefixes and repeated credentials normalize to exactly one MD", () => {
  for (const value of ["Ana Cruz", "Dr. Ana Cruz", "dr Ana Cruz, m.d.", "Dr. Dr. Ana Cruz, MD, M.D.", "Ana Cruz MD MD", "Ana Cruz, MD,"]) {
    assert.equal(formatDoctorName(value), "Ana Cruz, MD", value);
    assert.equal(formatDoctorName(formatDoctorName(value)), "Ana Cruz, MD");
  }
  assert.equal(formatDoctorName("Dr. Jose Reyes Jr., M.D."), "Jose Reyes Jr., MD");
  assert.equal(formatDoctorName("Drew Madrid"), "Drew Madrid, MD");
});

test("doctor summaries and empty values work without inventing a name", () => {
  assert.equal(formatDoctorName({ name: "Dr. Ana Cruz" }), "Ana Cruz, MD");
  assert.equal(formatDoctorName({ displayName: "Ana Cruz, MD" }), "Ana Cruz, MD");
  for (const value of [undefined, null, {}, "", "   ", "Dr.", "MD", "Dr. MD"]) {
    assert.equal(formatDoctorName(value), "");
  }
});
