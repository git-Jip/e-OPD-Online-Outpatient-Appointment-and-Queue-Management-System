import { z } from "zod";
import { getBusinessDateText } from "../utils/date.js";
import { getPatientFieldError } from "../../../../shared/patientValidation.js";
import { concernSelectionsSchema } from "./patientSchemas.js";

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

const patientField = (name) => z.string().trim().superRefine((value, context) => {
  const message = getPatientFieldError(name, value, getBusinessDateText());
  if (message) context.addIssue({ code: "custom", message });
});

export const newWalkInPatientSchema = z.object({
  firstName: patientField("firstName"),
  middleName: patientField("middleName").optional(),
  lastName: patientField("lastName"),
  suffix: patientField("suffix").optional(),
  contactNumber: patientField("contactNumber"),
  gender: optionalText(30),
  addressLine: patientField("addressLine"),
  city: optionalText(100),
  province: optionalText(100),
  postalCode: optionalText(20),
  dateOfBirth: patientField("dateOfBirth"),
});

export const walkInVisitBaseSchema = z.object({
  existingPatientId: z.string().uuid().optional().or(z.literal("")),
  newPatient: newWalkInPatientSchema.optional(),
  appointmentDate: z.string().date(),
  bookingPath: z.enum(["SCHEDULE", "APPOINTMENT"]).default("SCHEDULE"),
  startTime: timeSchema.optional().or(z.literal("")),
  endTime: timeSchema.optional().or(z.literal("")),
  // Legacy requests and offline previews carry text. When selections are also
  // present, registration resolves their IDs and revisions instead of trusting it.
  reasonForVisit: optionalText(500),
  concernSelections: concernSelectionsSchema,
  otherConcern: z.string().trim().min(1, "Describe your other concern.").max(500).optional(),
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
    .refine((input) => input.bookingPath !== "APPOINTMENT" || Boolean(input.startTime), {
      path: ["startTime"],
      message: "Choose an appointment start time.",
    })
    .refine((input) => input.bookingPath !== "APPOINTMENT" || Boolean(input.endTime), {
      path: ["endTime"],
      message: "Choose an appointment end time.",
    })
    .refine(
      (input) => input.bookingPath !== "APPOINTMENT" || !input.startTime ||
        !input.endTime || input.endTime > input.startTime,
      {
        path: ["endTime"],
        message: "End time must be later than start time.",
      },
    )
    .refine((input) => !input.confirmedNewPerson || Boolean(input.newPatient), {
      path: ["confirmedNewPerson"],
      message:
        "A different-person confirmation only applies to a new patient entry.",
    })
    .superRefine((input, context) => {
      const usesSelections = input.concernSelections !== undefined || input.otherConcern !== undefined;
      if (usesSelections && !input.concernSelections?.length && !input.otherConcern) {
        context.addIssue({ code: "custom", path: ["concernSelections"],
          message: "Select a patient concern or describe another concern." });
      }
      if (input.concernSelections && new Set(input.concernSelections.map((selection) => selection.id)).size !== input.concernSelections.length) {
        context.addIssue({ code: "custom", path: ["concernSelections"], message: "Select each concern only once." });
      }
    });
}
