import { z } from "zod";

export const offlineReviewQuerySchema = z.object({
  state: z.enum(["RECEIVED", "WAITING_DEPENDENCY", "NEEDS_REVIEW", "APPLIED", "RESOLVED"]).optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
}).strict();

export const offlineReviewDetailQuerySchema = z.object({ deviceId: z.uuid() }).strict();

export const offlineReviewResolutionSchema = z.object({
  deviceId: z.uuid(), resolutionId: z.uuid(), expectedReceiptUpdatedAt: z.iso.datetime({ precision: 3 }),
  decision: z.discriminatedUnion("type", [
    z.object({ type: z.literal("EXISTING_PATIENT"), existingPatientId: z.uuid() }).strict(),
    z.object({ type: z.literal("DIFFERENT_PERSON") }).strict(),
    z.object({ type: z.literal("KEEP_CURRENT_DIAGNOSIS"), expectedAppointmentUpdatedAt: z.iso.datetime({ precision: 3 }) }).strict(),
    z.object({ type: z.literal("KEEP_CURRENT_BILL"), paymentId: z.uuid(), expectedPaymentUpdatedAt: z.iso.datetime({ precision: 3 }) }).strict(),
    z.object({ type: z.literal("MATCH_VERIFIED_CASH"), paymentId: z.uuid(), expectedPaymentUpdatedAt: z.iso.datetime({ precision: 3 }) }).strict(),
  ]),
}).strict();
