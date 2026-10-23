import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/config/prisma.js";
import { syncSupabaseUser } from "../../src/services/authService.js";
import { rememberAuthSession } from "../../src/security/supabaseIdentity.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const suffix = randomUUID();
const createdUserIds = [];

function identity(id, email, verified = true) {
  return {
    user: {
      id, email,
      email_confirmed_at: verified ? new Date().toISOString() : null,
    },
  };
}

try {
  await ensureSystemRoles();
  const patientRole = await prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } });
  const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: "ADMIN" } });
  const patientEmail = `patient-${suffix}@eopd-auth-test.local`;
  const patientId = randomUUID();

  await assert.rejects(
    syncSupabaseUser(identity(patientId, patientEmail), { mode: "sign-in" }),
    /Create a patient account first/,
  );
  await assert.rejects(
    syncSupabaseUser(identity(patientId, patientEmail), { mode: "sign-up" }),
    /Accept the Terms and Conditions/,
  );
  await assert.rejects(
    syncSupabaseUser(identity(patientId, patientEmail, false),
      { mode: "sign-up", termsAccepted: true }),
    /Verify your email address/,
  );

  const signedUp = await syncSupabaseUser(identity(patientId, patientEmail),
    { mode: "sign-up", termsAccepted: true });
  createdUserIds.push(signedUp.user.id);
  assert.equal(signedUp.user.role, "PATIENT");
  assert.equal(signedUp.createdDuringSync, true);
  assert.equal(signedUp.user.profileComplete, false);
  const linkedPatient = await prisma.user.findUniqueOrThrow({ where: { id: signedUp.user.id } });
  assert.equal(linkedPatient.firebaseUid, `supabase:${patientId}`);
  assert.ok(linkedPatient.termsAcceptedAt);
  const sessionIdentity = { sessionId: randomUUID(),
    expiresAt: new Date(Date.now() + 3600000) };
  await rememberAuthSession(sessionIdentity, signedUp.user.id);
  await prisma.userAuthSession.update({ where: { id: sessionIdentity.sessionId },
    data: { revokedAt: new Date() } });
  await assert.rejects(rememberAuthSession(sessionIdentity, signedUp.user.id),
    /session is invalid or expired/i);

  const returning = await syncSupabaseUser(identity(patientId, patientEmail), { mode: "sign-in" });
  assert.equal(returning.user.id, signedUp.user.id);
  assert.equal(returning.createdDuringSync, false);

  const counterEmail = `counter-${suffix}@eopd-auth-test.local`;
  const counter = await prisma.user.create({ data: {
    email: counterEmail, roleId: patientRole.id,
    accountOrigin: "STAFF_REGISTERED",
    termsAcceptedAt: new Date(), termsVersion: "1.0",
  } });
  createdUserIds.push(counter.id);
  await assert.rejects(
    syncSupabaseUser(identity(randomUUID(), counterEmail),
      { mode: "sign-up", termsAccepted: true }),
    /administrator or OPD staff account connection/,
  );
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: counter.id } })).firebaseUid, null);

  const staffEmail = `admin-${suffix}@eopd-auth-test.local`;
  const staffId = randomUUID();
  const staff = await prisma.user.create({ data: {
    email: staffEmail, roleId: adminRole.id,
    firebaseUid: `supabase:${staffId}`,
    termsAcceptedAt: new Date(), termsVersion: "1.0",
  } });
  createdUserIds.push(staff.id);
  const staffSignIn = await syncSupabaseUser(identity(staffId, staffEmail), { mode: "sign-in" });
  assert.equal(staffSignIn.user.id, staff.id);
  assert.equal(staffSignIn.user.role, "ADMIN");
  await assert.rejects(
    syncSupabaseUser(identity(randomUUID(), staffEmail), { mode: "sign-in" }),
    /already linked to another account/,
  );

  console.log("Supabase account synchronization checks passed.");
} finally {
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.$disconnect();
}
