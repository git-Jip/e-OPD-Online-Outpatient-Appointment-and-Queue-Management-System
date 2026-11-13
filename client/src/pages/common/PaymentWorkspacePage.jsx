import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { formatDoctorName } from "../../../../shared/doctorName.js";
import { AdditionalServiceRows } from "../../components/common/AdditionalServiceRows.jsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { Pager } from "../../components/common/Pager.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { applyUnbilledConsultationRates, isPaymentForReview } from "../../utils/payments.js";
import { getLocalDateText } from "../../utils/date.js";
import { medicalRequestDeliveryLabel } from "../../utils/medicalRequestDelivery.js";
import { getReportDateRange } from "../../utils/reportPeriod.js";
import { calculateRuleDiscountCents } from "../../../../shared/discount.js";

const today = getLocalDateText();
const hospitalTimeZone = "Asia/Manila";
const keepSavedDiscount = "saved";

const emptyForm = {
  appointmentId: "",
  servicePriceRuleId: "",
  subtotal: "",
  totalDiscount: "0",
  discountChoice: "",
  savedDiscount: null,
  amountPaid: "",
  method: "CASH",
  paymentProvider: "",
  externalReference: "",
  paidOnsite: false,
  additionalServices: [],
};

const emptyListLoader = async () => [];
const historyPageSize = 10;
const defaultBillableStatuses = [];
const defaultHistoryPaymentStatuses = ["VERIFIED"];
const defaultWorklistPaymentStatuses = [
  "UNPAID",
  "PENDING_VERIFICATION",
  "REJECTED",
];
const emptyAdditionalService = { label: "", amount: "", quantity: "1" };

const statusLabels = {
  PENDING_VERIFICATION: "For review",
  REFUNDED: "Refunded",
  REJECTED: "Rejected",
  UNPAID: "Unpaid",
  VERIFIED: "Paid",
};

const paymentTypeFilters = [
  { label: "All", value: "ALL" },
  { label: "Appointment", value: "APPOINTMENT" },
  { label: "By schedule", value: "SCHEDULE" },
  { label: "Medical request", value: "MEDICAL_REQUEST" },
];

const iconPaths = {
  check: "M20 6 9 17l-5-5",
  money: "M4 7h16v10H4V7Zm0 3h16M7 14h4",
  plus: "M12 5v14M5 12h14",
  qr: "M4 4h6v6H4V4Zm10 0h6v6h-6V4ZM4 14h6v6H4v-6Zm10 0h2v2h-2v-2Zm4 0h2v6h-2v-6Zm-4 4h2v2h-2v-2Z",
  refresh: "M20 6v5h-5M4 18v-5h5M18.2 9A7 7 0 0 0 6.3 6.8M5.8 15a7 7 0 0 0 11.9 2.2",
  review: "M9 5h6M9 13h6M9 17h4M8 3h8l1 3h2v14H5V6h2l1-3Z",
  search: "m21 21-5.2-5.2M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  x: "M18 6 6 18M6 6l12 12",
};

/* Every dialog on this page is mounted through here, on <body>.
 *
 * The charge panel these dialogs are written inside is `xl:sticky`, and a
 * sticky element is its own stacking context: a `fixed inset-0 z-50` child
 * of it cannot rise above anything outside that panel, however high its
 * z-index goes. On a wide screen that left the dashboard top bar (z-20) and
 * sidebar (z-30) painting over the open dialog, and the backdrop dimming
 * only the panel. Mounting the layer on <body> puts it back in the page's
 * own stacking order, where z-50 means what it says. */
function ModalLayer({ children }) {
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-hero/35 p-4">
      {children}
    </div>,
    document.body,
  );
}

function LineIcon({ name, className = "h-5 w-5" }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24">
      <path
        d={iconPaths[name]}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function money(value, compact = false) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    maximumFractionDigits: compact ? 0 : 2,
  }).format(Number(value ?? 0));
}

function discountRuleValue(rule) {
  return rule.valueType === "PERCENTAGE" ? `${rule.value}%` : money(rule.value);
}

function methodLabel(method) {
  const labels = {
    CARD: "Card",
    CASH: "Cash",
    E_WALLET: "E-wallet",
    ONLINE: "Online",
    FULL_DISCOUNT: "Full discount",
  };

  return labels[method] ?? method?.replaceAll("_", " ") ?? "Unknown";
}

function formatStatus(status) {
  return statusLabels[status] ?? status?.replaceAll("_", " ") ?? "Unknown";
}

function formatSyncTime(date) {
  return date
    ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "Not synced";
}

function formatDateTime(value, timeZone) {
  if (!value) return "Not recorded";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";

  return date.toLocaleString("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  });
}

function formatCountdown(milliseconds) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function isPaymentQrActive(payment) {
  const expiresAt = new Date(payment?.paymentQr?.expiresAt ?? 0).getTime();
  return (
    Boolean(payment?.paymentQr?.active) &&
    Number.isFinite(expiresAt) &&
    expiresAt > Date.now()
  );
}

function asList(value) {
  return Array.isArray(value) ? value : [];
}

function appointmentPatientName(appointment) {
  return appointment?.patient?.name ?? "Unknown patient";
}

function doctorName(appointment) {
  return formatDoctorName(appointment?.doctor) || "Unknown doctor";
}

function paymentPatientName(payment) {
  return (
    payment.appointment?.patient?.name ??
    payment.medicalRequest?.patient?.name ??
    "Unknown patient"
  );
}

function paymentContext(payment) {
  if (payment.medicalRequest) {
    const requestType = payment.medicalRequest.serviceName ?? formatStatus(payment.medicalRequest.requestType);
    const doctor = formatDoctorName(payment.medicalRequest.doctor) || "Assigned doctor";
    return `${requestType} | ${doctor}`;
  }

  return `${doctorName(payment.appointment)} | ${payment.appointment?.startTime ?? "No time"}`;
}

function paymentType(payment) {
  if (payment.medicalRequest) return "MEDICAL_REQUEST";
  return payment.appointment?.bookingPath === "SCHEDULE"
    ? "SCHEDULE"
    : "APPOINTMENT";
}

function paymentTypeLabel(payment) {
  return (
    paymentTypeFilters.find((filter) => filter.value === paymentType(payment))
      ?.label ?? "Payment"
  );
}

function paymentDoctorName(payment) {
  return (
    payment.appointment?.doctor?.name ??
    payment.medicalRequest?.doctor?.name ??
    "Assigned doctor"
  );
}

function paymentVisitLabel(payment) {
  if (payment.appointment) {
    const timeLabel =
      payment.appointment.bookingPath === "SCHEDULE"
        ? "Clinic queue"
        : [payment.appointment.startTime, payment.appointment.endTime]
            .filter(Boolean)
            .join(" - ");

    return [payment.appointment.appointmentDate, timeLabel]
      .filter(Boolean)
      .join(" | ");
  }

  if (payment.medicalRequest) {
    const requestType = payment.medicalRequest.serviceName ?? formatStatus(payment.medicalRequest.requestType);
    const deliveryMethod = medicalRequestDeliveryLabel(payment.medicalRequest.deliveryMethod);

    return `${requestType} | ${deliveryMethod}`;
  }

  return "Visit details unavailable";
}

function paymentLineItems(payment) {
  return Array.isArray(payment.lineItems) ? payment.lineItems : [];
}

function paymentBillItems(payment) {
  const lineItems = paymentLineItems(payment);
  if (lineItems.length > 0) return lineItems;

  return [
    {
      id: "base-charge",
      label: payment.servicePriceRule?.name ?? "Manual charge",
      amount: payment.subtotal,
      sortOrder: 0,
    },
  ];
}

function paymentChargeFormValues(payment) {
  const existingLineItems = paymentBillItems(payment);
  const baseLineItem = existingLineItems.find((item) => item.sortOrder === 0);
  const savedDiscount = payment.appliedDiscount ?? null;
  const additionalServices = existingLineItems
    .filter((item) => item.sortOrder > 0)
    .map((item) => ({
      label: item.label,
      amount: String(item.unitAmount ?? Number(item.amount) / (item.quantity ?? 1)),
      quantity: String(item.quantity ?? 1),
    }));

  return {
    amountPaid: "",
    externalReference: "",
    method: "CASH",
    paymentProvider: "",
    paidOnsite: false,
    servicePriceRuleId: payment.servicePriceRule?.id ?? "",
    subtotal: payment.needsBilling ? "" : String(baseLineItem?.amount ?? 0),
    totalDiscount: savedDiscount ? "0" : String(payment.totalDiscount),
    discountChoice: savedDiscount ? keepSavedDiscount : "",
    savedDiscount,
    additionalServices,
  };
}

function additionalServicesMatch(left, right) {
  return (
    left.length === right.length &&
    left.every(
      (service, index) =>
        service.label === right[index]?.label &&
        service.amount === right[index]?.amount &&
        service.quantity === right[index]?.quantity,
    )
  );
}

function FieldLabel({ children }) {
  return <span className="text-sm text-ink">{children}</span>;
}

function historyPaymentDateText(payment, timeZone) {
  for (const [label, value] of [
    ["Paid", payment.paidAt],
    ["Paid", payment.verifiedAt],
  ]) {
    if (!value) continue;
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return `${label}: ${formatDateTime(date, timeZone)}`;
    }
  }
  return "Date not recorded";
}

function PaymentRow({
  payment,
  isHistory,
  paymentTimeZone,
  canSelect,
  isSelected,
  onSelect,
}) {
  const amountDue = Number(payment.amountDue ?? 0);
  const amountPaid = Number(payment.amountPaid ?? 0);
  const balance = Math.max(amountDue - amountPaid, 0);
  const helperText =
    payment.status === "UNPAID"
      ? isPaymentQrActive(payment)
        ? "QR payment pending"
        : payment.onsitePaymentRequestedAt
        ? "Pay onsite selected"
        : payment.isPosted
          ? "Ready for payment"
          : "Charges to prepare"
      : payment.paidAt
        ? `Paid ${money(amountPaid)}`
        : paymentTypeLabel(payment);

  return (
    <article
      className={`border-t border-hairline first:border-t-0 ${
        canSelect ? "cursor-pointer hover:bg-brand-50/60" : "hover:bg-canvas-soft/70"
      } ${isSelected ? "bg-brand-50/60 ring-1 ring-inset ring-brand-200" : ""}`}
      onClick={canSelect ? () => onSelect(payment) : undefined}
      onKeyDown={
        canSelect
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect(payment);
              }
            }
          : undefined
      }
      role={canSelect ? "button" : undefined}
      tabIndex={canSelect ? 0 : undefined}
      aria-pressed={canSelect ? isSelected : undefined}
    >
      <div className="grid gap-4 px-5 py-4 lg:grid-cols-[minmax(0,1.5fr)_0.8fr_auto] lg:items-center">
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className="truncate text-sm text-ink">
              {paymentPatientName(payment)}
            </p>
            <span className="rounded-full bg-canvas-muted px-2 py-0.5 text-[11px] font-semibold text-ink-soft">
              {paymentTypeLabel(payment)}
            </span>
          </div>
          <p className="mt-1 truncate text-sm text-ink-soft">
            {paymentContext(payment)}
          </p>
          {isHistory || paymentTimeZone ? (
            <p className="mt-1 text-xs text-ink-soft">
              {historyPaymentDateText(payment, paymentTimeZone)}
            </p>
          ) : null}
        </div>

        <div className="tabular-nums">
          <p className="text-sm font-semibold text-ink">
            {payment.needsBilling ? "Not set" : money(amountDue)}
          </p>
          <p className="mt-1 truncate text-xs text-ink-soft">
            {payment.status === "UNPAID" && !payment.isPosted
              ? helperText
              : balance > 0
                ? `${money(balance)} balance`
                : helperText}
          </p>
        </div>

        <div className="lg:justify-self-end">
          <StatusBadge kind="payment" status={payment.status} />
        </div>
      </div>

      {payment.rejectionReason ? (
        <div className="border-t border-danger-100 bg-danger-50 px-5 py-3 text-sm text-danger-700">
          {payment.rejectionReason}
        </div>
      ) : null}
    </article>
  );
}

