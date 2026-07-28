import { z } from "zod";

const optionalText = (maximum) =>
  z.string().trim().max(maximum).optional().or(z.literal(""));

export const submitPatientPaymentSchema = z.object({
  amountPaid: z.coerce.number().positive().max(1_000_000),
  method: z.enum(["CARD", "E_WALLET", "ONLINE"]),
  paymentProvider: z.string().trim().min(2).max(100),
  externalReference: optionalText(150),
});
