import { z } from "zod";

const id = z.string().uuid(), version = z.string().regex(/^(0|[1-9]\d*)$/), revision = { revision: version };
const entry = { entryId: id, queueNumber: z.number().int().positive() };
const arrival = z.object({ ...revision, ...entry, visitId: id, status: z.literal("WAITING") }).strict();
const schemas = {
  ARRIVE: arrival, WALK_IN: arrival,
  QUEUE_STATUS: z.object({ ...revision, ...entry, status: z.enum(["CALLED", "SERVING", "SKIPPED", "CANCELLED"]) }).strict(),
  SESSION_STATUS: z.object({ ...revision, status: z.enum(["OPEN", "PAUSED"]) }).strict(),
  PRIORITY_REQUEST: z.object({ ...revision, entryId: id, priorityStatus: z.literal("PENDING") }).strict(),
  PRIORITY_REVIEW: z.object({ ...revision, entryId: id, priorityStatus: z.enum(["APPROVED", "REJECTED"]) }).strict(),
  SAVE_DIAGNOSIS: z.object({ ...revision, visitId: id, diagnosisVersion: version, diagnosisRevisionId: id }).strict(),
  COMPLETE_VISIT: z.object({ ...revision, visitId: id, entryId: id, status: z.literal("COMPLETED"), billingEligible: z.literal(true),
    diagnosisVersion: version, diagnosisRevisionId: id.nullable(), diagnosisHash: z.string().regex(/^[a-f0-9]{64}$/), preparedDiagnosisCheckpoint: version.nullable() }).strict(),
};
export const validateClinicalResult = operation => schemas[operation.payload.command.action].parse(operation.payload.result);