function PaymentQrModal({
  payment,
  qr,
  loading,
  syncing,
  now,
  error,
  onClose,
  onRefresh,
  onRegenerate,
}) {
  if (!payment) return null;

  const expiresAt = new Date(qr?.expiresAt ?? 0).getTime();
  const remaining = Number.isFinite(expiresAt) ? expiresAt - now : 0;
  const isPaid = qr?.status === "paid" || payment.status === "VERIFIED";
  const isPending = qr?.status === "pending" && remaining > 0;
  const isExpired = !loading && !isPaid && !isPending;

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[90] flex items-center justify-center overflow-hidden bg-hero/55 p-3-[2px] sm:p-6"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-qr-title"
        className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-hairline bg-white sm:max-h-[calc(100dvh-3rem)]"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-hairline px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-brand-100">
              <LineIcon name="qr" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-accent-700">
                QR Ph payment
              </p>
              <h2
                id="payment-qr-title"
                className="mt-1 text-xl font-semibold tracking-tight text-ink"
              >
                Scan to pay
              </h2>
              <p className="mt-1 truncate text-sm font-medium text-ink-soft">
                {paymentPatientName(payment)} | {paymentTypeLabel(payment)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment QR"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xl font-medium text-ink-soft transition hover:bg-canvas-muted hover:text-ink"
          >
            ×
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {error ? (
            <p className="mb-4 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-semibold text-danger-700">
              {error}
            </p>
          ) : null}

          <div className="grid gap-5 md:grid-cols-[minmax(17rem,0.9fr)_minmax(0,1.1fr)] md:items-center">
            <div className="grid min-h-80 place-items-center rounded-2xl border border-hairline bg-canvas-soft p-5">
              {loading ? (
                <div className="text-center">
                  <span className="mx-auto block h-10 w-10 animate-spin rounded-full border-4 border-brand-100 border-t-brand-700" />
                  <p className="mt-4 text-sm font-semibold text-ink-soft">
                    Generating secure QR...
                  </p>
                </div>
              ) : isPaid ? (
                <div className="text-center text-success-700">
                  <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-success-100">
                    <LineIcon name="check" className="h-8 w-8" />
                  </span>
                  <p className="mt-4 text-lg font-semibold">Payment received</p>
                  <p className="mt-1 text-sm font-medium text-success-700">
                    PayMongo confirmed this transaction.
                  </p>
                </div>
              ) : isPending && qr?.imageUrl ? (
                <img
                  src={qr.imageUrl}
                  alt={`QR Ph payment code for ${paymentPatientName(payment)}`}
                  className="aspect-square w-full max-w-72 rounded-xl border border-hairline bg-white object-contain p-3"
                />
              ) : (
                <div className="text-center text-pending-700">
                  <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-pending-100">
                    <LineIcon name="refresh" className="h-8 w-8" />
                  </span>
                  <p className="mt-4 text-lg font-semibold">QR no longer active</p>
                  <p className="mt-1 text-sm font-medium text-pending-700">
                    Generate a new code before the patient pays.
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-4">
              <div className="rounded-2xl bg-hero p-5 text-white">
                <p className="text-xs font-semibold text-brand-200">
                  Exact amount
                </p>
                <p className="mt-2 text-4xl font-semibold tabular-nums">
                  {money(payment.amountDue)}
                </p>
                <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/15 pt-4">
                  <span className="text-sm font-semibold text-brand-100">
                    {isPaid
                      ? "Confirmed"
                      : isPending
                        ? "Time remaining"
                        : "Expired"}
                  </span>
                  <span className="font-mono text-lg font-semibold tabular-nums">
                    {isPaid ? "PAID" : formatCountdown(remaining)}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-hairline p-4">
                <p className="text-sm font-semibold text-ink-soft">
                  Patient instructions
                </p>
                <ol className="mt-3 space-y-2 text-sm font-medium leading-6 text-ink-soft">
                  <li>1. Open a participating bank or e-wallet app.</li>
                  <li>2. Scan the QR Ph code and confirm the encoded amount.</li>
                  <li>3. Keep this window open until payment is confirmed.</li>
                </ol>
              </div>

              {qr?.expiresAt && !isPaid ? (
                <p className="text-xs font-semibold text-ink-soft">
                  Expires {formatDateTime(qr.expiresAt)}. The same active code is
                  reused if this window is reopened.
                </p>
              ) : null}
            </div>
          </div>
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-hairline bg-canvas-soft px-5 py-4 sm:px-6">
          <p className="max-w-md text-xs font-semibold leading-5 text-ink-soft">
            QR payments are confirmed by PayMongo. Do not record the same payment
            manually while this code is active.
          </p>
          <div className="flex flex-wrap gap-2">
            {isExpired ? (
              <button
                type="button"
                onClick={onRegenerate}
                disabled={loading}
                className="primary-action disabled:opacity-60"
              >
                Generate new QR
              </button>
            ) : !isPaid ? (
              <button
                type="button"
                onClick={onRefresh}
                disabled={syncing || loading}
                className="quiet-action disabled:opacity-60"
              >
                {syncing ? "Checking..." : "Check payment status"}
              </button>
            ) : null}
            <button type="button" onClick={onClose} className="quiet-action">
              {isPaid ? "Done" : "Close"}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}

function PaymentReceiptModal({ payment, paymentTimeZone, onClose }) {
  if (!payment) return null;

  const billItems = paymentBillItems(payment);
  const amountDue = Number(payment.amountDue ?? 0);
  const amountPaid = Number(payment.amountPaid ?? 0);
  const discount = Number(payment.totalDiscount ?? 0);
  const balance = Math.max(amountDue - amountPaid, 0);
  const fullDiscount = payment.method === "FULL_DISCOUNT";
  const paymentMethod = [
    methodLabel(payment.method),
    payment.paymentProvider,
  ]
    .filter(Boolean)
    .join(" | ");

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-hidden bg-hero/55 p-3-[2px] sm:p-6"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-receipt-title"
        className="flex h-[calc(100dvh-1.5rem)] w-full max-w-7xl flex-col overflow-hidden rounded-2xl border border-hairline bg-white sm:h-[calc(100dvh-3rem)]"
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-hairline px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-success-50 text-success-700 ring-1 ring-success-100">
              <LineIcon name="check" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-success-700">
                {fullDiscount ? "Fully discounted bill" : "Paid transaction"}
              </p>
              <h2
                id="payment-receipt-title"
                className="mt-1 text-xl font-semibold tracking-tight text-ink"
              >
                {fullDiscount ? "Bill settlement" : "Payment receipt"}
              </h2>
              <p className="mt-1 truncate text-sm font-medium text-ink-soft">
                {paymentPatientName(payment)} | {paymentTypeLabel(payment)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment receipt"
            className="grid h-12 w-12 shrink-0 place-items-center rounded-lg text-ink-soft transition hover:bg-canvas-muted hover:text-ink"
          >
            <LineIcon name="x" className="h-6 w-6" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overscroll-contain overflow-y-auto px-5 py-5 sm:px-6">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-start">
            <div className="space-y-5">
              <div className="rounded-xl border border-success-100 bg-success-50/70 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-success-950">
                      {fullDiscount ? "Bill settled by full discount" : "Payment completed"}
                    </p>
                    <p className="mt-1 text-xs font-medium text-success-700">
                      {fullDiscount ? "Settled" : "Paid"} {formatDateTime(payment.paidAt ?? payment.verifiedAt, paymentTimeZone)}
                    </p>
                  </div>
                  <p className="text-2xl font-semibold tabular-nums text-success-800">
                    {money(amountPaid)}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="text-sm font-semibold uppercase tracking-wide text-ink">
                  Transaction details
                </h3>
                <dl className="mt-3 grid gap-x-5 gap-y-4 rounded-xl border border-hairline p-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      Transaction ID
                    </dt>
                    <dd className="mt-1 break-all font-mono text-xs font-semibold text-ink">
                      {payment.id}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      Patient
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-ink">
                      {paymentPatientName(payment)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      Doctor
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-ink">
                      {paymentDoctorName(payment)}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      Visit or request
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-ink">
                      {paymentVisitLabel(payment)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      Payment method
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-ink">
                      {paymentMethod}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      Reference
                    </dt>
                    <dd className="mt-1 break-all text-sm font-semibold text-ink">
                      {payment.externalReference || "No external reference"}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>

            <div className="rounded-xl border border-hairline bg-canvas-soft/60 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-accent-700">
                    Receipt breakdown
                  </p>
                  <h3 className="mt-1 text-lg font-semibold text-ink">
                    Itemized charges
                  </h3>
                </div>
                <StatusBadge kind="payment" status={payment.status} />
              </div>

              <div className="mt-4 overflow-hidden rounded-lg border border-hairline bg-white">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 border-b border-hairline bg-canvas-soft px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  <span>Description</span>
                  <span>Amount</span>
                </div>
                <div className="divide-y divide-hairline">
                  {billItems.map((item) => (
                    <div
                      key={item.id ?? `${item.label}-${item.sortOrder}`}
                      className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 px-4 py-3 text-sm"
                    >
                      <div className="min-w-0 break-words font-medium text-ink">
                        <span>{item.label}</span>
                        {Number(item.quantity) > 1 ? <p className="mt-1 text-xs font-normal text-ink-soft">{item.quantity} × {money(item.unitAmount ?? Number(item.amount) / item.quantity)}</p> : null}
                      </div>
                      <span className="font-semibold tabular-nums text-ink">
                        {money(item.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <dl className="mt-4 grid gap-2.5 text-sm">
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-ink-soft">Subtotal</dt>
                  <dd className="font-semibold tabular-nums text-ink">
                    {money(payment.subtotal)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="min-w-0 break-words text-ink-soft">
                    {payment.appliedDiscount?.name ?? "Discount"}
                  </dt>
                  <dd className="font-semibold tabular-nums text-ink">
                    {discount > 0 ? `-${money(discount)}` : money(0)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 border-t border-hairline pt-3">
                  <dt className="font-semibold text-ink">Total bill</dt>
                  <dd className="text-lg font-semibold tabular-nums text-ink">
                    {money(amountDue)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="font-semibold text-success-700">Amount received</dt>
                  <dd className="text-lg font-semibold tabular-nums text-success-700">
                    {money(amountPaid)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 border-t border-hairline pt-3">
                  <dt className="font-semibold text-ink">Balance</dt>
                  <dd className="font-semibold tabular-nums text-ink">
                    {money(balance)}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-hairline bg-canvas-soft px-5 py-4 sm:px-6">
          <p className="text-xs font-semibold text-ink-soft">
            This paid transaction is read-only.
          </p>
        </div>
      </section>
    </div>
  );
}

function comparePayments(left, right) {
  return String(right.createdAt ?? "").localeCompare(String(left.createdAt ?? "")) ||
    String(right.id).localeCompare(String(left.id));
}

export function PaymentWorkspacePage({
  getAppointmentsForBilling = emptyListLoader,
  getPaymentRecords,
  getDoctors = null,
  getHistoryPage = null,
  getPaymentPage = null,
  generatePaymentQr = null,
  getPaymentQrStatus = null,
  saveMedicalRequestPaymentRecord = emptyListLoader,
  savePaymentRecord = emptyListLoader,
  verifyPaymentRecord = emptyListLoader,
  getPriceRules = emptyListLoader,
  getDiscountRules = null,
  canRecordPayments = true,
  canVerifyPayments = true,
  combinePaymentViews = false,
  showPaymentMethodFilter = false,
  showPaymentDateFilter = false,
  recordMode = "PAYMENT",
  billableStatuses = defaultBillableStatuses,
  headerEyebrow = "OPD billing",
  headerVariant = "hero",
  headerTitle = "Payment workspace",
  headerDescription = "Review posted payments, verify references, and record outpatient charges.",
  showHeaderControls = true,
  filterPaymentsByDate = true,
  autoRefreshMs = 0,
  worklistPaymentStatuses = defaultWorklistPaymentStatuses,
  historyPaymentStatuses = defaultHistoryPaymentStatuses,
  reconciliationPanel = null,
}) {
  const isReadOnlyPaymentView = !canRecordPayments && !canVerifyPayments;
  const isSecretaryWorkspace = recordMode === "CHARGE_ONLY";
  const [date, setDate] = useState(today);
  const [appointments, setAppointments] = useState([]);
  const [payments, setPayments] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [selectedDoctor, setSelectedDoctor] = useState(null);
  const doctorId = selectedDoctor?.id ?? "";
  const [priceRules, setPriceRules] = useState([]);
  const [discountRuleList, setDiscountRuleList] = useState({ rules: [], status: "idle" });
  const discountRuleRequestId = useRef(0);
  const [form, setForm] = useState(emptyForm);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const savingPaymentRef = useRef(false);
  const [chargeError, setChargeError] = useState("");
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [rejectingPaymentId, setRejectingPaymentId] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [activePaymentType, setActivePaymentType] = useState("ALL");
  const [paymentChannel, setPaymentChannel] = useState("ALL");
  const [paymentPeriod, setPaymentPeriod] = useState("ALL");
  const [paymentDateFilter, setPaymentDateFilter] = useState({ period: "ALL" });
  const [customPaymentDates, setCustomPaymentDates] = useState({ dateFrom: "", dateTo: "" });
  const validCustomPaymentDates = customPaymentDates.dateFrom && customPaymentDates.dateTo
    && customPaymentDates.dateFrom <= customPaymentDates.dateTo;
  const paymentTimeZone = showPaymentDateFilter ? hospitalTimeZone : undefined;
  const [paymentView, setPaymentView] = useState(
    isReadOnlyPaymentView ? (combinePaymentViews ? "ALL" : "HISTORY") : "WORKLIST",
  );
  const [selectedPaymentId, setSelectedPaymentId] = useState("");
  const [chargeEditorOpen, setChargeEditorOpen] = useState(false);
  const [onsitePaymentOpen, setOnsitePaymentOpen] = useState(false);
  const [billBreakdownOpen, setBillBreakdownOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const historySearchTerm = getHistoryPage ? searchTerm : "";
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotal, setHistoryTotal] = useState(null);
  const [historyPageCount, setHistoryPageCount] = useState(1);
  const [pagedViewCounts, setPagedViewCounts] = useState(null);
  const loadRequestId = useRef(0);
  const [qrDialog, setQrDialog] = useState(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrSyncing, setQrSyncing] = useState(false);
  const [qrError, setQrError] = useState("");
  const [qrNow, setQrNow] = useState(Date.now());

  useEffect(() => {
    const next = searchDraft.trim();
    if (!isSecretaryWorkspace || next === searchTerm) return undefined;
    const timer = window.setTimeout(() => {
      setHistoryPage(1);
      setSearchTerm(next);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [isSecretaryWorkspace, searchDraft, searchTerm]);

  const loadData = useCallback(async ({ silent = false } = {}) => {
    const requestId = ++loadRequestId.current;
    setError("");
    if (!silent) {
      setLoading(true);
    }

    try {
      const isPagedHistory = Boolean(getHistoryPage && paymentView === "HISTORY");
      const isPagedList = isPagedHistory || Boolean(getPaymentPage);
      const { dateFrom, dateTo } = getReportDateRange(paymentDateFilter.period, paymentDateFilter);
      const historyFilters = {
        page: isPagedList ? historyPage : 1,
        pageSize: isPagedList ? historyPageSize : 1,
        type: activePaymentType,
        search: historySearchTerm,
        ...(showPaymentMethodFilter && paymentChannel !== "ALL" ? { channel: paymentChannel } : {}),
      };
      const [appointmentsForDate, paymentsForDate, activePriceRules, historyResult, availableDoctors] =
        await Promise.all([
          canRecordPayments
            ? getAppointmentsForBilling({ date })
            : emptyListLoader(),
          isPagedList
            ? emptyListLoader()
            : getPaymentRecords({
                ...(filterPaymentsByDate && date ? { date } : {}),
                ...(activePaymentType === "ALL" ? {} : { type: activePaymentType }),
                ...(getDoctors && doctorId ? { doctorId } : {}),
                ...(showPaymentMethodFilter && paymentChannel !== "ALL" ? { channel: paymentChannel } : {}),
              }),
          canRecordPayments ? getPriceRules() : emptyListLoader(),
          getPaymentPage
            ? getPaymentPage({
                ...historyFilters,
                view: paymentView,
                ...(doctorId ? { doctorId } : {}),
                ...(dateFrom && dateTo ? { dateFrom, dateTo } : {}),
              })
            : getHistoryPage
            ? isPagedHistory
              ? getHistoryPage(historyFilters)
              : getHistoryPage(historyFilters).catch(() => null)
            : null,
          getDoctors ? getDoctors() : emptyListLoader(),
        ]);
      if (requestId !== loadRequestId.current) return;
      if (isPagedList && historyPage > historyResult.pageInfo.pageCount) {
        setHistoryPage(historyResult.pageInfo.pageCount);
        setSelectedPaymentId("");
        return;
      }
      const paymentRecords = asList(isPagedList ? historyResult.payments : paymentsForDate);
      const rateRules = asList(activePriceRules);
      const billable = asList(appointmentsForDate).filter(
        (appointment) =>
          appointment.status !== "CANCELLED" &&
          (billableStatuses.length === 0 ||
            billableStatuses.includes(appointment.status)),
      );

      setAppointments(billable);
      setPayments(isSecretaryWorkspace ? applyUnbilledConsultationRates(paymentRecords, rateRules) : paymentRecords);
      setDoctors([...asList(historyResult?.doctors), ...asList(availableDoctors)]);
      setHistoryTotal(historyResult?.pageInfo.total ?? null);
      setHistoryPageCount(historyResult?.pageInfo.pageCount ?? 1);
      setPagedViewCounts(historyResult?.counts ?? null);
      setPriceRules(rateRules);
      setLastUpdated(new Date());
      const selectedPaymentStillVisible = paymentRecords.some(
        (payment) =>
          payment.id === selectedPaymentId &&
          (paymentView === "ALL"
            ? historyPaymentStatuses.includes(payment.status) || worklistPaymentStatuses.includes(payment.status)
            : paymentView === "HISTORY"
            ? historyPaymentStatuses.includes(payment.status)
            : worklistPaymentStatuses.includes(payment.status)),
      );
      if ((recordMode === "CHARGE_ONLY" || getPaymentPage) && !selectedPaymentStillVisible) {
        setSelectedPaymentId("");
        setChargeEditorOpen(false);
        setOnsitePaymentOpen(false);
        setBillBreakdownOpen(false);
      }
      setForm((current) => {
        const stillAvailable = billable.some(
          (appointment) => appointment.id === current.appointmentId,
        );

        if (recordMode === "CHARGE_ONLY") {
          return selectedPaymentStillVisible ? current : emptyForm;
        }

        return {
          ...current,
          appointmentId: stillAvailable
            ? current.appointmentId
            : billable[0]?.id ?? "",
        };
      });
    } catch (requestError) {
      if (requestId === loadRequestId.current) setError(getApiError(requestError));
    } finally {
      if (requestId === loadRequestId.current) {
        setLoading(false);
      }
    }
  }, [
    filterPaymentsByDate,
    billableStatuses,
    activePaymentType,
    paymentChannel,
    paymentDateFilter,
    showPaymentMethodFilter,
    canRecordPayments,
    date,
    doctorId,
    getDoctors,
    getAppointmentsForBilling,
    getPaymentRecords,
    getHistoryPage,
    getPaymentPage,
    getPriceRules,
    historyPage,
    historyPaymentStatuses,
    isSecretaryWorkspace,
    paymentView,
    recordMode,
    selectedPaymentId,
    historySearchTerm,
    worklistPaymentStatuses,
  ]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useRealtimeRefresh(() => loadData({ silent: true }));

  useEffect(() => {
    if (!autoRefreshMs) {
      return undefined;
    }

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        loadData({ silent: true });
      }
    }, autoRefreshMs);

    return () => window.clearInterval(intervalId);
  }, [autoRefreshMs, loadData]);

  const doctorOptions = useMemo(() => {
    const options = new Map();
    for (const doctor of [
      ...doctors,
      ...payments.map((payment) =>
        payment.appointment?.doctor ?? payment.medicalRequest?.doctor,
      ),
      selectedDoctor,
    ]) {
      if (doctor?.id) options.set(doctor.id, doctor);
    }
    return [...options.values()].sort((left, right) =>
      left.name.localeCompare(right.name),
    );
  }, [doctors, payments, selectedDoctor]);

  const matchingPayments = useMemo(
    () => {
      const normalizedSearchTerm = searchTerm.trim().toLowerCase();

      return payments
        .filter(
          (payment) =>
            activePaymentType === "ALL" ||
            paymentType(payment) === activePaymentType,
        )
        .filter(
          (payment) =>
            (getHistoryPage && paymentView === "HISTORY") ||
            !normalizedSearchTerm ||
            paymentPatientName(payment)
              .toLowerCase()
              .includes(normalizedSearchTerm),
        );
    },
    [activePaymentType, getHistoryPage, paymentView, payments, searchTerm],
  );

  const countablePayments = useMemo(
    () =>
      isReadOnlyPaymentView
        ? payments.filter(
            (payment) =>
              activePaymentType === "ALL" ||
              paymentType(payment) === activePaymentType,
          )
        : matchingPayments,
    [activePaymentType, isReadOnlyPaymentView, matchingPayments, payments],
  );
  const viewCounts = useMemo(
    () => {
      if (getPaymentPage && pagedViewCounts) return pagedViewCounts;
      const counts = countablePayments.reduce(
        (counts, payment) => ({
          history:
            counts.history +
            (historyPaymentStatuses.includes(payment.status) ? 1 : 0),
          worklist:
            counts.worklist +
            (worklistPaymentStatuses.includes(payment.status) ? 1 : 0),
        }),
        { history: 0, worklist: 0 },
      );
      return {
        ...counts,
        history: getHistoryPage && historyTotal !== null ? historyTotal : counts.history,
      };
    },
    [countablePayments, getHistoryPage, getPaymentPage, pagedViewCounts, historyPaymentStatuses, historyTotal, worklistPaymentStatuses],
  );

  const filteredPayments = useMemo(
    () => {
      const visible = matchingPayments
        .filter((payment) =>
          paymentView === "ALL"
            ? historyPaymentStatuses.includes(payment.status) || worklistPaymentStatuses.includes(payment.status)
            : paymentView === "HISTORY"
            ? historyPaymentStatuses.includes(payment.status)
            : worklistPaymentStatuses.includes(payment.status),
        );
      return getPaymentPage || (getHistoryPage && paymentView === "HISTORY")
        ? visible
        : visible.sort(comparePayments);
    },
    [
      getHistoryPage,
      getPaymentPage,
      historyPaymentStatuses,
      matchingPayments,
      paymentView,
      worklistPaymentStatuses,
    ],
  );
  const visibleRecordCount = getPaymentPage || (getHistoryPage && paymentView === "HISTORY")
    ? historyTotal ?? filteredPayments.length
    : filteredPayments.length;

  const selectedReviewPayment = useMemo(
    () =>
      payments.find((payment) => payment.id === selectedPaymentId) ??
      payments.find((payment) => payment.appointment?.id === form.appointmentId) ??
      null,
    [form.appointmentId, payments, selectedPaymentId],
  );
  const selectedReceiptPayment =
    (paymentView === "HISTORY" || paymentView === "ALL") &&
    selectedReviewPayment &&
    historyPaymentStatuses.includes(selectedReviewPayment.status)
      ? selectedReviewPayment
      : null;
  const selectedReceiptPaymentId = selectedReceiptPayment?.id ?? "";

  useEffect(() => {
    if (!selectedReceiptPaymentId) return undefined;

    const previousBodyOverflow = document.body.style.overflow;

    function closeOnEscape(event) {
      if (event.key === "Escape") {
        setSelectedPaymentId("");
      }
    }

    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [selectedReceiptPaymentId]);

  useEffect(() => {
    if (!qrDialog?.payment?.id) return undefined;

    const previousBodyOverflow = document.body.style.overflow;
    function closeOnEscape(event) {
      if (event.key === "Escape") setQrDialog(null);
    }

    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [qrDialog?.payment?.id]);

  useEffect(() => {
    if (!qrDialog?.payment?.id) return undefined;

    setQrNow(Date.now());
    const intervalId = window.setInterval(() => setQrNow(Date.now()), 1000);
    return () => window.clearInterval(intervalId);
  }, [qrDialog?.payment?.id]);

  useEffect(() => {
    const paymentId = qrDialog?.payment?.id;
    if (!paymentId || !qrDialog?.qr?.active || !getPaymentQrStatus) {
      return undefined;
    }

    let stopped = false;
    let checking = false;
    const poll = async () => {
      if (checking) return;
      checking = true;
      try {
        const result = await getPaymentQrStatus(paymentId);
        if (stopped) return;
        setQrDialog(result);
        setPayments((current) =>
          current.map((payment) =>
            payment.id === result.payment.id ? result.payment : payment,
          ),
        );
        if (result.qr.status === "paid") {
          setMessage("QR payment confirmed and moved to History.");
        }
      } catch {
        // Keep the QR visible; the manual status button can retry a transient error.
      } finally {
        checking = false;
      }
    };

    const intervalId = window.setInterval(poll, 5000);
    return () => {
      stopped = true;
      window.clearInterval(intervalId);
    };
  }, [getPaymentQrStatus, qrDialog?.payment?.id, qrDialog?.qr?.active]);

  const summary = useMemo(
    () =>
      filteredPayments.reduce(
        (totals, payment) => {
          const amountDue = Number(payment.amountDue ?? 0);
          const amountPaid = Number(payment.amountPaid ?? 0);

          return {
            balance: totals.balance + Math.max(amountDue - amountPaid, 0),
            collected: totals.collected + amountPaid,
            records: totals.records + 1,
            rejected:
              totals.rejected + (payment.status === "REJECTED" ? 1 : 0),
            review: totals.review + (isPaymentForReview(payment) ? 1 : 0),
            unpaid: totals.unpaid + (payment.status === "UNPAID" ? 1 : 0),
            verified:
              totals.verified +
              (payment.status === "VERIFIED" ? amountPaid : 0),
            verifiedCount:
              totals.verifiedCount + (payment.status === "VERIFIED" ? 1 : 0),
          };
        },
        {
          balance: 0,
          collected: 0,
          records: 0,
          rejected: 0,
          review: 0,
          unpaid: 0,
          verified: 0,
          verifiedCount: 0,
        },
      ),
    [filteredPayments],
  );

  const selectedAppointment = useMemo(
    () =>
      appointments.find((appointment) => appointment.id === form.appointmentId) ??
      selectedReviewPayment?.appointment,
    [appointments, form.appointmentId, selectedReviewPayment],
  );
  const isChargeOnly = recordMode === "CHARGE_ONLY";
  const selectedPaymentCanEditCharge =
    isChargeOnly &&
    paymentView === "WORKLIST" &&
    Boolean(
      selectedReviewPayment?.appointment || selectedReviewPayment?.medicalRequest,
    ) &&
    ["UNPAID", "REJECTED"].includes(selectedReviewPayment.status);
  const selectedPaymentCanReview =
    isChargeOnly &&
    paymentView === "WORKLIST" &&
    canVerifyPayments &&
    selectedReviewPayment?.status === "PENDING_VERIFICATION";
  const selectedPaymentIsPosted = Boolean(selectedReviewPayment?.isPosted);
  const selectedPaymentCanGenerateQr = generatePaymentQr &&
    (!selectedReviewPayment?.medicalRequest || Boolean(selectedReviewPayment.medicalRequest.patient?.id));
  const selectedPaymentCanReceive = selectedPaymentCanEditCharge &&
    (selectedPaymentIsPosted ||
      (!selectedReviewPayment.needsBilling && Number(selectedReviewPayment.amountDue) > 0));
  const selectedPaymentHasActiveQr = isPaymentQrActive(
    selectedReviewPayment,
  );
  const showChargeEditor = selectedPaymentCanEditCharge && chargeEditorOpen;
  const showOnsitePaymentForm =
    selectedPaymentCanReceive &&
    onsitePaymentOpen;
  const hasSelectedReviewTarget = Boolean(
    selectedReviewPayment || selectedAppointment,
  );
  const selectedPatientName = selectedReviewPayment
    ? paymentPatientName(selectedReviewPayment)
    : appointmentPatientName(selectedAppointment);
  const selectedPatientContext = selectedReviewPayment
    ? paymentContext(selectedReviewPayment)
    : selectedAppointment
      ? `${doctorName(selectedAppointment)} | ${selectedAppointment.startTime}${
          selectedAppointment.endTime ? ` - ${selectedAppointment.endTime}` : ""
        }`
      : "";
  const selectedTypeLabel = selectedReviewPayment
    ? paymentTypeLabel(selectedReviewPayment)
    : selectedAppointment?.bookingPath === "SCHEDULE"
      ? "By schedule"
      : "Appointment";
  const selectedAmountDue = Number(selectedReviewPayment?.amountDue ?? 0);
  const selectedAmountPaid = Number(selectedReviewPayment?.amountPaid ?? 0);
  const selectedBalance = Math.max(selectedAmountDue - selectedAmountPaid, 0);
  const selectedPaymentIsMedicalRequest = Boolean(
    selectedReviewPayment?.medicalRequest,
  );
  const canSaveSelectedCharge = Boolean(
    form.appointmentId || selectedReviewPayment?.medicalRequest?.id,
  );
  const billingPriceRules = useMemo(
    () =>
      selectedPaymentIsMedicalRequest
        ? priceRules.filter((rule) => rule.code?.startsWith("REQUEST_"))
        : isChargeOnly
        ? priceRules.filter((rule) => !rule.code?.startsWith("REQUEST_"))
        : priceRules,
    [isChargeOnly, priceRules, selectedPaymentIsMedicalRequest],
  );
  const savedBillPriceRule = selectedReviewPayment?.servicePriceRule ?? null;
  const selectedPriceRule = useMemo(
    () => savedBillPriceRule?.id === form.servicePriceRuleId
      ? savedBillPriceRule
      : billingPriceRules.find((rule) => rule.id === form.servicePriceRuleId),
    [billingPriceRules, form.servicePriceRuleId, savedBillPriceRule],
  );

  const additionalServicesTotal = useMemo(
    () =>
      form.additionalServices.reduce(
        (total, service) => total + Math.round(Number(service.amount || 0) * 100) * Number(service.quantity || 0),
        0,
      ) / 100,
    [form.additionalServices],
  );
  const subtotalCents = Math.round(Number(form.subtotal || 0) * 100) + Math.round(additionalServicesTotal * 100);
  const computedSubtotal = subtotalCents / 100;
  const selectedDiscountRule = discountRuleList.rules.find((rule) => rule.id === form.discountChoice);
  const previewSubtotalCents = Math.max(0, subtotalCents || 0);
  let discountCents = Math.round(Number(form.totalDiscount || 0) * 100);
  if (form.discountChoice === keepSavedDiscount) {
    discountCents = Math.min(previewSubtotalCents, Math.round(Number(form.savedDiscount.amount) * 100));
  } else if (selectedDiscountRule) {
    discountCents = calculateRuleDiscountCents(previewSubtotalCents, selectedDiscountRule);
  }
  const computedDue = Math.max(subtotalCents - discountCents, 0) / 100;

  useEffect(() => {
    if (!isChargeOnly || !form.paidOnsite) return;

    const nextAmountPaid = String(computedDue);
    setForm((current) =>
      current.amountPaid === nextAmountPaid
        ? current
        : { ...current, amountPaid: nextAmountPaid },
    );
  }, [computedDue, form.paidOnsite, isChargeOnly]);

  useEffect(() => {
    if (!isChargeOnly || !form.appointmentId) return;

    const existingPayment = payments.find(
      (payment) =>
        payment.appointment?.id === form.appointmentId &&
        ["UNPAID", "REJECTED"].includes(payment.status),
    );
    if (!existingPayment) return;

    const nextValues = paymentChargeFormValues(existingPayment);
    setForm((current) => {
      if (current.appointmentId !== form.appointmentId) return current;
      const blankChargeForm =
        current.servicePriceRuleId === "" &&
        current.subtotal === "" &&
        current.totalDiscount === "0" &&
        current.discountChoice === "" &&
        current.amountPaid === "" &&
        current.externalReference === "" &&
        current.method === "CASH" &&
        current.paymentProvider === "" &&
        !current.paidOnsite &&
        current.additionalServices.length === 0;
      if (!blankChargeForm) return current;
      if (
        current.servicePriceRuleId === nextValues.servicePriceRuleId &&
        current.subtotal === nextValues.subtotal &&
        current.totalDiscount === nextValues.totalDiscount &&
        current.discountChoice === nextValues.discountChoice &&
        current.amountPaid === nextValues.amountPaid &&
        current.externalReference === nextValues.externalReference &&
        current.method === nextValues.method &&
        current.paymentProvider === nextValues.paymentProvider &&
        current.paidOnsite === nextValues.paidOnsite &&
        additionalServicesMatch(
          current.additionalServices,
          nextValues.additionalServices,
        )
      ) {
        return current;
      }

      return { ...current, ...nextValues };
    });
  }, [form.appointmentId, isChargeOnly, payments]);

  function updateForm(event) {
    const { name, value } = event.target;
    setForm((current) => {
      if (name === "appointmentId" && isChargeOnly) {
        const existingPayment = payments.find(
          (payment) =>
            payment.appointment?.id === value &&
            ["UNPAID", "REJECTED"].includes(payment.status),
        );

        if (existingPayment) {
          return {
            ...current,
            appointmentId: value,
            ...paymentChargeFormValues(existingPayment),
          };
        }

        return {
          ...emptyForm,
          appointmentId: value,
        };
      }

      if (name === "paidOnsite") {
        const checked = event.target.checked;
        return {
          ...current,
          paidOnsite: checked,
          amountPaid: checked ? String(computedDue) : "",
          externalReference: checked ? current.externalReference : "",
          method: checked ? current.method : "CASH",
          paymentProvider: checked ? current.paymentProvider : "",
        };
      }

      if (name === "method" && value === "CASH") {
        return {
          ...current,
          method: value,
          paymentProvider: "",
        };
      }

      if (name === "servicePriceRuleId") {
        const rule = savedBillPriceRule?.id === value
          ? savedBillPriceRule
          : billingPriceRules.find(
          (priceRule) => priceRule.id === value,
        );
        return {
          ...current,
          servicePriceRuleId: value,
          subtotal: rule ? String(rule.amount) : current.subtotal,
        };
      }

      return { ...current, [name]: value };
    });
  }

  function addAdditionalService() {
    if (savingPaymentRef.current || form.additionalServices.length >= 20) return;
    setForm((current) => ({
      ...current,
      additionalServices: [
        ...current.additionalServices,
        { ...emptyAdditionalService },
      ],
    }));
  }

  function removeAdditionalService(index) {
    if (savingPaymentRef.current) return;
    setForm((current) => ({
      ...current,
      additionalServices: current.additionalServices.filter(
        (_service, serviceIndex) => serviceIndex !== index,
      ),
    }));
  }

  function updateAdditionalService(index, field, value) {
    if (savingPaymentRef.current) return;
    setForm((current) => ({
      ...current,
      additionalServices: current.additionalServices.map((service, serviceIndex) => {
        if (serviceIndex !== index) return service;
        return { ...service, [field]: value };
      }),
    }));
  }

  function searchPayments(event) {
    event.preventDefault();
    setHistoryPage(1);
    setSearchTerm(isSecretaryWorkspace ? searchDraft.trim() : searchDraft);
  }

  function selectPaymentView(nextView) {
    if (nextView === paymentView) return;
    setPaymentView(nextView);
    setHistoryPage(1);
    if (isReadOnlyPaymentView) {
      setSearchDraft("");
      setSearchTerm("");
    }
    setRejectingPaymentId("");
    setRejectionReason("");
    setSelectedPaymentId("");
    setChargeEditorOpen(false);
    setOnsitePaymentOpen(false);
    setBillBreakdownOpen(false);
    setForm(emptyForm);
  }

  function selectHistoryPage(nextPage) {
    setHistoryPage(nextPage);
    setSelectedPaymentId("");
    setChargeEditorOpen(false);
    setOnsitePaymentOpen(false);
    setBillBreakdownOpen(false);
    setForm(emptyForm);
  }

  function selectPaymentPeriod(period) {
    setPaymentPeriod(period);
    if (period === "CUSTOM") return;
    setPaymentDateFilter({ period });
    selectHistoryPage(1);
  }

  function applyCustomPaymentDates(event) {
    event.preventDefault();
    if (!validCustomPaymentDates) return;
    setPaymentDateFilter({ period: "CUSTOM", ...customPaymentDates });
    selectHistoryPage(1);
  }

  function getSelectedChargeForm() {
    if (
      (selectedReviewPayment?.appointment?.id ||
        selectedReviewPayment?.medicalRequest?.id) &&
      ["UNPAID", "REJECTED"].includes(selectedReviewPayment.status)
    ) {
      return {
        ...emptyForm,
        appointmentId: selectedReviewPayment.appointment?.id ?? "",
        ...paymentChargeFormValues(selectedReviewPayment),
      };
    }

    return emptyForm;
  }

  function resetSelectedChargeForm() {
    setForm(getSelectedChargeForm());
  }

  async function loadDiscountRules() {
    if (!getDiscountRules) return;
    const requestId = ++discountRuleRequestId.current;
    setDiscountRuleList({ rules: [], status: "loading" });
    try {
      const rules = asList(await getDiscountRules()).filter((rule) => rule.isActive);
      if (requestId === discountRuleRequestId.current) setDiscountRuleList({ rules, status: "ready" });
    } catch {
      if (requestId === discountRuleRequestId.current) setDiscountRuleList({ rules: [], status: "error" });
    }
  }

  function openChargeEditor() {
    setChargeError("");
    setError("");
    setChargeEditorOpen(true);
    setOnsitePaymentOpen(false);
    setForm(getSelectedChargeForm());
    void loadDiscountRules();
  }

  function closeChargeEditor() {
    if (savingPaymentRef.current) return;
    setChargeError("");
    setChargeEditorOpen(false);
    resetSelectedChargeForm();
  }

  function openOnsitePayment() {
    if (!selectedPaymentCanReceive) {
      setError("Set the charges before recording a received payment.");
      return;
    }

    setError("");
    setChargeEditorOpen(false);
    setOnsitePaymentOpen(true);
    setForm({
      ...getSelectedChargeForm(),
      paidOnsite: true,
      amountPaid: String(selectedAmountDue),
    });
  }

  function closeOnsitePayment() {
    if (savingPaymentRef.current) return;
    setOnsitePaymentOpen(false);
    resetSelectedChargeForm();
  }

  function selectPayment(payment) {
    setSelectedPaymentId(payment.id);
    setChargeEditorOpen(false);
    setOnsitePaymentOpen(false);
    setBillBreakdownOpen(false);
    setRejectingPaymentId("");
    setRejectionReason("");
    setMessage("");
    setError("");

    if (
      (payment.appointment?.id || payment.medicalRequest?.id) &&
      ["UNPAID", "REJECTED"].includes(payment.status)
    ) {
      setForm((current) => ({
        ...current,
        appointmentId: payment.appointment?.id ?? "",
        ...paymentChargeFormValues(payment),
      }));
      return;
    }

    setForm(emptyForm);
  }

  function closeReceiptModal() {
    setSelectedPaymentId("");
    setBillBreakdownOpen(false);
  }

  async function openPaymentQr(payment = selectedReviewPayment) {
    if (!payment?.id || !generatePaymentQr) return;

    setQrDialog((current) => ({
      payment,
      qr: current?.payment?.id === payment.id ? current.qr : null,
    }));
    setQrLoading(true);
    setQrError("");
    setError("");
    setMessage("");

    try {
      const result = await generatePaymentQr(payment.id);
      setQrDialog(result);
      setQrNow(Date.now());
      setPayments((current) =>
        current.map((entry) =>
          entry.id === result.payment.id ? result.payment : entry,
        ),
      );
      if (result.qr.status === "paid") {
        setMessage("QR payment confirmed and moved to History.");
      }
    } catch (requestError) {
      setQrError(getApiError(requestError));
    } finally {
      setQrLoading(false);
    }
  }

  async function checkPaymentQrStatus() {
    const paymentId = qrDialog?.payment?.id;
    if (!paymentId || !getPaymentQrStatus) return;

    setQrSyncing(true);
    setQrError("");
    try {
      const result = await getPaymentQrStatus(paymentId);
      setQrDialog(result);
      setQrNow(Date.now());
      setPayments((current) =>
        current.map((entry) =>
          entry.id === result.payment.id ? result.payment : entry,
        ),
      );
      if (result.qr.status === "paid") {
        setMessage("QR payment confirmed and moved to History.");
      }
    } catch (requestError) {
      setQrError(getApiError(requestError));
    } finally {
      setQrSyncing(false);
    }
  }

  function closePaymentQr() {
    setQrDialog(null);
    setQrError("");
    setQrLoading(false);
    setQrSyncing(false);
    loadData({ silent: true });
  }

  async function submitPayment(event) {
    event.preventDefault();
    if (savingPaymentRef.current) return;
    savingPaymentRef.current = true;
    setSaving(true);
    setChargeError("");
    setError("");
    setMessage("");
    const wasPostedBeforeSave = Boolean(selectedReviewPayment?.isPosted);

    try {
      const { discountChoice, savedDiscount: _savedDiscount, ...paymentForm } = form;
      if (discountChoice && discountChoice !== keepSavedDiscount && !selectedDiscountRule) {
        throw Object.assign(new Error("Choose an available discount before saving."), { code: "INVALID_CHARGES" });
      }
      const additionalServices = form.additionalServices
        .map((service) => ({
          label: service.label.trim(),
          amount: Number(service.amount),
          quantity: Number(service.quantity ?? 1),
        }));
      if (additionalServices.some((service) => service.label.length < 2 || !Number.isFinite(service.amount) || service.amount <= 0 || !Number.isInteger(service.quantity) || service.quantity < 1 || service.quantity > 999)) {
        throw Object.assign(new Error("Enter a service name, a valid unit price, and a quantity from 1 to 999 for each service."), { code: "INVALID_CHARGES" });
      }
      if (!Number.isFinite(computedSubtotal) || computedSubtotal > 1_000_000 || !Number.isFinite(discountCents) || discountCents < 0 || discountCents > subtotalCents) {
        throw Object.assign(new Error("Check the total charges and discount before saving."), { code: "INVALID_CHARGES" });
      }

      const paymentPayload = {
        ...paymentForm,
        amountPaid:
          isChargeOnly && !form.paidOnsite ? 0 : Number(form.amountPaid),
        method: form.method,
        paymentProvider:
          isChargeOnly && !form.paidOnsite ? "" : form.paymentProvider,
        externalReference:
          isChargeOnly && !form.paidOnsite ? "" : form.externalReference,
        subtotal: computedSubtotal,
        totalDiscount: discountCents / 100,
        ...(getDiscountRules && discountChoice !== keepSavedDiscount ? { discountRuleId: discountChoice || null } : {}),
        lineItems: additionalServices,
      };

      let savedPayment;
      if (selectedReviewPayment?.medicalRequest?.id) {
        savedPayment = await saveMedicalRequestPaymentRecord(
          selectedReviewPayment.medicalRequest.id,
          paymentPayload,
        );
      } else {
        savedPayment = await savePaymentRecord(form.appointmentId, paymentPayload);
      }
      setMessage(
        isChargeOnly
          ? savedPayment?.status === "VERIFIED" && savedPayment.method === "FULL_DISCOUNT"
            ? "Charges saved. The bill is fully discounted; no payment is due."
            : form.paidOnsite
            ? "Payment recorded and verified. It is now in History."
            : wasPostedBeforeSave
              ? "Charges updated. The patient can pay the updated balance."
              : "Charges saved. The patient can now pay from the Payments page."
          : "Payment record saved.",
      );
      setForm((current) => ({
        ...emptyForm,
        appointmentId: isChargeOnly ? "" : current.appointmentId,
      }));
      setSelectedPaymentId("");
      setChargeEditorOpen(false);
      setOnsitePaymentOpen(false);
      setBillBreakdownOpen(false);
      await loadData();
    } catch (requestError) {
      const message = requestError.code === "INVALID_CHARGES" ? requestError.message : getApiError(requestError);
      if (chargeEditorOpen) setChargeError(message);
      else setError(message);
    } finally {
      savingPaymentRef.current = false;
      setSaving(false);
    }
  }

  async function review(paymentId, decision, reason = "") {
    if (decision === "REJECTED" && reason.trim().length < 3) {
      setError("Enter a rejection reason before rejecting the payment.");
      return;
    }

    setError("");
    setMessage("");

    try {
      await verifyPaymentRecord(paymentId, {
        rejectionReason: reason,
        status: decision,
      });
      setMessage(`Payment marked ${formatStatus(decision).toLowerCase()}.`);
      if (isChargeOnly) {
        setForm(emptyForm);
        setSelectedPaymentId("");
        setChargeEditorOpen(false);
        setOnsitePaymentOpen(false);
        setBillBreakdownOpen(false);
      }
      setRejectingPaymentId("");
      setRejectionReason("");
      await loadData();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  return (
    <>
      <section className={headerVariant === "monitoring" ? "min-w-0 space-y-6" : "space-y-4"}>
      <PageHeader
        icon="payment"
        eyebrow={headerEyebrow}
        title={headerTitle}
        description={headerDescription}
        actions={headerVariant !== "monitoring" && headerVariant !== "compact" && showHeaderControls ? (
          <>
            <label className="w-44">
              <FieldLabel>Visit date</FieldLabel>
              <input
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className="aesthetic-input mt-1 py-2.5"
              />
            </label>
            <button
              type="button"
              onClick={() => loadData()}
              disabled={loading}
              className="quiet-action inline-flex items-center gap-2 rounded-lg py-2.5 disabled:opacity-50"
            >
              <LineIcon name="refresh" className="h-4 w-4" />
              {loading ? "Refreshing" : "Refresh"}
            </button>
          </>
        ) : null}
        meta={headerVariant === "monitoring" ? null : (
          <>
            <span>Updated {formatSyncTime(lastUpdated)}</span>
            <span aria-hidden="true">·</span>
            <span>
              {isReadOnlyPaymentView
                ? `${viewCounts.worklist} awaiting secretary review`
                : `${summary.review} for review`}
            </span>
            <span aria-hidden="true">·</span>
            <span>{paymentView === "ALL" ? "All payment records" : `${paymentView === "HISTORY" ? "History" : "Worklist"} view`}</span>
            <span aria-hidden="true">·</span>
            <span>{visibleRecordCount} records</span>
          </>
        )}
      />

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}
      {reconciliationPanel}

      <div
        className={`grid gap-5 xl:items-start ${
          canRecordPayments && paymentView !== "HISTORY"
            ? "xl:grid-cols-[minmax(0,1.45fr)_minmax(23rem,0.85fr)]"
            : ""
        }`}
      >
        <section className="overflow-hidden rounded-xl border border-brand-100 bg-white">
          <div className="space-y-4 border-b border-hairline p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-ink-soft">
                  {isReadOnlyPaymentView
                    ? paymentView === "HISTORY" || paymentView === "ALL"
                      ? "Payment records"
                      : "Secretary review"
                    : paymentView === "HISTORY"
                      ? "Transaction history"
                      : "Payment worklist"}
                </p>
                <h2 className="mt-1 text-xl font-medium tracking-tight text-ink">
                  {isReadOnlyPaymentView
                    ? paymentView === "ALL"
                      ? "All payment records"
                      : paymentView === "HISTORY"
                      ? "Paid transactions"
                      : "Awaiting secretary review"
                    : paymentView === "HISTORY"
                      ? "Paid transactions"
                      : "Records and verification"}
                </h2>
              </div>

              <div className="flex flex-wrap items-center justify-start gap-3 lg:justify-end">
                <form
                  onSubmit={searchPayments}
                  className="flex flex-wrap items-center gap-2"
                >
                  <SearchableSelect
                    aria-label="Payment type"
                    value={activePaymentType}
                    onChange={(event) => {
                      setActivePaymentType(event.target.value);
                      setHistoryPage(1);
                      setSelectedPaymentId("");
                      setChargeEditorOpen(false);
                      setOnsitePaymentOpen(false);
                      setBillBreakdownOpen(false);
                      setRejectingPaymentId("");
                      setRejectionReason("");
                      setForm(emptyForm);
                    }}
                    className="aesthetic-input h-10 w-44 rounded-lg py-2 text-sm"
                  >
                    {paymentTypeFilters.map((filter) => (
                      <option key={filter.value} value={filter.value}>
                        {filter.label}
                      </option>
                    ))}
                  </SearchableSelect>
                  {showPaymentMethodFilter ? (
                    <SearchableSelect
                      aria-label="Payment method"
                      value={paymentChannel}
                      onChange={(event) => {
                        setPaymentChannel(event.target.value);
                        selectHistoryPage(1);
                      }}
                      className="aesthetic-input h-10 w-44 rounded-lg py-2 text-sm"
                    >
                      <option value="ALL">All payment methods</option>
                      <option value="CASH">Cash</option>
                      <option value="ONLINE">Online</option>
                    </SearchableSelect>
                  ) : null}
                  {showPaymentDateFilter ? (
                    <SearchableSelect
                      aria-label="Payment date"
                      value={paymentPeriod}
                      onChange={(event) => selectPaymentPeriod(event.target.value)}
                      className="aesthetic-input h-10 w-44 rounded-lg py-2 text-sm"
                    >
                      <option value="ALL">All dates</option>
                      <option value="THIS_DAY">This day</option>
                      <option value="THIS_WEEK">This week</option>
                      <option value="THIS_MONTH">This month</option>
                      <option value="CUSTOM">Custom range</option>
                    </SearchableSelect>
                  ) : null}
                  {getDoctors ? (
                    <SearchableSelect
                      aria-label="Filter payments by doctor"
                      value={doctorId}
                      onChange={(event) => {
                        setSelectedDoctor(
                          doctorOptions.find((doctor) => doctor.id === event.target.value) ?? null,
                        );
                        setHistoryPage(1);
                        setSelectedPaymentId("");
                      }}
                      className="aesthetic-input h-10 w-52 rounded-lg py-2 text-sm"
                    >
                      <option value="">All doctors</option>
                      {doctorOptions.map((doctor) => (
                        <option key={doctor.id} value={doctor.id}>
                          {doctor.name}
                        </option>
                      ))}
                    </SearchableSelect>
                  ) : (
                    <div className="relative">
                      {isSecretaryWorkspace ? <LineIcon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" /> : null}
                      <input
                        type="search"
                        value={searchDraft}
                        maxLength={getHistoryPage ? 100 : undefined}
                        onChange={(event) => {
                          setSearchDraft(event.target.value);
                          if (!isSecretaryWorkspace) {
                            setSearchTerm(event.target.value);
                            setHistoryPage(1);
                          }
                        }}
                        className={`aesthetic-input h-10 w-52 rounded-lg py-2 text-sm ${isSecretaryWorkspace ? "pl-10" : ""}`}
                        placeholder={
                          isReadOnlyPaymentView
                            ? "Filter this list by patient name"
                            : "Search patient name"
                        }
                        aria-label="Filter payments by patient name"
                      />
                    </div>
                  )}
                  {!isReadOnlyPaymentView && !isSecretaryWorkspace ? (
                    <button
                      type="submit"
                      className="primary-action h-10 rounded-lg px-4 py-2 text-sm"
                    >
                      Search
                    </button>
                  ) : null}
                </form>
                {paymentView === "ALL" ? null : isReadOnlyPaymentView ? (
                  <div
                    role="group"
                    aria-label="Payment record views"
                    className="flex flex-wrap gap-2"
                  >
                    {[
                      { value: "HISTORY", label: `Paid records (${viewCounts.history})` },
                      { value: "WORKLIST", label: `Awaiting secretary review (${viewCounts.worklist})` },
                    ].map((view) => (
                      <button
                        key={view.value}
                        type="button"
                        aria-pressed={paymentView === view.value}
                        data-view-tab
                        onClick={() => selectPaymentView(view.value)}
                        className={`h-10 rounded-lg border px-3 py-2 text-sm font-semibold ${
                          paymentView === view.value
                            ? "border-accent-cta bg-accent-cta text-white"
                            : "border-hairline bg-white text-ink-soft hover:bg-canvas-soft"
                        }`}
                      >
                        {view.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-pressed={paymentView === "HISTORY"}
                    data-view-tab
                    onClick={() =>
                      selectPaymentView(
                        paymentView === "HISTORY" ? "WORKLIST" : "HISTORY",
                      )
                    }
                    className={`h-10 rounded-lg border px-3 py-2 text-sm font-semibold ${
                      paymentView === "HISTORY"
                        ? "border-accent-cta bg-accent-cta text-white"
                        : "border-hairline bg-white text-ink-soft hover:bg-canvas-soft"
                    }`}
                  >
                    History ({viewCounts.history})
                  </button>
                )}
              </div>
            </div>

            {showPaymentDateFilter && paymentPeriod === "CUSTOM" ? (
              <form onSubmit={applyCustomPaymentDates} className="flex flex-wrap items-end gap-2 lg:justify-end">
                <label className="block w-44 text-sm text-ink">
                  Date from
                  <input
                    type="date" required max={customPaymentDates.dateTo || undefined}
                    value={customPaymentDates.dateFrom}
                    onChange={(event) => setCustomPaymentDates((current) => ({ ...current, dateFrom: event.target.value }))}
                    className="aesthetic-input mt-1 h-10 rounded-lg py-2 text-sm"
                  />
                </label>
                <label className="block w-44 text-sm text-ink">
                  Date to
                  <input
                    type="date" required min={customPaymentDates.dateFrom || undefined}
                    value={customPaymentDates.dateTo}
                    onChange={(event) => setCustomPaymentDates((current) => ({ ...current, dateTo: event.target.value }))}
                    className="aesthetic-input mt-1 h-10 rounded-lg py-2 text-sm"
                  />
                </label>
                <button type="submit" disabled={!validCustomPaymentDates} className="quiet-action h-10 px-4 py-2 text-sm disabled:opacity-60">
                  Apply date range
                </button>
              </form>
            ) : null}
          </div>

          <div className="hidden grid-cols-[minmax(0,1.5fr)_0.8fr_auto] gap-4 border-b border-hairline bg-canvas-soft px-5 py-3 text-xs uppercase tracking-wide text-ink-soft lg:grid">
            <span>Patient</span>
            <span>Amount due</span>
            <span className="text-right">Status</span>
          </div>

          {loading ? (
            <div className="p-8 text-sm text-ink-soft">
              Loading payment records...
            </div>
          ) : filteredPayments.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm text-ink">
                {isReadOnlyPaymentView &&
                paymentView === "WORKLIST" &&
                !searchTerm &&
                !doctorId &&
                activePaymentType === "ALL"
                  ? "No payments awaiting secretary review."
                  : "No payment records found."}
              </p>
              <p className="mt-1 text-sm text-ink-soft">
                {isReadOnlyPaymentView &&
                (searchTerm || doctorId || activePaymentType !== "ALL" || paymentChannel !== "ALL" || paymentDateFilter.period !== "ALL")
                  ? "No records match these filters."
                  : paymentView === "ALL"
                  ? "Paid records and payments awaiting secretary review will appear here."
                  : isReadOnlyPaymentView && paymentView === "WORKLIST"
                  ? "Secretaries handle payment review; OPD staff can monitor items here."
                  : paymentView === "HISTORY"
                  ? "Paid records will appear here after review."
                  : showHeaderControls
                  ? "Change the date or refresh the worklist."
                  : "Records will appear here after completed consultations or submitted medical requests."}
              </p>
            </div>
          ) : (
            filteredPayments.map((payment) => (
              <PaymentRow
                key={payment.id}
                payment={payment}
                paymentTimeZone={paymentTimeZone}
                isHistory={paymentView === "HISTORY" || (paymentView === "ALL" && historyPaymentStatuses.includes(payment.status))}
                canSelect={
                  paymentView === "HISTORY" || paymentView === "ALL"
                    ? historyPaymentStatuses.includes(payment.status)
                    : isChargeOnly &&
                      ["UNPAID", "PENDING_VERIFICATION", "REJECTED"].includes(
                        payment.status,
                      )
                }
                isSelected={payment.id === selectedPaymentId}
                onSelect={selectPayment}
              />
            ))
          )}
          {(getPaymentPage ? historyTotal > 0 : getHistoryPage && paymentView === "HISTORY" && historyTotal > historyPageSize) ? (
            <Pager
              page={historyPage}
              pageCount={historyPageCount}
              hasPrevious={historyPage > 1 && !loading}
              hasNext={historyPage < historyPageCount && !loading}
              onPrevious={() => selectHistoryPage(historyPage - 1)}
              onNext={() => selectHistoryPage(historyPage + 1)}
              itemName={getPaymentPage ? "payment records" : "payment history"}
              className="border-t border-hairline px-5 py-4"
            />
          ) : null}
        </section>

        {canRecordPayments && paymentView !== "HISTORY" ? (
          <div className="rounded-xl border border-brand-100 bg-white xl:sticky xl:top-24">
          <div className="border-b border-hairline p-5">
            <div>
              <p className="text-sm font-medium text-ink-soft">
                {paymentView === "HISTORY"
                  ? "Transaction record"
                  : "Payment entry"}
              </p>
              <h2 className="mt-1 text-xl font-medium tracking-tight text-ink">
                {paymentView === "HISTORY"
                  ? "Receipt and breakdown"
                  : isChargeOnly
                    ? "Charges"
                    : "New receipt"}
              </h2>
              <p className="mt-2 text-sm leading-6 text-ink-soft">
                {paymentView === "HISTORY"
                  ? "Select a paid transaction to view its read-only receipt and itemized charges."
                  : isChargeOnly
                    ? "Select a visit, add any services or discounts, then save the final charges."
                    : "Select the visit, enter the charge, then save the payment record."}
              </p>
            </div>
          </div>

          <div className="space-y-5 p-5">
            {!isChargeOnly ? (
              <label className="sm:col-span-2 xl:col-span-1">
                <FieldLabel>Appointment</FieldLabel>
                <SearchableSelect
                  required
                  name="appointmentId"
                  value={form.appointmentId}
                  onChange={updateForm}
                  className="aesthetic-input mt-1 rounded-lg"
                >
                  <option value="">Select appointment</option>
                  {appointments.map((appointment) => (
                    <option key={appointment.id} value={appointment.id}>
                      {appointment.startTime} |{" "}
                      {appointmentPatientName(appointment)} |{" "}
                      {doctorName(appointment)}
                    </option>
                  ))}
                </SearchableSelect>
              </label>
            ) : null}

            <div className="border-y border-hairline py-4">
              {hasSelectedReviewTarget ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs uppercase tracking-wide text-ink-soft">
                        {paymentView === "HISTORY"
                          ? "Payment receipt"
                          : "Patient charges"}
                      </p>
                      <p className="mt-1 truncate text-sm font-semibold text-ink">
                        {selectedPatientName}
                      </p>
                      <p className="mt-1 truncate text-xs text-ink-soft">
                        {selectedPatientContext}
                      </p>
                    </div>
                    <span className="rounded-full border border-brand-100 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
                      {selectedTypeLabel}
                    </span>
                  </div>
                  {paymentView === "HISTORY" && selectedReviewPayment ? (
                    <dl className="mt-4 grid gap-3 rounded-lg border border-hairline bg-canvas-soft p-3 text-sm sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <dt className="text-xs uppercase tracking-wide text-ink-soft">
                          Transaction ID
                        </dt>
                        <dd className="mt-1 break-all font-mono text-xs font-semibold text-ink">
                          {selectedReviewPayment.id}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs uppercase tracking-wide text-ink-soft">
                          Paid on
                        </dt>
                        <dd className="mt-1 font-semibold text-ink">
                          {formatDateTime(
                            selectedReviewPayment.paidAt ??
                              selectedReviewPayment.verifiedAt,
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs uppercase tracking-wide text-ink-soft">
                          Payment method
                        </dt>
                        <dd className="mt-1 font-semibold text-ink">
                          {methodLabel(selectedReviewPayment.method)}
                          {selectedReviewPayment.paymentProvider
                            ? ` | ${selectedReviewPayment.paymentProvider}`
                            : ""}
                        </dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="text-xs uppercase tracking-wide text-ink-soft">
                          Reference
                        </dt>
                        <dd className="mt-1 break-all font-semibold text-ink">
                          {selectedReviewPayment.externalReference ||
                            "No external reference"}
                        </dd>
                      </div>
                    </dl>
                  ) : null}
                  {selectedReviewPayment ? (
                    <div className="mt-4 rounded-lg border border-hairline bg-white p-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs uppercase tracking-wide text-ink-soft">
                          Bill summary
                        </span>
                        <StatusBadge kind="payment" status={selectedReviewPayment.status} />
                      </div>
                      {selectedReviewPayment.status === "UNPAID" &&
                      !selectedReviewPayment.isPosted ? (
                        <p className="mt-3 rounded-lg border border-pending-100 bg-pending-50 px-3 py-2 text-sm font-semibold text-pending-800">
                          {selectedReviewPayment.needsBilling
                            ? "Set the consultation fee, then post the bill for the patient."
                            : "Use Prepare charges for services or discounts, or Payment received after the clinic collects the displayed amount."}
                        </p>
                      ) : selectedReviewPayment.status === "UNPAID" &&
                        selectedPaymentHasActiveQr ? (
                        <p className="mt-3 rounded-lg border border-info-100 bg-info-50 px-3 py-2 text-sm font-semibold text-info-800">
                          QR payment pending until {formatDateTime(
                            selectedReviewPayment.paymentQr.expiresAt,
                          )}. Open the QR to monitor payment.
                        </p>
                      ) : selectedReviewPayment.status === "UNPAID" &&
                        selectedReviewPayment.onsitePaymentRequestedAt ? (
                        <p className="mt-3 rounded-lg border border-pending-100 bg-pending-50 px-3 py-2 text-sm font-semibold text-pending-800">
                          The patient chose Pay onsite. Record payment only
                          after the clinic receives it.
                        </p>
                      ) : selectedReviewPayment.status === "UNPAID" &&
                        selectedReviewPayment.isPosted ? (
                        <p className="mt-3 rounded-lg border border-brand-100 bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-800">
                          Charges saved. The patient can pay online or choose
                          Pay onsite, or you can present a payment QR.
                        </p>
                      ) : null}
                      <div className="mt-3 flex items-end justify-between gap-4">
                        <span className="text-sm text-ink-soft">
                          Amount due
                        </span>
                        <span className="tabular-nums text-2xl font-semibold text-ink">
                          {selectedReviewPayment.needsBilling ? "Not set" : money(selectedAmountDue)}
                        </span>
                      </div>
                      <div className="mt-3 grid gap-2 text-sm">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-ink-soft">Amount paid</span>
                          <span className="font-semibold tabular-nums text-ink">
                            {money(selectedAmountPaid)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-ink-soft">Balance</span>
                          <span
                            className={`font-semibold tabular-nums ${
                              selectedReviewPayment.needsBilling || selectedBalance > 0
                                ? "text-pending-700"
                                : "text-success-700"
                            }`}
                          >
                            {selectedReviewPayment.needsBilling ? "Not set" : money(selectedBalance)}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setBillBreakdownOpen((currentOpen) => !currentOpen)
                        }
                        className="mt-3 w-full rounded-lg border border-hairline bg-white px-3 py-2 text-sm font-semibold text-ink-soft hover:bg-canvas-soft"
                      >
                        {billBreakdownOpen
                          ? paymentView === "HISTORY"
                            ? "Hide receipt breakdown"
                            : "Hide breakdown"
                          : `${
                              paymentView === "HISTORY"
                                ? "View receipt breakdown"
                                : "View breakdown"
                            } (${paymentBillItems(selectedReviewPayment).length})`}
                      </button>
                      {billBreakdownOpen ? (
                        <div className="mt-3 space-y-3 border-t border-hairline pt-3 text-sm">
                          <div className="space-y-2">
                            {paymentBillItems(selectedReviewPayment).map(
                              (item) => (
                                <div
                                  key={item.id ?? `${item.label}-${item.sortOrder}`}
                                  className="flex items-center justify-between gap-3"
                                >
                                  <div className="min-w-0 break-words text-ink-soft">
                                    <span>{item.label}</span>
                                    {Number(item.quantity) > 1 ? <p className="mt-1 text-xs">{item.quantity} × {money(item.unitAmount ?? Number(item.amount) / item.quantity)}</p> : null}
                                  </div>
                                  <span className="shrink-0 font-semibold tabular-nums text-ink">
                                    {money(item.amount)}
                                  </span>
                                </div>
                              ),
                            )}
                          </div>
                          <dl className="grid gap-2 border-t border-hairline pt-3">
                            <div className="flex items-center justify-between gap-3">
                              <dt className="text-ink-soft">Subtotal</dt>
                              <dd className="font-semibold tabular-nums text-ink">
                                {money(selectedReviewPayment.subtotal)}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                              <dt className="min-w-0 break-words text-ink-soft">
                                {selectedReviewPayment.appliedDiscount?.name ?? "Discount"}
                              </dt>
                              <dd className="font-semibold tabular-nums text-ink">
                                {Number(selectedReviewPayment.totalDiscount) > 0
                                  ? `-${money(selectedReviewPayment.totalDiscount)}`
                                  : money(0)}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between gap-3 border-t border-hairline pt-2">
                              <dt className="font-semibold text-ink">
                                Total bill
                              </dt>
                              <dd className="font-semibold tabular-nums text-ink">
                                {money(selectedReviewPayment.amountDue)}
                              </dd>
                            </div>
                            {paymentView === "HISTORY" ? (
                              <div className="flex items-center justify-between gap-3">
                                <dt className="font-semibold text-success-700">
                                  Amount paid
                                </dt>
                                <dd className="font-semibold tabular-nums text-success-700">
                                  {money(selectedReviewPayment.amountPaid)}
                                </dd>
                              </div>
                            ) : null}
                          </dl>
                          <div className="grid gap-1 border-t border-hairline pt-2">
                            <span className="text-xs uppercase tracking-wide text-ink-soft">
                              Reference
                            </span>
                            <span className="text-ink">
                              {selectedReviewPayment.paidAt
                                ? methodLabel(selectedReviewPayment.method)
                                : selectedPaymentHasActiveQr
                                  ? "QR payment pending"
                                : selectedReviewPayment.onsitePaymentRequestedAt
                                  ? "Pay onsite selected"
                                  : "Not paid yet"}
                              {selectedReviewPayment.externalReference
                                ? ` | ${selectedReviewPayment.externalReference}`
                                : ""}
                            </span>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {selectedPaymentCanEditCharge ? (
                    <div
                      className={`mt-4 grid gap-2 ${
                        selectedPaymentIsPosted && selectedPaymentCanGenerateQr
                          ? "sm:grid-cols-3"
                          : selectedPaymentIsPosted
                            ? "sm:grid-cols-2"
                            : ""
                      }`}
                    >
                      <button
                        type="button"
                        onClick={openChargeEditor}
                        className="rounded-lg border border-brand-200 bg-white px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50"
                      >
                        {selectedPaymentIsPosted
                          ? "Edit charges"
                          : "Prepare charges"}
                      </button>
                      {selectedPaymentIsPosted && selectedPaymentCanGenerateQr ? (
                        <button
                          type="button"
                          onClick={() => openPaymentQr(selectedReviewPayment)}
                          className="rounded-lg border border-brand-deep-200 bg-white px-3 py-2 text-sm font-semibold text-brand-deep-700 hover:bg-brand-deep-50"
                        >
                          {selectedPaymentHasActiveQr
                            ? "View payment QR"
                            : selectedReviewPayment.paymentQr
                              ? "Generate new QR"
                              : "Generate payment QR"}
                        </button>
                      ) : null}
                      {selectedPaymentCanReceive ? (
                        <button
                          type="button"
                          onClick={openOnsitePayment}
                          className="rounded-lg border border-pending-200 bg-white px-3 py-2 text-sm font-semibold text-pending-700 hover:bg-pending-50"
                        >
                          Payment received
                        </button>
                      ) : null}
                    </div>
                  ) : null}

                  {selectedPaymentCanReview ? (
                    <div className="mt-4 rounded-lg border border-pending-100 bg-pending-50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-xs uppercase tracking-wide text-pending-800">
                            Payment review
                          </p>
                          <p className="mt-1 text-sm text-pending-900">
                            Confirm or reject this exceptional payment that
                            requires manual review.
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setRejectingPaymentId(selectedReviewPayment.id);
                              setRejectionReason("");
                            }}
                            className="rounded-md border border-danger-200 bg-white px-3 py-2 text-sm text-danger-700 hover:bg-danger-50"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              review(selectedReviewPayment.id, "VERIFIED")
                            }
                            className="rounded-md bg-accent-cta px-3 py-2 text-sm font-semibold text-white hover:from-brand-700 hover:to-brand-deep-800"
                          >
                            Verify
                          </button>
                        </div>
                      </div>

                      {rejectingPaymentId === selectedReviewPayment.id ? (
                        <div className="mt-3 grid gap-3">
                          <label>
                            <FieldLabel>Rejection reason</FieldLabel>
                            <input
                              value={rejectionReason}
                              onChange={(event) =>
                                setRejectionReason(event.target.value)
                              }
                              className="mt-1 w-full rounded-md border border-danger-200 bg-white px-3 py-2.5 text-sm text-ink outline-none focus:ring-4 focus:ring-danger-100"
                              placeholder="Reference number does not match"
                            />
                          </label>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setRejectingPaymentId("");
                                setRejectionReason("");
                              }}
                              className="rounded-md border border-hairline bg-white px-4 py-2.5 text-sm text-ink"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                review(
                                  selectedReviewPayment.id,
                                  "REJECTED",
                                  rejectionReason,
                                )
                              }
                              className="rounded-md bg-danger-700 px-4 py-2.5 text-sm text-white"
                            >
                              Confirm reject
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="text-sm text-ink-soft">
                  {paymentView === "HISTORY"
                    ? "Select a transaction to view its receipt and itemized breakdown."
                    : "Select a patient visit to prepare its charges."}
                </p>
              )}
            </div>

          </div>
          {showChargeEditor ? (
            <ModalLayer>
              <form
                aria-modal="true"
                role="dialog"
                aria-label={selectedPaymentIsPosted ? "Edit charges" : "Prepare charges"}
                onSubmit={submitPayment}
                className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-hairline bg-white"
              >
                <div className="flex items-start justify-between gap-4 border-b border-hairline p-5">
                  <div>
                    <p className="text-sm font-semibold text-brand-700">
                      {selectedPaymentIsPosted ? "Edit charges" : "Prepare charges"}
                    </p>
                    <h3 className="mt-1 text-lg font-semibold text-ink">
                      {selectedPatientName}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={closeChargeEditor}
                    disabled={saving}
                    className="grid h-9 w-9 place-items-center rounded-lg border border-hairline bg-white text-ink-soft hover:bg-canvas-soft"
                    aria-label="Close charges"
                    title="Close"
                  >
                    <LineIcon name="x" className="h-4 w-4" />
                  </button>
                </div>

                <fieldset disabled={saving} className="min-w-0 space-y-5 p-5">
                  {chargeError ? <p role="alert" className="rounded-lg border border-danger-200 bg-danger-50 px-3 py-2 text-sm text-danger-700">{chargeError}</p> : null}
                  {selectedPaymentHasActiveQr ? (
                    <p className="rounded-lg border border-info-100 bg-info-50 px-3 py-2 text-sm font-semibold text-info-800">
                      Saving bill changes will cancel the active payment QR. A
                      new QR must be generated for the updated amount.
                    </p>
                  ) : null}
                  <div>
                    <p className="text-xs uppercase tracking-wide text-ink-soft">
                      Bill details
                    </p>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <label className="sm:col-span-2">
                        <FieldLabel>
                          {selectedPaymentIsMedicalRequest
                            ? "Medical request fee"
                            : "Base consultation fee"}
                        </FieldLabel>
                        <SearchableSelect
                          name="servicePriceRuleId"
                          value={form.servicePriceRuleId}
                          onChange={updateForm}
                          disabled={Boolean(selectedReviewPayment?.appointment && savedBillPriceRule)}
                          className="aesthetic-input mt-1 rounded-lg"
                        >
                          <option value="">Manual charge</option>
                          {savedBillPriceRule &&
                          !billingPriceRules.some((rule) => rule.id === savedBillPriceRule.id) ? (
                            <option value={savedBillPriceRule.id}>
                              Saved bill rate | {money(savedBillPriceRule.amount)}
                            </option>
                          ) : null}
                          {billingPriceRules.map((rule) => (
                            <option key={rule.id} value={rule.id}>
                              {rule.name} | {money(savedBillPriceRule?.id === rule.id
                                ? savedBillPriceRule.amount
                                : rule.amount)}
                            </option>
                          ))}
                        </SearchableSelect>
                      </label>

                      <label>
                        <FieldLabel>Base amount</FieldLabel>
                        <input
                          required
                          min="0"
                          max="1000000"
                          step="0.01"
                          type="number"
                          name="subtotal"
                          value={form.subtotal}
                          onChange={updateForm}
                          readOnly={Boolean(selectedPriceRule)}
                          className="aesthetic-input mt-1 rounded-lg"
                        />
                      </label>

                    </div>
                  </div>

                  <div className="border-y border-hairline py-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs uppercase tracking-wide text-ink-soft">
                          Additional services
                        </p>
                        <p className="mt-1 text-sm text-ink-soft">
                          Enter the service name, unit price, and quantity.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={addAdditionalService}
                        disabled={form.additionalServices.length >= 20}
                        className="quiet-action inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm"
                      >
                        <LineIcon name="plus" className="h-4 w-4" />
                        Add service
                      </button>
                    </div>

                    {form.additionalServices.length > 0 ? (
                      <div className="mt-3 space-y-3">
                        <AdditionalServiceRows services={form.additionalServices} onChange={updateAdditionalService} onRemove={removeAdditionalService} quantityEnabled disabled={saving} removeIcon={<LineIcon name="trash" className="h-4 w-4" />} />
                      </div>
                    ) : (
                      <p className="mt-3 rounded-lg border border-hairline bg-white px-3 py-2 text-sm text-ink-soft">
                        No additional services added.
                      </p>
                    )}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    {getDiscountRules ? (
                      <label className="min-w-0">
                        <FieldLabel>Discount type</FieldLabel>
                        <SearchableSelect
                          name="discountChoice"
                          value={form.discountChoice}
                          onChange={updateForm}
                          className="aesthetic-input mt-1 rounded-lg"
                        >
                          <option value="">Manual or no discount</option>
                          {form.savedDiscount ? (
                            <option value={keepSavedDiscount}>Keep {form.savedDiscount.name}</option>
                          ) : null}
                          {form.discountChoice && form.discountChoice !== keepSavedDiscount && !selectedDiscountRule ? (
                            <option value={form.discountChoice} disabled>Choose an available discount</option>
                          ) : null}
                          {discountRuleList.rules.map((rule) => (
                            <option key={rule.id} value={rule.id}>
                              {rule.name} ({discountRuleValue(rule)})
                            </option>
                          ))}
                        </SearchableSelect>
                      </label>
                    ) : null}
                    <label>
                      <FieldLabel>Discount amount</FieldLabel>
                      <input
                        required
                        min="0"
                        max={computedSubtotal}
                        step="0.01"
                        type="number"
                        name="totalDiscount"
                        value={form.discountChoice ? discountCents / 100 : form.totalDiscount}
                        readOnly={Boolean(form.discountChoice)}
                        onChange={updateForm}
                        className="aesthetic-input mt-1 rounded-lg"
                      />
                    </label>
                    {discountRuleList.status === "loading" ? (
                      <p role="status" className="text-sm text-ink-soft sm:col-span-2">Loading discount options…</p>
                    ) : discountRuleList.status === "error" ? (
                      <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-soft sm:col-span-2">
                        <span>Discount options could not load.</span>
                        <button type="button" className="font-semibold text-brand-700 underline" onClick={loadDiscountRules}>Retry</button>
                      </div>
                    ) : chargeError && selectedDiscountRule ? (
                      <button type="button" className="justify-self-start text-sm font-semibold text-brand-700 underline sm:col-span-2" onClick={loadDiscountRules}>
                        Refresh discount options
                      </button>
                    ) : null}
                  </div>

                  <div className="rounded-lg bg-canvas-soft p-3">
                    <div className="flex items-center justify-between gap-4 text-sm">
                      <span className="text-ink-soft">Subtotal</span>
                      <span className="tabular-nums text-ink">
                        {money(computedSubtotal)}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-4">
                      <span className="text-sm text-ink-soft">Amount due</span>
                      <span className="tabular-nums text-lg font-semibold text-ink">
                        {money(computedDue)}
                      </span>
                    </div>
                  </div>

                  {!selectedPaymentIsPosted ? (
                    <p className="rounded-lg border border-brand-100 bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-800">
                      Save charges once to make the final bill available in the
                      patient&apos;s Payments page. Payment is recorded separately.
                    </p>
                  ) : null}

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={closeChargeEditor}
                      className="rounded-lg border border-hairline bg-white px-4 py-2.5 text-sm font-semibold text-ink-soft hover:bg-canvas-soft"
                    >
                      Cancel
                    </button>
                    <button
                      disabled={saving || !canSaveSelectedCharge}
                      className="primary-action rounded-lg px-5 py-2.5 text-sm disabled:opacity-60"
                    >
                      {saving
                        ? "Saving..."
                        : "Save charges"}
                    </button>
                  </div>
                </fieldset>
              </form>
            </ModalLayer>
          ) : null}

          {showOnsitePaymentForm ? (
            <ModalLayer>
              <form
                aria-modal="true"
                role="dialog"
                aria-label="Record received payment"
                onSubmit={submitPayment}
                className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-hairline bg-white"
              >
                <div className="flex items-start justify-between gap-4 border-b border-hairline p-5">
                  <div>
                    <p className="text-sm font-semibold text-pending-700">
                      Record received payment
                    </p>
                    <h3 className="mt-1 text-lg font-semibold text-ink">
                      {selectedPatientName}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={closeOnsitePayment}
                    className="grid h-9 w-9 place-items-center rounded-lg border border-hairline bg-white text-ink-soft hover:bg-canvas-soft"
                    aria-label="Close received payment entry"
                    title="Close"
                  >
                    <LineIcon name="x" className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-5 p-5">
                  <p className="rounded-lg border border-pending-100 bg-pending-50 px-3 py-2 text-sm font-semibold text-pending-900">
                    Use this only after the clinic has received the full
                    payment. Confirming it will {selectedPaymentIsPosted ? "mark the bill paid and verified" : "save the displayed charges and mark the bill paid and verified"}
                    {selectedPaymentHasActiveQr
                      ? " and cancel the active QR to prevent duplicate payment."
                      : "."}
                  </p>
                  <div className="rounded-lg bg-pending-50 p-3">
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-sm text-pending-900">Amount due</span>
                      <span className="tabular-nums text-lg font-semibold text-ink">
                        {money(computedDue)}
                      </span>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label>
                      <FieldLabel>Amount paid</FieldLabel>
                      <input
                        required
                        min="0"
                        step="0.01"
                        type="number"
                        name="amountPaid"
                        value={form.amountPaid}
                        onChange={updateForm}
                        className="aesthetic-input mt-1 rounded-lg bg-white"
                      />
                    </label>
                    <label>
                      <FieldLabel>Method</FieldLabel>
                      <SearchableSelect
                        name="method"
                        value={form.method}
                        onChange={updateForm}
                        className="aesthetic-input mt-1 rounded-lg bg-white"
                      >
                        <option value="CASH">Cash</option>
                        <option value="CARD">Card</option>
                        <option value="E_WALLET">E-wallet</option>
                        <option value="ONLINE">Online</option>
                      </SearchableSelect>
                    </label>
                    {form.method !== "CASH" ? (
                      <label>
                        <FieldLabel>Provider</FieldLabel>
                        <input
                          name="paymentProvider"
                          value={form.paymentProvider}
                          onChange={updateForm}
                          className="aesthetic-input mt-1 rounded-lg bg-white"
                          placeholder="GCash, Maya, bank"
                        />
                      </label>
                    ) : null}
                    <label>
                      <FieldLabel>Reference</FieldLabel>
                      <input
                        name="externalReference"
                        value={form.externalReference}
                        onChange={updateForm}
                        className="aesthetic-input mt-1 rounded-lg bg-white"
                        placeholder="Optional"
                      />
                    </label>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={closeOnsitePayment}
                      className="rounded-lg border border-hairline bg-white px-4 py-2.5 text-sm font-semibold text-ink-soft hover:bg-canvas-soft"
                    >
                      Cancel
                    </button>
                    <button
                      disabled={saving || !canSaveSelectedCharge}
                      className="primary-action rounded-lg px-5 py-2.5 text-sm disabled:opacity-60"
                    >
                      {saving ? "Saving..." : "Confirm payment received"}
                    </button>
                  </div>
                </div>
              </form>
            </ModalLayer>
          ) : null}
        </div>
        ) : null}
      </div>
      </section>
      {selectedReceiptPayment
        ? createPortal(
            <PaymentReceiptModal
              paymentTimeZone={paymentTimeZone}
              payment={selectedReceiptPayment}
              onClose={closeReceiptModal}
            />,
            document.body,
          )
        : null}
      {qrDialog
        ? createPortal(
            <PaymentQrModal
              payment={qrDialog.payment}
              qr={qrDialog.qr}
              loading={qrLoading}
              syncing={qrSyncing}
              now={qrNow}
              error={qrError}
              onClose={closePaymentQr}
              onRefresh={checkPaymentQrStatus}
              onRegenerate={() => openPaymentQr(qrDialog.payment)}
            />,
            document.body,
          )
        : null}
    </>
  );
}
