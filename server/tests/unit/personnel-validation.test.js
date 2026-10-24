import assert from "node:assert/strict";
import test from "node:test";
import { createManagedUserSchema, assignUserRoleSchema } from "../../src/common/validators/adminSchemas.js";
import { updatePatientProfileSchema } from "../../src/common/validators/patientSchemas.js";

const valid = { role: "DOCTOR", email: "personnel@test.invalid", firstName: "María-José", middleName: "Ma.",
  lastName: "O’Connor", suffix: "III", contactNumber: "09171234567", licenseNumber: "TEST-MD", specialization: "ENT", roomNumber: "OPD-10" };

for (const [label, schema] of [["new personnel", createManagedUserSchema], ["role assignment", assignUserRoleSchema]]) {
  test(`${label} accepts names with accents and punctuation and valid room labels`, () => {
    assert.ok(schema.safeParse(valid).success);
    for (const roomNumber of ["203", "203-A", "Room 203", "", undefined]) {
      assert.ok(schema.safeParse({ ...valid, roomNumber }).success);
    }
  });
  test(`${label} rejects digits and symbols in all name fields`, () => {
    for (const field of ["firstName", "middleName", "lastName", "suffix"]) {
      for (const value of ["Maria2", "Name_", "😀", "..."]) {
        const result = schema.safeParse({ ...valid, [field]: value });
        assert.equal(result.success, false, `${field}: ${value}`);
        assert.ok(result.error.issues.some((issue) => issue.path[0] === field));
      }
    }
  });
  test(`${label} requires exactly 11 contact digits`, () => {
    for (const contactNumber of ["0917123456", "091712345678", "+639171234567", "0917 1234567", "0917abc4567"]) {
      assert.equal(schema.safeParse({ ...valid, contactNumber }).success, false, contactNumber);
    }
    assert.equal(schema.parse({ ...valid, contactNumber: " 09171234567 " }).contactNumber, "09171234567");
  });
  test(`${label} rejects malformed or overlong room labels`, () => {
    for (const roomNumber of ["Room", "-203", "203!", "203/4", "OPD--10", "1".repeat(51)]) {
      assert.equal(schema.safeParse({ ...valid, roomNumber }).success, false, roomNumber);
    }
  });
}

test("optional personnel details stay optional during role assignment", () => {
  assert.ok(assignUserRoleSchema.safeParse({ role: "DOCTOR", specialization: "ENT" }).success);
  assert.ok(createManagedUserSchema.safeParse({ ...valid, middleName: "", suffix: "" }).success);
  for (const field of ["firstName", "lastName", "contactNumber"]) {
    assert.equal(createManagedUserSchema.safeParse({ ...valid, [field]: "" }).success, false);
  }
});

test("patient suffix validation preserves the database's 20-character limit", () => {
  const schema = updatePatientProfileSchema.shape.suffix;
  for (const suffix of [undefined, "", "Jr.", "III", "A".repeat(20)]) {
    assert.ok(schema.safeParse(suffix).success);
  }
  for (const suffix of ["A".repeat(21), "Jr2"]) {
    assert.equal(schema.safeParse(suffix).success, false);
  }
});
