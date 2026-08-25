import { z } from "zod";

const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a valid 24-hour time.");

const optionalTime = timeSchema.optional().or(z.literal(""));
const optionalReason = z.string().trim().max(500).optional().or(z.literal(""));
const optionalText = (maximum) =>
  z.string().trim().max(maximum).optional().or(z.literal(""));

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
  view: z.enum(["HISTORY"]).optional(),
  status: z
    .enum([
      "PENDING",
      "CONFIRMED",
      "CHECKED_IN",
      "IN_QUEUE",
      "IN_CONSULTATION",
      "COMPLETED",
      "CANCELLED",
      "NO_SHOW",
    ])
    .optional(),
});

export const doctorPatientQuerySchema = z.object({
  search: z.string().trim().max(100).optional().or(z.literal("")),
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
    status: z.enum([
      "IN_REVIEW",
      "READY_FOR_RELEASE",
      "RELEASED",
      "REJECTED",
    ]),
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
  bookingMode: z.enum(["BY_SCHEDULE", "BY_APPOINTMENT"]),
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
