import { z } from "zod";
import { auditCategories, auditOutcomes } from "../../../../shared/audit.js";
import { normalizeDoctorSpecialization } from "../utils/doctorSpecialization.js";
import { personnelFieldSchema } from "./personnelSchemas.js";

const passwordSchema = z
  .string()
  .min(8, "Password must contain at least 8 characters.")
  .regex(/[a-z]/, "Password must contain a lowercase letter.")
  .regex(/[A-Z]/, "Password must contain an uppercase letter.")
  .regex(/[0-9]/, "Password must contain a number.");

const optionalText = (maximum) =>
  z.string().trim().max(maximum).optional().or(z.literal(""));

const optionalUuid = z.string().uuid().optional().or(z.literal(""));
export const adminUserQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(50).optional(),
  search: optionalText(100),
  role: z
    .enum(["PATIENT", "DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF", "ADMIN"])
    .optional()
    .or(z.literal("")),
  status: z
    .enum(["ACTIVE", "INACTIVE", "SUSPENDED", "ARCHIVED"])
    .optional()
    .or(z.literal("")),
});

export const createManagedUserSchema = z
  .object({
    role: z.enum(["DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF", "ADMIN"]),
    email: z.string().trim().toLowerCase().email(),
    password: passwordSchema.optional().or(z.literal("")),
    firstName: personnelFieldSchema("firstName", true),
    middleName: personnelFieldSchema("middleName"),
    lastName: personnelFieldSchema("lastName", true),
    suffix: personnelFieldSchema("suffix"),
    contactNumber: personnelFieldSchema("contactNumber", true),
    employeeNumber: optionalText(50),
    position: optionalText(100),
    licenseNumber: optionalText(100),
    specialization: optionalText(150).transform(normalizeDoctorSpecialization),
    subSpecialization: z.string().trim().max(150).nullable().optional(),
    roomNumber: personnelFieldSchema("roomNumber"),
    assignedDoctorId: optionalUuid,
  })
  .superRefine((input, context) => {
    if (input.role === "DOCTOR") {
      if (!input.licenseNumber) {
        context.addIssue({
          code: "custom",
          path: ["licenseNumber"],
          message: "A doctor license number is required.",
        });
      }
      if (!input.specialization) {
        context.addIssue({
          code: "custom",
          path: ["specialization"],
          message: "A doctor specialization is required.",
        });
      }
    }

    if (
      ["DOCTOR_SECRETARY", "OPD_STAFF", "ADMIN"].includes(input.role) &&
      !input.employeeNumber
    ) {
      context.addIssue({
        code: "custom",
        path: ["employeeNumber"],
        message: "An employee number is required.",
      });
    }

    if (input.role === "DOCTOR_SECRETARY" && !input.assignedDoctorId) {
      context.addIssue({
        code: "custom",
        path: ["assignedDoctorId"],
        message: "Select the doctor this secretary supports.",
      });
    }
  });

export const updateUserStatusSchema = z.object({
  status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED"]),
});

export const assignUserRoleSchema = z
  .object({
    role: z.enum(["DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF"]),
    firstName: personnelFieldSchema("firstName"),
    middleName: personnelFieldSchema("middleName"),
    lastName: personnelFieldSchema("lastName"),
    suffix: personnelFieldSchema("suffix"),
    contactNumber: personnelFieldSchema("contactNumber"),
    employeeNumber: optionalText(50),
    position: optionalText(100),
    licenseNumber: optionalText(100),
    specialization: optionalText(150).transform(normalizeDoctorSpecialization),
    subSpecialization: z.string().trim().max(150).nullable().optional(),
    roomNumber: personnelFieldSchema("roomNumber"),
    assignedDoctorId: optionalUuid,
  });

export const updateRolePermissionsSchema = z.object({
  permissionCodes: z.array(z.string().trim().min(1).max(100)).max(50),
});

export const auditTrailQuerySchema = z.object({
  action: optionalText(100),
  entityType: optionalText(100),
  exact: z.enum(["true"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.uuid().optional(),
  category: z.enum(auditCategories.map(item => item.value)).optional(),
  outcome: z.enum(auditOutcomes).optional(),
  actorRole: z.enum(["PATIENT", "DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF", "ADMIN"]).optional(),
  dateFrom: z.iso.date().optional(),
  dateTo: z.iso.date().optional(),
}).refine(value => !value.dateFrom || !value.dateTo || value.dateTo >= value.dateFrom,
  { path: ["dateTo"], message: "End date cannot be earlier than start date." });

export const archiveUserSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export const archivePageQuerySchema = z.object({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const recoverUserMfaSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, "Record how the user's identity was verified.")
    .max(500),
  verifierEmail: z.string().trim().toLowerCase().email().max(255).optional(),
});

const servicePriceRuleFields = {
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{2,50}$/, "Use 2-50 letters, numbers, hyphens, or underscores."),
  category: z.enum(["APPOINTMENT", "MEDICAL_REQUEST"]).optional(),
  name: z.string().trim().min(2).max(150),
  description: optionalText(500),
  amount: z.coerce.number().positive().max(1_000_000),
  isActive: z.boolean().default(true),
};

export const createServicePriceRuleSchema = z.object(servicePriceRuleFields);

export const updateServicePriceRuleSchema = z.object({
  ...servicePriceRuleFields,
  code: servicePriceRuleFields.code.optional(),
  name: servicePriceRuleFields.name.optional(),
  amount: servicePriceRuleFields.amount.optional(),
  isActive: z.boolean().optional(),
});

export const restoreBackupSchema = z.object({
  confirmation: z.literal("RESTORE E-OPD DATABASE", {
    error: "Type RESTORE E-OPD DATABASE to confirm the restore.",
  }),
});

export const deleteBackupsSchema = z.object({
  backupIds: z.array(z.uuid()).min(1, "Select at least one backup.").max(100)
    .transform(ids => [...new Set(ids)]),
});

export const hospitalSnapshotParamSchema = z.object({
  snapshotId: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-[a-f0-9-]{36}$/),
});

export const hospitalRehearsalSchema = z.object({
  source: z.enum(["local", "b2"]),
}).strict();

export const hospitalProductionRestoreSchema = z.object({
  source: z.enum(["local", "b2"]),
  confirmation: z.string().min(1).max(100),
}).strict();

export const hospitalRecoveryDecisionSchema = z.object({
  restoreId: z.uuid(),
  decision: z.enum(["reopen", "rollback"]),
  acknowledgeRecovery: z.boolean().default(false),
}).strict();

export const hospitalBackupQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
});

export const adminIdSchema = z.object({
  id: z.string().uuid(),
});

export const roleCodeParamSchema = z.object({
  roleCode: z.enum(["PATIENT", "DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF", "ADMIN"]),
});
