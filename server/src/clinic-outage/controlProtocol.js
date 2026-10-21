import { z } from "zod";

const id = z.string().uuid(), counter = z.string().regex(/^(0|[1-9]\d*)$/), digest = z.string().regex(/^[a-f0-9]{64}$/);
const signed = { protocolVersion: z.literal(1), keyId: z.string().max(100), issuedAt: z.number().int(), expiresAt: z.number().int() };
const fields = { serverId: id, scopeId: id, epoch: z.string().regex(/^[1-9]\d*$/), bootId: id, checkpoint: counter, requestNonce: z.string().length(43) };
export const controlReadSchema = z.object({ ...signed, ...fields, kind: z.literal("CONTROL_READ"), issuer: id, audience: z.literal("eopd-cloud") }).strict();
export const controlHeadSchema = z.object({ ...signed, ...fields, kind: z.literal("CONTROL_HEAD"), issuer: z.literal("eopd-cloud"), audience: z.string().url(),
  state: z.enum(["UNPREPARED", "CLOUD", "LOCAL", "RECONCILING", "HANDOVER", "PAUSED"]), controlSequence: counter,
  coverageHash: digest, requestHash: digest, intentHash: digest }).strict();
export const sealRecordSchema = z.object({ serverId: id, scopeId: id, epoch: z.string().regex(/^[1-9]\d*$/), checkpoint: counter,
  journalSequence: counter, bootId: id, sealHash: digest }).strict();
export const sealRequestSchema = z.object({ ...signed, kind: z.literal("LOCAL_SEAL"), issuer: id, audience: z.literal("eopd-cloud"),
  ...fields, sealed: sealRecordSchema }).strict();
