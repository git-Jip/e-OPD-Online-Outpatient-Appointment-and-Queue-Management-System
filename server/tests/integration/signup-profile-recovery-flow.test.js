import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { syncSupabaseUser } from "../../src/services/authService.js";
import { supabaseSyncSchema } from "../../src/common/validators/authSchemas.js";

// Run only through run-disposable-integration-test.js.
const tag = randomUUID();
function identity(label) {
  return { user: { id: randomUUID(), email: `${label}.${tag}@example.invalid`, email_confirmed_at: new Date().toISOString() } };
}
const details = {
  firstName: "Signup", middleName: "Patient", lastName: "Fixture",
  contactNumber: "09171234567", dateOfBirth: "1990-01-01", addressLine: "Fictional signup address",
  isExistingHospitalPatient: true,
};
function input(auth, profile = details) {
  return supabaseSyncSchema.parse({ mode: "sign-up", termsAccepted: true, signupEmail: auth.user.email, signupProfile: profile });
}
async function incomplete(auth, extra = {}) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } });
  return prisma.user.create({ data: {
    email: auth.user.email, firebaseUid: `supabase:${auth.user.id}`, roleId: role.id,
    emailVerifiedAt: new Date(), termsAcceptedAt: new Date(), termsVersion: "1.0", ...extra,
  } });
}

try {
  await ensureSystemRoles();
  assert.equal(supabaseSyncSchema.safeParse({ mode: "sign-in", signupEmail: "person@example.invalid", signupProfile: details }).success, false);
  assert.equal(supabaseSyncSchema.safeParse({ mode: "sign-up", signupProfile: details }).success, false);
  assert.equal(supabaseSyncSchema.safeParse({ mode: "sign-up", signupEmail: "person@example.invalid", signupProfile: { ...details, contactNumber: "bad" } }).success, false);

  const old = identity("old"), retry = identity("retry"), mismatch = identity("mismatch"), fresh = identity("fresh");
  const oldUser = await incomplete(old);
  const oldPatient = await prisma.patient.create({ data: {
    ...details, dateOfBirth: new Date(details.dateOfBirth), userId: oldUser.id,
  } });
  const retryUser = await incomplete(retry);
  await prisma.patientRecordClaim.create({ data: { claimantUserId: retryUser.id, targetPatientId: oldPatient.id } });
  const oldBefore = await prisma.patient.findUniqueOrThrow({ where: { id: oldPatient.id } });
  const restored = await syncSupabaseUser(retry, input(retry, { ...details, userId: oldUser.id, password: "must-not-persist" }));
  assert.equal(restored.createdDuringSync, false);
  assert.equal(restored.user.id, retryUser.id);
  assert.equal(restored.user.profileComplete, true);
  assert.equal(restored.user.pendingRecordClaim, true);
  assert.equal(restored.redirectPath, "/patient/dashboard");
  const current = await prisma.patient.findUniqueOrThrow({ where: { userId: retryUser.id } });
  assert.notEqual(current.id, oldPatient.id);
  assert.equal(current.firstName, details.firstName);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: retryUser.id } })).pendingPatientProfile, null);
  assert.deepEqual(await prisma.patient.findUniqueOrThrow({ where: { id: oldPatient.id } }), oldBefore);
  assert.equal(await prisma.patientRecordAccess.count(), 0, "signup recovery cannot verify an old record");
  await syncSupabaseUser(retry, input(retry, { ...details, firstName: "Overwrite" }));
  assert.deepEqual(await prisma.patient.findUniqueOrThrow({ where: { userId: retryUser.id } }), current);

  const mismatchUser = await incomplete(mismatch);
  await assert.rejects(syncSupabaseUser(mismatch, { ...input(mismatch), signupEmail: retry.user.email }), error => error.statusCode === 400);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: mismatchUser.id } })).pendingPatientProfile, null);
  assert.equal(await prisma.patient.count({ where: { userId: mismatchUser.id } }), 0);

  // The User write commits the validated snapshot before materialization. A
  // failed profile transaction must therefore survive a later sign-in retry.
  const originalTransaction = prisma.$transaction;
  try {
    prisma.$transaction = async () => { throw new Error("Injected profile transaction failure"); };
    await assert.rejects(syncSupabaseUser(fresh, input(fresh, { ...details, email: "forged@example.invalid", password: "never-store", id: oldPatient.id })), /Injected profile transaction failure/);
  } finally {
    prisma.$transaction = originalTransaction;
  }
  const retained = await prisma.user.findUniqueOrThrow({ where: { firebaseUid: `supabase:${fresh.user.id}` } });
  assert.equal(retained.pendingPatientProfile.firstName, details.firstName);
  for (const key of ["email", "password", "id", "userId"]) assert.equal(Object.hasOwn(retained.pendingPatientProfile, key), false);
  assert.equal(await prisma.patient.count({ where: { userId: retained.id } }), 0);
  const recovered = await syncSupabaseUser(fresh, { mode: "sign-in" });
  assert.equal(recovered.user.profileComplete, true);
  assert.equal(recovered.redirectPath, "/patient/dashboard");
  assert.equal(await prisma.patient.count({ where: { userId: retained.id } }), 1);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: retained.id } })).pendingPatientProfile, null);

  const staffRole = await prisma.role.findUniqueOrThrow({ where: { code: "OPD_STAFF" } });
  const staff = identity("staff");
  const staffUser = await incomplete(staff, { roleId: staffRole.id });
  await syncSupabaseUser(staff, input(staff));
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: staffUser.id } })).pendingPatientProfile, null);
  assert.equal(await prisma.patient.count({ where: { userId: staffUser.id } }), 0);
  console.log("Signup recovery passed: durable details, pending full access, account binding, retry recovery and no old-record access.");
} finally {
  await prisma.$disconnect();
}
