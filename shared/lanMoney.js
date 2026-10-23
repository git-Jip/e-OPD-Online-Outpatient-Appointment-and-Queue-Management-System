// Currency inputs stay strings; arithmetic never passes through floating point.
export const MAX_LAN_CENTS = 100000000n;
export function minorUnits(value) {
  if (typeof value !== "string" || /[\r\n]/.test(value) || !/^\d{1,10}(?:\.\d{1,2})?$/.test(value)) throw new Error("Use a nonnegative amount with at most two decimal places.");
  const [whole, fraction = ""] = value.split("."), cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (cents > MAX_LAN_CENTS) throw new Error("The amount exceeds the supported bill limit.");
  return cents;
}
export function decimalMoney(cents) {
  if (typeof cents !== "bigint" || cents < 0n || cents > MAX_LAN_CENTS) throw new Error("Invalid currency amount.");
  return `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
}
export function billAmounts(base, items, discount) {
  const subtotal = minorUnits(base) + items.reduce((sum, item) => sum + minorUnits(item.amount), 0n);
  const reduction = minorUnits(discount), due = subtotal - reduction;
  if (subtotal > MAX_LAN_CENTS || due <= 0n) throw new Error("A local cash bill needs a positive balance; full discounts are unavailable.");
  return { subtotal: decimalMoney(subtotal), totalDiscount: decimalMoney(reduction), amountDue: decimalMoney(due) };
}
export function formatLanMoney(value) {
  const cents = minorUnits(value);
  return `₱ ${(cents / 100n).toLocaleString("en-US")}.${String(cents % 100n).padStart(2, "0")}`;
}
