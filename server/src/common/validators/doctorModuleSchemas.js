import { z } from "zod";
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
const optionalReason = z.string().trim().max(500).optional().or(z.literal(""));
const optionalText = (maximum) =>
  z.string().trim().max(maximum).optional().or(z.literal(""));
const scheduleBookingMethodSchema = z.enum([
  "SCHEDULE",
  "APPOINTMENT",
  "BOTH",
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
  .refine(
    (input) =>
      !input.effectiveUntil || input.effectiveUntil >= input.effectiveFrom,
    {
      path: ["effectiveUntil"],
      message: "End date cannot be earlier than the start date.",
    },
  );

export const unavailablePeriodSchema = z
  .object({
    exceptionDate: z.string().date(),
    startTime: optionalTime,
    endTime: optionalTime,
    reason: optionalReason,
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
  reason: optionalReason,
});

export const doctorAppointmentQuerySchema = z.object({
  date: z.string().date().optional(),
  view: z.enum(["HISTORY", "REQUESTS", "TODAY"]).optional(),
  scope: z.enum(["ACTIVE"]).optional(),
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
    status: z.enum(["IN_REVIEW", "REJECTED"]),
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
  reason: optionalReason,
});

export const doctorAppointmentReviewSchema = z.object({
  status: z.enum(["CONFIRMED", "REJECTED"]),
  rejectionReason: optionalReason,
});

export const doctorAppointmentDiagnosisSchema = z.object({
  diagnosis: z.string().trim().min(3).max(1000),
});

export const secretaryQueueStatusSchema = z.object({
  status: z.enum(["CALLED", "SERVING", "COMPLETED", "SKIPPED", "CANCELLED"]),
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

export const doctorModuleIdSchema = z.object({
  id: z.string().uuid(),
});

export const doctorProfileSchema = z.object({
  firstName: z.string().trim().min(2).max(100),
  middleName: optionalText(100),
  lastName: z.string().trim().min(2).max(100),
  suffix: optionalText(20),
  email: z.string().trim().toLowerCase().email(),
  contactNumber: z
    .string()
    .trim()
    .regex(/^\+?[0-9]{10,15}$/, "Enter a valid contact number."),
  specialization: z.string().trim().min(2).max(150),
  department: z.string().trim().min(2).max(150),
  roomNumber: optionalText(50),
  secretaryName: optionalText(150),
  secretaryContactNumber: optionalText(30),
  bio: optionalText(1000),
  isAcceptingAppointments: z.boolean(),
});

export const secretaryProfileSchema = z.object({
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
