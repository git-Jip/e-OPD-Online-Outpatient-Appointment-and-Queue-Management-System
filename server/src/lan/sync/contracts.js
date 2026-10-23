import { z } from "zod";
import { queueCommandSchema } from "../queue/contracts.js";
import { assertLocalQueueAction } from "../../../../shared/localQueuePolicy.js";

export const MAX_SYNC_BYTES = 2097152, MAX_OPERATION_BYTES = 1048548, SYNC_BATCH = 10;
const id = z.string().uuid(), digest = z.string().regex(/^[a-f0-9]{64}$/), count = z.string().regex(/^[1-9]\d{0,17}$/);
export const signedEnvelope = z.object({ payload: z.record(z.string(), z.unknown()), signature: z.string().max(200) }).strict();
const binding = { serverId: id, scopeId: id, epoch: count, bootId: id, requestNonce: z.string().length(43) };
const signed = { protocolVersion: z.literal(1), schemaVersion: z.literal(1), keyId: z.string().min(1).max(100), issuedAt: z.number().int().nonnegative(), expiresAt: z.number().int().positive() };
export const syncRequestSchema = z.object({ ...binding, ...signed, kind: z.enum(["LAN_SYNC_SUBMIT", "LAN_SYNC_STATUS"]),
  issuer: id, audience: z.literal("eopd-cloud:lan-sync"), dataHash: digest }).strict();
export const syncHeadSchema = z.object({ ...binding, ...signed, kind: z.literal("LAN_SYNC_RECEIPTS"), issuer: z.literal("eopd-cloud"),
  audience: z.string().url(), requestHash: digest, dataHash: digest }).strict();
export const operationSchema = z.object({ schemaVersion: z.literal(1), operationId: id, grantId: id, sequence: count,
  kind: z.enum(["LOCAL_QUEUE_COMMAND", "LOCAL_DIAGNOSIS_SAVED", "LOCAL_VISIT_COMPLETED", "LOCAL_REGISTRATION_DRAFT_SAVED", "LOCAL_BILL_SAVED", "LOCAL_CASH_CAPTURED"]),
  capturedAt: z.string().datetime(), payloadHash: digest, dependsOn: z.array(id).max(100).refine(rows => new Set(rows).size === rows.length),
  payload: z.object({ protocolVersion: z.literal(1), scopeId: id, epoch: count, doctorId: id, clinicDate: z.string().date(), userId: id, deviceId: id,
    command: queueCommandSchema, result: z.record(z.string(), z.unknown()), financial: z.record(z.string(), z.unknown()).optional() }).strict(),
}).strict();
export const statusItemSchema = z.object({ operationId: id, payloadHash: digest }).strict();
export const syncInput = action => z.object({ proof: signedEnvelope, operations: z.array(action === "submit" ? operationSchema : statusItemSchema).min(1).max(SYNC_BATCH) }).strict();
export const syncResults = z.array(z.union([
  statusItemSchema.extend({ state: z.literal("UNKNOWN") }).strict(),
  statusItemSchema.extend({ receiptId: id, receivedAt: z.string().datetime(), state: z.enum(["RECEIVED", "WAITING", "REVIEW", "APPLIED", "RESOLVED"]) }).strict(),
])).max(SYNC_BATCH);
export function validateCaptureRole(cap, operation) {
  const action = operation.payload.command.action;
  const permission = ({ SAVE_DIAGNOSIS: "diagnosis", COMPLETE_VISIT: "completion", SAVE_REGISTRATION_DRAFT: "registration_draft",
    SAVE_BILL: "billing", RECORD_CASH: "cash" })[action] ?? ({ ARRIVE: "arrival", WALK_IN: "walk_in", QUEUE_STATUS: "queue_status", SESSION_STATUS: "session_status",
    PRIORITY_REQUEST: "priority", PRIORITY_REVIEW: "priority" })[action];
  assertLocalQueueAction(cap, permission);
  const kind = ({ SAVE_DIAGNOSIS: "LOCAL_DIAGNOSIS_SAVED", COMPLETE_VISIT: "LOCAL_VISIT_COMPLETED", SAVE_REGISTRATION_DRAFT: "LOCAL_REGISTRATION_DRAFT_SAVED",
    SAVE_BILL: "LOCAL_BILL_SAVED", RECORD_CASH: "LOCAL_CASH_CAPTURED" })[action] ?? "LOCAL_QUEUE_COMMAND";
  if (kind !== operation.kind || operation.operationId !== operation.payload.command.operationId) throw new Error("Operation kind or identity changed.");
}
