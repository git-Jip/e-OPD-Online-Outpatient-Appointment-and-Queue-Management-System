import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { prisma } from "../../src/config/prisma.js";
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
    hospitalPatientNumber: "BBH-000123",
    lastHospitalVisitDate: new Date("2025-01-15"),
    previousHospitalContactNumber: "09179990000",
    email: `existing-patient@${testDomain}`,
    password,
    termsAccepted: true,
  });

  const existingPatientProfile = await prisma.patient.findUniqueOrThrow({
    where: { userId: existingPatientSignup.user.id },
  });

  assert.equal(existingPatientProfile.isExistingHospitalPatient, true);
  assert.equal(existingPatientProfile.hospitalPatientNumber, "BBH-000123");
  assert.equal(
    existingPatientProfile.lastHospitalVisitDate.toISOString().slice(0, 10),
    "2025-01-15",
  );
  assert.equal(
    existingPatientProfile.previousHospitalContactNumber,
    "09179990000",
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
    },
    emailAddresses: [],
  });

  assert.equal(googleAdminResult.user.role, "ADMIN");
  assert.equal(googleAdminResult.redirectPath, "/admin/dashboard");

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
