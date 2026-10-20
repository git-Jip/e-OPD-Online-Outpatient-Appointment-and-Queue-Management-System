import { z } from "zod";

export const offlineQueueResumeQuerySchema = z.object({ deviceId: z.uuid() }).strict();

const version = z.object({
  sessionUpdatedAt: z.iso.datetime({ precision: 3 }),
  appointmentUpdatedAt: z.iso.datetime({ precision: 3 }).nullable(),
  queueUpdatedAt: z.iso.datetime({ precision: 3 }).nullable(),
  currentlyServingNumber: z.number().int().positive().nullable(),
  lastIssuedNumber: z.number().int().nonnegative(),
}).strict();

export const offlineQueueResumeConfirmationSchema = z.object({
  deviceId: z.uuid(), actionId: z.uuid(), resumeId: z.uuid(),
  decision: z.enum(["CONFIRM_ACTIVE_HANDOFF", "CONFIRM_FINISHED_SAME_POINTER"]),
  expected: version,
}).strict();
