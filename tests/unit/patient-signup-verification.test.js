import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import {
  bindPatientSignupOAuth, clearPatientSignupDraft, getPatientSignupDraft, getPatientSignupDraftForUser,
  patientSignupDraftLifetimeMs, reconcilePatientSignupDraft, savePatientSignupDraft, setPatientSignupDraftEmail,
  startPatientSignupOAuth,
} from "../../client/src/utils/patientSignupDraft.js";
import {
  clearPatientSignupVerification, getPatientSignupVerification, isExistingSignupAccount, savePatientSignupVerification,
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

test("signup recognizes explicit provider duplicate errors and masked duplicate responses", () => {
  for (const error of [
    {code: "user_already_exists"}, {code: "email_exists"},
    {message: "User already registered"},
    {message: "A user with this email address has already been registered."},
    {message: "Email address is already in use."},
  ]) assert.equal(isExistingSignupAccount(null, error), true);
  assert.equal(isExistingSignupAccount({user: {identities: []}, session: null}, null), true);
  assert.equal(isExistingSignupAccount({user: {
    identities: [], role: "", invited_at: "2026-11-01T00:00:00Z",
  }, session: null}, null), true, "A masked confirmed invitation is still an existing account.");
});

test("signup does not mistake new users, unconfirmed invitations or unrelated errors for duplicate accounts", () => {
  for (const data of [
    null, {}, {user: null}, {user: {id: "fixture"}},
    {user: {identities: [{provider: "email"}]}},
    {user: {identities: [], role: "authenticated", invited_at: "2026-11-01T00:00:00Z"}},
    {user: {identities: []}, session: {access_token: "fixture"}},
  ]) assert.equal(isExistingSignupAccount(data, null), false);
  for (const error of [
    {code: "over_email_send_rate_limit", message: "Too many requests."},
    {code: "weak_password", message: "Password is too short."},
    {message: "Email address is invalid."}, {},
  ]) assert.equal(isExistingSignupAccount(null, error), false);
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

test("same-email signup can recover an already-created incomplete patient, including a pending link", () => {
  savePatientSignupDraft("old", {firstName: "Fixture"});
  const createdAt = getPatientSignupDraft().createdAt;
  assert.equal(setPatientSignupDraftEmail(" Patient@Example.test "), true);
  assert.equal(reconcilePatientSignupDraft({
    id: "patient-a", email: "patient@example.test", role: "PATIENT",
    profileComplete: false, pendingRecordClaim: true,
  }, false), true);
  assert.equal(getPatientSignupDraftForUser("patient-a").details.firstName, "Fixture");
  assert.equal(getPatientSignupDraft().createdAt, createdAt, "Binding must not extend retention.");
});

test("signup email recovery cannot bind another account, role, or completed profile", () => {
  for (const user of [
    {id: "patient-b", email: "other@example.test", role: "PATIENT", profileComplete: false},
    {id: "staff", email: "patient@example.test", role: "OPD_STAFF", profileComplete: false},
    {id: "patient-a", email: "patient@example.test", role: "PATIENT", profileComplete: true},
  ]) {
    savePatientSignupDraft("new", {firstName: "Fixture"});
    setPatientSignupDraftEmail("patient@example.test");
    assert.equal(reconcilePatientSignupDraft(user, true), false);
    assert.equal(getPatientSignupDraft(), null);
  }
});

test("matching email cannot override a stale draft already bound to another user", () => {
  savePatientSignupDraft("new", {firstName: "Fixture"});
  setPatientSignupDraftEmail("patient@example.test");
  values.set("eopd_patient_signup_draft", JSON.stringify({...getPatientSignupDraft(), boundUserId: "patient-a"}));
  assert.equal(reconcilePatientSignupDraft({
    id: "patient-b", email: "patient@example.test", role: "PATIENT", profileComplete: false,
  }, false), false);
  assert.equal(getPatientSignupDraft(), null);
});

test("email recovery requires an unexpired draft and cannot infer an OAuth account", () => {
  savePatientSignupDraft("new", {firstName: "Fixture"});
  assert.equal(reconcilePatientSignupDraft({id: "patient-a", email: "patient@example.test", role: "PATIENT"}, false), false);
  savePatientSignupDraft("new", {firstName: "Fixture"});
  setPatientSignupDraftEmail("patient@example.test");
  currentTime += patientSignupDraftLifetimeMs;
  assert.equal(reconcilePatientSignupDraft({id: "patient-a", email: "patient@example.test", role: "PATIENT"}, false), false);
});

test("explicit Google signup binds its exact draft once, then survives a lost sync response", () => {
  savePatientSignupDraft("old", {firstName: "Fixture"});
  assert.equal(startPatientSignupOAuth(), true);
  const authUser = {id: "auth-patient", email: "Patient@Example.test"};
  assert.equal(bindPatientSignupOAuth(authUser, true), true);
  assert.equal(bindPatientSignupOAuth(authUser, true), true);
  assert.equal(getPatientSignupDraft().intendedAuthUserId, authUser.id);
  assert.equal(reconcilePatientSignupDraft({
    id: "patient-a", email: "patient@example.test", role: "PATIENT", profileComplete: false,
  }, false), true);
});

test("Google signup intent cannot be inferred on sign-in, reused for another identity, or survive expiry", () => {
  const authUser = {id: "auth-patient", email: "patient@example.test"};
  savePatientSignupDraft("new", {firstName: "Fixture"});
  assert.equal(bindPatientSignupOAuth(authUser, true), false);
  startPatientSignupOAuth();
  assert.equal(bindPatientSignupOAuth(authUser, false), false);
  assert.equal(getPatientSignupDraft().intendedEmail, undefined);
  assert.equal(bindPatientSignupOAuth(authUser, true), true);
  assert.equal(bindPatientSignupOAuth({...authUser, id: "other-auth-user"}, true), false);
  assert.equal(getPatientSignupDraft(), null);
  savePatientSignupDraft("new", {firstName: "Fixture"});
  startPatientSignupOAuth();
  currentTime += patientSignupDraftLifetimeMs;
  assert.equal(bindPatientSignupOAuth(authUser, true), false);
});
