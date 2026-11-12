const units = { DAY: "day", WEEK: "week", MONTH: "month" };

function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value) || value.startsWith("0000-")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function certificateRestPeriodError(value) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "object" || Array.isArray(value)) return "Choose a rest duration or a From/To date range.";
  const keys = value.type === "DURATION" ? ["type", "count", "unit"] : ["type", "from", "to"];
  if (Object.keys(value).some((key) => !keys.includes(key))) return "Choose either a rest duration or a From/To date range.";
  if (value.type === "DURATION") {
    if (!Number.isSafeInteger(value.count) || value.count < 1) return "Enter a positive whole number for the rest duration.";
    if (typeof value.unit !== "string" || !Object.hasOwn(units, value.unit)) return "Choose days, weeks, or months for the rest duration.";
    return "";
  }
  if (value.type === "DATE_RANGE") {
    if (!isDate(value.from)) return "Enter a valid Rest Start date.";
    if (!isDate(value.to)) return "Enter a valid Rest End date.";
    if (value.to < value.from) return "Rest End cannot be before Rest Start.";
    return "";
  }
  return "Choose a rest duration or a From/To date range.";
}

export function formatCertificateRestClause(value) {
  const error = certificateRestPeriodError(value);
  if (error) throw new TypeError(error);
  if (!value) return "";
  if (value.type === "DURATION") {
    return `, who is advised to rest for ${value.count} ${units[value.unit]}${value.count === 1 ? "" : "s"}`;
  }
  const format = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-PH", {
    month: "long", day: "numeric", year: "numeric", timeZone: "UTC",
  });
  return `, who is advised to rest from ${format(value.from)} to ${format(value.to)}, inclusive`;
}
