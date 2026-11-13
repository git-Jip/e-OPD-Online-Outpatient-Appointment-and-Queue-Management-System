function dateParts(value) {
  const text = value instanceof Date && !Number.isNaN(value.getTime())
    ? value.toISOString().slice(0, 10) : String(value ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(text)) return null;
  const date = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) return null;
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), date };
}

/** Completed years at issuance, independent of the device clock or timezone. */
export function certificateAge(dateOfBirth, issueDate) {
  const birth = dateParts(dateOfBirth), issued = dateParts(issueDate);
  if (!birth || !issued || birth.date > issued.date) return null;
  const beforeBirthday = issued.month < birth.month || (issued.month === birth.month && issued.day < birth.day);
  return issued.year - birth.year - Number(beforeBirthday);
}

export function certificatePatientAddress(patient) {
  const parts = [patient?.addressLine, patient?.city, patient?.province, patient?.postalCode]
    .map(part => typeof part === "string" ? part.replace(/\s+/gu, " ").trim() : "")
    .filter(Boolean);
  return parts.length ? parts.join(", ") : String(patient?.patientAddress ?? "").replace(/\s+/gu, " ").trim();
}

/** Shared wording for online certificates and locally prepared working copies. */
export function predefinedCertificateIntroduction(context) {
  const patient = String(context.patientName ?? "").replace(/\s+/gu, " ").trim();
  const age = certificateAge(context.dateOfBirth, context.issueDate);
  const ageText = age === null ? "age not recorded" : `${age} ${age === 1 ? "year" : "years"} old`;
  const address = certificatePatientAddress(context);
  const residence = address ? `presently residing at ${address}` : "address not recorded";
  const examined = dateParts(context.consultationDate);
  const dateText = examined?.date.toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
  return `This is to certify that ${patient}, ${ageText}, ${residence}, has been examined at Balayan Bayview Hospital & Medical Center${dateText ? ` on ${dateText}` : ". Examination date: Not recorded"}.`;
}

export function predefinedCertificateRequest(context) {
  const patient = String(context.patientName ?? "").replace(/\s+/gu, " ").trim();
  const purpose = String(context.purpose ?? "").replace(/\s+/gu, " ").trim();
  const purposeText = purpose && purpose.toLowerCase() !== "medical certificate"
    ? `for ${purpose}` : "for whatever purpose it may serve best";
  return `This is issued upon the request of ${patient} ${purposeText}, except for medico-legal purposes.`;
}
