import { z } from "zod";
import { getBusinessDateText } from "../utils/date.js";

const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a valid 24-hour time.");
const optionalText = (maximum) =>
  z.string().trim().max(maximum).optional().or(z.literal(""));

const newWalkInPatientSchema = z.object({
  firstName: z.string().trim().min(2).max(100),
  middleName: optionalText(100),
  lastName: z.string().trim().min(2).max(100),
  suffix: optionalText(20),
  contactNumber: z
    .string()
    .trim()
    .regex(/^\+?[0-9]{10,15}$/, "Enter a valid contact number."),
  gender: optionalText(30),
  addressLine: z.string().trim().min(5).max(255),
  city: optionalText(100),
  province: optionalText(100),
  postalCode: optionalText(20),
  dateOfBirth: z
    .string()
    .date()
    .refine((date) => date < getBusinessDateText(), {
      message: "Date of birth must be in the past.",
    }),
});

export const patientSearchSchema = z.object({
  search: z.string().trim().max(100).optional().or(z.literal("")),
  doctorId: z.string().uuid().optional().or(z.literal("")),
});

export const walkInRegistrationSchema = z
  .object({
    existingPatientId: z.string().uuid().optional().or(z.literal("")),
    newPatient: newWalkInPatientSchema.optional(),
    doctorId: z.string().uuid(),
    appointmentDate: z.string().date(),
    startTime: timeSchema,
    endTime: timeSchema,
    reasonForVisit: optionalText(500),
    priorityCategory: z
      .enum(["SENIOR_CITIZEN", "PERSON_WITH_DISABILITY", "PREGNANT"])
      .optional()
      .or(z.literal("")),
  })
  .refine(
    (input) => Boolean(input.existingPatientId) !== Boolean(input.newPatient),
    {
      path: ["existingPatientId"],
      message: "Select an existing patient or enter a new patient.",
    },
  )
  .refine((input) => input.endTime > input.startTime, {
    path: ["endTime"],
    message: "End time must be later than start time.",
  });

export const staffAppointmentQuerySchema = z.object({
  date: z.string().date().optional(),
  doctorId: z.string().uuid().optional(),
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
    status: z.enum(["CONFIRMED", "REJECTED", "CHECKED_IN", "CANCELLED"]),
    cancellationReason: optionalText(500),
  })
  .refine(
    (input) =>
      !["CANCELLED", "REJECTED"].includes(input.status) ||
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
