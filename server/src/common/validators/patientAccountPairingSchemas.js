import { z } from "zod";

export const pairingTargetParamsSchema = z.object({ id: z.string().uuid() });
export const pairingIdParamsSchema = z.object({ id: z.string().uuid() });

export const issueAccountPairingSchema = z.object({
  legacyClaimId: z.string().uuid().optional(),
  registrationProof: z.string().min(20).max(512).optional(),
  physicalIdChecked: z.literal(true).optional(),
}).strict().refine(
  (input) => Boolean(input.registrationProof) !== Boolean(input.physicalIdChecked) &&
    !(input.registrationProof && input.legacyClaimId),
  { message: "Use the registration handoff or confirm the physical ID." },
);

export const bindAccountPairingSchema = z.object({
  code: z.string().min(1).max(32),
}).strict();

export const completeAccountPairingSchema = z.object({
  physicalIdChecked: z.literal(true),
  expectedLegacyClaimId: z.string().uuid().optional(),
  note: z.string().trim().max(500).optional(),
}).strict();
