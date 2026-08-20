import { api } from "./api.js";

export async function getManagedUsers(filters = {}) {
  const response = await api.get("/admin/users", { params: filters });
  return response.data.users;
}

export async function createManagedUser(user) {
  const response = await api.post("/admin/users", user);
  return response.data.user;
}

export async function updateManagedUserStatus(userId, status) {
  const response = await api.patch(`/admin/users/${userId}/status`, {
    status,
  });
  return response.data.user;
}

export async function assignManagedUserRole(userId, payload) {
  const response = await api.patch(`/admin/users/${userId}/role`, payload);
  return response.data.user;
}

export async function archiveManagedUser(userId, reason) {
  const response = await api.post(`/admin/users/${userId}/archive`, {
    reason,
  });
  return response.data.archive;
}

export async function getAccessMatrix() {
  const response = await api.get("/admin/permissions");
  return response.data;
}

export async function updateRolePermissions(roleCode, permissionCodes) {
  const response = await api.put(`/admin/permissions/${roleCode}`, {
    permissionCodes,
  });
  return response.data.permissionCodes;
}

export async function getServicePriceRules() {
  const response = await api.get("/admin/price-rules");
  return response.data.priceRules;
}

export async function createServicePriceRule(priceRule) {
  const response = await api.post("/admin/price-rules", priceRule);
  return response.data.priceRule;
}

export async function updateServicePriceRule(priceRuleId, priceRule) {
  const response = await api.put(`/admin/price-rules/${priceRuleId}`, priceRule);
  return response.data.priceRule;
}

export async function getAuditTrail(filters = {}) {
  const response = await api.get("/admin/audit-trail", {
    params: filters,
  });
  return response.data.auditTrails;
}

export async function getBackups() {
  const response = await api.get("/admin/backups");
  return response.data.backups;
}

export async function createBackup() {
  const response = await api.post("/admin/backups");
  return response.data.backup;
}

export async function downloadBackup(backup) {
  const response = await api.get(`/admin/backups/${backup.id}/download`, {
    responseType: "blob",
  });
  const url = URL.createObjectURL(response.data);
  const link = document.createElement("a");
  link.href = url;
  link.download = backup.fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function restoreDatabaseBackup(backupId, confirmation) {
  const response = await api.post(`/admin/backups/${backupId}/restore`, {
    confirmation,
  });
  return response.data.backup;
}

export async function getArchives() {
  const response = await api.get("/admin/archives");
  return response.data.archives;
}

export async function restoreArchive(archiveId) {
  const response = await api.patch(`/admin/archives/${archiveId}/restore`);
  return response.data;
}
