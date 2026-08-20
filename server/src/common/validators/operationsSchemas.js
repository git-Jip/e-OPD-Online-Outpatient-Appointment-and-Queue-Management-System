import { z } from "zod";

const optionalText = (maximum) =>
  z.string().trim().max(maximum).optional().or(z.literal(""));

export const notificationQuerySchema = z.object({
  unreadOnly: z.enum(["true", "false"]).optional(),
});

export const recordPaymentSchema = z
  .object({
    subtotal: z.coerce.number().nonnegative().max(1_000_000),
    totalDiscount: z.coerce.number().nonnegative().max(1_000_000).default(0),
    amountPaid: z.coerce.number().nonnegative().max(1_000_000),
    method: z.enum(["CASH", "CARD", "E_WALLET", "ONLINE"]),
    paymentProvider: optionalText(100),
    externalReference: optionalText(150),
    servicePriceRuleId: z.uuid().optional().or(z.literal("")),
  })
  .refine((input) => input.totalDiscount <= input.subtotal, {
    path: ["totalDiscount"],
    message: "Discount cannot exceed the subtotal.",
  });

export const paymentQuerySchema = z.object({
  status: z
    .enum([
      "UNPAID",
      "PENDING_VERIFICATION",
      "VERIFIED",
      "REJECTED",
      "REFUNDED",
    ])
    .optional(),
  date: z.iso.date().optional(),
});

export const verifyPaymentSchema = z
  .object({
    status: z.enum(["VERIFIED", "REJECTED"]),
    rejectionReason: optionalText(500),
  })
  .refine(
    (input) =>
      input.status !== "REJECTED" ||
      (input.rejectionReason?.trim().length ?? 0) >= 3,
    {
      path: ["rejectionReason"],
      message: "A rejection reason is required.",
    },
  );

export const createReportSchema = z
  .object({
    type: z.enum([
      "APPOINTMENTS",
      "QUEUE",
      "PAYMENTS",
      "DOCTOR_SCHEDULES",
      "PATIENT_VISITS",
    ]),
    format: z.literal("CSV").default("CSV"),
    dateFrom: z.iso.date().optional().or(z.literal("")),
    dateTo: z.iso.date().optional().or(z.literal("")),
  })
  .refine(
    (input) =>
      !input.dateFrom || !input.dateTo || input.dateTo >= input.dateFrom,
    {
      path: ["dateTo"],
      message: "End date cannot be earlier than start date.",
    },
  );

export const operationIdSchema = z.object({
  id: z.uuid(),
});
