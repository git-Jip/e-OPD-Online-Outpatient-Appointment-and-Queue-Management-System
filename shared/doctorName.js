/** Formats a known doctor's name without changing the stored name fields. */
export function formatDoctorName(doctor) {
  const parts = typeof doctor === "object" && doctor !== null
    ? [doctor.firstName, doctor.middleName, doctor.lastName, doctor.suffix]
      .filter(part => typeof part === "string" && part.trim())
    : [];
  const value = parts.length ? parts.join(" ")
    : typeof doctor === "string" ? doctor : doctor?.name ?? doctor?.displayName ?? "";
  const name = value
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/^(?:Dr\.?(?:\s+|$))+/iu, "")
    .replace(/(?:(?:^|[\s,]+)M\.?\s*D\.?)+[\s,]*$/iu, "")
    .replace(/[\s,]+$/u, "");
  return name ? `${name}, MD` : "";
}
