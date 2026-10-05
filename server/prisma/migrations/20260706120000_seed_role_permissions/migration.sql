INSERT INTO "Role" ("id", "code", "name", "isActive", "createdAt", "updatedAt")
VALUES
  (gen_random_uuid(), 'PATIENT', 'Patient', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'DOCTOR', 'Doctor', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'OPD_STAFF', 'OPD Staff', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'ADMIN', 'Administrator', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO UPDATE
SET "name" = EXCLUDED."name", "isActive" = true, "updatedAt" = CURRENT_TIMESTAMP;

INSERT INTO "Permission" ("id", "code", "name", "description", "createdAt", "updatedAt")
VALUES
  (gen_random_uuid(), 'PATIENT_PORTAL_ACCESS', 'Patient portal access', 'Use patient profile, appointment, and queue features.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'DOCTOR_MODULE_ACCESS', 'Doctor module access', 'Use doctor schedules and appointment monitoring.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'OPD_OPERATIONS_ACCESS', 'OPD operations access', 'Use OPD staff operational features.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'MANAGE_USERS', 'Manage users', 'Create personnel accounts and change account status.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'MANAGE_ACCESS_PRIVILEGES', 'Manage access privileges', 'Configure role-based access privileges.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'VIEW_AUDIT_TRAIL', 'View audit trail', 'Review administrator and system activity.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'MANAGE_BACKUPS', 'Manage backups', 'Create, download, and restore encrypted database backups.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'MANAGE_ARCHIVES', 'Manage archives', 'Archive and restore user accounts.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO UPDATE
SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "updatedAt" = CURRENT_TIMESTAMP;

INSERT INTO "RolePermission" ("roleId", "permissionId", "grantedById", "grantedAt")
SELECT role_record."id", permission_record."id", NULL, CURRENT_TIMESTAMP
FROM (
  VALUES
    ('PATIENT'::"RoleCode", 'PATIENT_PORTAL_ACCESS'),
    ('DOCTOR'::"RoleCode", 'DOCTOR_MODULE_ACCESS'),
    ('OPD_STAFF'::"RoleCode", 'OPD_OPERATIONS_ACCESS'),
    ('ADMIN'::"RoleCode", 'PATIENT_PORTAL_ACCESS'),
    ('ADMIN'::"RoleCode", 'DOCTOR_MODULE_ACCESS'),
    ('ADMIN'::"RoleCode", 'OPD_OPERATIONS_ACCESS'),
    ('ADMIN'::"RoleCode", 'MANAGE_USERS'),
    ('ADMIN'::"RoleCode", 'MANAGE_ACCESS_PRIVILEGES'),
    ('ADMIN'::"RoleCode", 'VIEW_AUDIT_TRAIL'),
    ('ADMIN'::"RoleCode", 'MANAGE_BACKUPS'),
    ('ADMIN'::"RoleCode", 'MANAGE_ARCHIVES')
) AS defaults("roleCode", "permissionCode")
JOIN "Role" role_record ON role_record."code" = defaults."roleCode"
JOIN "Permission" permission_record ON permission_record."code" = defaults."permissionCode"
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
