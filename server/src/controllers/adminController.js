import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import {
  adminIdSchema,
  adminUserQuerySchema,
  archiveUserSchema,
  archivePageQuerySchema,
  assignUserRoleSchema,
  auditTrailQuerySchema,
  createManagedUserSchema,
  createServicePriceRuleSchema,
  recoverUserMfaSchema,
  restoreBackupSchema,
  roleCodeParamSchema,
  updateServicePriceRuleSchema,
  updateRolePermissionsSchema,
  updateUserStatusSchema,
} from "../common/validators/adminSchemas.js";
import {
  archiveUser,
  assignManagedUserRole,
  createManagedUser,
  createServicePriceRule,
  getAccessMatrix,
  listArchives,
  listAuditTrailFilters,
  listAuditTrails,
  listManagedUsers,
  listServicePriceRules,
  recoverManagedUserMfa,
  restoreArchive,
  updateServicePriceRule,
  updateManagedUserStatus,
  updateRoleAccess,
} from "../services/adminService.js";
import { requestAuditContext } from "../services/auditService.js";
import { resolveClientOrigin } from "../config/allowedOrigin.js";
import {
  createBackup,
  getBackupDownload,
  listBackups,
  restoreBackup,
} from "../services/backupService.js";
import { latestOffsiteBackupStatus } from "../services/offsiteBackupService.js";
import { offsiteBackupRuntimeStatus } from "../services/offsiteBackupScheduler.js";

export async function getUsers(req, res) {
  const query = adminUserQuerySchema.parse(req.query);
  const result = await listManagedUsers(query);
  res.json(query.page ? result : { users: result });
}

export async function createUser(req, res) {
  const input = createManagedUserSchema.parse(req.body);
  const user = await createManagedUser(
    requestAuditContext(req),
    input,
    resolveClientOrigin(req),
  );
  res.status(201).json({
    message: user.invitationSent
      ? "User account created and secure Clerk invitation sent."
      : "User account created successfully.",
    user,
  });
}

export async function updateUserStatus(req, res) {
  const { id } = adminIdSchema.parse(req.params);
  const { status } = updateUserStatusSchema.parse(req.body);
  const user = await updateManagedUserStatus(
    requestAuditContext(req),
    id,
    status,
  );
  res.json({ message: "User status updated.", user });
}

export async function assignUserRole(req, res) {
  const { id } = adminIdSchema.parse(req.params);
  const input = assignUserRoleSchema.parse(req.body);
  const user = await assignManagedUserRole(requestAuditContext(req), id, input);
  res.json({ message: "User role assigned successfully.", user });
}

export async function recoverUserMfa(req, res) {
  const { id } = adminIdSchema.parse(req.params);
  const { reason, verifierEmail } = recoverUserMfaSchema.parse(req.body);
  const result = await recoverManagedUserMfa(
    requestAuditContext(req),
    id,
    reason,
    verifierEmail,
  );
  res.json({
    message: "The user's MFA methods were reset and active sessions revoked.",
    ...result,
  });
}

export async function getPermissions(_req, res) {
  const matrix = await getAccessMatrix();
  res.json(matrix);
}

export async function updatePermissions(req, res) {
  const { roleCode } = roleCodeParamSchema.parse(req.params);
  const { permissionCodes } = updateRolePermissionsSchema.parse(req.body);
  const updated = await updateRoleAccess(
    requestAuditContext(req),
    roleCode,
    permissionCodes,
  );
  res.json({
    message: "Role privileges updated successfully.",
    permissionCodes: updated,
  });
}

export async function getServicePriceRules(_req, res) {
  const priceRules = await listServicePriceRules();
  res.json({ priceRules });
}

export async function createPriceRule(req, res) {
  const input = createServicePriceRuleSchema.parse(req.body);
  const priceRule = await createServicePriceRule(requestAuditContext(req), input);
  res.status(201).json({
    message: "Service price rule created successfully.",
    priceRule,
  });
}

export async function updatePriceRule(req, res) {
  const { id } = adminIdSchema.parse(req.params);
  const input = updateServicePriceRuleSchema.parse(req.body);
  const priceRule = await updateServicePriceRule(
    requestAuditContext(req),
    id,
    input,
  );
  res.json({
    message: "Service price rule updated successfully.",
    priceRule,
  });
}

export async function getAuditTrail(req, res) {
  const query = auditTrailQuerySchema.parse(req.query);
  const [auditTrails, filters] = await Promise.all([
    listAuditTrails(query),
    listAuditTrailFilters(),
  ]);
  res.json({ auditTrails, filters });
}

export async function getBackups(_req, res) {
  const backups = await listBackups();
  res.json({ backups });
}

export async function getOffsiteBackupStatus(_req, res) {
  const status = await latestOffsiteBackupStatus();
  res.json({ ...status, ...offsiteBackupRuntimeStatus() });
}

export async function makeBackup(req, res) {
  const backup = await createBackup(requestAuditContext(req));
  res.status(201).json({
    message: "Backup created successfully.",
    backup,
  });
}

export async function downloadBackup(req, res) {
  const { id } = adminIdSchema.parse(req.params);
  const backup = await getBackupDownload(id);
  res.attachment(backup.fileName);
  res.type("application/octet-stream");
  await pipeline(createReadStream(backup.storagePath), res);
}

export async function restoreDatabaseBackup(req, res) {
  const { id } = adminIdSchema.parse(req.params);
  restoreBackupSchema.parse(req.body);
  const backup = await restoreBackup(requestAuditContext(req), id);
  res.json({
    message: "Database restored successfully.",
    backup,
  });
}

export async function archiveUserAccount(req, res) {
  const { id } = adminIdSchema.parse(req.params);
  const { reason } = archiveUserSchema.parse(req.body);
  const archive = await archiveUser(requestAuditContext(req), id, reason);
  res.json({ message: "User account archived.", archive });
}

export async function getArchives(req, res) {
  const query = archivePageQuerySchema.parse(req.query);
  res.json(await listArchives(query));
}

export async function restoreArchivedUser(req, res) {
  const { id } = adminIdSchema.parse(req.params);
  const result = await restoreArchive(requestAuditContext(req), id);
  res.json({
    // The Archives page holds more than accounts; do not name one type here.
    message: "Archive restored.",
    ...result,
  });
}
