import { z } from "zod";
import {
  walkInVisitBaseSchema,
  withWalkInRefinements,
} from "./walkInSchemas.js";

const optionalText = (maximum) =>
  z.string().trim().max(maximum).optional().or(z.literal(""));

export const patientSearchSchema = z.object({
  search: z.string().trim().max(100).optional().or(z.literal("")),
  doctorId: z.string().uuid().optional().or(z.literal("")),
  view: z.enum(["ACTIVE", "ARCHIVED"]).optional(),
  pageSize: z.coerce.number().int().min(1).max(50).optional(),
  cursor: z.string().min(1).max(512).optional(),
}).refine((query) => !query.cursor || query.pageSize, {
  path: ["pageSize"],
  message: "A page size is required with a cursor.",
});

export { archivePatientSchema } from "./doctorModuleSchemas.js";

export const escalateRecordClaimSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export const walkInRegistrationSchema = withWalkInRefinements(
  walkInVisitBaseSchema.extend({
    doctorId: z.string().uuid(),
    invitePatient: z.boolean().optional().default(false),
    inviteEmail: z.string().trim().email().max(255).optional().or(z.literal("")),
  }),
).refine((input) => !input.invitePatient || Boolean(input.inviteEmail), {
  path: ["inviteEmail"],
  message: "Enter the patient's email to send an invitation.",
});

export const staffAppointmentQuerySchema = z.object({
  date: z.string().date().optional(),
  doctorId: z.string().uuid().optional(),
  specialization: optionalText(100),
  source: z.enum(["ONLINE", "WALK_IN"]).optional(),
  patient: optionalText(100),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(300).default(300),
  summary: z.enum(["true"]).optional(),
  status: z
    .enum([
      "PENDING",
      "REJECTED",
      "CONFIRMED",
      "CHECKED_IN",
      "IN_QUEUE",
      "IN_CONSULTATION",
      "COMPLETED",
      "CANCELLED",
      "NO_SHOW",
      "EXPIRED",
    ])
    .optional(),
});

export const processAppointmentSchema = z
  .object({
    status: z.enum(["CHECKED_IN", "CANCELLED"]),
    cancellationReason: optionalText(500),
  })
  .refine(
    (input) =>
      input.status !== "CANCELLED" ||
      (input.cancellationReason?.trim().length ?? 0) >= 3,
    {
      path: ["cancellationReason"],
      message: "A reason is required.",
    },
  );

export const queueQuerySchema = z.object({
  date: z.string().date().optional(),
  doctorId: z.string().uuid().optional(),
});

export const queueStatusSchema = z.object({
  status: z.enum(["CALLED", "SERVING", "COMPLETED", "SKIPPED", "CANCELLED"]),
});

export const queueSessionStatusSchema = z.object({
  status: z.enum(["OPEN", "PAUSED", "CLOSED"]),
});

export const createPriorityRequestSchema = z.object({
  queueEntryId: z.string().uuid(),
  category: z.enum([
    "SENIOR_CITIZEN",
    "PERSON_WITH_DISABILITY",
    "PREGNANT",
  ]),
});

export const priorityQuerySchema = z.object({
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
  date: z.string().date().optional(),
});

export const verifyPrioritySchema = z
  .object({
    status: z.enum(["APPROVED", "REJECTED"]),
    verificationNote: optionalText(500),
  })
  .refine(
    (input) =>
      input.status !== "REJECTED" ||
      (input.verificationNote?.trim().length ?? 0) >= 3,
    {
      path: ["verificationNote"],
      message: "Add a note explaining why the request was rejected.",
    },
  );

export const staffIdSchema = z.object({
  id: z.string().uuid(),
});

export const pendingClaimParamsSchema = z.object({
  id: z.string().uuid(),
  claimId: z.string().uuid(),
});

export const staffProfileSchema = z.object({
  firstName: z.string().trim().min(2).max(100),
  middleName: optionalText(100),
  lastName: z.string().trim().min(2).max(100),
  suffix: optionalText(20),
  email: z.string().trim().toLowerCase().email(),
  contactNumber: z
    .string()
    .trim()
    .regex(/^\+?[0-9]{10,15}$/, "Enter a valid contact number."),
  position: z.string().trim().min(2).max(100),
});

export const recordClaimQuerySchema = z.object({
  status: z
    .enum(["PENDING", "APPROVED", "REJECTED", "DISMISSED", "ALL"])
    .optional(),
});

export const approveRecordClaimSchema = z.object({
  pairingId: z.string().uuid(),
  physicalIdChecked: z.literal(true),
  reviewNote: optionalText(500),
}).strict();

/* A rejection is the only thing the patient is told about the decision, so it
   has to say something. Mirrors the priority-claim rule. */
export const rejectRecordClaimSchema = z.object({
  reviewNote: z
    .string()
    .trim()
    .min(3, "Add a note explaining why the request was rejected.")
    .max(500),
});
