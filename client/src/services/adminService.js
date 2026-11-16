import { api } from "./api.js";

export async function getManagedUsers(filters = {}) {
  const response = await api.get("/admin/users", { params: filters });
  return filters.page ? response.data : response.data.users;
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

export async function recoverManagedUserMfa(userId, reason, verifierEmail) {
  const response = await api.post(`/admin/users/${userId}/mfa-recovery`, {
    reason,
    verifierEmail,
  });
  return response.data;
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

export async function getAuditTrail(filters = {}) {
  const response = await api.get("/admin/audit-trail", {
    params: filters,
  });
  return response.data;
}

export async function getBackups() {
  const response = await api.get("/admin/backups");
  return response.data.backups;
}

export async function getHospitalBackups(page = 1) {
  return (await api.get("/admin/backups/hospital", { params: { page } })).data;
}

export async function createHospitalBackup() {
  return (await api.post("/admin/backups/hospital")).data.operation;
}

export async function retryHospitalBackup(snapshotId) {
  return (await api.post(`/admin/backups/hospital/${snapshotId}/retry`)).data.operation;
}

export async function testHospitalRestore(snapshotId, source) {
  return (await api.post(`/admin/backups/hospital/${snapshotId}/rehearse`, { source })).data.operation;
}

export async function getHospitalBackupRetention(snapshotId) {
  return (await api.get(`/admin/backups/hospital/${snapshotId}/retention`)).data;
}

export async function restoreHospitalProduction(snapshotId, source, confirmation) {
  return (await api.post(`/admin/backups/hospital/${snapshotId}/restore`, { source, confirmation })).data.operation;
}

export async function decideHospitalRecovery(restoreId, decision, acknowledgeRecovery) {
  return (await api.post("/admin/backups/hospital/restore/decision", { restoreId, decision, acknowledgeRecovery },
    { timeout: 10 * 60 * 1000 })).data;
}

export async function createBackup() {
  const response = await api.post("/admin/backups");
  return response.data.backup;
}

export async function deleteBackups(backupIds) {
  const response = await api.delete("/admin/backups", { data: { backupIds } });
  return response.data;
}

export async function downloadBackup(backup) {
  const response = await api.get(`/admin/backups/${backup.id}/download`, {
    responseType: "blob",
  });
  return { blob: response.data, fileName: backup.fileName };
}

export async function restoreDatabaseBackup(backupId, confirmation) {
  const response = await api.post(`/admin/backups/${backupId}/restore`, {
    confirmation,
  });
  return response.data.backup;
}

export async function getArchives(cursor = null) {
  const response = await api.get("/admin/archives", {
    params: { limit: 50, ...(cursor ? { cursor } : {}) },
  });
  return response.data;
}

export async function restoreArchive(archiveId) {
  const response = await api.patch(`/admin/archives/${archiveId}/restore`);
  return response.data;
}
