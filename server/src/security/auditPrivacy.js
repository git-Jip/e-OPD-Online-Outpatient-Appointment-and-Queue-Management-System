const OMITTED = "[Sensitive content omitted]";
const PERSONAL = /^(?:firstName|middleName|lastName|suffix|name|patientName|doctorName|fullName|email|contactNumber|contactNumberNormalized|secretaryContactNumber|addressLine|city|province|postalCode|dateOfBirth|birthDate|licenseNumber|hospitalPatientNumber|previousHospitalDoctor|submittedFullName|submittedContactNumber|submittedDateOfBirth)$/iu;
const SECRET = /password|(?:access|refresh|authorization|verification|replacement|recovery|reset|pairing|secret|session).*?(?:token|code|key|id|hash)|token|secret|signature|privateKey|encryptionKey|connectionString|databaseUrl|storagePath|dataUrl|(?:invitation|reset|verification|signed|document|file|upload|checkout).*url/iu;
const CLINICAL = /diagnosis|statement|recommendation|reasonForVisit|medicalFindings|documentBody|fileBody|^draft$|^notes$|^bio$/iu;
const safeString = value => [...value].filter(character => {
  const code = character.codePointAt(0);
  return code >= 32 && code !== 127 || [9, 10, 13].includes(code);
}).join("").slice(0, 1000);

export function sanitizeAuditValues(value, depth = 0) {
  if (value === undefined || value === null) return value;
  if (depth > 6) return "[Details omitted]";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return String(value);
  if (typeof value === "string") {
    if (/data:[^;]+;base64,|Bearer\s+\S+|\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/iu.test(value)) return OMITTED;
    return safeString(value);
  }
  if (Array.isArray(value)) return value.slice(0, 100).map(item => sanitizeAuditValues(item, depth + 1));
  if (typeof value !== "object") return value;
  if (typeof value.toJSON === "function") return sanitizeAuditValues(value.toJSON(), depth + 1);
  return Object.fromEntries(Object.entries(value).slice(0, 100).map(([key, entry]) => [key,
    (SECRET.test(key) && typeof entry !== "boolean") || CLINICAL.test(key) || PERSONAL.test(key) || key === "code"
      ? entry === null || entry === undefined || entry === "" ? entry : OMITTED
      : sanitizeAuditValues(entry, depth + 1),
  ]));
}

export function changedAuditFields(before, after) {
  if (!before || !after || typeof before !== "object" || typeof after !== "object") return [];
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(key => !["updatedAt", "createdAt"].includes(key) && JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .sort();
}

export function auditReason(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  return String(sanitizeAuditValues(value.trim())).slice(0, 500);
}
