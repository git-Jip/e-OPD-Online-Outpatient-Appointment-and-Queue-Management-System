export const systemRoles = [
  { code: "PATIENT", name: "Patient" },
  { code: "DOCTOR", name: "Doctor" },
  { code: "DOCTOR_SECRETARY", name: "Secretary" },
  { code: "OPD_STAFF", name: "OPD Staff" },
  { code: "ADMIN", name: "Administrator" },
];

export const permissionDefinitions = [
  {
    code: "MANAGE_PATIENT_FEEDBACK",
    name: "Manage patient feedback",
    description: "Review and publish consented patient booking feedback.",
  },
  {
    code: "PATIENT_PORTAL_ACCESS",
    name: "Patient portal access",
    description: "Use patient profile, appointment, and queue features.",
  },
  {
    code: "DOCTOR_MODULE_ACCESS",
    name: "Doctor module access",
    description:
      "Use doctor and secretary schedules, appointments, queues, priorities, and billing features.",
  },
  {
    code: "OPD_OPERATIONS_ACCESS",
    name: "OPD operations access",
    description:
      "Use OPD patient intake, walk-in registration, appointments, and reports.",
  },
  {
    code: "MANAGE_USERS",
    name: "Manage users",
    description: "Create personnel accounts and change account status.",
  },
  {
    code: "MANAGE_ACCESS_PRIVILEGES",
    name: "Manage access privileges",
    description: "Configure role-based access privileges.",
  },
  {
    code: "VIEW_AUDIT_TRAIL",
    name: "View audit trail",
    description: "Review administrator and system activity.",
  },
  {
    code: "MANAGE_BACKUPS",
    name: "Manage backups",
    description: "Create, download, and restore encrypted database backups.",
  },
  {
    code: "MANAGE_ARCHIVES",
    name: "Manage archives",
    description: "Archive and restore user accounts.",
  },
  {
    code: "MANAGE_PRICE_RULES",
    name: "Manage price rules",
    description: "Create and update prices for an assigned doctor.",
  },
  {
    /* Separate from OPD_OPERATIONS_ACCESS on purpose. Approving a link hands a
       patient's whole visit history to a login, which is a different order of
       decision from registering a walk-in -- and keeping it separate lets an
       administrator withdraw it without shutting down OPD operations. */
    code: "PATIENT_RECORD_CLAIM_REVIEW",
    name: "Review patient record link requests",
    description:
      "Verify a patient's identity at the counter and link an existing hospital record to their online account.",
  },
  {
    /* Separate for the same reason as the permission above. Hiding a patient
       from the directory touches no clinical data and no account, but it does
       decide who the front desk can still see -- so an administrator has to be
       able to withdraw it on its own, without closing a secretary out of the
       doctor module or a clerk out of OPD operations. */
    code: "ARCHIVE_PATIENT_DIRECTORY",
    name: "Archive patients from the directory",
    description:
      "Hide a patient from the patient directory and restore them again, without changing their account, visits, or bills.",
  },
];

export const requiredAdminPermissions = [
  "MANAGE_USERS",
  "MANAGE_ACCESS_PRIVILEGES",
  "VIEW_AUDIT_TRAIL",
  "MANAGE_BACKUPS",
  "MANAGE_ARCHIVES",
];

export const defaultRolePermissions = {
  PATIENT: ["PATIENT_PORTAL_ACCESS"],
  DOCTOR: ["DOCTOR_MODULE_ACCESS"],
  DOCTOR_SECRETARY: ["DOCTOR_MODULE_ACCESS", "ARCHIVE_PATIENT_DIRECTORY", "MANAGE_PRICE_RULES"],
  OPD_STAFF: [
    "OPD_OPERATIONS_ACCESS",
    "PATIENT_RECORD_CLAIM_REVIEW",
    "ARCHIVE_PATIENT_DIRECTORY",
  ],
  ADMIN: [
    "MANAGE_PATIENT_FEEDBACK",
    "PATIENT_PORTAL_ACCESS",
    "DOCTOR_MODULE_ACCESS",
    "OPD_OPERATIONS_ACCESS",
    "PATIENT_RECORD_CLAIM_REVIEW",
    ...requiredAdminPermissions,
  ],
};

export async function ensureSystemRoles() {
  const { prisma } = await import("../config/prisma.js");
  const existingRoles = new Set((await prisma.role.findMany({ select: { code: true } })).map(role => role.code));
  const existingPermissions = new Set((await prisma.permission.findMany({ select: { code: true } })).map(permission => permission.code));
  for (const role of systemRoles) {
    await prisma.role.upsert({
      where: { code: role.code },
      update: { name: role.name },
      create: role,
    });
  }

  for (const permission of permissionDefinitions) {
    await prisma.permission.upsert({
      where: { code: permission.code },
      update: {
        name: permission.name,
        description: permission.description,
      },
      create: permission,
    });
  }

  const [roles, permissions] = await Promise.all([
    prisma.role.findMany(),
    prisma.permission.findMany(),
  ]);
  const roleByCode = new Map(roles.map((role) => [role.code, role]));
  const permissionByCode = new Map(
    permissions.map((permission) => [permission.code, permission]),
  );

  for (const [roleCode, permissionCodes] of Object.entries(
    defaultRolePermissions,
  )) {
    const role = roleByCode.get(roleCode);
    for (const permissionCode of permissionCodes) {
      // Startup must not restore grants deliberately withdrawn by administrators.
      if (existingRoles.has(roleCode) && existingPermissions.has(permissionCode)) continue;
      const permission = permissionByCode.get(permissionCode);
      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: role.id,
            permissionId: permission.id,
          },
        },
        update: {},
        create: {
          roleId: role.id,
          permissionId: permission.id,
        },
      });
    }
  }

  const pricePermission = permissionByCode.get("MANAGE_PRICE_RULES");
  await prisma.rolePermission.deleteMany({
    where: {
      permissionId: pricePermission.id,
      roleId: { not: roleByCode.get("DOCTOR_SECRETARY").id },
    },
  });
}
