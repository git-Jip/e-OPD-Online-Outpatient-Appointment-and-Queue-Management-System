import assert from "node:assert/strict";
import test from "node:test";
import { getPersonnelFieldError } from "../../../shared/personnelValidation.js";
import { doctorProfileSchema, secretaryProfileSchema } from "../../src/common/validators/doctorModuleSchemas.js";
import { staffProfileSchema } from "../../src/common/validators/staffSchemas.js";

const base = {
  firstName: "María-José", middleName: "Ma.", lastName: "O’Connor", suffix: "III",
  email: "Doctor+clinic@example.test", contactNumber: "09171234567", position: "OPD staff - Counter 2",
  specialization: "INTERNAL MEDICINE", subSpecialization: "NEURO", isAcceptingAppointments: true,
};

function expectFieldError(schema, field, value) {
  const result = schema.safeParse({ ...base, [field]: value });
  assert.equal(result.success, false, `${field}: ${value}`);
  assert.ok(result.error.issues.some((issue) => issue.path[0] === field), `Missing issue for ${field}`);
}

for (const [role, schema] of [["doctor", doctorProfileSchema], ["secretary", secretaryProfileSchema], ["staff", staffProfileSchema]]) {
  test(`${role} profile accepts legitimate Unicode names and normalizes email and outer spaces`, () => {
    const parsed = schema.parse({ ...base, firstName: "  María-José  ", email: " Doctor+clinic@EXAMPLE.test ",
      contactNumber: " 09171234567 " });
    assert.equal(parsed.firstName, "María-José");
    assert.equal(parsed.email, "doctor+clinic@example.test");
    assert.equal(parsed.contactNumber, "09171234567");
    assert.ok(schema.safeParse({ ...base, firstName: "José", lastName: "Saldaña", middleName: "Re\u0301my" }).success);
    assert.ok(schema.safeParse({ ...base, firstName: "李明", lastName: "王明" }).success);
  });

  test(`${role} profile rejects names with digits or invalid symbols in each name field`, () => {
    for (const field of ["firstName", "middleName", "lastName", "suffix"]) {
      for (const value of ["Doctor2", "Name_", "...", "😀"]) expectFieldError(schema, field, value);
    }
    expectFieldError(schema, "firstName", "A");
    expectFieldError(schema, "lastName", "");
    for (const [field, maximum] of [["firstName", 100], ["middleName", 100], ["lastName", 100], ["suffix", 20]]) {
      assert.ok(schema.safeParse({ ...base, [field]: "A".repeat(maximum) }).success);
      expectFieldError(schema, field, "A".repeat(maximum + 1));
    }
    for (const value of [undefined, "", "  "]) {
      assert.ok(schema.safeParse({ ...base, middleName: value, suffix: value }).success);
    }
  });

  test(`${role} profile requires exactly 11 digits and preserves the leading zero`, () => {
    for (const value of ["", "0917123456", "091712345678", "+639171234567", "0917 1234567", "0917abc4567"]) {
      expectFieldError(schema, "contactNumber", value);
    }
    assert.equal(schema.parse(base).contactNumber, "09171234567");
  });

  test(`${role} profile validates email syntax and the 254-character limit`, () => {
    for (const value of ["", "missing-at", "a@", "@example.test", "a b@example.test", "a..b@example.test"]) {
      expectFieldError(schema, "email", value);
    }
    const longEmail = `${"x".repeat(64)}@${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(57)}.com`;
    assert.equal(longEmail.length, 254);
    assert.ok(schema.safeParse({ ...base, email: longEmail }).success);
    expectFieldError(schema, "email", `x${longEmail}`);
  });
}

test("doctor room validation accepts clinic labels and rejects malformed values", () => {
  for (const roomNumber of [undefined, "", "203", "203-A", "Room 203", "OPD-10", "A".repeat(49) + "1"]) {
    assert.ok(doctorProfileSchema.safeParse({ ...base, roomNumber }).success, String(roomNumber));
  }
  for (const roomNumber of ["Room", "-203", "203!", "203/4", "OPD--10", "1".repeat(51)]) {
    expectFieldError(doctorProfileSchema, "roomNumber", roomNumber);
  }
});

test("optional secretary details validate independently and remain optional", () => {
  for (const value of [undefined, "", "  "]) {
    assert.ok(doctorProfileSchema.safeParse({ ...base, secretaryName: value, secretaryContactNumber: value }).success);
  }
  assert.ok(doctorProfileSchema.safeParse({ ...base, secretaryName: "Ma. José O’Connor", secretaryContactNumber: "09171234567" }).success);
  assert.ok(doctorProfileSchema.safeParse({ ...base, secretaryName: "A".repeat(150) }).success);
  for (const value of ["Secretary2", "Name_", "...", "A".repeat(151)]) {
    expectFieldError(doctorProfileSchema, "secretaryName", value);
  }
  for (const value of ["0917123456", "091712345678", "+639171234567", "09abc123456", "0917 1234567"]) {
    expectFieldError(doctorProfileSchema, "secretaryContactNumber", value);
  }
});

test("doctor bio permits prose, punctuation, and line breaks up to 1000 characters", () => {
  for (const bio of [undefined, "", "20 years’ experience. Clinics: Mon-Fri, 8–12.\nAsk about follow-ups & referrals!", "A".repeat(1000)]) {
    assert.ok(doctorProfileSchema.safeParse({ ...base, bio }).success);
  }
  expectFieldError(doctorProfileSchema, "bio", "A".repeat(1001));
});

test("staff and secretary positions require a short label while permitting punctuation and numbers", () => {
  for (const schema of [staffProfileSchema, secretaryProfileSchema]) {
    for (const position of ["OPD staff - Counter 2", "Reception / OPD", "A".repeat(100)]) {
      assert.ok(schema.safeParse({ ...base, position }).success);
    }
    for (const position of [undefined, "", "A", "A".repeat(101)]) expectFieldError(schema, "position", position);
  }
});

test("profile schemas and browser helper return matching field-specific validation messages", () => {
  for (const [field, value, required] of [
    ["firstName", "Name2", true], ["email", "bad-email", true], ["contactNumber", "0917123456", true],
    ["roomNumber", "Room!", false], ["secretaryName", "Name2", false], ["secretaryContactNumber", "0917123456", false],
    ["bio", "x".repeat(1001), false],
  ]) {
    const result = doctorProfileSchema.safeParse({ ...base, [field]: value });
    assert.equal(result.success, false);
    assert.equal(result.error.issues.find((issue) => issue.path[0] === field).message,
      getPersonnelFieldError(field, value, required));
  }
  assert.equal(getPersonnelFieldError("position", "Reception / OPD", true), "");
  assert.equal(getPersonnelFieldError("bio", "Any prose, 123 & punctuation!"), "");
});
