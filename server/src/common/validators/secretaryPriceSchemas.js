import { z } from "zod";

export const priceServiceCodeSchema = z.string().trim().toUpperCase()
  .regex(/^[A-Z0-9_-]{2,50}$/, "Choose an existing service.");

const priceFields = {
  amount: z.coerce.number().min(0.01).max(1_000_000),
  isActive: z.boolean(),
};

export const setSecretaryServicePriceSchema = z.object({
  code: priceServiceCodeSchema,
  ...priceFields,
  isActive: priceFields.isActive.default(true),
}).strict();

export const updateSecretaryServicePriceSchema = z.object({
  amount: priceFields.amount.optional(),
  isActive: priceFields.isActive.optional(),
}).strict().refine((input) => Object.keys(input).length > 0, "Enter a price or billing availability change.");
