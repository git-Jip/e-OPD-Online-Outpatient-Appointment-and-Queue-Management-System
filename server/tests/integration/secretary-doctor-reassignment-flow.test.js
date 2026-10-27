import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createTestDatabase } from "./support/test-database.js";

test("secretary reassignment persists and immediately changes the supported doctor", { timeout: 120000 }, async (t) => {
  const fixture = await createTestDatabase();
  const originalUrl = process.env.DATABASE_URL;
  const originalNodeEnv = process.env.NODE_ENV;
  let prisma;
  try {
    process.env.DATABASE_URL = fixture.url;
    process.env.NODE_ENV = "test";
    ({ prisma } = await import("../../src/config/prisma.js"));
    const { ensureSystemRoles } = await import("../../src/services/roleService.js");
    const { assignManagedUserRole, listManagedUsers } = await import("../../src/services/adminService.js");
    const { getDoctorForUser, getDoctorModuleProfile, listDoctorSchedules } = await import("../../src/services/doctorModuleService.js");
    const { assignUserRoleSchema } = await import("../../src/common/validators/adminSchemas.js");
    await ensureSystemRoles();
    const roles = await prisma.role.findMany();
    const roleId = (code) => roles.find((role) => role.code === code).id;
    const consent = { termsAcceptedAt: new Date(), termsVersion: "fixture" };
    const admin = await prisma.user.create({ data: {
      ...consent, email: "reassignment-admin@test.invalid", roleId: roleId("ADMIN"),
      administrator: { create: { firstName: "Test", lastName: "Administrator", employeeNumber: "REASSIGN-ADMIN", contactNumber: "09170000001" } },
    } });
    let sequence = 1;
    const doctor = async (name, userData = {}) => {
      sequence += 1;
      return prisma.user.create({ data: {
        ...consent, roleId: roleId("DOCTOR"), email: `reassignment-doctor-${sequence}@test.invalid`, ...userData,
        doctor: { create: { firstName: name, lastName: "Doctor", contactNumber: `09170000${String(sequence).padStart(3, "0")}`,
          licenseNumber: `REASSIGN-${sequence}`, specialization: "SURGEON", roomNumber: String(100 + sequence) } },
      }, include: { doctor: true } });
    };
    const doctorA = await doctor("First");
    const doctorB = await doctor("Second");
    const inactive = await doctor("Inactive", { status: "INACTIVE" });
    const archived = await doctor("Archived", { status: "ARCHIVED", deletedAt: new Date() });
    const deleted = await doctor("Deleted", { deletedAt: new Date() });
    const notDoctor = await doctor("Former", { roleId: roleId("OPD_STAFF") });
    const secretary = await prisma.user.create({ data: {
      ...consent, email: "reassignment-secretary@test.invalid", roleId: roleId("DOCTOR_SECRETARY"),
      doctorSecretary: { create: { firstName: "Test", lastName: "Secretary", contactNumber: "09170000020",
        employeeNumber: "REASSIGN-SECRETARY", assignedDoctorId: doctorA.doctor.id } },
    }, include: { doctorSecretary: true } });
    const patient = await prisma.user.create({ data: {
      ...consent, email: "reassignment-patient@test.invalid", roleId: roleId("PATIENT"),
      patient: { create: { firstName: "Test", lastName: "Patient", contactNumber: "09170000021",
        addressLine: "Synthetic address", dateOfBirth: new Date("1990-01-01") } },
    }, include: { patient: true } });
    const historicalVisit = await prisma.appointment.create({ data: {
      patientId: patient.patient.id, doctorId: doctorA.doctor.id, appointmentDate: new Date("2020-01-01"),
      startTime: "08:00", endTime: "08:30", source: "WALK_IN", status: "COMPLETED", bookedById: secretary.id,
      diagnosis: "Retained historical diagnosis",
    } });
    const historicalReview = await prisma.medicalRequest.create({ data: {
      patientId: patient.patient.id, appointmentId: historicalVisit.id, reviewedBySecretaryId: secretary.doctorSecretary.id,
      requestType: "MEDICAL_CERTIFICATE", status: "READY_FOR_RELEASE", purpose: "Synthetic retained review",
    } });
    const schedules = [];
    for (const entry of [doctorA, doctorB]) {
      schedules.push(await prisma.doctorSchedule.create({ data: {
        doctorId: entry.doctor.id, dayOfWeek: "MONDAY", startTime: "08:00", endTime: "09:00",
        effectiveFrom: new Date("2020-01-01"), createdById: admin.id,
      } }));
    }
    const actor = { actorUserId: admin.id };
    const assignment = (assignedDoctorId, extra = {}) => assignUserRoleSchema.parse({ role: "DOCTOR_SECRETARY", assignedDoctorId, ...extra });
    const savedSecretary = () => prisma.doctorSecretary.findUniqueOrThrow({ where: { userId: secretary.id } });
    const unchangedIdentity = (profile) => {
      assert.equal(profile.id, secretary.doctorSecretary.id, "Do not recreate the secretary profile");
      assert.equal(profile.employeeNumber, secretary.doctorSecretary.employeeNumber);
      assert.equal(profile.contactNumber, secretary.doctorSecretary.contactNumber);
      assert.equal(profile.firstName, secretary.doctorSecretary.firstName);
      assert.equal(profile.lastName, secretary.doctorSecretary.lastName);
      assert.equal(profile.createdAt.getTime(), secretary.doctorSecretary.createdAt.getTime());
    };

    await t.test("changing the assigned doctor persists across fresh admin and secretary reads without altering history", async () => {
      assert.equal((await getDoctorForUser(secretary.id)).id, doctorA.doctor.id);
      const result = await assignManagedUserRole(actor, secretary.id, assignment(doctorB.doctor.id));
      assert.equal(result.role, "DOCTOR_SECRETARY");
      assert.equal(result.assignedDoctor.id, doctorB.doctor.id);
      const persisted = await savedSecretary();
      unchangedIdentity(persisted);
      assert.equal(persisted.assignedDoctorId, doctorB.doctor.id);
      assert.equal(await prisma.doctorSecretary.count({ where: { userId: secretary.id } }), 1);
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: secretary.id } })).roleId, roleId("DOCTOR_SECRETARY"));
      assert.equal((await listManagedUsers({ search: secretary.email })).find((user) => user.id === secretary.id).assignedDoctor.id, doctorB.doctor.id);
      assert.equal((await getDoctorModuleProfile(secretary.id)).assignedDoctor.id, doctorB.doctor.id);
      assert.equal((await getDoctorForUser(secretary.id)).id, doctorB.doctor.id);
      assert.deepEqual((await listDoctorSchedules(secretary.id)).map((schedule) => schedule.id), [schedules[1].id]);
      assert.deepEqual(await prisma.appointment.findUniqueOrThrow({ where: { id: historicalVisit.id } }), historicalVisit);
      assert.deepEqual(await prisma.medicalRequest.findUniqueOrThrow({ where: { id: historicalReview.id } }), historicalReview);
      const audit = await prisma.auditTrail.findFirstOrThrow({ where: { action: "USER_ROLE_ASSIGNED", entityId: secretary.id }, orderBy: { createdAt: "desc" } });
      assert.equal(audit.oldValues.assignedDoctorId, doctorA.doctor.id);
      assert.equal(audit.newValues.assignedDoctorId, doctorB.doctor.id);
      assert.equal(audit.newValues.doctorSecretaryProfileCreated, false);
    });

    await t.test("omitting the assignment preserves the existing supported doctor and locked employee number", async () => {
      const result = await assignManagedUserRole(actor, secretary.id, { role: "DOCTOR_SECRETARY", employeeNumber: "UNRELATED-DRAFT-NUMBER" });
      assert.equal(result.assignedDoctor.id, doctorB.doctor.id);
      unchangedIdentity(await savedSecretary());
    });

    await t.test("unavailable doctors reject the change without partial role/profile writes or success audits", async () => {
      for (const id of ["", randomUUID(), inactive.doctor.id, archived.doctor.id, deleted.doctor.id, notDoctor.doctor.id]) {
        const before = await savedSecretary();
        const auditCount = await prisma.auditTrail.count({ where: { action: "USER_ROLE_ASSIGNED", entityId: secretary.id } });
        await assert.rejects(assignManagedUserRole(actor, secretary.id, assignment(id)), (error) => {
          assert.equal(error.statusCode, 400);
          return true;
        });
        assert.deepEqual(await savedSecretary(), before);
        assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: secretary.id } })).roleId, roleId("DOCTOR_SECRETARY"));
        assert.equal(await prisma.auditTrail.count({ where: { action: "USER_ROLE_ASSIGNED", entityId: secretary.id } }), auditCount);
      }
      const before = await savedSecretary();
      await prisma.role.update({ where: { id: roleId("DOCTOR") }, data: { isActive: false } });
      try {
        await assert.rejects(assignManagedUserRole(actor, secretary.id, assignment(doctorA.doctor.id)), (error) => error.statusCode === 400);
        assert.deepEqual(await savedSecretary(), before);
      } finally {
        await prisma.role.update({ where: { id: roleId("DOCTOR") }, data: { isActive: true } });
      }
    });

    await t.test("invalid doctor selection also rolls back a role change using a retained secretary profile", async () => {
      await prisma.user.update({ where: { id: secretary.id }, data: { roleId: roleId("OPD_STAFF") } });
      const before = await savedSecretary();
      try {
        await assert.rejects(assignManagedUserRole(actor, secretary.id, assignment(inactive.doctor.id)), (error) => error.statusCode === 400);
        assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: secretary.id } })).roleId, roleId("OPD_STAFF"));
        assert.deepEqual(await savedSecretary(), before);
      } finally {
        await prisma.user.update({ where: { id: secretary.id }, data: { roleId: roleId("DOCTOR_SECRETARY") } });
      }
    });

    await t.test("employee-number duplicate protection still rejects another user's role assignment atomically", async () => {
      const before = await prisma.user.findUniqueOrThrow({ where: { id: patient.id } });
      await assert.rejects(assignManagedUserRole(actor, patient.id, assignment(doctorB.doctor.id, {
        firstName: "Test", lastName: "Patient", contactNumber: "09170000022", employeeNumber: " reassIGN-secretary ",
      })), (error) => {
        assert.equal(error.statusCode, 409);
        assert.equal(error.details?.code, "EMPLOYEE_NUMBER_IN_USE");
        return true;
      });
      assert.deepEqual(await prisma.user.findUniqueOrThrow({ where: { id: patient.id } }), before);
      assert.equal(await prisma.doctorSecretary.count({ where: { userId: patient.id } }), 0);
      assert.equal((await savedSecretary()).assignedDoctorId, doctorB.doctor.id);
    });
  } finally {
    await prisma?.$disconnect();
    if (originalUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalUrl;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    await fixture.close();
  }
});
