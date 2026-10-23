import { z } from "zod";
import { canonical, hash } from "../security/envelopes.js";

const id = z.string().uuid(), counter = z.string().regex(/^(0|[1-9]\d*)$/), epoch = z.string().regex(/^[1-9]\d*$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const signed = { protocolVersion: z.literal(1), keyId: z.string().max(100), issuedAt: z.number().int(), expiresAt: z.number().int() };
const cloud = { ...signed, issuer: z.literal("eopd-cloud"), audience: z.string().url(), serverId: id, scopeId: id, epoch };
export const feedRequestSchema = z.object({ ...signed, kind: z.literal("CHECKPOINT_FEED_REQUEST"), issuer: id,
  audience: z.literal("eopd-cloud"), serverId: id, scopeId: id, epoch, from: counter, requestNonce: z.string().length(43) }).strict();
export const changeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("SNAPSHOT"), grantId: id, manifestHash: digest }).strict(),
  z.object({ kind: z.literal("REVOKE"), grantId: id }).strict(),
]);
export const checkpointSchema = z.object({ ...cloud, kind: z.literal("CLOUD_CHECKPOINT"), id, intentId: id,
  previousSequence: counter, sequence: counter, committed: z.boolean(), payloadHash: digest, changes: z.array(changeSchema).max(100) }).strict();
export const feedHeadSchema = z.object({ ...cloud, kind: z.literal("CLOUD_FEED_HEAD"), from: counter, to: counter,
  requestNonce: z.string().length(43), dataHash: digest }).strict();
export function checkpointContentHash(payload) {
  const semantic = { ...payload }; for (const name of ["keyId", "issuedAt", "expiresAt"]) delete semantic[name];
  return hash(canonical(semantic));
}
