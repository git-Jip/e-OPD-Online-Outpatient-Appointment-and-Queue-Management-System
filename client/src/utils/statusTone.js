/* One source of truth for what every clinical status looks like.
 *
 * This replaced four near-identical appointment maps that had already drifted
 * apart -- IN_QUEUE was cyan on two pages and violet on two others, CANCELLED
 * was slate in one place and red in another, and IN_CONSULTATION managed to be
 * indigo, violet and emerald depending on which page you opened. Staff moving
 * between the queue board and the dashboard were reading the same state in
 * different colours.
 *
 * Every status carries an ICON as well as a tone. That is not decoration: the
 * hospital palette puts green in the interface chrome, and orange and green are
 * the worst pair for red-green colour blindness, which about one man in twelve
 * has. A clerk scanning a queue board has to be able to tell approved from
 * pending without relying on hue at all, so shape carries the same information.
 */

/* Fill + border + text for each meaning. Tones repeat across statuses; the icon
   is what keeps two statuses sharing a tone distinguishable.

   The brand green is deliberately absent. It is close enough in hue to `success`
   that their pale fills cannot be told apart, so using it here would have made
   CHECKED IN and COMPLETED look like the same state. Chrome is chrome; status is
   status. The identity orange is absent for the same kind of reason -- it is a
   few degrees from `pending`. */
const toneClasses = {
  active: "border-active-200 bg-active-50 text-active-800",
  info: "border-info-200 bg-info-50 text-info-800",
  success: "border-success-200 bg-success-50 text-success-800",
  pending: "border-pending-200 bg-pending-50 text-pending-800",
  /* Deliberately louder than `pending`. The queue board sorts on APPROVED
     alone, so an unverified priority claim has to announce that this row is
     still sitting in regular order until someone checks the patient's ID. */
  pendingStrong: "border-pending-300 bg-pending-100 text-pending-900",
  danger: "border-danger-200 bg-danger-50 text-danger-700",
  neutral: "border-slate-200 bg-slate-50 text-slate-700",
  muted: "border-slate-200 bg-slate-100 text-slate-600",
};

const appointmentStatuses = {
  PENDING: { tone: "pending", icon: "clock" },
  CONFIRMED: { tone: "info", icon: "check" },
  CHECKED_IN: { tone: "info", icon: "arrowIn" },
  IN_QUEUE: { tone: "info", icon: "queue" },
  IN_CONSULTATION: { tone: "active", icon: "dot" },
  COMPLETED: { tone: "success", icon: "checkDouble" },
  REJECTED: { tone: "danger", icon: "cross" },
  CANCELLED: { tone: "danger", icon: "cross" },
  NO_SHOW: { tone: "muted", icon: "dash" },
  EXPIRED: { tone: "muted", icon: "dash" },
};

const queueStatuses = {
  WAITING: { tone: "neutral", icon: "clock" },
  CALLED: { tone: "info", icon: "bell" },
  SERVING: { tone: "active", icon: "dot" },
  COMPLETED: { tone: "success", icon: "checkDouble" },
  SKIPPED: { tone: "pending", icon: "skip" },
  CANCELLED: { tone: "danger", icon: "cross" },
};

const priorityStatuses = {
  PENDING: { tone: "pendingStrong", icon: "clock" },
  APPROVED: { tone: "success", icon: "check" },
  REJECTED: { tone: "muted", icon: "dash" },
};

/* Staff-side payment states. "Payment pending" means something different to a
   patient than to a clerk, which is why the patient map below is separate
   rather than an alias. */
const paymentStatuses = {
  VERIFIED: { tone: "success", icon: "check", label: "Paid" },
  PENDING_VERIFICATION: { tone: "pending", icon: "clock" },
  REFUNDED: { tone: "info", icon: "arrowBack" },
  REJECTED: { tone: "danger", icon: "cross" },
  UNPAID: { tone: "neutral", icon: "dash" },
};

const patientPaymentStatuses = {
  REFUNDED: { tone: "info", icon: "arrowBack", label: "Refunded" },
  PAID: { tone: "success", icon: "check" },
  PAYMENT_PENDING: { tone: "info", icon: "clock" },
  PAY_ONSITE: { tone: "pending", icon: "cash" },
  NEEDS_CORRECTION: { tone: "danger", icon: "cross" },
  UNPAID: { tone: "neutral", icon: "dash" },
};

const medicalRequestStatuses = {
  PENDING: { tone: "pending", icon: "clock", label: "Submitted" },
  IN_REVIEW: { tone: "info", icon: "clock", label: "Being prepared" },
  READY_FOR_RELEASE: { tone: "success", icon: "check" },
  RELEASED: { tone: "success", icon: "checkDouble" },
  REJECTED: { tone: "danger", icon: "cross" },
  CANCELLED: { tone: "muted", icon: "dash" },
};

