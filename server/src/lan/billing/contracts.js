import { z } from "zod";
import { minorUnits } from "../../../../shared/lanMoney.js";
import { recordPaymentSchema } from "../../common/validators/operationsSchemas.js";

export const moneyInput = z.string().refine(value => { try { minorUnits(value); return true; } catch { return false; } }, "Enter an amount with at most two decimal places.");
export const billFields = {
  visitId: z.string().uuid(), expectedBillVersion: z.string().regex(/^(0|[1-9]\d{0,17})$/),
  rateId: z.string().uuid(), rateRevision: z.string().min(1).max(150),
  lineItems: z.array(z.object({ label: recordPaymentSchema.shape.lineItems.unwrap().element.shape.label,
    amount: moneyInput.refine(value => { try { return minorUnits(value) > 0n; } catch { return false; } }, "Additional services must have a positive amount.") }).strict()).max(20),
  totalDiscount: moneyInput, post: z.boolean(),
};
export const cashFields = {
  visitId: billFields.visitId, expectedBillVersion: billFields.expectedBillVersion, method: z.literal("CASH"), amountPaid: moneyInput,
  receiptSeries: z.string().min(1).max(50).regex(/^[A-Za-z0-9][A-Za-z0-9 /._-]*$/).refine(value => !/[\r\n]/.test(value)),
  receiptNumber: z.string().regex(/^\d{1,30}$/).refine(value => !/\D/.test(value)),
};
export const HOSPITAL_RECEIPT_SCOPE = "eopd-balayan-bayview";
export const receiptKeys = (series, number) => ({ receiptSeriesKey: series.trim().replace(/\s+/g, " ").toUpperCase(), receiptNumberKey: BigInt(number).toString() });
