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
  return {
    ...(!savedDraft ? { template: "PATIENT_SCOPE_V1" } : savedDraft.template ? { template: savedDraft.template } : {}),
    statement: savedDraft?.statement ?? "",
    recommendations: savedDraft?.recommendations ?? "",
    issueDate: savedDraft?.template === "PATIENT_SCOPE_V1" && !preserveIssueDate ? hospitalToday() : savedDraft?.issueDate ?? hospitalToday(),
    validUntil: savedDraft?.validUntil ?? "",
    signature: savedDraft?.signature ?? [],
  };
}

export function certificateDraftError(draft, { requireStatement = true, requireSignature = false } = {}) {
  if (requireStatement && draft.statement.trim().length < 10) return "Enter scope or remarks of at least 10 characters.";
  if (draft.statement.length > 2000) return "Scope and remarks must be 2,000 characters or fewer.";
  if (draft.recommendations.length > 1000) return "Recommendations must be 1,000 characters or fewer.";
  if (!draft.issueDate || draft.issueDate > hospitalToday()) return "Choose an issue date on or before today.";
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
