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
    discountRuleId: z.uuid().nullable().optional(),
    amountPaid: z.coerce.number().nonnegative().max(1_000_000),
    method: z.enum(["CASH", "CARD", "E_WALLET", "ONLINE"]),
    paymentProvider: optionalText(100),
    externalReference: optionalText(150),
    servicePriceRuleId: z.uuid().optional().or(z.literal("")),
    lineItems: z
      .array(
        z.object({
          label: z.string().trim().min(2).max(150),
          amount: z.coerce.number().positive().max(1_000_000),
          quantity: z.coerce.number().int().min(1).max(999).default(1),
          servicePriceRuleId: z.uuid().optional().or(z.literal("")),
        }),
      )
      .max(20)
      .default([]),
  })
  .superRefine((input, context) => {
    if (input.totalDiscount > input.subtotal) {
      context.addIssue({
        code: "custom",
        path: ["totalDiscount"],
        message: "Discount cannot exceed the subtotal.",
      });
    }

    if (
      input.amountPaid > 0 &&
      Math.round(input.amountPaid * 100) <
        Math.round(input.subtotal * 100) - Math.round(input.totalDiscount * 100)
    ) {
      context.addIssue({
        code: "custom",
        path: ["amountPaid"],
        message: "Onsite payments must cover the full amount due.",
      });
    }

    if (
      input.amountPaid > 0 &&
      input.method === "CASH" &&
      input.paymentProvider?.trim()
    ) {
      context.addIssue({
        code: "custom",
        path: ["paymentProvider"],
        message: "Cash payments should not include a payment provider.",
      });
    }

    if (
      input.amountPaid > 0 &&
      input.method !== "CASH" &&
      !input.paymentProvider?.trim()
    ) {
      context.addIssue({
        code: "custom",
        path: ["paymentProvider"],
        message: "Enter the provider for non-cash onsite payments.",
      });
    }
  });

export const paymentQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(50).optional(),
  view: z.enum(["ALL", "HISTORY", "WORKLIST"]).optional(),
  channel: z.enum(["ALL", "CASH", "ONLINE"]).optional(),
  doctorId: z.uuid().optional(),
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
  type: z
    .enum(["ALL", "APPOINTMENT", "SCHEDULE", "CONSULTATION", "MEDICAL_REQUEST"])
    .optional()
    .default("ALL"),
});

export const staffPaymentQuerySchema = paymentQuerySchema.extend({
  dateFrom: z.iso.date().optional(),
  dateTo: z.iso.date().optional(),
}).refine(({ dateFrom, dateTo }) => Boolean(dateFrom) === Boolean(dateTo), {
  path: ["dateTo"],
  message: "Enter both dates for the payment range.",
}).refine(({ dateFrom, dateTo }) => !dateFrom || !dateTo || dateTo >= dateFrom, {
  path: ["dateTo"],
  message: "End date cannot be earlier than start date.",
});

export const secretaryPaymentHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
  type: z.enum(["ALL", "APPOINTMENT", "SCHEDULE", "MEDICAL_REQUEST"]).default("ALL"),
  channel: z.enum(["ALL", "CASH", "ONLINE"]).default("ALL"),
  search: z.string().trim().max(100).default(""),
});

export const checkoutExceptionQuerySchema = z.object({
  cursor: z.uuid().optional(),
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
    ]),
    format: z.enum(["XLSX", "PDF"]).default("XLSX"),
    channel: z.enum(["ALL", "CASH", "ONLINE"]).optional(),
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
  )
  .refine(
    (input) => input.type === "PAYMENTS" || !input.channel || input.channel === "ALL",
    { path: ["channel"], message: "Payment method applies only to payment reports." },
  );

export const exportReportPreviewSchema = z.object({
  token: z.string().min(1).max(900_000),
  format: z.enum(["XLSX", "PDF"]),
}).strict();

export const reportQuerySchema = z.object({
  view: z.enum(["ACTIVE", "ARCHIVED"]).default("ACTIVE"),
  // Retain the retired type for queries over previously generated exports.
  type: z.enum([
    "APPOINTMENTS",
    "QUEUE",
    "PAYMENTS",
    "DOCTOR_SCHEDULES",
    "PATIENT_VISITS",
  ]).optional(),
  format: z.enum(["CSV", "XLSX", "PDF"]).optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(100),
  summary: z.enum(["true"]).optional(),
});

export const operationIdSchema = z.object({
  id: z.uuid(),
});

export const checkoutExceptionReviewSchema = z.object({
  note: z.string().trim().min(1).max(1000),
  checkoutSessionId: z.string().trim().max(100).optional(),
});
