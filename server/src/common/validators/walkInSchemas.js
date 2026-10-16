import { z } from "zod";
import { getBusinessDateText } from "../utils/date.js";

/* Walk-in validation shared by the OPD staff and doctor secretary routes.
 *
 * The base is deliberately UNREFINED and carries no `doctorId`. Staff extend
 * it with one because they work across doctors; the secretary schema uses the
 * base as-is, so a posted `doctorId` is silently stripped by Zod and the
 * server's own resolved doctor is the only one that can ever be used.
 *
 * Refinements are applied last via the wrapper: `.extend()` is not available
 * on an already-refined schema, and `.omit()` throws outright on one.
 */
const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a valid 24-hour time.");

const optionalText = (maximum) =>
  z.string().trim().max(maximum).optional().or(z.literal(""));
const inviteEmailSchema = z.string().trim().email().max(255);

export const newWalkInPatientSchema = z.object({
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

export const walkInVisitBaseSchema = z.object({
  existingPatientId: z.string().uuid().optional().or(z.literal("")),
  newPatient: newWalkInPatientSchema.optional(),
  invitePatient: z.boolean().optional().default(false),
  // The address is irrelevant when the patient declines the invitation.
  inviteEmail: z.unknown().optional(),
  appointmentDate: z.string().date(),
  startTime: timeSchema,
  endTime: timeSchema,
  reasonForVisit: optionalText(500),
  priorityCategory: z
    .enum(["SENIOR_CITIZEN", "PERSON_WITH_DISABILITY", "PREGNANT"])
    .optional()
    .or(z.literal("")),
  /* Set only after the clerk has been shown the matching records and has said
     the person in front of them is someone else. It lives on the base rather
     than on `newPatient` so both role schemas inherit it. */
  confirmedNewPerson: z.boolean().optional().default(false),
});

export function withWalkInRefinements(schema) {
  return schema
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
    })
    .refine((input) => !input.confirmedNewPerson || Boolean(input.newPatient), {
      path: ["confirmedNewPerson"],
      message:
        "A different-person confirmation only applies to a new patient entry.",
    })
    .superRefine((input, context) => {
      if (input.invitePatient && !inviteEmailSchema.safeParse(input.inviteEmail).success) {
        context.addIssue({
          code: "custom",
          path: ["inviteEmail"],
          message: "Enter the patient's email address to send an invitation.",
        });
      }
    })
    .transform(({ inviteEmail, ...input }) =>
      input.invitePatient
        ? { ...input, inviteEmail: inviteEmailSchema.parse(inviteEmail) }
        : input,
    );
}
