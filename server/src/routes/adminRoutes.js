import { Router } from "express";
import { getAdminFeedback, moderatePatientFeedback } from "../controllers/patientFeedbackController.js";
import {
  getHospitalBackups, getHospitalBackupRetention, makeHospitalBackup,
  retryHospitalBackup, testHospitalRestore,
  beginHospitalRestore, getHospitalRecoveryStatus, decideHospitalRecovery,
} from "../controllers/hospitalBackupController.js";
import {
  assignUserRole,
  archiveUserAccount,
  createUser,
  deleteSelectedBackups,
  downloadBackup,
  getArchives,
  getAuditTrail,
  getBackups,
  getOffsiteBackupStatus,
  getPermissions,
  getUsers,
  makeBackup,
  recoverUserMfa,
  restoreDatabaseBackup,
  restoreArchivedUser,
  updatePermissions,
  updateUserStatus,
} from "../controllers/adminController.js";
import {
  authenticate,
  authorizePermission,
  authorizeRoles,
  requireReverification,
} from "../middleware/auth.js";
import {
  addSpecialization, addSubSpecialization, removeSpecialization, removeSubSpecialization,
} from "../controllers/doctorSpecializationController.js";

export const adminRouter = Router();

adminRouter.use(authenticate, authorizeRoles("ADMIN"));
adminRouter.get("/backups/hospital", authorizePermission("MANAGE_BACKUPS"), getHospitalBackups);
adminRouter.get("/backups/hospital/restore/status", authorizePermission("MANAGE_BACKUPS"), getHospitalRecoveryStatus);
adminRouter.post("/backups/hospital/restore/decision", authorizePermission("MANAGE_BACKUPS"), requireReverification, decideHospitalRecovery);
adminRouter.post("/backups/hospital", authorizePermission("MANAGE_BACKUPS"), requireReverification, makeHospitalBackup);
adminRouter.post("/backups/hospital/:snapshotId/retry", authorizePermission("MANAGE_BACKUPS"), requireReverification, retryHospitalBackup);
adminRouter.post("/backups/hospital/:snapshotId/rehearse", authorizePermission("MANAGE_BACKUPS"), requireReverification, testHospitalRestore);
adminRouter.post("/backups/hospital/:snapshotId/restore", authorizePermission("MANAGE_BACKUPS"), requireReverification, beginHospitalRestore);
adminRouter.get("/backups/hospital/:snapshotId/retention", authorizePermission("MANAGE_BACKUPS"), getHospitalBackupRetention);
adminRouter.get("/feedback", authorizePermission("MANAGE_PATIENT_FEEDBACK"), getAdminFeedback);
adminRouter.patch("/feedback/:id", authorizePermission("MANAGE_PATIENT_FEEDBACK"), requireReverification, moderatePatientFeedback);
adminRouter.post("/specializations", authorizePermission("MANAGE_USERS"), requireReverification, addSpecialization);
adminRouter.delete("/specializations/:name", authorizePermission("MANAGE_USERS"), requireReverification, removeSpecialization);
adminRouter.post("/specializations/:specialization/sub-specializations", authorizePermission("MANAGE_USERS"), requireReverification, addSubSpecialization);
adminRouter.delete("/specializations/:specialization/sub-specializations/:name", authorizePermission("MANAGE_USERS"), requireReverification, removeSubSpecialization);
adminRouter.get("/users", authorizePermission("MANAGE_USERS"), getUsers);
adminRouter.post(
  "/users",
  authorizePermission("MANAGE_USERS"),
  createUser,
);
adminRouter.patch(
  "/users/:id/status",
  authorizePermission("MANAGE_USERS"),
  requireReverification,
  updateUserStatus,
);
adminRouter.patch(
  "/users/:id/role",
  authorizePermission("MANAGE_USERS"),
  requireReverification,
  assignUserRole,
);
adminRouter.post(
  "/users/:id/mfa-recovery",
  authorizePermission("MANAGE_USERS"),
  requireReverification,
  recoverUserMfa,
);
adminRouter.post(
  "/users/:id/archive",
  authorizePermission("MANAGE_ARCHIVES"),
  requireReverification,
  archiveUserAccount,
);

adminRouter.get(
  "/permissions",
  authorizePermission("MANAGE_ACCESS_PRIVILEGES"),
  getPermissions,
);
adminRouter.put(
  "/permissions/:roleCode",
  authorizePermission("MANAGE_ACCESS_PRIVILEGES"),
  requireReverification,
  updatePermissions,
);

adminRouter.get(
  "/audit-trail",
  authorizePermission("VIEW_AUDIT_TRAIL"),
  getAuditTrail,
);

adminRouter.get(
  "/backups",
  authorizePermission("MANAGE_BACKUPS"),
  getBackups,
);
adminRouter.get(
  "/backups/offsite-status",
  authorizePermission("MANAGE_BACKUPS"),
  getOffsiteBackupStatus,
);
adminRouter.post(
  "/backups",
  authorizePermission("MANAGE_BACKUPS"),
  requireReverification,
  makeBackup,
);
adminRouter.delete(
  "/backups",
  authorizePermission("MANAGE_BACKUPS"),
  requireReverification,
  deleteSelectedBackups,
);
adminRouter.get(
  "/backups/:id/download",
  authorizePermission("MANAGE_BACKUPS"),
  requireReverification,
  downloadBackup,
);
adminRouter.post(
  "/backups/:id/restore",
  authorizePermission("MANAGE_BACKUPS"),
  requireReverification,
  restoreDatabaseBackup,
);

adminRouter.get(
  "/archives",
  authorizePermission("MANAGE_ARCHIVES"),
  getArchives,
);
adminRouter.patch(
  "/archives/:id/restore",
  authorizePermission("MANAGE_ARCHIVES"),
  requireReverification,
  restoreArchivedUser,
);
