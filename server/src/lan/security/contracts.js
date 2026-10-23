import { z } from "zod";

const uuid = z.string().uuid(), hash = z.string().regex(/^[a-f0-9]{64}$/);
const base = { keyId: z.string().min(1).max(100), protocolVersion: z.literal(1), issuedAt: z.number().int().nonnegative(), expiresAt: z.number().int().positive() };
export const capabilitySchema = z.object({ ...base, kind: z.literal("STAFF_CAPABILITY"), issuer: z.literal("eopd-cloud"), audience: z.string().url(),
  serverId: uuid, scopeId: uuid, doctorId: uuid, clinicDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  epoch: z.string().regex(/^[1-9]\d*$/), checkpoint: z.string().regex(/^(0|[1-9]\d*)$/), grantId: uuid, userId: uuid, deviceId: uuid,
  deviceKeyHash: hash, roleCode: z.enum(["DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF"]),
  permission: z.enum(["DOCTOR_MODULE_ACCESS", "OPD_OPERATIONS_ACCESS"]), manifestHash: hash, accessOnly: z.boolean(),
}).strict();
export const challengeSchema = z.object({ ...base, id: uuid, kind: z.literal("PREPARE_DEVICE"), issuer: uuid,
  audience: z.literal("eopd-cloud"), origin: z.string().url(), serverId: uuid, doctorId: uuid, deviceId: uuid,
  deviceKeyHash: hash, nonce: z.string().min(16).max(100),
}).strict();
export const nonceInputSchema = z.object({ method: z.enum(["GET", "POST", "DELETE"]),
  path: z.string().max(200).regex(/^\/api\/lan\/v1\/[a-zA-Z0-9/-]+$/), bodyHash: hash }).strict();
