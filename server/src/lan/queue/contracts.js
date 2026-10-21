import { z } from "zod";
import { doctorAppointmentDiagnosisSchema } from "../../common/validators/doctorModuleSchemas.js";
import { newWalkInPatientSchema } from "../../common/validators/walkInSchemas.js";
import { billFields, cashFields } from "../billing/contracts.js";

const uuid = z.string().uuid(), time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const base = { operationId: uuid, expectedRevision: z.string().regex(/^(0|[1-9]\d{0,17})$/) };
const clinical = { expectedEntryVersion: base.expectedRevision, expectedDiagnosisVersion: base.expectedRevision };
export const queueCommandSchema = z.discriminatedUnion("action", [
  z.object({ ...base, ...billFields, action: z.literal("SAVE_BILL") }).strict(),
  z.object({ ...base, ...cashFields, action: z.literal("RECORD_CASH") }).strict(),
  z.object({ ...base, action: z.literal("ARRIVE"), appointmentId: uuid }).strict(),
  z.object({ ...base, action: z.literal("WALK_IN"), patientId: uuid, scheduleId: uuid,
    startTime: time, endTime: time, reasonForVisit: z.string().trim().min(1).max(1000) }).strict(),
  z.object({ ...base, action: z.literal("QUEUE_STATUS"), entryId: uuid,
    status: z.enum(["CALLED", "SERVING", "SKIPPED", "CANCELLED"]) }).strict(),
  z.object({ ...base, action: z.literal("SESSION_STATUS"), status: z.enum(["OPEN", "PAUSED"]) }).strict(),
  z.object({ ...base, action: z.literal("PRIORITY_REQUEST"), entryId: uuid,
    category: z.enum(["SENIOR_CITIZEN", "PERSON_WITH_DISABILITY", "PREGNANT"]) }).strict(),
  z.object({ ...base, action: z.literal("PRIORITY_REVIEW"), entryId: uuid,
    decision: z.enum(["APPROVED", "REJECTED"]), note: z.string().trim().max(500).optional() }).strict(),
  z.object({ ...base, ...clinical, action: z.literal("SAVE_DIAGNOSIS"), visitId: uuid,
    diagnosis: doctorAppointmentDiagnosisSchema.shape.diagnosis }).strict(),
  z.object({ ...base, ...clinical, action: z.literal("COMPLETE_VISIT"), entryId: uuid }).strict(),
  z.object({ ...base, action: z.literal("SAVE_REGISTRATION_DRAFT"), draftId: uuid.optional(), expectedDraftVersion: base.expectedRevision,
    // The trusted prepared clinic day is checked inside the transaction, not the OS/browser clock.
    patient: newWalkInPatientSchema.omit({ dateOfBirth: true }).extend({ dateOfBirth: z.string().date() }).strict() }).strict(),
]);
export const operationQuerySchema = z.object({ operationId: uuid, payloadHash: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export function queueConflict(message = "The clinic queue changed. Refresh before trying again.") {
  return Object.assign(new Error(message), { statusCode: 409, code: "LAN_QUEUE_CONFLICT" });
}
export const stateKey = scope => ({ scopeId_epoch: { scopeId: scope.id, epoch: scope.epoch } });
export const rowKey = (scope, id) => ({ id_scopeId_epoch: { id, scopeId: scope.id, epoch: scope.epoch } });
export const scopeWhere = scope => ({ scopeId: scope.id, epoch: scope.epoch });
