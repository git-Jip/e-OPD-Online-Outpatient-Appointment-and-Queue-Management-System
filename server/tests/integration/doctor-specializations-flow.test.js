import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { hash } from "bcryptjs";
import pg from "pg";
import test from "node:test";

const sourceUrl = process.env.DATABASE_URL;
const source = new URL(sourceUrl);
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(source.hostname));
const fixtureName = `eopd_specializations_${randomBytes(6).toString("hex")}`;
const adminUrl = new URL(sourceUrl);
adminUrl.pathname = "/postgres";
const fixtureUrl = new URL(sourceUrl);
fixtureUrl.pathname = `/${fixtureName}`;
process.env.DATABASE_URL = fixtureUrl.toString();
process.env.NODE_ENV = "test";

test("specializations persist, enforce permissions, and preserve existing doctor profiles", async () => {
  const administrator = new pg.Client({ connectionString: adminUrl.toString() });
  await administrator.connect();
  let created = false;
  let prisma;
  let server;
  try {
    await administrator.query(`CREATE DATABASE "${fixtureName}"`);
    created = true;
    const require = createRequire(import.meta.url);
    const serverDirectory = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
    const migration = spawnSync(process.execPath, [require.resolve("prisma/build/index.js"), "migrate", "deploy"], {
      cwd: serverDirectory, env: process.env, encoding: "utf8", timeout: 120000,
    });
    assert.equal(migration.status, 0, "Disposable schema migration must pass");
    ({ prisma } = await import("../../src/config/prisma.js"));
    const { ensureSystemRoles } = await import("../../src/services/roleService.js");
    const { changeDoctorSpecialization, changeDoctorSubSpecialization } = await import("../../src/services/doctorSpecializationService.js");
    const { updateDoctorModuleProfile } = await import("../../src/services/doctorModuleService.js");
    await ensureSystemRoles();
    const roles = await prisma.role.findMany();
    const role = (code) => roles.find((item) => item.code === code).id;
    const password = "CatalogTest123!";
    const passwordHash = await hash(password, 4);
    const account = (email, code) => ({ email, passwordHash, roleId: role(code), termsAcceptedAt: new Date(), termsVersion: "1.0" });
    const admin = await prisma.user.create({ data: account("catalog-admin@test.invalid", "ADMIN") });
    const doctor = await prisma.user.create({ data: {
      ...account("catalog-doctor@test.invalid", "DOCTOR"),
      doctor: { create: { firstName: "Catalog", lastName: "Doctor", licenseNumber: "CATALOG-TEST",
        contactNumber: "09170000001", specialization: "SURGEON" } },
    }, include: { doctor: true } });
    assert.equal(doctor.doctor.subSpecialization, null, "Existing-style doctors retain an optional empty child");
    const { app } = await import("../../src/app.js");
    server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    async function request(path, method = "GET", body, token) {
      const response = await fetch(base + path, { method,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: response.status, body: await response.json() };
    }
    const adminToken = (await request("/auth/login", "POST", { email: admin.email, password })).body.accessToken;
    const doctorToken = (await request("/auth/login", "POST", { email: doctor.email, password })).body.accessToken;
    assert.ok(adminToken && doctorToken);
    assert.equal((await request("/doctors/specializations")).status, 401);
    assert.equal((await request("/admin/specializations", "POST", { name: "Cardiology" }, doctorToken)).status, 403);
    const childrenPath = "/admin/specializations/INTERNAL%20MEDICINE/sub-specializations";
    assert.equal((await request(childrenPath, "POST", { name: "RENAL" }, doctorToken)).status, 403);
    const managePermission = await prisma.permission.findUniqueOrThrow({ where: { code: "MANAGE_USERS" } });
    await prisma.rolePermission.delete({ where: { roleId_permissionId: { roleId: role("ADMIN"), permissionId: managePermission.id } } });
    assert.equal((await request("/admin/specializations", "POST", { name: "Cardiology" }, adminToken)).status, 403);
    assert.equal((await request(childrenPath, "POST", { name: "RENAL" }, adminToken)).status, 403);
    await prisma.rolePermission.create({ data: { roleId: role("ADMIN"), permissionId: managePermission.id } });
    const added = await request("/admin/specializations", "POST", { name: "  Cardiology  " }, adminToken);
    assert.equal(added.status, 201);
    assert.ok(added.body.specializations.includes("CARDIOLOGY"));
    assert.equal((await request("/admin/specializations", "POST", { name: "cardiology" }, adminToken)).status, 409);
    assert.equal((await request("/admin/specializations", "POST", { name: "INTERNAL    MEDICINE" }, adminToken)).status, 409);
    assert.equal((await request("/admin/specializations", "POST", { name: "  " }, adminToken)).status, 400);
    const concurrent = await Promise.all(["NEUROLOGY", "DERMATOLOGY"].map((name) =>
      request("/admin/specializations", "POST", { name }, adminToken)));
    assert.ok(concurrent.every((result) => result.status === 201));
    const catalog = await request("/doctors/specializations", "GET", undefined, doctorToken);
    assert.ok(["CARDIOLOGY", "NEUROLOGY", "DERMATOLOGY"].every((name) => catalog.body.specializations.includes(name)));
    assert.deepEqual(catalog.body.subSpecializations["INTERNAL MEDICINE"], ["I.M", "GASTRO", "NEURO", "PULMO", "ENDO", "ONCO", "CARDIO"]);
    const childAdded = await request(childrenPath, "POST", { name: "  Renal  " }, adminToken);
    assert.equal(childAdded.status, 201);
    assert.ok(childAdded.body.subSpecializations["INTERNAL MEDICINE"].includes("RENAL"));
    assert.equal((await request(childrenPath, "POST", { name: "renal" }, adminToken)).status, 409);
    assert.equal((await request(childrenPath, "POST", { name: "  " }, adminToken)).status, 400);
    const concurrentChildren = await Promise.all(["RHEUMA", "IMMUNO"].map((name) => request(childrenPath, "POST", { name }, adminToken)));
    assert.ok(concurrentChildren.every((result) => result.status === 201));
    const independent = new pg.Client({ connectionString: fixtureUrl.toString() });
    await independent.connect();
    try {
      const stored = (await independent.query('SELECT value FROM "SystemConfig" WHERE key=$1', ["doctor_specializations"])).rows[0].value;
      assert.deepEqual(stored, catalog.body.specializations);
      const childStored = (await independent.query('SELECT value FROM "SystemConfig" WHERE key=$1', ["doctor_sub_specializations"])).rows[0].value;
      assert.ok(["RENAL", "RHEUMA", "IMMUNO"].every((name) => childStored["INTERNAL MEDICINE"].includes(name)));
    } finally { await independent.end(); }
    assert.equal((await request("/admin/specializations/SURGEON", "DELETE", undefined, adminToken)).status, 200);
    assert.equal((await prisma.doctor.findUniqueOrThrow({ where: { id: doctor.doctor.id } })).specialization, "SURGEON");
    const unchangedAssignment = await request(`/admin/users/${doctor.id}/role`, "PATCH", { role: "DOCTOR", specialization: "SURGEON" }, adminToken);
    assert.equal(unchangedAssignment.status, 200);
    assert.equal(unchangedAssignment.body.user.specialization, "SURGEON");
    const profile = { email: doctor.email, firstName: "Catalog", lastName: "Updated", contactNumber: "09170000001",
      isAcceptingAppointments: true };
    await updateDoctorModuleProfile(doctor.id, profile);
    const forgedServiceProfile = await updateDoctorModuleProfile(doctor.id, { ...profile,
      specialization: "REMOVED OPTION", subSpecialization: "FORGED" });
    assert.equal(forgedServiceProfile.specialization, "SURGEON");
    assert.equal(forgedServiceProfile.subSpecialization, null);
    const forgedHttpProfile = await request("/doctor/profile", "PUT", { ...profile,
      specialization: "CARDIOLOGY", subSpecialization: "FORGED", roomNumber: "OPD-4" }, doctorToken);
    assert.equal(forgedHttpProfile.status, 200);
    assert.equal(forgedHttpProfile.body.profile.specialization, "SURGEON");
    assert.equal(forgedHttpProfile.body.profile.subSpecialization, null);
    assert.equal(forgedHttpProfile.body.profile.roomNumber, "OPD-4", "Ordinary profile edits still save");
    assert.equal((await request(`/admin/users/${doctor.id}/role`, "PATCH",
      { role: "DOCTOR", specialization: "CARDIOLOGY" }, doctorToken)).status, 403);
    const profileAudit = await prisma.auditTrail.findFirstOrThrow({
      where: { action: "DOCTOR_PROFILE_UPDATED", entityId: doctor.doctor.id }, orderBy: { createdAt: "desc" },
    });
    assert.equal(profileAudit.changedFields.includes("specialization"), false);
    assert.equal(profileAudit.changedFields.includes("subSpecialization"), false);
    const rejected = await request("/admin/users", "POST", { role: "DOCTOR", email: "removed-doctor@test.invalid", password,
      firstName: "New", lastName: "Doctor", contactNumber: "09170000002", licenseNumber: "REMOVED-TEST", specialization: "SURGEON" }, adminToken);
    assert.equal(rejected.status, 400);
    assert.equal(await prisma.user.count({ where: { email: "removed-doctor@test.invalid" } }), 0);
    const personnelInput = { role: "DOCTOR", email: "catalog-new-doctor@test.invalid", password,
      firstName: "New", lastName: "Doctor", contactNumber: "09170000002", licenseNumber: "CATALOG-NEW",
      specialization: "internal medicine", subSpecialization: "gastro" };
    for (const [field, value] of [
      ["firstName", "Doctor123"], ["middleName", "Name_"], ["lastName", "Last2"], ["suffix", "Jr2"],
      ["contactNumber", "0917000000"], ["contactNumber", "091700000022"], ["roomNumber", "Room!"],
    ]) {
      const invalid = await request("/admin/users", "POST", { ...personnelInput, [field]: value }, adminToken);
      assert.equal(invalid.status, 400, `Creation must reject invalid ${field}`);
    }
    assert.equal(await prisma.user.count({ where: { email: personnelInput.email } }), 0);
    assert.equal((await request("/admin/users", "POST", { ...personnelInput, specialization: "CARDIOLOGY", subSpecialization: "GASTRO" }, adminToken)).status, 400);
    assert.equal(await prisma.user.count({ where: { email: personnelInput.email } }), 0);
    const newDoctor = await request("/admin/users", "POST", personnelInput, adminToken);
    assert.equal(newDoctor.status, 201);
    assert.equal(newDoctor.body.user.specialization, "INTERNAL MEDICINE");
    assert.equal(newDoctor.body.user.subSpecialization, "GASTRO");
    const doctorId = newDoctor.body.user.doctorProfileId;
    const doctorUserId = newDoctor.body.user.id;
    const assigned = async (input) => request(`/admin/users/${doctorUserId}/role`, "PATCH", { role: "DOCTOR", ...input }, adminToken);
    assert.equal((await assigned({})).body.user.subSpecialization, "GASTRO", "Old clients may omit the child");
    assert.equal((await assigned({ subSpecialization: "" })).body.user.subSpecialization, null, "Blank clears a child");
    const optionalParent = await assigned({ specialization: "", subSpecialization: null });
    assert.equal(optionalParent.status, 200);
    assert.equal(optionalParent.body.user.specialization, "INTERNAL MEDICINE", "A blank optional parent cannot erase the saved parent when clearing a child");
    assert.equal((await assigned({ subSpecialization: "PULMO" })).body.user.subSpecialization, "PULMO");
    const childProfile = { email: personnelInput.email, firstName: "New", lastName: "Doctor", contactNumber: "09170000002",
      isAcceptingAppointments: true };
    const savedProfile = await updateDoctorModuleProfile(doctorUserId, childProfile);
    assert.equal(savedProfile.subSpecialization, "PULMO", "Omitted child survives unrelated profile edits");
    for (const supplied of [
      { specialization: "CARDIOLOGY", subSpecialization: "PULMO" },
      { subSpecialization: "GASTRO" }, { subSpecialization: "" }, { subSpecialization: null },
    ]) {
      const unchanged = await updateDoctorModuleProfile(doctorUserId, { ...childProfile, ...supplied });
      assert.equal(unchanged.specialization, "INTERNAL MEDICINE");
      assert.equal(unchanged.subSpecialization, "PULMO", "Self-profile calls cannot replace or clear the assigned child");
    }
    assert.equal((await assigned({ specialization: "CARDIOLOGY" })).body.user.subSpecialization, null, "Switching parent clears an omitted child");
    assert.equal((await assigned({ specialization: "INTERNAL MEDICINE", subSpecialization: "GASTRO" })).body.user.subSpecialization, "GASTRO");
    const changedProfile = await updateDoctorModuleProfile(doctorUserId, { ...childProfile, specialization: "CARDIOLOGY" });
    assert.equal(changedProfile.specialization, "INTERNAL MEDICINE", "A stale self-profile cannot overwrite the administrator's latest assignment");
    assert.equal(changedProfile.subSpecialization, "GASTRO");
    assert.equal((await updateDoctorModuleProfile(doctorUserId, { ...childProfile, subSpecialization: "gastro" })).subSpecialization, "GASTRO");
    const patient = await prisma.user.create({ data: account("catalog-promote@test.invalid", "PATIENT") });
    const patientToken = (await request("/auth/login", "POST", { email: patient.email, password })).body.accessToken;
    assert.ok(patientToken);
    const savedBio = "I provide outpatient care for adults.\nAreas of interest include preventive care and digestive health.";
    const bioProfile = await updateDoctorModuleProfile(doctorUserId, { ...childProfile, bio: savedBio });
    assert.equal(bioProfile.bio, savedBio);
    const directory = await request("/doctors", "GET", undefined, patientToken);
    assert.equal(directory.status, 200);
    assert.equal(directory.body.doctors.find((entry) => entry.id === doctorId).subSpecialization, "GASTRO");
    assert.equal(directory.body.doctors.find((entry) => entry.id === doctorId).bio, savedBio, "Patients see the biography saved by the doctor");
    assert.equal(directory.body.doctors.find((entry) => entry.id === doctor.doctor.id).bio, "", "A missing biography is serialized as empty text");
    await updateDoctorModuleProfile(doctorUserId, { ...childProfile, bio: "" });
    const clearedDirectory = await request("/doctors", "GET", undefined, patientToken);
    assert.equal(clearedDirectory.status, 200);
    assert.equal(clearedDirectory.body.doctors.find((entry) => entry.id === doctorId).bio, "", "Clearing the doctor's biography removes it from the patient directory");
    const availability = await request(`/doctors/${doctorId}/availability?date=2099-01-01`, "GET", undefined, patientToken);
    assert.equal(availability.status, 200);
    assert.equal(availability.body.doctor.subSpecialization, "GASTRO");
    assert.equal((await request(`${childrenPath}/GASTRO`, "DELETE", undefined, adminToken)).status, 200);
    assert.equal((await prisma.doctor.findUniqueOrThrow({ where: { id: doctorId } })).subSpecialization, "GASTRO", "Removing a catalog child retains saved profiles");
    assert.equal((await assigned({ specialization: "INTERNAL MEDICINE", subSpecialization: "GASTRO" })).body.user.subSpecialization, "GASTRO");
    assert.equal((await updateDoctorModuleProfile(doctorUserId, { ...childProfile, subSpecialization: "GASTRO" })).subSpecialization, "GASTRO");
    const retiredChildInput = { ...personnelInput, email: "retired-child@test.invalid", contactNumber: "09170000004", licenseNumber: "RETIRED-CHILD" };
    assert.equal((await request("/admin/users", "POST", retiredChildInput, adminToken)).status, 400);
    assert.equal(await prisma.user.count({ where: { email: retiredChildInput.email } }), 0);
    const assignment = { role: "DOCTOR", firstName: "Promoted", lastName: "Doctor", contactNumber: "09170000003",
      licenseNumber: "CATALOG-PROMOTED", specialization: "SURGEON" };
    for (const [field, value] of [["firstName", "Doctor123"], ["contactNumber", "0917000000"], ["roomNumber", "Room!"]]) {
      const invalid = await request(`/admin/users/${patient.id}/role`, "PATCH",
        { ...assignment, specialization: "DERMATOLOGY", [field]: value }, adminToken);
      assert.equal(invalid.status, 400, `Role assignment must reject invalid ${field}`);
    }
    assert.equal((await request(`/admin/users/${patient.id}/role`, "PATCH", assignment, adminToken)).status, 400);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: patient.id } })).roleId, role("PATIENT"));
    const promoted = await request(`/admin/users/${patient.id}/role`, "PATCH", { ...assignment, specialization: "INTERNAL MEDICINE", subSpecialization: "NEURO" }, adminToken);
    assert.equal(promoted.status, 200);
    assert.equal(promoted.body.user.subSpecialization, "NEURO");
    const audit = await prisma.auditTrail.findFirstOrThrow({ where: { entityId: patient.id, action: "USER_ROLE_ASSIGNED" }, orderBy: { createdAt: "desc" } });
    assert.equal(audit.oldValues.subSpecialization, null);
    assert.equal(audit.newValues.subSpecialization, "NEURO");
    assert.equal((await request(`/admin/users/${doctor.id}/role`, "PATCH",
      { role: "DOCTOR", specialization: "CARDIOLOGY" }, adminToken)).status, 200);
    assert.equal((await prisma.doctor.findUniqueOrThrow({ where: { id: doctor.doctor.id } })).specialization, "CARDIOLOGY");
    const before = await prisma.systemConfig.findUniqueOrThrow({ where: { key: "doctor_specializations" } });
    await assert.rejects(changeDoctorSpecialization({ actorUserId: randomUUID() }, "ROLLBACK TEST", "add"));
    assert.deepEqual(await prisma.systemConfig.findUniqueOrThrow({ where: { key: "doctor_specializations" } }), before);
    const childrenBefore = await prisma.systemConfig.findUniqueOrThrow({ where: { key: "doctor_sub_specializations" } });
    await assert.rejects(changeDoctorSubSpecialization({ actorUserId: randomUUID() }, "INTERNAL MEDICINE", "ROLLBACK TEST", "add"));
    assert.deepEqual(await prisma.systemConfig.findUniqueOrThrow({ where: { key: "doctor_sub_specializations" } }), childrenBefore);
    const currentChildren = childrenBefore.value["INTERNAL MEDICINE"];
    for (const name of currentChildren) {
      assert.equal((await request(`${childrenPath}/${encodeURIComponent(name)}`, "DELETE", undefined, adminToken)).status, 200);
    }
    assert.deepEqual((await request("/doctors/specializations", "GET", undefined, adminToken)).body.subSpecializations["INTERNAL MEDICINE"], []);
    for (const name of before.value) {
      assert.equal((await request(`/admin/specializations/${encodeURIComponent(name)}`, "DELETE", undefined, adminToken)).status, 200);
    }
    assert.deepEqual((await request("/doctors/specializations", "GET", undefined, adminToken)).body.specializations, []);
    assert.deepEqual((await request("/doctors/specializations", "GET", undefined, adminToken)).body.subSpecializations, {});
    assert.equal((await prisma.doctor.findUniqueOrThrow({ where: { id: doctorId } })).subSpecialization, "GASTRO");
    assert.equal((await updateDoctorModuleProfile(doctorUserId, { ...childProfile, subSpecialization: "GASTRO" })).subSpecialization, "GASTRO", "A removed parent and child stay valid on their unchanged saved profile");
    assert.equal((await request("/admin/specializations/NOT-FOUND", "DELETE", undefined, adminToken)).status, 404);
    assert.ok(await prisma.auditTrail.count({ where: { action: "DOCTOR_SPECIALIZATION_REMOVED" } }) > 0);
    assert.ok(await prisma.auditTrail.count({ where: { action: "DOCTOR_SUB_SPECIALIZATION_REMOVED" } }) > 0);
    assert.equal(await prisma.doctor.count(), 3);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await prisma?.$disconnect();
    try {
      if (created) await administrator.query(`DROP DATABASE "${fixtureName}" WITH (FORCE)`);
    } finally { await administrator.end(); }
  }
});
