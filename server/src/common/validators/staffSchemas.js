import { z } from "zod";
import { personnelProfileFields } from "./personnelSchemas.js";
import {
  walkInVisitBaseSchema,
  withWalkInRefinements,
} from "./walkInSchemas.js";

const optionalText = (maximum) =>
  z.string().trim().max(maximum).optional().or(z.literal(""));

export const staffScheduleQuerySchema = z.object({
  date: z.string().date(),
});

export const staffDoctorQuerySchema = z.object({
  date: z.string().date().optional(),
  bookingPath: z.enum(["SCHEDULE", "APPOINTMENT"]).optional(),
}).refine((query) => Boolean(query.date) === Boolean(query.bookingPath), {
  path: ["date"],
  message: "Choose both a date and a booking method.",
});

export const patientSearchSchema = z.object({
  summary: z.enum(["true", "false"]).optional(),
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

export const attendanceReviewReasonSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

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
  view: z.enum(["ACTIVE", "HISTORY"]).optional(),
  date: z.string().date().optional(),
  doctorId: z.string().uuid().optional(),
  specialization: optionalText(100),
  source: z.enum(["ONLINE", "WALK_IN"]).optional(),
  bookingPath: z.enum(["APPOINTMENT", "SCHEDULE"]).optional(),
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

export const queueQuerySchema = z.object({
  date: z.string().date().optional(),
  doctorId: z.string().uuid().optional(),
});

export const staffVisitDateQuerySchema = staffAppointmentQuerySchema
  .omit({ date: true, cursor: true, limit: true, summary: true })
  .extend({ view: z.enum(["APPOINTMENTS", "QUEUE", "HISTORY"]) });

export const staffVisitMonitorQueueQuerySchema = queueQuerySchema.extend({
  specialization: optionalText(100),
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

export const resendPatientInvitationSchema = z.union([
  z.object({}).strict(),
  z.object({
    email: z.string().trim().email().max(255).transform((value) => value.toLowerCase()),
    physicalIdChecked: z.literal(true),
    emailConfirmed: z.literal(true),
  }).strict(),
]);

export const pendingClaimParamsSchema = z.object({
  id: z.string().uuid(),
  claimId: z.string().uuid(),
});

export const staffProfileSchema = z.object({
  ...personnelProfileFields,
});

export const recordClaimQuerySchema = z.object({
  status: z
    .enum(["PENDING", "HISTORY", "APPROVED", "REJECTED", "DISMISSED", "ALL"])
    .optional(),
  search: z.string().trim().max(100).optional(),
  pageSize: z.coerce.number().int().min(1).max(50).optional(),
  cursor: z.string().min(1).max(512).optional(),
}).refine((query) => !query.cursor || query.pageSize, {
  path: ["pageSize"],
  message: "A page size is required with a cursor.",
});

export const recordLinkQuerySchema = z.object({
  status: z.enum(["PENDING", "HISTORY"]).default("PENDING"),
  search: z.string().trim().max(100).optional(),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
  cursor: z.string().min(1).max(1024).optional(),
});

export const reviewDuplicateFlagSchema = z.object({
  decision: z.enum(["DIFFERENT_PATIENTS", "DUPLICATE_NEEDS_CORRECTION"]),
  physicalIdChecked: z.literal(true),
  note: z.string().trim().min(3).max(500),
}).strict();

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
