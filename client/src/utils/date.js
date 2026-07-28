/**
 * Returns a date as a local YYYY-MM-DD value for date inputs.
 * @param date - Date to format.
 * @returns Local date text.
 */
export function getLocalDateText(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}
