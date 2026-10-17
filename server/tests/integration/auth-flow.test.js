import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { prisma } from "../../src/config/prisma.js";
import {
  enforcePersonnelMfa,
  enforceRoleReverification,
  enforceStrictReverification,
  getRoleReverificationPreset,
  requireReverification,
} from "../../src/middleware/auth.js";
import {
  getRoleMfaState,
  hasVerifiedSecondFactor,
  requiresPersonnelMfa,
} from "../../src/security/mfaPolicy.js";
import { patientRouter } from "../../src/routes/patientRoutes.js";
import { staffRouter } from "../../src/routes/staffRoutes.js";
import {
  login,
  signUpPatient,
  syncClerkUser,
} from "../../src/services/authService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const password = "RoleTest123!";
const passwordHash = await hash(password, 4);
const testDomain = "eopd-role-test.local";

const roleCases = [
  {
    role: "DOCTOR",
    email: `doctor@${testDomain}`,
    redirectPath: "/doctor/dashboard",
    profile: {
      doctor: {
        create: {
          firstName: "Test",
          lastName: "Doctor",
          contactNumber: "09170000001",
          licenseNumber: "ROLE-TEST-MD",
          specialization: "General Medicine",
        },
      },
    },
  },
  {
    role: "OPD_STAFF",
    email: `staff@${testDomain}`,
    redirectPath: "/staff/dashboard",
    profile: {
      opdStaff: {
        create: {
          employeeNumber: "ROLE-TEST-STAFF",
          firstName: "Test",
          lastName: "Staff",
          contactNumber: "09170000002",
          position: "OPD Staff",
        },
      },
    },
  },
  {
    role: "ADMIN",
    email: `admin@${testDomain}`,
    redirectPath: "/admin/dashboard",
    profile: {
      administrator: {
        create: {
          employeeNumber: "ROLE-TEST-ADMIN",
          firstName: "Test",
          lastName: "Administrator",
          contactNumber: "09170000003",
        },
      },
    },
  },
];

