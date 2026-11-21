import assert from "node:assert/strict";
import test from "node:test";
import { getPasswordValidationError, passwordRules } from "../../shared/passwordPolicy.js";
import { passwordSchema } from "../../server/src/common/validators/passwordSchema.js";
import {
  passwordLoginSchema, personnelInvitationPasswordSchema, resetPasswordSchema, signUpSchema,
} from "../../server/src/common/validators/authSchemas.js";
import { createManagedUserSchema } from "../../server/src/common/validators/adminSchemas.js";

test("new passwords require eight characters and every character category", () => {
  const cases = [
    ["Abcde1!", "at least 8 characters"],
    ["ABCDEF1!", "lowercase letter"],
    ["abcdef1!", "uppercase letter"],
    ["Abcdefg!", "number"],
    ["Abcdef12", "special character"],
    ["Abcdef1 ", "special character"],
    ["Abcdef1é", "special character"],
    ["", "at least 8 characters"],
  ];
  for (const [password, expected] of cases) {
    assert.ok(getPasswordValidationError(password).includes(expected), expected);
    assert.equal(passwordSchema.safeParse(password).success, false);
    assert.equal(personnelInvitationPasswordSchema.safeParse({ password }).success, false);
  }
  assert.equal(getPasswordValidationError("Abcdef1!"), "");
  assert.equal(passwordSchema.safeParse("Abcdef1!").success, true);
});

test("every supported punctuation character qualifies, while spaces are preserved", () => {
  for (let code = 33; code <= 126; code += 1) {
    const character = String.fromCharCode(code);
    if (/[A-Za-z0-9]/.test(character)) continue;
    assert.equal(getPasswordValidationError("Abcdef1" + character), "", "Symbol code " + code);
  }
  assert.equal(passwordSchema.parse(" Abcdef1! "), " Abcdef1! ");
  assert.equal(getPasswordValidationError("Ab1!😀😀"), passwordRules[0].message);
  assert.equal(getPasswordValidationError("Ab1!😀😀😀😀"), "");
});

test("signup, reset, and managed-user schemas all use the same password rules", () => {
  const schemas = [signUpSchema.shape.password, resetPasswordSchema.shape.password,
    createManagedUserSchema.shape.password, personnelInvitationPasswordSchema.shape.password];
  for (const schema of schemas) {
    assert.equal(schema.safeParse("Abcdef12").success, false);
    assert.equal(schema.safeParse("Abcdef1!").success, true);
  }
});

test("invitation password length limits remain enforced", () => {
  assert.equal(personnelInvitationPasswordSchema.safeParse({ password: "Ab1!" + "x".repeat(1020) }).success, true);
  assert.equal(personnelInvitationPasswordSchema.safeParse({ password: "Ab1!" + "x".repeat(1021) }).success, false);
});

test("existing passwords remain valid sign-in inputs without the new composition rules", () => {
  assert.equal(passwordLoginSchema.safeParse({ email: "patient@example.test", password: "old-password" }).success, true);
  assert.equal(passwordLoginSchema.safeParse({ email: "patient@example.test", password: "" }).success, false);
});
