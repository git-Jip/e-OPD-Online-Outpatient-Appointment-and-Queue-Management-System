import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import test from "node:test";

const source = new URL(process.env.DATABASE_URL);
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(source.hostname), "Use only a disposable local database");
const fixtureName = `eopd_employee_numbers_${randomBytes(6).toString("hex")}`;
const administrationUrl = new URL(source);
administrationUrl.pathname = "/postgres";
const fixtureUrl = new URL(source);
fixtureUrl.pathname = `/${fixtureName}`;
process.env.DATABASE_URL = fixtureUrl.toString();
process.env.NODE_ENV = "test";

test("employee numbers reject same-role and cross-role duplicates atomically, preserving the draft account", async () => {
  const administrator = new pg.Client({ connectionString: administrationUrl.toString() });
  await administrator.connect();
  let created = false;
  let prisma;
  try {
    await administrator.query(`CREATE DATABASE "${fixtureName}"`);
    created = true;
    const require = createRequire(import.meta.url);
    const migrated = spawnSync(process.execPath, [require.resolve("prisma/build/index.js"), "migrate", "deploy"], {
      cwd: dirname(dirname(dirname(fileURLToPath(import.meta.url)))), env: process.env, encoding: "utf8", timeout: 120_000,
    });
    assert.equal(migrated.status, 0, "Disposable schema migrations must pass");
    ({ prisma } = await import("../../src/config/prisma.js"));
    const { ensureSystemRoles } = await import("../../src/services/roleService.js");
    const { createManagedUser, assignManagedUserRole } = await import("../../src/services/adminService.js");
    const { createManagedUserSchema, assignUserRoleSchema } = await import("../../src/common/validators/adminSchemas.js");
    const { isEmployeeNumberUniqueError } = await import("../../src/services/employeeNumberService.js");
    await ensureSystemRoles();
    const roles = await prisma.role.findMany();
    const roleId = (code) => roles.find((role) => role.code === code).id;
    const consent = { termsAcceptedAt: new Date(), termsVersion: "1.0" };
    const admin = await prisma.user.create({ data: {
      ...consent,
      email: "employee-admin@test.invalid", roleId: roleId("ADMIN"),
      administrator: { create: { firstName: "Test", lastName: "Admin", employeeNumber: "ADMIN-EXISTS", contactNumber: "09170000001" } },
    } });
    const doctor = await prisma.user.create({ data: {
      ...consent,
      email: "employee-doctor@test.invalid", roleId: roleId("DOCTOR"),
      doctor: { create: { firstName: "Test", lastName: "Doctor", contactNumber: "09170000002", licenseNumber: "EMPLOYEE-TEST", specialization: "SURGEON" } },
    }, include: { doctor: true } });
    const actor = { actorUserId: admin.id };
    let sequence = 10;
    const personnel = (role, employeeNumber) => {
      sequence += 1;
      return createManagedUserSchema.parse({ role, employeeNumber, email: `employee-${sequence}@test.invalid`,
        password: "EmployeeTest123!", firstName: "Test", lastName: "Personnel", contactNumber: `09170000${String(sequence).padStart(3, "0")}`,
        ...(role === "DOCTOR_SECRETARY" ? { assignedDoctorId: doctor.doctor.id } : {}),
      });
    };
    const duplicate = (error) => {
      assert.equal(error.statusCode, 409);
      assert.deepEqual(error.details, { field: "employeeNumber", code: "EMPLOYEE_NUMBER_IN_USE" });
      return true;
    };
    const staff = await createManagedUser(actor, personnel("OPD_STAFF", "  employee-001  "));
    assert.equal(staff.employeeNumber, "EMPLOYEE-001", "Store trimmed canonical identifiers");
    assert.equal(staff.position, "OPD Staff", "Selecting a role supplies its position without a second input");
    const secretary = await createManagedUser(actor, personnel("DOCTOR_SECRETARY", "SEC-EXISTS"));
    assert.equal(secretary.position, "Secretary");
    const administratorAccount = await createManagedUser(actor, personnel("ADMIN", "ADMIN-AUTO-POSITION"));
    assert.equal(administratorAccount.position, "System Administrator");
    for (const [role, value] of [["OPD_STAFF", "Employee-001"], ["DOCTOR_SECRETARY", " employee-001 "],
      ["ADMIN", "sec-exists"], ["DOCTOR_SECRETARY", " admin-exists "]]) {
      const input = personnel(role, value);
      await assert.rejects(createManagedUser(actor, input), duplicate);
      assert.equal(await prisma.user.count({ where: { email: input.email } }), 0, "Rejected duplicates create no account or invitation target");
    }
    await prisma.doctorSecretary.update({ where: { userId: secretary.id }, data: { employeeNumber: " legacy-number " } });
    await assert.rejects(createManagedUser(actor, personnel("OPD_STAFF", "LEGACY-NUMBER")), duplicate);
    const patient = await prisma.user.create({ data: { ...consent, email: "employee-patient@test.invalid", roleId: roleId("PATIENT") } });
    const assignment = assignUserRoleSchema.parse({ role: "OPD_STAFF", employeeNumber: "legacy-number", firstName: "Test", lastName: "Patient", contactNumber: "09170000900" });
    await assert.rejects(assignManagedUserRole(actor, patient.id, assignment), duplicate);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: patient.id } })).roleId, roleId("PATIENT"), "Rejected assignment preserves the old role");
    const samePerson = assignUserRoleSchema.parse({ role: "DOCTOR_SECRETARY", employeeNumber: "employee-001", firstName: "Test", lastName: "Personnel", contactNumber: staff.contactNumber, assignedDoctorId: doctor.doctor.id });
    const reassigned = await assignManagedUserRole(actor, staff.id, samePerson);
    assert.equal(reassigned.role, "DOCTOR_SECRETARY", "The same person may retain their number when changing roles");
    assert.equal(reassigned.position, "Secretary", "A role change supplies the new profile's position automatically");
    assert.equal((await assignManagedUserRole(actor, staff.id, { role: "DOCTOR_SECRETARY" })).role, "DOCTOR_SECRETARY", "An existing profile can keep its own identifier");
    const candidates = [personnel("OPD_STAFF", " RACE-001 "), personnel("ADMIN", "race-001")];
    const results = await Promise.allSettled(candidates.map((input) => createManagedUser(actor, input)));
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1, "Only one concurrent account reserves a number");
    duplicate(results.find((result) => result.status === "rejected").reason);
    assert.equal(await prisma.user.count({ where: { email: { in: candidates.map((input) => input.email) } } }), 1);
    assert.equal(isEmployeeNumberUniqueError({ code: "P2002", meta: { target: ["employeeNumber"] } }), true);
    assert.equal(isEmployeeNumberUniqueError({ code: "P2002", meta: { target: "StaffProfile_employeeNumber_key" } }), true);
    assert.equal(isEmployeeNumberUniqueError({ code: "P2002", meta: { target: ["email"] } }), false);
  } finally {
    await prisma?.$disconnect();
    try { if (created) await administrator.query(`DROP DATABASE "${fixtureName}" WITH (FORCE)`); }
    finally { await administrator.end(); }
  }
});
