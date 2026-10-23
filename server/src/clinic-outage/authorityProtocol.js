import { z } from "zod";
import { createPublicKey } from "node:crypto";
import { signEnvelope } from "../lan/security/envelopes.js";

const id = z.string().uuid(), counter = z.string().regex(/^(0|[1-9]\d*)$/);
export const intentBinding = ["serverId", "scopeId", "doctorId", "clinicDate", "epoch", "controlSequence", "checkpoint", "intentId", "payloadHash"];
export const bindingSchema = z.object({ serverId: id, scopeId: id, doctorId: id, clinicDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  epoch: z.string().regex(/^[1-9]\d*$/), controlSequence: counter, checkpoint: counter, intentId: id, payloadHash: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const signed = { protocolVersion: z.literal(1), keyId: z.string().max(100), issuedAt: z.number().int(), expiresAt: z.number().int() };
export const intentSchema = bindingSchema.extend({ ...signed, kind: z.literal("WRITE_INTENT"), issuer: z.literal("eopd-cloud"), audience: z.string().url() }).strict();
export const blockedAckSchema = bindingSchema.extend({ ...signed, kind: z.literal("BLOCKED_ACK"), issuer: id, audience: z.literal("eopd-cloud") }).strict();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const armFields = { serverId: id, scopeId: id, epoch: z.string().regex(/^[1-9]\d*$/), checkpoint: counter, controlSequence: counter,
  bootId: id, requestNonce: z.string().length(43), manifests: z.array(z.object({ grantId: id, hash: digest }).strict()).min(1).max(100) };
export const armRequestSchema = z.object({ ...armFields, ...signed, kind: z.literal("ARM_REQUEST"), issuer: id, audience: z.literal("eopd-cloud") }).strict();
export const armedSchema = z.object({ ...armFields, ...signed, kind: z.literal("STANDBY_ARMED"), issuer: z.literal("eopd-cloud"), audience: z.string().url(),
  coverageHash: digest, requestHash: digest }).strict();
export const bindIntent = p => Object.fromEntries(intentBinding.map(name => [name, p[name]]));
export function signedControl(payload, signer, now) {
  const issuedAt = Math.floor(now);
  return signEnvelope({ ...payload, issuedAt, expiresAt: Math.min(issuedAt + 30000, signer.notAfter) }, signer);
}
export function enrolledServerKeys(server) {
  if (!server || server.revokedAt || !server.localOrigin) throw new Error("Designated LAN server unavailable.");
  return new Map([[server.publicKeyId, { publicKey: createPublicKey({ key: server.publicKey, format: "jwk" }), notBefore: 0, notAfter: 8640000000000000 }]]);
}