try {
  await ensureSystemRoles();

  const existingPatientSignup = await signUpPatient({
    firstName: "Existing",
    lastName: "Patient",
    contactNumber: "09170000005",
    addressLine: "Test Address",
    dateOfBirth: new Date("1990-01-01"),
    isExistingHospitalPatient: true,
    lastHospitalVisitDate: new Date("2025-01-15"),
    previousHospitalDoctor: "Dr. Maria Santos",
    email: `existing-patient@${testDomain}`,
    password,
    termsAccepted: true,
  });

  const existingPatientProfile = await prisma.patient.findUniqueOrThrow({
    where: { userId: existingPatientSignup.user.id },
  });

  assert.equal(existingPatientProfile.isExistingHospitalPatient, true);
  assert.equal(
    existingPatientProfile.lastHospitalVisitDate.toISOString().slice(0, 10),
    "2025-01-15",
  );
  assert.equal(
    existingPatientProfile.previousHospitalDoctor,
    "Dr. Maria Santos",
  );

  await assert.rejects(
    signUpPatient({
      firstName: "Duplicate",
      lastName: "Patient",
      contactNumber: "09170000006",
      addressLine: "Test Address",
      dateOfBirth: new Date("1991-01-01"),
      email: `existing-patient@${testDomain}`,
      password,
      termsAccepted: true,
    }),
    /This email already has an account\. Please sign in instead\./,
  );

  await assert.rejects(
    syncClerkUser(
      {
        id: "role-test-existing-patient-google-signup",
        primaryEmailAddress: {
          emailAddress: `existing-patient@${testDomain}`,
          verification: { status: "verified" },
        },
        emailAddresses: [],
      },
      { mode: "sign-up" },
    ),
    /This email already has an account\. Please sign in instead\./,
  );

  for (const roleCase of roleCases) {
    const role = await prisma.role.findUniqueOrThrow({
      where: { code: roleCase.role },
    });

    await prisma.user.create({
      data: {
        email: roleCase.email,
        passwordHash,
        roleId: role.id,
        termsAcceptedAt: new Date(),
        termsVersion: "1.0",
        ...roleCase.profile,
      },
    });

    const result = await login({
      email: roleCase.email,
      password,
    });

    assert.equal(result.user.role, roleCase.role);
    assert.equal(result.redirectPath, roleCase.redirectPath);
  }

  const googleAdminResult = await syncClerkUser({
    id: "role-test-google-admin",
    primaryEmailAddress: {
      emailAddress: `admin@${testDomain}`,
      verification: { status: "verified" },
    },
    emailAddresses: [],
  });

  assert.equal(googleAdminResult.user.role, "ADMIN");
  assert.equal(googleAdminResult.createdDuringSync, false);
  assert.equal(googleAdminResult.redirectPath, "/admin/dashboard");
  assert.equal(googleAdminResult.createdDuringSync, false);

  const retryDoctorEmail = `doctor@${testDomain}`;
  const originalDoctor = await prisma.user.findUniqueOrThrow({
    where: { email: retryDoctorEmail },
  });
  const legacyExpiry = new Date(Date.now() + 60 * 60 * 1000);
  await Promise.all([
    prisma.passwordResetToken.create({
      data: {
        userId: originalDoctor.id,
        tokenHash: "role-test-doctor-reset-token",
        expiresAt: legacyExpiry,
      },
    }),
    prisma.userSession.create({
      data: {
        userId: originalDoctor.id,
        refreshTokenHash: "role-test-doctor-refresh-token",
        expiresAt: legacyExpiry,
      },
    }),
  ]);
  const retryDoctorClerkUser = {
    id: "role-test-retry-doctor",
    primaryEmailAddress: {
      emailAddress: retryDoctorEmail,
      verification: { status: "verified" },
    },
    emailAddresses: [],
  };
  let interruptedBeforeTransaction = false;
  await assert.rejects(
    syncClerkUser(retryDoctorClerkUser, {
      mode: "sign-in",
      onStage(stage) {
        if (stage === "account-transaction") {
          interruptedBeforeTransaction = true;
          throw new Error("Injected local sign-in failure");
        }
      },
    }),
    /Injected local sign-in failure/,
  );
  assert.equal(interruptedBeforeTransaction, true);
  assert.equal(
    await prisma.user.count({ where: { email: retryDoctorEmail } }),
    1,
  );
  assert.equal(
    await prisma.passwordResetToken.count({ where: { userId: originalDoctor.id } }),
    1,
  );
  assert.equal(
    await prisma.userSession.count({ where: { userId: originalDoctor.id } }),
    1,
  );

  const retriedDoctor = await syncClerkUser(retryDoctorClerkUser, {
    mode: "sign-in",
  });
  assert.equal(retriedDoctor.user.id, originalDoctor.id);
  assert.equal(retriedDoctor.user.role, "DOCTOR");
  assert.equal(
    await prisma.user.count({ where: { email: retryDoctorEmail } }),
    1,
  );
  assert.equal(
    await prisma.passwordResetToken.count({ where: { userId: originalDoctor.id } }),
    0,
  );
  assert.equal(
    await prisma.userSession.count({ where: { userId: originalDoctor.id } }),
    0,
  );
  assert.equal(
    (await prisma.user.findUniqueOrThrow({ where: { id: originalDoctor.id } }))
      .passwordHash,
    null,
  );

  const linkedDoctorBeforeFailedBatch = await prisma.user.findUniqueOrThrow({
    where: { id: originalDoctor.id },
  });
  await Promise.all([
    prisma.passwordResetToken.create({
      data: {
        userId: originalDoctor.id,
        tokenHash: "role-test-doctor-reset-rollback",
        expiresAt: legacyExpiry,
      },
    }),
    prisma.userSession.create({
      data: {
        userId: originalDoctor.id,
        refreshTokenHash: "role-test-doctor-refresh-rollback",
        expiresAt: legacyExpiry,
      },
    }),
  ]);
  const oversizedEmail = `${"x".repeat(260)}@${testDomain}`;
  let batchFailure;
  try {
    await syncClerkUser(
      {
        ...retryDoctorClerkUser,
        primaryEmailAddress: {
          emailAddress: oversizedEmail,
          verification: { status: "verified" },
        },
      },
      { mode: "sign-in" },
    );
  } catch (error) {
    batchFailure = error;
  }
  assert.ok(batchFailure, "The oversized email must fail during the batch update.");
  assert.ok(
    batchFailure.code === "P2000" ||
      (batchFailure.code === "P2010" &&
        batchFailure.meta?.driverAdapterError?.cause?.originalCode === "22001"),
    `Expected a database length error, received ${batchFailure.code ?? "none"}.`,
  );
  assert.equal(
    await prisma.passwordResetToken.count({ where: { userId: originalDoctor.id } }),
    1,
  );
  assert.equal(
    await prisma.userSession.count({ where: { userId: originalDoctor.id } }),
    1,
  );
  const linkedDoctorAfterFailedBatch = await prisma.user.findUniqueOrThrow({
    where: { id: originalDoctor.id },
  });
  for (const field of [
    "email",
    "firebaseUid",
    "passwordHash",
    "lastLoginAt",
  ]) {
    assert.deepEqual(
      linkedDoctorAfterFailedBatch[field],
      linkedDoctorBeforeFailedBatch[field],
      `${field} changed despite the failed transaction.`,
    );
  }
  await syncClerkUser(retryDoctorClerkUser, { mode: "sign-in" });
  assert.equal(
    await prisma.passwordResetToken.count({ where: { userId: originalDoctor.id } }),
    0,
  );
  assert.equal(
    await prisma.userSession.count({ where: { userId: originalDoctor.id } }),
    0,
  );

  const googlePatientResult = await syncClerkUser(
    {
      id: "role-test-google-patient",
      legalAcceptedAt: Date.now(),
      primaryEmailAddress: {
        emailAddress: `google-patient@${testDomain}`,
        verification: { status: "verified" },
      },
      emailAddresses: [],
    },
    { mode: "sign-up" },
  );

  assert.equal(googlePatientResult.user.role, "PATIENT");
  assert.equal(googlePatientResult.createdDuringSync, true);
  assert.equal(googlePatientResult.user.profileComplete, false);
  assert.equal(googlePatientResult.redirectPath, "/patient/profile");
  assert.equal(googlePatientResult.createdDuringSync, true);

  const returningPatientResult = await syncClerkUser({
    id: "role-test-google-patient",
    primaryEmailAddress: {
      emailAddress: `google-patient@${testDomain}`,
      verification: { status: "verified" },
    },
    emailAddresses: [],
  }, { mode: "sign-in" });
  assert.equal(returningPatientResult.createdDuringSync, false);

  const googlePatientRecord = await prisma.patient.findUnique({
    where: { userId: googlePatientResult.user.id },
  });

  assert.equal(googlePatientRecord, null);

  await assert.rejects(
    syncClerkUser(
      {
        id: "role-test-no-legal-consent",
        primaryEmailAddress: {
          emailAddress: `no-legal-consent@${testDomain}`,
          verification: { status: "verified" },
        },
        emailAddresses: [],
      },
      { mode: "sign-up" },
    ),
    /Accept the e-OPD Terms and Conditions and Privacy Notice/,
  );

  await assert.rejects(
    syncClerkUser(
      {
        id: "role-test-unknown-sign-in",
        primaryEmailAddress: {
          emailAddress: `unknown-sign-in@${testDomain}`,
          verification: { status: "verified" },
        },
        emailAddresses: [],
      },
      { mode: "sign-in" },
    ),
    /No e-OPD account is linked to this sign-in\./,
  );
  assert.equal(
    await prisma.user.findUnique({
      where: { email: `unknown-sign-in@${testDomain}` },
    }),
    null,
  );

  await assert.rejects(
    syncClerkUser(
      {
        id: "role-test-unverified-sign-up",
        primaryEmailAddress: {
          emailAddress: `unverified-sign-up@${testDomain}`,
          verification: { status: "unverified" },
        },
        emailAddresses: [],
      },
      { mode: "sign-up" },
    ),
    /Verify your primary email address before accessing e-OPD\./,
  );

  let responseStatus = null;
  let responseBody = null;
  let nextCalled = false;
  const response = {
    status(code) {
      responseStatus = code;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };
  enforceStrictReverification(
    {
      has(input) {
        assert.deepEqual(input, { reverification: "strict_mfa" });
        return false;
      },
    },
    response,
    () => {
      nextCalled = true;
    },
  );
  assert.equal(responseStatus, 403);
  assert.equal(nextCalled, false);
  assert.equal(responseBody.clerk_error.reason, "reverification-error");

  enforceStrictReverification(
    { has: () => true },
    response,
    () => {
      nextCalled = true;
    },
  );
  assert.equal(nextCalled, true);

  assert.equal(requiresPersonnelMfa("PATIENT"), false);
  assert.equal(getRoleReverificationPreset("PATIENT"), "strict");
  assert.equal(
    hasVerifiedSecondFactor({ factorVerificationAge: [0, -1] }),
    false,
  );
  assert.equal(
    hasVerifiedSecondFactor({ factorVerificationAge: [0, 0] }),
    true,
  );
  assert.equal(hasVerifiedSecondFactor({ factorVerificationAge: null }), false);

  const patientMfaState = getRoleMfaState({
    auth: { factorVerificationAge: [0, -1] },
    role: "PATIENT",
    totpEnabled: false,
  });
  assert.deepEqual(patientMfaState, {
    required: false,
    enrolled: false,
    sessionVerified: false,
    accessBlocked: false,
  });
  assert.doesNotThrow(() =>
    enforcePersonnelMfa(
      { factorVerificationAge: [0, -1] },
      "PATIENT",
    ),
  );

  for (const personnelRole of [
    "DOCTOR",
    "DOCTOR_SECRETARY",
    "OPD_STAFF",
    "ADMIN",
  ]) {
    assert.equal(requiresPersonnelMfa(personnelRole), true);
    assert.equal(getRoleReverificationPreset(personnelRole), "strict_mfa");

    assert.throws(
      () =>
        enforcePersonnelMfa(
          { factorVerificationAge: [0, -1] },
          personnelRole,
        ),
      (error) =>
        error.statusCode === 403 &&
        error.details?.code === "PERSONNEL_MFA_REQUIRED",
    );
    assert.doesNotThrow(() =>
      enforcePersonnelMfa(
        { factorVerificationAge: [0, 0] },
        personnelRole,
      ),
    );

    assert.equal(
      getRoleMfaState({
        auth: { factorVerificationAge: [0, -1] },
        role: personnelRole,
        totpEnabled: false,
      }).accessBlocked,
      true,
    );
    assert.equal(
      getRoleMfaState({
        auth: { factorVerificationAge: [0, -1] },
        role: personnelRole,
        totpEnabled: true,
      }).accessBlocked,
      true,
    );
    assert.equal(
      getRoleMfaState({
        auth: { factorVerificationAge: [0, 0] },
        role: personnelRole,
        totpEnabled: true,
      }).accessBlocked,
      false,
    );
  }

  assert.equal(requiresPersonnelMfa("FUTURE_PERSONNEL_ROLE"), true);

  for (const { role, expectedPreset } of [
    { role: "PATIENT", expectedPreset: "strict" },
    { role: "DOCTOR", expectedPreset: "strict_mfa" },
  ]) {
    responseStatus = null;
    responseBody = null;
    nextCalled = false;

    enforceRoleReverification(
      {
        has(input) {
          assert.deepEqual(input, { reverification: expectedPreset });
          return false;
        },
      },
      role,
      response,
      () => {
        nextCalled = true;
      },
    );

    assert.equal(responseStatus, 403);
    assert.equal(nextCalled, false);
    assert.equal(responseBody.clerk_error.reason, "reverification-error");
    assert.equal(responseBody.clerk_error.metadata.reverification, expectedPreset);
  }

  function routeUsesReverification(router, path) {
    const route = router.stack.find(
      (layer) => layer.route?.path === path && layer.route.methods.post,
    )?.route;
    assert.ok(route, `Missing POST ${path}`);
    return route.stack.some((layer) => layer.handle === requireReverification);
  }

  for (const path of [
    "/patients/:id/account-pairings",
    "/account-pairings/:id/complete",
    "/patients/:id/pending-record-claims/:claimId/refuse",
    "/record-claims/:id/approve",
    "/record-claims/:id/reject",
  ]) {
    assert.equal(routeUsesReverification(staffRouter, path), false, path);
  }
  assert.equal(
    routeUsesReverification(patientRouter, "/account-pairings/bind"),
    false,
  );
  for (const path of ["/patients/:id/archive", "/patients/:id/restore"]) {
    assert.equal(routeUsesReverification(staffRouter, path), true, path);
  }
  assert.equal(
    routeUsesReverification(patientRouter, "/record-claims"),
    false,
  );

  await prisma.role.update({
    where: { code: "OPD_STAFF" },
    data: { isActive: false },
  });

  await assert.rejects(
    login({
      email: `staff@${testDomain}`,
      password,
    }),
    /This account role is not active\./,
  );

  await prisma.role.update({
    where: { code: "PATIENT" },
    data: { isActive: false },
  });

  await assert.rejects(
    signUpPatient({
      firstName: "Inactive",
      lastName: "Patient",
      contactNumber: "09170000004",
      addressLine: "Test Address",
      dateOfBirth: new Date("1990-01-01"),
      email: `inactive-patient@${testDomain}`,
      password,
      termsAccepted: true,
    }),
    /Patient registration is currently unavailable\./,
  );

  console.log("Doctor, OPD staff, and admin redirects are correct.");
} finally {
  await prisma.role
    .update({
      where: { code: "PATIENT" },
      data: { isActive: true },
    })
    .catch(() => {});
  await prisma.role
    .update({
      where: { code: "OPD_STAFF" },
      data: { isActive: true },
    })
    .catch(() => {});
  await prisma.user.deleteMany({
    where: {
      email: { endsWith: `@${testDomain}` },
    },
  });
  await prisma.$disconnect();
}
