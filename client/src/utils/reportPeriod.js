import { getLocalDateText } from "./date.js";

export function getReportDateRange(period, { day, month, dateFrom, dateTo }) {
  if (period === "DAILY") {
    return { dateFrom: day, dateTo: day };
  }

  if (period === "WEEKLY") {
    if (!day) return { dateFrom: "", dateTo: "" };
    const [year, monthNumber, dayNumber] = day.split("-").map(Number);
    const start = new Date(year, monthNumber - 1, dayNumber, 12);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return {
      dateFrom: getLocalDateText(start),
      dateTo: getLocalDateText(end),
    };
  }

  if (period === "MONTHLY") {
    if (!month) return { dateFrom: "", dateTo: "" };
    const [year, monthNumber] = month.split("-").map(Number);
    return {
      dateFrom: `${month}-01`,
      dateTo: getLocalDateText(new Date(year, monthNumber, 0, 12)),
    };
  }

  if (period === "CUSTOM") {
    return { dateFrom, dateTo };
  }

  return { dateFrom: "", dateTo: "" };
}
