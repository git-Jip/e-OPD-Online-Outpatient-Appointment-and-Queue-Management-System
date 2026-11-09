import { z } from "zod";
import { updatePatientProfileSchema } from "./patientSchemas.js";

const passwordSchema = z
  .string()
  .min(8, "Password must contain at least 8 characters.")
  .regex(/[a-z]/, "Password must contain a lowercase letter.")
  .regex(/[A-Z]/, "Password must contain an uppercase letter.")
  .regex(/[0-9]/, "Password must contain a number.");

const optionalPastDateSchema = z.preprocess(
  (value) => (value === "" || value === null ? undefined : value),
  z.coerce.date().refine((date) => date < new Date(), {
    message: "Last visit date must be in the past.",
  }).optional(),
);

export const signUpSchema = z.object({
  firstName: z.string().trim().min(2).max(100),
  middleName: z.string().trim().max(100).optional().or(z.literal("")),
  lastName: z.string().trim().min(2).max(100),
  suffix: z.string().trim().max(20).optional().or(z.literal("")),
  contactNumber: z
    .string()
    .trim()
    .regex(/^\+?[0-9]{10,15}$/, "Enter a valid contact number."),
  gender: z.string().trim().max(30).optional().or(z.literal("")),
  addressLine: z.string().trim().min(5).max(255),
  city: z.string().trim().max(100).optional().or(z.literal("")),
  province: z.string().trim().max(100).optional().or(z.literal("")),
  postalCode: z.string().trim().max(20).optional().or(z.literal("")),
  dateOfBirth: z.coerce.date().refine((date) => date < new Date(), {
    message: "Date of birth must be in the past.",
  }),
  isExistingHospitalPatient: z.boolean().optional().default(false),
  hospitalPatientNumber: z.string().trim().max(50).optional().or(z.literal("")),
  lastHospitalVisitDate: optionalPastDateSchema,
  previousHospitalDoctor: z.string().trim().max(350).optional().or(z.literal("")),
  email: z.string().trim().toLowerCase().email(),
  password: passwordSchema,
  termsAccepted: z.literal(true, {
    error: "You must accept the terms and conditions.",
  }),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

export const passwordLoginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1, "Enter your password.").max(1024),
});

export const personnelInvitationPasswordSchema = z.object({
  password: z.string().min(8, "Password must contain at least 8 characters.").max(1024),
});

export const clerkSyncSchema = z.object({
  mode: z.enum(["sign-in", "sign-up"]).optional().default("sign-in"),
});

export const supabaseSyncSchema = z.object({
  mode: z.enum(["sign-in", "sign-up"]).optional().default("sign-in"),
  termsAccepted: z.boolean().optional().default(false),
  signupEmail: z.string().trim().toLowerCase().email().max(254).optional(),
  signupProfile: updatePatientProfileSchema.optional(),
}).superRefine((input, context) => {
  if ((input.signupEmail || input.signupProfile) &&
      (input.mode !== "sign-up" || !input.signupEmail || !input.signupProfile)) {
    context.addIssue({
      code: "custom", path: ["signupProfile"],
      message: "Submit patient signup details with their account email during registration.",
    });
  }
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(32),
  password: passwordSchema,
});
