import { operationNow } from "../../config/operationContext.js";
const businessTimeZone = "Asia/Manila";

function getBusinessDateParts(date) {
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: businessTimeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
}

/**
 * Returns the hospital-local date as YYYY-MM-DD.
 * @param date - Date to format.
 * @returns Hospital-local date text.
 */
export function getBusinessDateText(date = operationNow()) {
  const parts = getBusinessDateParts(date);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/**
 * Returns the hospital-local time as HH:mm.
 * @param date - Date to format.
 * @returns Hospital-local time text.
 */
export function getBusinessTimeText(date = operationNow()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: businessTimeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );

  return `${parts.hour}:${parts.minute}`;
}
