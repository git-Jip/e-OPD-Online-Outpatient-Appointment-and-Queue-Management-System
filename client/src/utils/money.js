/**
 * Formats an amount as Philippine pesos.
 *
 * Always two decimal places, including whole amounts and zero: a column of
 * figures only lines up if every one of them ends in the same place, and a
 * bill that reads PHP 700 beside PHP 560.00 looks like two different kinds of
 * number.
 *
 * @param value - Amount in pesos; null and undefined read as zero.
 * @returns The amount as text, for example `PHP 1,121.98`.
 */
export function money(value) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value ?? 0));
}

/* Put on every element that shows an amount. `tabular-nums` holds each digit
 * to the same width, so stacked figures align on the decimal point, and the
 * text sits right where the eye compares the last digits. */
export const amountClassName = "text-right tabular-nums";
