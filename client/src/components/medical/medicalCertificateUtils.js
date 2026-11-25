import { certificateRestPeriodError } from "../../../../shared/certificateRestPeriod.js";
import { CUSTOM_CERTIFICATE_TEMPLATE, PREDEFINED_CERTIFICATE_TEMPLATE, certificateBodyError, certificateBodyText, createEmptyCertificateBody } from "../../../../shared/certificateBody.js";
import { certificateAge } from "../../../../shared/certificatePatient.js";

export function hospitalToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

export function displayCertificateDate(value) {
  if (!value) return "Not recorded";
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-PH", {
    day: "numeric", month: "short", year: "numeric",
  });
}

export function createCertificateDraft(savedDraft, { preserveIssueDate = false } = {}) {
  const template = savedDraft ? savedDraft.template : PREDEFINED_CERTIFICATE_TEMPLATE;
  return {
    ...(template ? { template } : {}),
    ...(template === CUSTOM_CERTIFICATE_TEMPLATE ? {
      body: savedDraft?.body ? structuredClone(savedDraft.body) : createEmptyCertificateBody(),
    } : {}),
    statement: savedDraft?.statement ?? "",
    recommendations: savedDraft?.recommendations ?? "",
    issueDate: template && !preserveIssueDate ? hospitalToday() : savedDraft?.issueDate ?? hospitalToday(),
    validUntil: savedDraft?.validUntil ?? "",
    ...(Object.hasOwn(savedDraft ?? {}, "recipientDateOfBirth") ? { recipientDateOfBirth: savedDraft.recipientDateOfBirth } : {}),
    ...(Object.hasOwn(savedDraft ?? {}, "recipientAddress") ? { recipientAddress: savedDraft.recipientAddress } : {}),
    ...(Object.hasOwn(savedDraft ?? {}, "restPeriod") ? {
      restPeriod: savedDraft.restPeriod ? { ...savedDraft.restPeriod } : savedDraft.restPeriod,
    } : {}),
    signature: savedDraft?.signature ?? [],
  };
}

export function certificateDraftError(draft, { requireStatement = true, requireSignature = false } = {}) {
  if (draft.template === CUSTOM_CERTIFICATE_TEMPLATE) {
    const bodyError = certificateBodyError(draft.body);
    if (bodyError) return bodyError;
    if (requireStatement && certificateBodyText(draft.body).trim().length < 10) {
      return "Enter a certificate body of at least 10 characters.";
    }
  } else {
    if (requireStatement && draft.statement.trim().length < 10) return "Enter findings and diagnosis of at least 10 characters.";
    if (draft.statement.length > 2000) return "Findings and diagnosis must be 2,000 characters or fewer.";
    if (draft.recommendations.length > 1000) return "Recommendations must be 1,000 characters or fewer.";
    const restError = certificateRestPeriodError(draft.restPeriod);
    if (restError) return restError;
  }
  if (!draft.issueDate || draft.issueDate > hospitalToday()) return "Choose an issue date on or before today.";
  if (draft.recipientDateOfBirth && certificateAge(draft.recipientDateOfBirth, draft.issueDate) === null) {
    return "Enter a valid birthdate on or before the issue date.";
  }
  if (draft.recipientAddress?.length > 500) return "Address must be 500 characters or fewer.";
  if (draft.validUntil && draft.validUntil < draft.issueDate) return "The valid-until date cannot be before the issue date.";
  if (requireSignature && !draft.signature.some((stroke) => stroke.some(([x, y]) => Math.hypot(x - stroke[0][0], y - stroke[0][1]) >= 3))) {
    return "Add your signature before finishing the certificate.";
  }
  return "";
}

export function certificateVisitType(visit) {
  if (visit.source === "WALK_IN" || visit.bookingPath === "WALK_IN") return "Walk-in";
  return visit.bookingPath === "SCHEDULE" ? "Clinic schedule" : "Appointment";
}
