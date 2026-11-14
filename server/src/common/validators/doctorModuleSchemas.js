import { z } from "zod";
import { normalizeDoctorSpecialization } from "../utils/doctorSpecialization.js";
import { personnelFieldSchema, personnelProfileFields } from "./personnelSchemas.js";
import {
  walkInVisitBaseSchema,
  withWalkInRefinements,
} from "./walkInSchemas.js";

/* Built from the shared base WITHOUT a doctorId. Zod strips undeclared keys,
   so a client that posts one has it discarded -- the secretary's assigned
   doctor is resolved server-side and is the only doctor reachable here. The
   final refinement also keeps official first-time patient registration with
   OPD staff. */
export const secretaryWalkInRegistrationSchema = withWalkInRefinements(
  walkInVisitBaseSchema.extend({
    invitePatient: z.never().optional(),
    inviteEmail: z.never().optional(),
  }),
).refine(
  (input) =>
    Boolean(input.existingPatientId) &&
    !input.newPatient &&
    !input.confirmedNewPerson,
  {
    path: ["existingPatientId"],
    message:
      "OPD Staff must register first-time patients. Select an existing patient record.",
  },
);

/* `search` is required with a minimum length on purpose: this endpoint reaches
   outside the secretary's assigned-doctor scope, so it must stay a lookup and
   never become a browsable directory. */
export const walkInPatientSearchSchema = z.object({
  /* Messages are spelled out rather than left to the validator's defaults:
     these surface directly in the UI, and the default text reads like
     "Too small: expected string to have >=2 characters". */
  search: z
    .string()
    .trim()
    .min(2, "Type at least 2 characters to search.")
    .max(100, "Search for a shorter name or number."),
});

const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a valid 24-hour time.");

const optionalTime = timeSchema.optional().or(z.literal(""));
const cancellationReasonRequired = "Enter a cancellation reason.";
export const cancellationReasonSchema = z.string({ error: cancellationReasonRequired })
  .trim()
  .min(1, cancellationReasonRequired)
  .max(500, "Use 500 characters or fewer for the cancellation reason.");
const optionalText = (maximum) =>
  z.string().trim().max(maximum).optional().or(z.literal(""));

export const doctorDiscountRuleSchema = z.object({
  name: z.string().trim().min(1, "Enter a discount name.").max(150).transform((name) => name.replace(/\s+/g, " ")),
  valueType: z.enum(["FIXED_AMOUNT", "PERCENTAGE"]),
  value: z.number().min(0.01, "Enter a discount greater than zero.")
    .max(1_000_000, "Enter a discount of at most PHP 1,000,000.")
    .multipleOf(0.01, "Use at most two decimal places."),
}).refine(({ valueType, value }) => valueType !== "PERCENTAGE" || value <= 100, {
  path: ["value"],
  message: "Enter a percentage of at most 100%.",
});

const scheduleBookingMethodSchema = z.enum([
  "SCHEDULE",
  "APPOINTMENT",
]);

export const doctorScheduleSchema = z
  .object({
    dayOfWeek: z.enum([
      "MONDAY",
      "TUESDAY",
      "WEDNESDAY",
      "THURSDAY",
      "FRIDAY",
      "SATURDAY",
      "SUNDAY",
    ]),
    startTime: timeSchema,
    endTime: timeSchema,
    patientBookingOpensAt: timeSchema.default("06:00"),
    bookingMethod: scheduleBookingMethodSchema.default("SCHEDULE"),
    slotDurationMinutes: z.coerce.number().int().min(10).max(180),
    maxPatients: z.coerce.number().int().min(1).max(20),
    effectiveFrom: z.string().date(),
    effectiveUntil: z
      .string()
      .date()
      .optional()
      .nullable()
      .or(z.literal("")),
    isActive: z.boolean().optional(),
  })
  .refine((input) => input.endTime > input.startTime, {
    path: ["endTime"],
    message: "End time must be later than start time.",
  })
  .refine((input) => {
    if (input.bookingMethod !== "APPOINTMENT") return true;
    const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    return minutes(input.endTime) - minutes(input.startTime) >= input.slotDurationMinutes;
  }, {
    path: ["slotDurationMinutes"],
    message: "Clinic hours must fit at least one complete appointment.",
  })
  .refine(
    (input) =>
      !input.effectiveUntil || input.effectiveUntil >= input.effectiveFrom,
    {
      path: ["effectiveUntil"],
      message: "End date cannot be earlier than the start date.",
    },
  );

