import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import {
  clearPatientSignupDraft, getPatientSignupDraft, patientSignupDraftLifetimeMs, savePatientSignupDraft,
} from "../../client/src/utils/patientSignupDraft.js";
import {
  clearPatientSignupVerification, getPatientSignupVerification, savePatientSignupVerification,
} from "../../client/src/utils/patientSignupVerification.js";

const realNow = Date.now;
const originalWindow = globalThis.window;
const originalStorage = globalThis.sessionStorage;
const values = new Map();
let currentTime;
globalThis.window = {setTimeout: () => 1, clearTimeout: () => {}};
globalThis.sessionStorage = {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: (key) => values.delete(key),
};
Date.now = () => currentTime;

beforeEach(() => {
  clearPatientSignupDraft();
  values.clear();
  currentTime = 1_800_000_000_000;
});
after(() => {
  Date.now = realNow;
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
  if (originalStorage === undefined) delete globalThis.sessionStorage;
  else globalThis.sessionStorage = originalStorage;
});

test("pending verification stores only the normalized email and draft-bound timestamps", () => {
  savePatientSignupDraft("new", {firstName: "Fixture"});
  const draftCreatedAt = currentTime;
  currentTime += 500;
  assert.deepEqual(savePatientSignupVerification(" Patient@Example.test "), {
    email: "patient@example.test", requestedAt: currentTime, draftCreatedAt,
  });
  assert.deepEqual(getPatientSignupVerification(), {
    email: "patient@example.test", requestedAt: currentTime, draftCreatedAt,
  });
  assert.deepEqual(Object.keys(JSON.parse(values.get("eopd_patient_signup_verification"))).sort(), [
    "draftCreatedAt", "email", "requestedAt",
  ]);
  clearPatientSignupVerification();
  assert.equal(getPatientSignupVerification(), null);
  assert.ok(getPatientSignupDraft(), "Changing email must preserve the patient information draft.");
});

test("a missing or expired patient draft cannot restore pending verification", () => {
  assert.equal(savePatientSignupVerification("patient@example.test"), null);
  savePatientSignupDraft("new", {firstName: "Fixture"});
  savePatientSignupVerification("patient@example.test");
  currentTime += patientSignupDraftLifetimeMs;
  assert.equal(getPatientSignupVerification(), null);
  assert.equal(values.has("eopd_patient_signup_verification"), false);
  assert.equal(getPatientSignupDraft(), null);
});

test("pending verification is invalidated when another patient draft replaces its draft", () => {
  savePatientSignupDraft("new", {firstName: "First"});
  savePatientSignupVerification("patient@example.test");
  currentTime += 1_000;
  savePatientSignupDraft("old", {firstName: "Second"});
  assert.equal(getPatientSignupVerification(), null);
  assert.equal(getPatientSignupDraft().details.firstName, "Second");
});

test("malformed, mismatched, and future pending records are discarded", () => {
  savePatientSignupDraft("new", {firstName: "Fixture"});
  const valid = savePatientSignupVerification("patient@example.test");
  const invalidRecords = [
    "{broken", JSON.stringify(null),
    JSON.stringify({...valid, email: "Patient@Example.test"}),
    JSON.stringify({...valid, email: "invalid-address"}),
    JSON.stringify({...valid, email: `${"a".repeat(250)}@example.test`}),
    JSON.stringify({...valid, requestedAt: currentTime + 1}),
    JSON.stringify({...valid, requestedAt: currentTime - 1}),
    JSON.stringify({...valid, draftCreatedAt: currentTime - 1}),
  ];
  for (const raw of invalidRecords) {
    values.set("eopd_patient_signup_verification", raw);
    assert.equal(getPatientSignupVerification(), null);
    assert.equal(values.has("eopd_patient_signup_verification"), false);
  }
  for (const email of [null, "", "invalid-address", `${"a".repeat(250)}@example.test`]) {
    assert.equal(savePatientSignupVerification(email), null);
  }
});

test("resending updates the cooldown timestamp without extending the patient draft lifetime", () => {
  savePatientSignupDraft("new", {firstName: "Fixture"});
  const first = savePatientSignupVerification("patient@example.test");
  currentTime += 60_000;
  const resent = savePatientSignupVerification("patient@example.test");
  assert.equal(resent.requestedAt, first.requestedAt + 60_000);
  assert.equal(resent.draftCreatedAt, first.draftCreatedAt);
  currentTime = first.draftCreatedAt + patientSignupDraftLifetimeMs;
  assert.equal(getPatientSignupVerification(), null);
});
