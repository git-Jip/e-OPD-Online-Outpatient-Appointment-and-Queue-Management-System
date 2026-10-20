import { z } from "zod";
import { newWalkInPatientSchema } from "./walkInSchemas.js";

export const offlineRegistrationPayloadSchema = z.object({
  patient: newWalkInPatientSchema.strict(),
}).strict();

const existingPatientDecisionSchema = z.object({
  decision: z.literal("EXISTING_PATIENT"),
  existingPatientId: z.uuid(),
}).strict();

const differentPersonDecisionSchema = z.object({
  decision: z.literal("DIFFERENT_PERSON"),
}).strict();

export const offlineRegistrationReviewIdentitySchema = z.object({
  deviceId: z.uuid(),
  actionId: z.uuid(),
}).strict();

export const offlineRegistrationResolutionSchema = offlineRegistrationReviewIdentitySchema.extend({
  resolutionId: z.uuid().optional(),
  expectedReceiptUpdatedAt: z.iso.datetime({ precision: 3 }).optional(),
  resolution: z.discriminatedUnion("decision", [existingPatientDecisionSchema, differentPersonDecisionSchema]),
}).strict();
