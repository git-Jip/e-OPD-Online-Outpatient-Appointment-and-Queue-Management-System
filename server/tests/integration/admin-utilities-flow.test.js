import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/prisma.js";
import { archivePatient } from "../../src/services/patientArchiveService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const stamp = Date.now().toString().slice(-8);
const adminEmail = `admin-utilities-${stamp}@eopd.test`;
const patientEmail = `archive-patient-${stamp}@eopd.test`;
const password = "AdminUtilities123!";

let server;
let baseUrl;
let adminUserId;
let patientUserId;
let pagedPatientId;
let patientRoleId;
let adminRoleId;
let priceRuleId;
let originalPatientGrants = [];
let originalAdminGrants = [];

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(`${response.status}: ${body.message}`);
  }
  return body;
}

async function restoreRoleGrants(roleId, grants) {
  await prisma.$transaction(async (transaction) => {
    await transaction.rolePermission.deleteMany({ where: { roleId } });
    if (grants.length > 0) {
      await transaction.rolePermission.createMany({
        data: grants.map((grant) => ({
          roleId,
          permissionId: grant.permissionId,
          grantedById: grant.grantedById,
        })),
      });
    }
  });
}

try {
  await ensureSystemRoles();
  const adminRole = await prisma.role.findUniqueOrThrow({
    where: { code: "ADMIN" },
  });
  const patientRole = await prisma.role.findUniqueOrThrow({
    where: { code: "PATIENT" },
  });
  adminRoleId = adminRole.id;
  patientRoleId = patientRole.id;

  originalPatientGrants = await prisma.rolePermission.findMany({
    where: { roleId: patientRoleId },
    select: {
      permissionId: true,
      grantedById: true,
    },
  });
  originalAdminGrants = await prisma.rolePermission.findMany({
    where: { roleId: adminRoleId },
    select: {
      permissionId: true,
      grantedById: true,
    },
  });

  const passwordHash = await hash(password, 4);
  const admin = await prisma.user.create({
    data: {
      email: adminEmail,
      passwordHash,
      roleId: adminRoleId,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      administrator: {
        create: {
          employeeNumber: `ADMIN-UTIL-${stamp}`,
          firstName: "Utility",
          lastName: "Administrator",
          contactNumber: `0918${stamp}`,
          position: "System Administrator",
        },
      },
    },
  });
  adminUserId = admin.id;

  const patient = await prisma.user.create({
    data: {
      email: patientEmail,
      passwordHash,
      roleId: patientRoleId,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      patient: {
        create: {
          firstName: "Archive",
          lastName: "Patient",
          contactNumber: `0916${stamp}`,
          addressLine: "Balayan, Batangas",
          city: "Balayan",
          province: "Batangas",
          postalCode: "4213",
          dateOfBirth: new Date("1995-04-18"),
        },
      },
    },
  });
  patientUserId = patient.id;

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  const adminLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: adminEmail, password }),
  });
  const adminHeaders = {
    Authorization: `Bearer ${adminLogin.accessToken}`,
  };
  const patientLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: patientEmail, password }),
  });
  const patientHeaders = {
    Authorization: `Bearer ${patientLogin.accessToken}`,
  };

  const matrix = await request("/admin/permissions", {
    headers: adminHeaders,
  });
  const originalPatientCodes =
    matrix.roles.find((role) => role.code === "PATIENT")?.permissionCodes ?? [];
  const originalAdminCodes =
    matrix.roles.find((role) => role.code === "ADMIN")?.permissionCodes ?? [];
  const patientAccessCodes = [
    ...new Set([...originalPatientCodes, "PATIENT_PORTAL_ACCESS"]),
  ];
  assert.equal(
    matrix.requiredAdminPermissions.includes("MANAGE_ACCESS_PRIVILEGES"),
    true,
  );
  assert.equal(
    matrix.requiredAdminPermissions.includes("MANAGE_PRICE_RULES"),
    true,
  );

  const createdPriceRule = await request("/admin/price-rules", {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      code: `CONSULT-${stamp}`,
      name: "Standard consultation",
      description: "Base OPD consultation fee",
      amount: 500,
      isActive: true,
    }),
  });
  priceRuleId = createdPriceRule.priceRule.id;
  assert.equal(createdPriceRule.priceRule.amount, 500);

  const updatedPriceRule = await request(`/admin/price-rules/${priceRuleId}`, {
    method: "PUT",
    headers: adminHeaders,
    body: JSON.stringify({
      name: "Updated consultation",
      amount: 550,
      isActive: false,
    }),
  });
  assert.equal(updatedPriceRule.priceRule.name, "Updated consultation");
  assert.equal(updatedPriceRule.priceRule.amount, 550);
  assert.equal(updatedPriceRule.priceRule.isActive, false);

  const priceRules = await request("/admin/price-rules", {
    headers: adminHeaders,
  });
  assert.equal(
    priceRules.priceRules.some((rule) => rule.id === priceRuleId),
    true,
  );

  await request("/admin/permissions/PATIENT", {
    method: "PUT",
    headers: adminHeaders,
    body: JSON.stringify({
      permissionCodes: patientAccessCodes,
    }),
  });
  const profile = await request("/patient/profile", {
    headers: patientHeaders,
  });
  assert.equal(profile.profile.email, patientEmail);

  await request("/admin/permissions/PATIENT", {
    method: "PUT",
    headers: adminHeaders,
    body: JSON.stringify({ permissionCodes: [] }),
  });
  await assert.rejects(
    request("/patient/profile", { headers: patientHeaders }),
    /403: Your role does not have permission/,
  );

  await request("/admin/permissions/PATIENT", {
    method: "PUT",
    headers: adminHeaders,
    body: JSON.stringify({ permissionCodes: patientAccessCodes }),
  });

  const protectedAdminPermissions = await request(
    "/admin/permissions/ADMIN",
    {
      method: "PUT",
      headers: adminHeaders,
      body: JSON.stringify({ permissionCodes: [] }),
    },
  );
  for (const requiredCode of matrix.requiredAdminPermissions) {
    assert.equal(
      protectedAdminPermissions.permissionCodes.includes(requiredCode),
      true,
    );
  }
  await request("/admin/permissions/ADMIN", {
    method: "PUT",
    headers: adminHeaders,
    body: JSON.stringify({ permissionCodes: originalAdminCodes }),
  });

  const archived = await request(`/admin/users/${patientUserId}/archive`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      reason: "Duplicate training account",
    }),
  });
  const archiveId = archived.archive.id;
  await prisma.archive.update({
    where: { id: archiveId },
    data: { archivedAt: new Date("2029-01-02T00:00:00.000Z") },
  });
  pagedPatientId = (await prisma.patient.findUniqueOrThrow({
    where: { userId: patientUserId },
    select: { id: true },
  })).id;
  const patientArchive = await archivePatient(
    { actorUserId: adminUserId },
    pagedPatientId,
    "Older patient directory archive",
  );
  await prisma.archive.update({
    where: { id: patientArchive.id },
    data: { archivedAt: new Date("2029-01-01T00:00:00.000Z") },
  });

  await assert.rejects(
    request("/patient/profile", { headers: patientHeaders }),
    /401: Your account is unavailable/,
  );
  const archives = await request("/admin/archives", {
    headers: adminHeaders,
  });
  assert.equal(
    archives.archives.some((archive) => archive.id === archiveId),
    true,
  );

  const pageFixturePrefix = `admin-utilities-page-${stamp}-`;
  await prisma.archive.createMany({
    data: Array.from({ length: 205 }, (_, index) => ({
      entityType: index % 2 === 0 ? "PATIENT" : "USER",
      entityId: `${pageFixturePrefix}${index}`,
      snapshot: { name: `Page test ${index}` },
      archivedById: adminUserId,
      archivedAt: new Date("2030-01-01T00:00:00.000Z"),
    })),
  });
  const pageIds = new Set();
  const olderArchivePages = new Map();
  let pageCursor = null;
  for (let pageNumber = 0; pageNumber < 5; pageNumber += 1) {
    const page = await request(
      `/admin/archives?limit=50${pageCursor ? `&cursor=${pageCursor}` : ""}`,
      { headers: adminHeaders },
    );
    const fixtures = page.archives.filter((archive) =>
      archive.entityId.startsWith(pageFixturePrefix),
    );
    assert.equal(fixtures.length, pageNumber < 4 ? 50 : 5);
    for (const archive of fixtures) {
      assert.equal(pageIds.has(archive.id), false);
      pageIds.add(archive.id);
    }
    for (const archive of page.archives) {
      if ([archiveId, patientArchive.id].includes(archive.id)) {
        olderArchivePages.set(archive.id, pageNumber);
      }
    }
    pageCursor = page.nextCursor;
  }
  assert.equal(pageIds.size, 205);
  assert.equal(olderArchivePages.get(archiveId), 4);
  assert.equal(olderArchivePages.get(patientArchive.id), 4);
  await assert.rejects(
    request("/admin/archives?limit=101", { headers: adminHeaders }),
    /400: Please check the submitted information/,
  );

  const restoredPatientArchive = await request(
    `/admin/archives/${patientArchive.id}/restore`,
    { method: "PATCH", headers: adminHeaders },
  );
  assert.equal(restoredPatientArchive.status, "RESTORED");
  assert.ok((await prisma.archive.findUniqueOrThrow({
    where: { id: patientArchive.id },
  })).restoredAt);

  const restored = await request(`/admin/archives/${archiveId}/restore`, {
    method: "PATCH",
    headers: adminHeaders,
  });
  assert.equal(restored.status, "ACTIVE");
  const restoredProfile = await request("/patient/profile", {
    headers: patientHeaders,
  });
  assert.equal(restoredProfile.profile.email, patientEmail);

  const createdBackup = await request("/admin/backups", {
    method: "POST",
    headers: adminHeaders,
  });
  assert.equal(createdBackup.backup.status, "COMPLETED");
  const backups = await request("/admin/backups", {
    headers: adminHeaders,
  });
  assert.equal(
    backups.backups.some(
      (backup) => backup.id === createdBackup.backup.id,
    ),
    true,
  );

  const downloadResponse = await fetch(
    `${baseUrl}/admin/backups/${createdBackup.backup.id}/download`,
    { headers: adminHeaders },
  );
  assert.equal(downloadResponse.status, 200);
  const encryptedBackup = Buffer.from(await downloadResponse.arrayBuffer());
  assert.equal(encryptedBackup.subarray(0, 8).toString("ascii"), "EOPDBAK1");
  assert.equal(
    encryptedBackup.includes(Buffer.from(patientEmail)),
    false,
  );
  assert.equal(
    encryptedBackup.includes(Buffer.from(password)),
    false,
  );

  await assert.rejects(
    request(`/admin/backups/${createdBackup.backup.id}/restore`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ confirmation: "RESTORE" }),
    }),
    /400: Please check the submitted information/,
  );

  const audit = await request(
    "/admin/audit-trail?action=ROLE_PERMISSIONS_UPDATED&entityType=ROLE",
    { headers: adminHeaders },
  );
  assert.equal(audit.auditTrails.length > 0, true);
  assert.equal(
    audit.auditTrails.every(
      (entry) => entry.action === "ROLE_PERMISSIONS_UPDATED",
    ),
    true,
  );
  const priceAudit = await request(
    "/admin/audit-trail?action=SERVICE_PRICE_RULE&entityType=SERVICE_PRICE_RULE",
    { headers: adminHeaders },
  );
  assert.equal(priceAudit.auditTrails.length >= 2, true);
  assert.equal(priceAudit.filters.actions.includes("ROLE_PERMISSIONS_UPDATED"), true);
  assert.equal(priceAudit.filters.actions.includes("SERVICE_PRICE_RULE_CREATED"), true);
  assert.equal(priceAudit.filters.entityTypes.includes("ROLE"), true);
  assert.equal(priceAudit.filters.entityTypes.includes("SERVICE_PRICE_RULE"), true);
  const exactPriceAudit = await request(
    "/admin/audit-trail?action=SERVICE_PRICE_RULE&entityType=SERVICE_PRICE_RULE&exact=true",
    { headers: adminHeaders },
  );
  assert.equal(exactPriceAudit.auditTrails.length, 0);

  console.log(
    "Administrator privileges, price rules, audit trail, backups, and archive restoration are correct.",
  );
} finally {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  if (patientRoleId) {
    await restoreRoleGrants(patientRoleId, originalPatientGrants);
  }
  if (adminRoleId) {
    await restoreRoleGrants(adminRoleId, originalAdminGrants);
  }

  if (adminUserId) {
    await prisma.archive.deleteMany({
      where: { entityId: { startsWith: `admin-utilities-page-${stamp}-` } },
    });
    if (priceRuleId) {
      await prisma.servicePriceRule.deleteMany({ where: { id: priceRuleId } });
    }
    const backups = await prisma.backupRecord.findMany({
      where: { createdById: adminUserId },
      select: {
        id: true,
        storagePath: true,
      },
    });
    for (const backup of backups) {
      await fs.unlink(backup.storagePath).catch(() => {});
    }
    await prisma.backupRecord.deleteMany({
      where: { createdById: adminUserId },
    });
  }
  if (patientUserId) {
    await prisma.archive.deleteMany({
      where: {
        entityType: "USER",
        entityId: patientUserId,
      },
    });
  }
  if (pagedPatientId) {
    await prisma.archive.deleteMany({
      where: { entityType: "PATIENT", entityId: pagedPatientId },
    });
  }
  if (adminUserId || patientUserId) {
    await prisma.auditTrail.deleteMany({
      where: {
        OR: [
          adminUserId ? { actorUserId: adminUserId } : undefined,
          patientUserId ? { entityId: patientUserId } : undefined,
        ].filter(Boolean),
      },
    });
  }
  if (patientUserId) {
    await prisma.user.deleteMany({ where: { id: patientUserId } });
  }
  if (adminUserId) {
    await prisma.user.deleteMany({ where: { id: adminUserId } });
  }

  await prisma.$disconnect();
}
