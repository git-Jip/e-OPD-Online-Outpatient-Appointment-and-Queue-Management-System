import { z } from "zod";

const optionalText = (maximum) =>
  z.string().trim().max(maximum).optional().or(z.literal(""));

export const syncOnlinePaymentSchema = z.object({
  checkoutHistoryId: z.string().uuid().optional(),
});

export const patientPaymentQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(50).optional(),
  view: z.enum(["CURRENT", "HISTORY"]).optional(),
  filter: z.enum(["ALL", "PAYABLE", "PENDING_VERIFICATION", "REJECTED"]).optional(),
  type: z.enum(["ALL", "APPOINTMENT", "SCHEDULE", "MEDICAL_REQUEST"]).optional(),
  method: z.enum(["ALL", "CASH", "CARD", "E_WALLET", "ONLINE", "FULL_DISCOUNT"]).optional(),
  dateFrom: z.iso.date().optional().or(z.literal("")),
  dateTo: z.iso.date().optional().or(z.literal("")),
}).refine((input) => !input.dateFrom || !input.dateTo || input.dateFrom <= input.dateTo, {
  message: "Date to must be on or after date from.",
  path: ["dateTo"],
});

export const submitPatientPaymentSchema = z
  .object({
    amountPaid: z.coerce.number().nonnegative().max(1_000_000),
    method: z.enum(["CASH", "CARD", "E_WALLET", "ONLINE"]),
    paymentProvider: optionalText(100),
    externalReference: optionalText(150),
  })
  .superRefine((input, context) => {
    if (input.method === "CASH") {
      if (input.amountPaid > 0) {
        context.addIssue({
          code: "custom",
          message: "Cash payments must be recorded by the secretary onsite.",
          path: ["amountPaid"],
        });
      }
      return;
    }

    if (input.method === "ONLINE" && input.amountPaid === 0) {
      return;
    }

    if (input.amountPaid <= 0) {
      context.addIssue({
        code: "custom",
        message: "Enter the amount paid.",
        path: ["amountPaid"],
      });
    }
    if (!input.paymentProvider?.trim()) {
      context.addIssue({
        code: "custom",
        message: "Enter the payment provider.",
        path: ["paymentProvider"],
      });
    }
  });
