import { z } from "zod";

export const offlineHistoryIdSchema = z.uuid();
export const offlineHistoryDiagnosisSchema = z.object({
  submissionId: z.uuid(),
  diagnosis: z.string().trim().min(3).max(1000),
  consultedAt: z.iso.datetime({ precision: 3 }),
}).strict();

export const offlineHistoryQuerySchema = z.object({ needsDiagnosis: z.literal("true") }).strict();
