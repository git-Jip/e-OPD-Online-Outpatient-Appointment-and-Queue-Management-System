import { z } from "zod";
const id = z.string().uuid(), count = z.string().regex(/^(0|[1-9]\d*)$/), digest = z.string().regex(/^[a-f0-9]{64}$/);
const signed = { protocolVersion: z.literal(1), keyId: z.string(), issuedAt: z.number().int(), expiresAt: z.number().int() };
export const handoverRecord = z.object({ id, serverId: id, scopeId: id, doctorId: id, clinicDate: z.string().date(), epoch: count,
  newEpoch: count, checkpoint: count, controlSequence: count, finalSequence: count, sealHash: digest, outcomeHash: digest }).strict();
export const handoverRequest = z.object({ ...signed, kind: z.enum(["HANDOVER_REQUEST", "HANDOVER_ACCEPT"]), issuer: id,
  audience: z.literal("eopd-cloud"), serverId: id, scopeId: id, epoch: count, bootId: id, requestNonce: z.string().length(43),
  sealHash: digest, finalSequence: count, handoverId: id.optional(), recordHash: digest.optional() }).strict();
export const handoverResponse = z.object({ ...signed, kind: z.enum(["HANDOVER_OFFER", "HANDOVER_COMMITTED", "HANDOVER_WAITING"]), issuer: z.literal("eopd-cloud"),
  audience: z.string().url(), serverId: id, scopeId: id, epoch: count, bootId: id, requestNonce: z.string().length(43), requestHash: digest,
  record: handoverRecord.nullable(), recordHash: digest.nullable() }).strict();