export const doctorScheduleBatchSchema = z.object({
  schedules: z.array(doctorScheduleSchema).min(1).max(14),
  replacementToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).superRefine((input, context) => {
  const ranges = new Map();
  input.schedules.forEach((schedule, index) => {
    const range = `${schedule.effectiveFrom}/${schedule.effectiveUntil || ""}`;
    if (ranges.has(schedule.dayOfWeek) && ranges.get(schedule.dayOfWeek) !== range) {
      context.addIssue({ code: "custom", path: ["schedules", index, "effectiveFrom"],
        message: "Use the same effective dates for all sessions on a selected day." });
    }
    ranges.set(schedule.dayOfWeek, range);
  });
});

export const unavailablePeriodSchema = z
  .object({
    exceptionDate: z.string().date(),
    startTime: optionalTime,
    endTime: optionalTime,
    reason: cancellationReasonSchema,
  })
  .refine(
    (input) =>
      (!input.startTime && !input.endTime) ||
      (Boolean(input.startTime) && Boolean(input.endTime)),
    {
      path: ["endTime"],
      message: "Provide both a start and end time, or leave both blank.",
    },
  )
  .refine(
    (input) =>
      !input.startTime || !input.endTime || input.endTime > input.startTime,
    {
      path: ["endTime"],
      message: "End time must be later than start time.",
    },
  );

export const cancelAppointmentsByDateSchema = z.object({
  appointmentDate: z.string().date(),
  scheduleId: z.string().uuid().optional(),
  bookingPath: z.enum(["SCHEDULE", "APPOINTMENT"]).optional(),
  reason: cancellationReasonSchema,
});

export const doctorAppointmentQuerySchema = z.object({
  date: z.string().date().optional(),
  view: z.enum(["HISTORY", "TODAY", "QUEUE_HISTORY", "QUEUE_HISTORY_DAY"]).optional(),
  scope: z.enum(["ACTIVE", "CLOSED"]).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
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
}).refine((query) => !["QUEUE_HISTORY", "QUEUE_HISTORY_DAY"].includes(query.view) || !query.status ||
  ["COMPLETED", "CANCELLED", "REJECTED", "NO_SHOW", "EXPIRED"].includes(query.status), {
  path: ["status"],
  message: "Select a closed visit status for queue history.",
});

export const doctorPatientQuerySchema = z.object({
  search: z.string().trim().max(100).optional().or(z.literal("")),
  records: z.enum(["ALL", "COMPLETED"]).optional(),
  view: z.enum(["ACTIVE", "ARCHIVED"]).optional(),
  pageSize: z.coerce.number().int().min(1).max(50).optional(),
  cursor: z.string().min(1).max(512).optional(),
}).refine((query) => !query.cursor || query.pageSize, {
  path: ["pageSize"],
  message: "A page size is required with a cursor.",
});

/* Same bounds as archiveUserSchema: a reason short enough to be useless is
   worse than none, because it looks like an explanation. */
export const archivePatientSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export const secretaryMedicalRequestQuerySchema = z.object({
  status: z
    .enum([
      "PENDING",
      "IN_REVIEW",
      "READY_FOR_RELEASE",
      "RELEASED",
      "REJECTED",
      "CANCELLED",
    ])
    .optional(),
});

export const secretaryMedicalRequestReviewSchema = z
  .object({
    status: z.literal("REJECTED"),
    rejectionReason: optionalText(500),
  })
  .refine(
    (input) =>
      input.status !== "REJECTED" ||
      input.rejectionReason.trim().length >= 3,
    {
      path: ["rejectionReason"],
      message: "Provide a rejection reason.",
    },
  );

export const doctorCancellationSchema = z.object({
  reason: cancellationReasonSchema,
});

export const doctorAppointmentDiagnosisSchema = z.object({
  diagnosis: z.string().trim().min(3).max(1000).optional(),
  finishConsultation: z.boolean().optional().default(false),
}).refine((input) => input.finishConsultation || input.diagnosis !== undefined, {
  path: ["diagnosis"],
  message: "Enter a diagnosis.",
});

export const secretaryQueueStatusSchema = z.object({
  status: z.enum(["CALLED", "SERVING", "COMPLETED", "SKIPPED", "CANCELLED"]),
  confirmAbsence: z.boolean().optional(),
  reason: cancellationReasonSchema.optional(),
}).refine(input => !input.confirmAbsence || input.status === "SKIPPED", {
  path: ["confirmAbsence"],
  message: "Absence can only be confirmed when marking a no-show.",
}).refine(input => input.status !== "CANCELLED" || Boolean(input.reason), {
  path: ["reason"],
  message: cancellationReasonRequired,
});

export const secretaryQueueNotificationSchema = z.object({
  noticeType: z.enum(["TURN", "NEAR"]),
});

export const secretaryQueueAutoAssignSchema = z.object({
  date: z.string().date(),
});

export const secretaryQueueSessionStatusSchema = z.object({
  status: z.enum(["OPEN", "PAUSED"]),
});

export const secretaryPriorityRequestSchema = z.object({
  queueEntryId: z.string().uuid(),
  category: z.enum([
    "SENIOR_CITIZEN",
    "PERSON_WITH_DISABILITY",
    "PREGNANT",
  ]),
});

export const secretaryPriorityQuerySchema = z.object({
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
  date: z.string().date().optional(),
});

export const secretaryPriorityReviewSchema = z
  .object({
    status: z.enum(["APPROVED", "REJECTED"]),
    verificationNote: optionalText(500),
  });

export const doctorModuleIdSchema = z.object({
  id: z.string().uuid(),
});

export const doctorProfileSchema = z.object({
  ...personnelProfileFields,
  specialization: z.string().trim().min(2).max(150).transform(normalizeDoctorSpecialization),
  subSpecialization: z.string().trim().max(150).nullable().optional(),
  roomNumber: personnelFieldSchema("roomNumber"),
  secretaryName: personnelFieldSchema("secretaryName"),
  secretaryContactNumber: personnelFieldSchema("secretaryContactNumber"),
  bio: personnelFieldSchema("bio"),
  isAcceptingAppointments: z.boolean(),
});

export const secretaryProfileSchema = z.object({
  ...personnelProfileFields,
  position: personnelFieldSchema("position", true),
});