const accountStatuses = {
  ACTIVE: { tone: "success", icon: "check" },
  INACTIVE: { tone: "muted", icon: "dash" },
  SUSPENDED: { tone: "danger", icon: "cross" },
  ARCHIVED: { tone: "muted", icon: "dash" },
  UNKNOWN: { tone: "neutral", icon: "dash" },
};

const recordClaimStatuses = {
  PENDING: { tone: "pending", icon: "clock", label: "Pending" },
  APPROVED: { tone: "success", icon: "check", label: "Connected" },
  REJECTED: { tone: "danger", icon: "cross", label: "Not connected" },
  DISMISSED: { tone: "muted", icon: "dash", label: "Withdrawn" },
};

const recordLinkStatuses = {
  ...recordClaimStatuses,
  DIFFERENT_PATIENTS: { tone: "neutral", icon: "check", label: "Different patients" },
  DUPLICATE_NEEDS_CORRECTION: { tone: "pending", icon: "clock", label: "Needs correction" },
};

const backupStatuses = {
  PENDING: { tone: "pending", icon: "clock" },
  COMPLETED: { tone: "success", icon: "check" },
  FAILED: { tone: "danger", icon: "cross" },
  RESTORED: { tone: "success", icon: "checkDouble" },
  UNKNOWN: { tone: "neutral", icon: "dash" },
};

const reportStatuses = {
  GENERATING: { tone: "pending", icon: "clock" },
  READY: { tone: "success", icon: "check" },
  FAILED: { tone: "danger", icon: "cross" },
  UNKNOWN: { tone: "neutral", icon: "dash" },
};

const auditStatuses = {
  SUCCESS: { tone: "success", icon: "check", label: "Successful" },
  FAILED: { tone: "danger", icon: "cross", label: "Failed" },
  DENIED: { tone: "danger", icon: "cross", label: "Denied" },
  UNKNOWN: { tone: "neutral", icon: "dash", label: "Not recorded" },
};

const statusSets = {
  feedback: { map: {
    PENDING_REVIEW: { tone: "pending", icon: "clock", label: "Pending review" },
    REVIEWED_PRIVATE: { tone: "neutral", icon: "eye", label: "Reviewed privately" },
    PUBLISHED: { tone: "success", icon: "check", label: "Published" },
    HIDDEN: { tone: "muted", icon: "dash", label: "Hidden" },
  }, fallback: "PENDING_REVIEW" },
  appointment: { map: appointmentStatuses, fallback: "NO_SHOW" },
  queue: { map: queueStatuses, fallback: "WAITING" },
  priority: { map: priorityStatuses, fallback: "PENDING" },
  payment: { map: paymentStatuses, fallback: "UNPAID" },
  patientPayment: { map: patientPaymentStatuses, fallback: "UNPAID" },
  medicalRequest: { map: medicalRequestStatuses, fallback: "CANCELLED" },
  account: { map: accountStatuses, fallback: "UNKNOWN" },
  recordClaim: { map: recordClaimStatuses, fallback: "PENDING" },
  recordLink: { map: recordLinkStatuses, fallback: "PENDING" },
  backup: { map: backupStatuses, fallback: "UNKNOWN" },
  report: { map: reportStatuses, fallback: "UNKNOWN" },
  audit: { map: auditStatuses, fallback: "UNKNOWN" },
};

/**
 * Turns an enum value into the words a person reads.
 * @param value - Status or category enum value.
 * @returns Human-readable label.
 */
export function formatStatusLabel(value) {
  return String(value ?? "").replaceAll("_", " ");
}

/**
 * Looks up how a status should be presented.
 * @param kind - Which status set the value belongs to.
 * @param status - The status enum value.
 * @returns Tone name, icon name, and the CSS classes for the badge.
 */
export function statusPresentation(kind, status) {
  const set = statusSets[kind];

  if (!set) {
    throw new Error(`Unknown status set: ${kind}`);
  }

  const entry = set.map[status] ?? set.map[set.fallback];

  return {
    tone: entry.tone,
    icon: entry.icon,
    className: toneClasses[entry.tone],
    label: entry.label ?? formatStatusLabel(status),
  };
}

/**
 * The badge classes alone, for callers that build their own element.
 * @param kind - Which status set the value belongs to.
 * @param status - The status enum value.
 * @returns Border, background and text classes.
 */
export function statusTone(kind, status) {
  return statusPresentation(kind, status).className;
}
