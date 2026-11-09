import { z } from "zod";
import { maxPatientMailboxSelection } from "../../../../shared/patientMailbox.js";

const optionalText = (maximum) =>
  z.string().trim().max(maximum).optional().or(z.literal(""));

const patientName = (minimum, maximum = 100) => z.string().trim().min(minimum).max(maximum)
  .regex(/^\P{N}*$/u, "Names cannot contain numbers.");
const optionalPatientName = patientName(0).optional().or(z.literal(""));

const optionalPastDate = z.preprocess(
  (value) => (value === "" || value === null ? undefined : value),
  z.coerce.date().refine((date) => date < new Date(), {
    message: "Last visit date must be in the past.",
  }).optional(),
);

export const updatePatientProfileSchema = z.object({
  needsCompletion: z.literal(true).optional(),
  firstName: patientName(2),
  middleName: optionalPatientName,
  lastName: patientName(2),
  suffix: patientName(0, 20).optional().or(z.literal("")),
  contactNumber: z
    .string()
    .trim()
    .regex(/^[0-9]{11}$/, "Enter an 11-digit contact number."),
  gender: optionalText(30),
  addressLine: z.string().trim().min(5).max(255),
  city: optionalText(100),
  province: optionalText(100),
  postalCode: optionalText(20),
  dateOfBirth: z.coerce.date().refine((date) => date < new Date(), {
    message: "Date of birth must be in the past.",
  }),
  isExistingHospitalPatient: z.boolean().optional().default(false),
  hospitalPatientNumber: optionalText(50),
  lastHospitalVisitDate: optionalPastDate,
  previousHospitalDoctor: optionalText(350),
});

export const availabilityQuerySchema = z.object({
  date: z.string().date(),
});

export const medicalRequestPriceQuerySchema = z.object({
  appointmentId: z.uuid().optional(),
});

export const monthlyAvailabilityQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, "Month must use YYYY-MM format."),
});

export const bookAppointmentSchema = z.object({
  doctorId: z.string().uuid(),
  appointmentDate: z.string().date(),
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  bookingPath: z.enum(["SCHEDULE", "APPOINTMENT"]).optional(),
  priorityCategory: z.preprocess(
    (value) => value === "" ? undefined : value,
    z.enum(["SENIOR_CITIZEN", "PERSON_WITH_DISABILITY", "PREGNANT"]).optional(),
  ),
  reasonForVisit: z
    .string()
    .trim()
    .min(5, "Checkup concern must contain at least 5 characters.")
    .max(500),
}).superRefine((input, context) => {
  if (input.bookingPath === "APPOINTMENT" && !input.startTime) {
    context.addIssue({
      code: "custom",
      path: ["startTime"],
      message: "Select a preferred appointment time.",
    });
  }
});

export const cancelAppointmentSchema = z.object({
  reason: optionalText(500),
});

export const createMedicalRequestSchema = z.object({
  appointmentId: z.string().uuid(),
  priceRuleId: z.string().uuid().optional(),
  requestType: z.enum([
    "MEDICAL_CERTIFICATE",
    "MEDICAL_ABSTRACT",
    "PRESCRIPTION_COPY",
    "LABORATORY_REQUEST",
    "OTHER",
  ]),
  purpose: z.string().trim().min(5).max(500),
  details: optionalText(1000),
  deliveryMethod: z.enum(["ONLINE", "HOSPITAL_PICKUP"]).default("ONLINE"),
});

export const cancelMedicalRequestSchema = z.object({
  reason: optionalText(500),
});

export const deletePatientMailboxSchema = z.object({
  requestIds: z.array(z.string().uuid()).min(1).max(maxPatientMailboxSelection),
}).strict();

export const idParamSchema = z.object({
  id: z.string().uuid(),
});

export const submitRecordClaimSchema = updatePatientProfileSchema.pick({
  firstName: true,
  middleName: true,
  lastName: true,
  contactNumber: true,
  dateOfBirth: true,
}).extend({
  targetPatientId: z.string().uuid(),
});

export const recordClaimMatchSchema = submitRecordClaimSchema.omit({ targetPatientId: true });

export const recordClaimFromProfileSchema = z.object({
  targetPatientId: z.string().uuid().optional(),
}).strict();

export const recordClaimTargetParamSchema = z.object({
  targetPatientId: z.string().uuid(),
});
