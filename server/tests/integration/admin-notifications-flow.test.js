import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { checkAdminNotifications } from "../../src/services/adminNotificationScheduler.js";
import {
  alertForAdminAudit,
  alertForAdminSignIn,
  alertForOperationalFailures,
  sendAdminDailySummary,
} from "../../src/services/adminNotificationService.js";

if (!new URL(process.env.DATABASE_URL).pathname.includes("_codex_verify_")) {
  throw new Error("Administrator notification tests require a disposable verification database.");
}

const stamp = Date.now();
const testStartedAt = new Date();
let adminId;
let patientId;
let targetUserId;
let targetPatientId;
let claimId;
let staffId;
let server;
try {
  await ensureSystemRoles();
  const [adminRole, patientRole, staffRole] = await Promise.all([
    prisma.role.findUniqueOrThrow({ where: { code: "ADMIN" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "OPD_STAFF" } }),
  ]);
  const staffEmail = `staff-alert-${stamp}@eopd.test`;
  const password = `AlertTest-${stamp}!`;
  const staff = await prisma.user.create({
    data: {
      email: staffEmail, passwordHash: await hash(password, 4), roleId: staffRole.id,
      termsAcceptedAt: new Date(), termsVersion: "1.0",
    },
  });
  staffId = staff.id;
  server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: staffEmail, password }),
  });
  assert.equal(loginResponse.status, 200);
  const { accessToken } = await loginResponse.json();
  const postAsStaff = (path, body) => fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(body),
  });
  const admin = await prisma.user.create({
    data: {
      email: `admin-alert-${stamp}@eopd.test`, roleId: adminRole.id,
      termsAcceptedAt: new Date(), termsVersion: "1.0",
    },
  });
  const patient = await prisma.user.create({
    data: {
      email: `patient-alert-${stamp}@eopd.test`, roleId: patientRole.id,
      termsAcceptedAt: new Date(), termsVersion: "1.0",
    },
  });
  adminId = admin.id;
  patientId = patient.id;

  const event = await prisma.auditTrail.create({
    data: { actorUserId: admin.id, action: "ROLE_PERMISSIONS_UPDATED", entityType: "ROLE", entityId: adminRole.id },
  });
  await alertForAdminAudit();
  await alertForAdminAudit();
  assert.equal(await prisma.notification.count({
    where: { userId: admin.id, deduplicationKey: `admin:audit:${event.id}:${admin.id}` },
  }), 1);
  assert.equal(await prisma.notification.count({ where: { userId: patient.id, channel: "IN_APP" } }), 0);

  await alertForAdminSignIn({ userId: admin.id, sessionId: `session-${stamp}` });
  await alertForAdminSignIn({ userId: admin.id, sessionId: `session-${stamp}` });
  assert.equal(await prisma.notification.count({
    where: { userId: admin.id, title: "Administrator sign-in" },
  }), 1);

  await prisma.backupRecord.create({
    data: {
      fileName: `failed-${stamp}.enc`, storagePath: `test/${stamp}.enc`,
      status: "FAILED", createdById: admin.id,
    },
  });
  for (let index = 0; index < 3; index += 1) {
    await prisma.notification.create({
      data: {
        userId: patient.id, type: "GENERAL", channel: "SMS", status: "FAILED",
        title: "Test delivery", message: "Test delivery failure", lastAttemptAt: new Date(),
      },
    });
    await prisma.auditTrail.create({
      data: { action: "PAYMONGO_CHECKOUT_FAILED", entityType: "PAYMENT", entityId: `${stamp}-${index}` },
    });
  }
  await alertForOperationalFailures();
  await alertForOperationalFailures();
  const nextQuarterHour = new Date((Math.floor(Date.now() / 900000) + 1) * 900000 + 1000);
  await alertForOperationalFailures(prisma, nextQuarterHour);
  for (const title of ["Backup failed", "Repeated message delivery failures", "Repeated payment checkout problems"]) {
    assert.equal(await prisma.notification.count({ where: { userId: admin.id, title } }), 1, title);
  }

  const targetUser = await prisma.user.create({
    data: {
      email: `record-alert-${stamp}@eopd.test`, roleId: patientRole.id,
      termsAcceptedAt: new Date(), termsVersion: "1.0",
    },
  });
  targetUserId = targetUser.id;
  const targetPatient = await prisma.patient.create({
    data: {
      userId: targetUser.id, firstName: "Record", lastName: "Review",
      contactNumber: `0917${String(stamp).slice(-7)}`, addressLine: "Test",
      dateOfBirth: new Date("1990-01-01"),
    },
  });
  targetPatientId = targetPatient.id;
  const claim = await prisma.patientRecordClaim.create({
    data: { claimantUserId: patient.id, targetPatientId: targetPatient.id, status: "PENDING" },
  });
  claimId = claim.id;
  const escalationPath = `/api/staff/patients/${targetPatient.id}/pending-record-claims/${claim.id}/escalate`;
  assert.equal((await postAsStaff(escalationPath, { reason: "Identity documents conflict" })).status, 202);
  assert.equal((await postAsStaff(escalationPath, { reason: "Identity documents conflict" })).status, 200);
  assert.equal((await postAsStaff("/api/notifications/admin-events/bulk-archive-failure", {
    selectedCount: 4, failureCount: 2,
  })).status, 202);
  await alertForAdminAudit();
  const disputeAlert = await prisma.notification.findFirst({
    where: { userId: admin.id, title: "Record dispute escalated" },
  });
  assert.match(disputeAlert.message, new RegExp(claim.id));
  assert.match(disputeAlert.message, /Identity documents conflict/);
  const archiveAlert = await prisma.notification.findFirst({
    where: { userId: admin.id, title: "Bulk archive needs review" },
  });
  assert.match(archiveAlert.message, /2 failed archives among 4/);
  assert.equal((await postAsStaff("/api/notifications/admin-events/bulk-archive-failure", {
    selectedCount: 501, failureCount: 1,
  })).status, 202);
  await alertForAdminAudit();
  assert.equal(await prisma.notification.count({
    where: { userId: admin.id, title: "Bulk archive needs review" },
  }), 2);

  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  const summaryAt = new Date(`${date}T09:00:00+08:00`);
  await sendAdminDailySummary(prisma, summaryAt);
  await sendAdminDailySummary(prisma, summaryAt);
  assert.equal(await prisma.notification.count({
    where: { userId: admin.id, title: "Daily administrator summary" },
  }), 1);
  await prisma.auditTrail.create({
    data: { action: "API_HEARTBEAT", entityType: "SERVICE", entityId: "e-opd-api" },
  });
  await checkAdminNotifications(new Date(Date.now() + 20 * 60 * 1000));
  assert.equal(await prisma.notification.count({
    where: { userId: admin.id, title: "Possible API outage detected" },
  }), 1);
  console.log("Administrator alerts are delivered to active administrators once per event/window/day.");
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (adminId || patientId) {
    await prisma.notification.deleteMany({
      where: {
        channel: "IN_APP", deduplicationKey: { startsWith: "admin:" },
        createdAt: { gte: testStartedAt },
      },
    });
    await prisma.notification.deleteMany({ where: { userId: { in: [adminId, patientId].filter(Boolean) } } });
    if (adminId) await prisma.backupRecord.deleteMany({ where: { createdById: adminId } });
    await prisma.auditTrail.deleteMany({
      where: {
        OR: [
          ...(adminId ? [{ actorUserId: adminId }] : []),
          ...(staffId ? [{ actorUserId: staffId }] : []),
          { action: "PAYMONGO_CHECKOUT_FAILED", entityId: { in: [0, 1, 2].map((index) => `${stamp}-${index}`) } },
        ],
      },
    });
  }
  if (claimId) await prisma.patientRecordClaim.delete({ where: { id: claimId } });
  if (targetPatientId) await prisma.patient.delete({ where: { id: targetPatientId } });
  if (targetUserId) await prisma.user.delete({ where: { id: targetUserId } });
  await prisma.auditTrail.deleteMany({
    where: { action: "API_HEARTBEAT", createdAt: { gte: testStartedAt } },
  });
  if (patientId) await prisma.user.delete({ where: { id: patientId } });
  if (staffId) await prisma.user.delete({ where: { id: staffId } });
  if (adminId) await prisma.user.delete({ where: { id: adminId } });
  await prisma.$disconnect();
}
