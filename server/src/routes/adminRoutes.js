import { Router } from "express";
import {
  assignUserRole,
  archiveUserAccount,
  createUser,
  createPriceRule,
  downloadBackup,
  getArchives,
  getAuditTrail,
  getBackups,
  getPermissions,
  getServicePriceRules,
  getUsers,
  makeBackup,
  restoreDatabaseBackup,
  restoreArchivedUser,
  updatePriceRule,
  updatePermissions,
  updateUserStatus,
} from "../controllers/adminController.js";
import {
  authenticate,
  authorizePermission,
  authorizeRoles,
} from "../middleware/auth.js";

export const adminRouter = Router();

adminRouter.use(authenticate, authorizeRoles("ADMIN"));
adminRouter.get("/users", authorizePermission("MANAGE_USERS"), getUsers);
adminRouter.post("/users", authorizePermission("MANAGE_USERS"), createUser);
adminRouter.patch(
  "/users/:id/status",
  authorizePermission("MANAGE_USERS"),
  updateUserStatus,
);
adminRouter.patch(
  "/users/:id/role",
  authorizePermission("MANAGE_USERS"),
  assignUserRole,
);
adminRouter.post(
  "/users/:id/archive",
  authorizePermission("MANAGE_ARCHIVES"),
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
  updatePermissions,
);

adminRouter.get(
  "/price-rules",
  authorizePermission("MANAGE_PRICE_RULES"),
  getServicePriceRules,
);
adminRouter.post(
  "/price-rules",
  authorizePermission("MANAGE_PRICE_RULES"),
  createPriceRule,
);
adminRouter.put(
  "/price-rules/:id",
  authorizePermission("MANAGE_PRICE_RULES"),
  updatePriceRule,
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
adminRouter.post(
  "/backups",
  authorizePermission("MANAGE_BACKUPS"),
  makeBackup,
);
adminRouter.get(
  "/backups/:id/download",
  authorizePermission("MANAGE_BACKUPS"),
  downloadBackup,
);
adminRouter.post(
  "/backups/:id/restore",
  authorizePermission("MANAGE_BACKUPS"),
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
  restoreArchivedUser,
);
