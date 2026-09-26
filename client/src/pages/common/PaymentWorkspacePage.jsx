import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import {
  getSensitiveActionError,
  useReverifiedAction,
} from "../../hooks/useReverifiedAction.js";
import { getApiError } from "../../services/api.js";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { isPaymentForReview } from "../../utils/payments.js";
import { getLocalDateText } from "../../utils/date.js";

const today = getLocalDateText();

const emptyForm = {
  appointmentId: "",
  servicePriceRuleId: "",
  subtotal: "",
  totalDiscount: "0",
  amountPaid: "",
  method: "CASH",
  paymentProvider: "",
  externalReference: "",
  paidOnsite: false,
  additionalServices: [],
};

const emptyListLoader = async () => [];
const emptyMutation = async () => null;
const defaultBillableStatuses = [];
const defaultHistoryPaymentStatuses = ["VERIFIED"];
const defaultWorklistPaymentStatuses = [
  "UNPAID",
  "PENDING_VERIFICATION",
  "REJECTED",
];
const emptyAdditionalService = { label: "", amount: "" };

const statusLabels = {
  PENDING_VERIFICATION: "For review",
  REFUNDED: "Refunded",
  REJECTED: "Rejected",
  UNPAID: "Unpaid",
  VERIFIED: "Verified",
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
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  x: "M18 6 6 18M6 6l12 12",
};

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

function methodLabel(method) {
  const labels = {
    CARD: "Card",
    CASH: "Cash",
    E_WALLET: "E-wallet",
    ONLINE: "Online",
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

function formatDateTime(value) {
  if (!value) return "Not recorded";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";

  return date.toLocaleString("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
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
  return appointment?.doctor?.name ?? "Unknown doctor";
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
    const requestType = formatStatus(payment.medicalRequest.requestType);
    const doctor = payment.medicalRequest.doctor?.name ?? "Assigned doctor";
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
    const requestType = formatStatus(payment.medicalRequest.requestType);
    const preferredDate = payment.medicalRequest.preferredDate
      ? `Preferred ${payment.medicalRequest.preferredDate}`
      : "No preferred date";

    return `${requestType} | ${preferredDate}`;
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
  const additionalServices = existingLineItems
    .filter((item) => item.sortOrder > 0)
    .map((item) => ({
      label: item.label,
      amount: String(item.amount),
    }));

  return {
    amountPaid: "",
    externalReference: "",
    method: "CASH",
    paymentProvider: "",
    paidOnsite: false,
    servicePriceRuleId: payment.servicePriceRule?.id ?? "",
    subtotal: String(baseLineItem?.amount ?? payment.subtotal),
    totalDiscount: String(payment.totalDiscount),
    additionalServices,
  };
}

function additionalServicesMatch(left, right) {
  return (
    left.length === right.length &&
    left.every(
      (service, index) =>
        service.label === right[index]?.label &&
        service.amount === right[index]?.amount,
    )
  );
}

function FieldLabel({ children }) {
  return <span className="text-sm text-slate-700">{children}</span>;
}

function SummaryRail({ summary }) {
  const items = [
    {
      label: "For review",
      value: summary.review,
      helper: "Needs review",
      icon: "review",
    },
    {
      label: "Collected",
      value: money(summary.collected, true),
      helper: "Amount paid",
      icon: "money",
    },
    {
      label: "Verified",
      value: money(summary.verified, true),
      helper: "Confirmed payments",
      icon: "check",
    },
    {
      label: "Open balance",
      value: money(summary.balance, true),
      helper: "Remaining due",
      icon: "money",
    },
  ];

  return (
    <div className="grid gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="bg-white p-4">
          <div className="flex items-center gap-2 text-xs uppercase tracking-wide text-slate-500">
            <LineIcon name={item.icon} className="h-4 w-4" />
            <span>{item.label}</span>
          </div>
          <p className="mt-2 truncate text-lg tabular-nums text-ink">
            {item.value}
          </p>
          <p className="mt-1 text-xs text-slate-500">{item.helper}</p>
        </div>
      ))}
    </div>
  );
}

function PaymentRow({
  payment,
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
          ? "Posted for patient payment"
          : "For billing review"
      : payment.paidAt
        ? `Paid ${money(amountPaid)}`
        : paymentTypeLabel(payment);

  return (
    <article
      className={`border-t border-slate-100 first:border-t-0 ${
        canSelect ? "cursor-pointer hover:bg-brand-50/60" : "hover:bg-slate-50/70"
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
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500">
              {paymentTypeLabel(payment)}
            </span>
          </div>
          <p className="mt-1 truncate text-sm text-slate-500">
            {paymentContext(payment)}
          </p>
        </div>

        <div className="tabular-nums">
          <p className="text-sm font-bold text-ink">
            {money(amountDue)}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500">
            {payment.status === "UNPAID" && !payment.isPosted
              ? helperText
              : balance > 0
                ? `${money(balance)} balance`
                : helperText}
          </p>
        </div>

        <div className="lg:justify-self-end">
          <StatusBadge status={payment.status} />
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
      className="fixed inset-0 z-[90] flex items-center justify-center overflow-hidden bg-hero/55 p-3 backdrop-blur-[2px] sm:p-6"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-qr-title"
        className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-950/25 sm:max-h-[calc(100dvh-3rem)]"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-brand-100">
              <LineIcon name="qr" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-black uppercase tracking-[0.16em] text-brand-700">
                QR Ph payment
              </p>
              <h2
                id="payment-qr-title"
                className="mt-1 text-xl font-black tracking-tight text-ink"
              >
                Scan to pay
              </h2>
              <p className="mt-1 truncate text-sm font-medium text-slate-500">
                {paymentPatientName(payment)} | {paymentTypeLabel(payment)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment QR"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xl font-medium text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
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
            <div className="grid min-h-80 place-items-center rounded-2xl border border-slate-200 bg-slate-50 p-5">
              {loading ? (
                <div className="text-center">
                  <span className="mx-auto block h-10 w-10 animate-spin rounded-full border-4 border-brand-100 border-t-brand-700" />
                  <p className="mt-4 text-sm font-bold text-slate-600">
                    Generating secure QR...
                  </p>
                </div>
              ) : isPaid ? (
                <div className="text-center text-success-700">
                  <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-success-100">
                    <LineIcon name="check" className="h-8 w-8" />
                  </span>
                  <p className="mt-4 text-lg font-black">Payment received</p>
                  <p className="mt-1 text-sm font-medium text-success-700">
                    PayMongo confirmed this transaction.
                  </p>
                </div>
              ) : isPending && qr?.imageUrl ? (
                <img
                  src={qr.imageUrl}
                  alt={`QR Ph payment code for ${paymentPatientName(payment)}`}
                  className="aspect-square w-full max-w-72 rounded-xl border border-slate-200 bg-white object-contain p-3 shadow-sm"
                />
              ) : (
                <div className="text-center text-pending-700">
                  <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-pending-100">
                    <LineIcon name="refresh" className="h-8 w-8" />
                  </span>
                  <p className="mt-4 text-lg font-black">QR no longer active</p>
                  <p className="mt-1 text-sm font-medium text-pending-700">
                    Generate a new code before the patient pays.
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-4">
              <div className="rounded-2xl bg-gradient-to-br from-brand-950 to-brand-deep-900 p-5 text-white">
                <p className="text-xs font-black uppercase tracking-[0.15em] text-brand-200">
                  Exact amount
                </p>
                <p className="mt-2 text-4xl font-black tabular-nums">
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
                  <span className="font-mono text-lg font-black tabular-nums">
                    {isPaid ? "PAID" : formatCountdown(remaining)}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-4">
                <p className="text-sm font-black text-ink-soft">
                  Patient instructions
                </p>
                <ol className="mt-3 space-y-2 text-sm font-medium leading-6 text-slate-600">
                  <li>1. Open a participating bank or e-wallet app.</li>
                  <li>2. Scan the QR Ph code and confirm the encoded amount.</li>
                  <li>3. Keep this window open until payment is confirmed.</li>
                </ol>
              </div>

              {qr?.expiresAt && !isPaid ? (
                <p className="text-xs font-semibold text-slate-500">
                  Expires {formatDateTime(qr.expiresAt)}. The same active code is
                  reused if this window is reopened.
                </p>
              ) : null}
            </div>
          </div>
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-5 py-4 sm:px-6">
          <p className="max-w-md text-xs font-semibold leading-5 text-slate-500">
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

function PaymentReceiptModal({ payment, onClose }) {
  if (!payment) return null;

  const billItems = paymentBillItems(payment);
  const amountDue = Number(payment.amountDue ?? 0);
  const amountPaid = Number(payment.amountPaid ?? 0);
  const discount = Number(payment.totalDiscount ?? 0);
  const balance = Math.max(amountDue - amountPaid, 0);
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
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-hidden bg-hero/55 p-3 backdrop-blur-[2px] sm:p-6"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-receipt-title"
        className="flex h-[calc(100dvh-1.5rem)] w-full max-w-7xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-950/25 sm:h-[calc(100dvh-3rem)]"
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-success-50 text-success-700 ring-1 ring-success-100">
              <LineIcon name="check" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-black uppercase tracking-[0.16em] text-success-700">
                Verified transaction
              </p>
              <h2
                id="payment-receipt-title"
                className="mt-1 text-xl font-black tracking-tight text-ink"
              >
                Payment receipt
              </h2>
              <p className="mt-1 truncate text-sm font-medium text-slate-500">
                {paymentPatientName(payment)} | {paymentTypeLabel(payment)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment receipt"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xl font-medium text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            ×
          </button>
        </div>

        <div className="min-h-0 flex-1 overscroll-contain overflow-y-auto px-5 py-5 sm:px-6">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-start">
            <div className="space-y-5">
              <div className="rounded-xl border border-success-100 bg-success-50/70 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-success-950">
                      Payment completed
                    </p>
                    <p className="mt-1 text-xs font-medium text-success-700">
                      Paid {formatDateTime(payment.paidAt ?? payment.verifiedAt)}
                    </p>
                  </div>
                  <p className="text-2xl font-black tabular-nums text-success-800">
                    {money(amountPaid)}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="text-sm font-black uppercase tracking-wide text-slate-800">
                  Transaction details
                </h3>
                <dl className="mt-3 grid gap-x-5 gap-y-4 rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                      Transaction ID
                    </dt>
                    <dd className="mt-1 break-all font-mono text-xs font-bold text-slate-700">
                      {payment.id}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                      Patient
                    </dt>
                    <dd className="mt-1 text-sm font-bold text-slate-800">
                      {paymentPatientName(payment)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                      Doctor
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-700">
                      {paymentDoctorName(payment)}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                      Visit or request
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-700">
                      {paymentVisitLabel(payment)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                      Payment method
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-700">
                      {paymentMethod}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                      Reference
                    </dt>
                    <dd className="mt-1 break-all text-sm font-semibold text-slate-700">
                      {payment.externalReference || "No external reference"}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.16em] text-brand-700">
                    Receipt breakdown
                  </p>
                  <h3 className="mt-1 text-lg font-black text-ink">
                    Itemized charges
                  </h3>
                </div>
                <StatusBadge status={payment.status} />
              </div>

              <div className="mt-4 overflow-hidden rounded-lg border border-slate-200 bg-white">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-xs font-black uppercase tracking-wide text-slate-400">
                  <span>Description</span>
                  <span>Amount</span>
                </div>
                <div className="divide-y divide-slate-100">
                  {billItems.map((item) => (
                    <div
                      key={item.id ?? `${item.label}-${item.sortOrder}`}
                      className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 px-4 py-3 text-sm"
                    >
                      <span className="min-w-0 break-words font-medium text-slate-700">
                        {item.label}
                      </span>
                      <span className="font-bold tabular-nums text-ink">
                        {money(item.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <dl className="mt-4 grid gap-2.5 text-sm">
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-slate-500">Subtotal</dt>
                  <dd className="font-bold tabular-nums text-slate-800">
                    {money(payment.subtotal)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-slate-500">Discount</dt>
                  <dd className="font-bold tabular-nums text-slate-800">
                    {discount > 0 ? `-${money(discount)}` : money(0)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 border-t border-slate-200 pt-3">
                  <dt className="font-bold text-slate-700">Total bill</dt>
                  <dd className="text-lg font-black tabular-nums text-ink">
                    {money(amountDue)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="font-bold text-success-700">Amount paid</dt>
                  <dd className="text-lg font-black tabular-nums text-success-700">
                    {money(amountPaid)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 border-t border-slate-200 pt-3">
                  <dt className="font-bold text-slate-700">Balance</dt>
                  <dd className="font-black tabular-nums text-ink">
                    {money(balance)}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-5 py-4 sm:px-6">
          <p className="text-xs font-semibold text-slate-500">
            This verified transaction is read-only.
          </p>
          <button type="button" onClick={onClose} className="quiet-action">
            Close receipt
          </button>
        </div>
      </section>
    </div>
  );
}

function comparePayments(left, right) {
  const priority = {
    PENDING_VERIFICATION: 0,
    UNPAID: 1,
    REJECTED: 2,
    VERIFIED: 3,
  };

  const leftPriority = priority[left.status] ?? 4;
  const rightPriority = priority[right.status] ?? 4;

  if (leftPriority !== rightPriority) {
    return leftPriority - rightPriority;
  }

  return String(
    left.appointment?.startTime ?? left.medicalRequest?.preferredDate ?? "",
  ).localeCompare(
    String(
      right.appointment?.startTime ??
        right.medicalRequest?.preferredDate ??
        "",
    ),
  );
}

export function PaymentWorkspacePage({
  getAppointmentsForBilling = emptyListLoader,
  getPaymentRecords,
  generatePaymentQr = null,
  getPaymentQrStatus = null,
  saveMedicalRequestPaymentRecord = emptyListLoader,
  savePaymentRecord = emptyListLoader,
  verifyPaymentRecord = emptyListLoader,
  getPriceRules = emptyListLoader,
  canRecordPayments = true,
  canVerifyPayments = true,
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
}) {
  const generateQrWithVerification = useReverifiedAction(
    generatePaymentQr ?? emptyMutation,
  );
  const saveMedicalRequestPaymentWithVerification = useReverifiedAction(
    saveMedicalRequestPaymentRecord,
  );
  const savePaymentWithVerification = useReverifiedAction(savePaymentRecord);
  const verifyPaymentWithVerification = useReverifiedAction(
    verifyPaymentRecord,
  );
  const [date, setDate] = useState(today);
  const [appointments, setAppointments] = useState([]);
  const [payments, setPayments] = useState([]);
  const [priceRules, setPriceRules] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [rejectingPaymentId, setRejectingPaymentId] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [activePaymentType, setActivePaymentType] = useState("ALL");
  const [paymentView, setPaymentView] = useState("WORKLIST");
  const [selectedPaymentId, setSelectedPaymentId] = useState("");
  const [chargeEditorOpen, setChargeEditorOpen] = useState(false);
  const [onsitePaymentOpen, setOnsitePaymentOpen] = useState(false);
  const [billBreakdownOpen, setBillBreakdownOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [qrDialog, setQrDialog] = useState(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrSyncing, setQrSyncing] = useState(false);
  const [qrError, setQrError] = useState("");
  const [qrNow, setQrNow] = useState(Date.now());

  const loadData = useCallback(async ({ silent = false } = {}) => {
    setError("");
    if (!silent) {
      setLoading(true);
    }

    try {
      const [appointmentsForDate, paymentsForDate, activePriceRules] =
        await Promise.all([
          canRecordPayments
            ? getAppointmentsForBilling({ date })
            : emptyListLoader(),
          getPaymentRecords({
            ...(filterPaymentsByDate && date ? { date } : {}),
            ...(activePaymentType === "ALL" ? {} : { type: activePaymentType }),
          }),
          canRecordPayments ? getPriceRules() : emptyListLoader(),
        ]);
      const paymentRecords = asList(paymentsForDate);
      const billable = asList(appointmentsForDate).filter(
        (appointment) =>
          appointment.status !== "CANCELLED" &&
          (billableStatuses.length === 0 ||
            billableStatuses.includes(appointment.status)),
      );

      setAppointments(billable);
      setPayments(paymentRecords);
      setPriceRules(asList(activePriceRules));
      setLastUpdated(new Date());
      const selectedPaymentStillVisible = paymentRecords.some(
        (payment) =>
          payment.id === selectedPaymentId &&
          (paymentView === "HISTORY"
            ? historyPaymentStatuses.includes(payment.status)
            : worklistPaymentStatuses.includes(payment.status)),
      );
      if (recordMode === "CHARGE_ONLY" && !selectedPaymentStillVisible) {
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
      setError(getApiError(requestError));
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [
    filterPaymentsByDate,
    billableStatuses,
    activePaymentType,
    canRecordPayments,
    date,
    getAppointmentsForBilling,
    getPaymentRecords,
    getPriceRules,
    historyPaymentStatuses,
    paymentView,
    recordMode,
    selectedPaymentId,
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
            !normalizedSearchTerm ||
            paymentPatientName(payment)
              .toLowerCase()
              .includes(normalizedSearchTerm),
        );
    },
    [activePaymentType, payments, searchTerm],
  );

  const viewCounts = useMemo(
    () =>
      matchingPayments.reduce(
        (counts, payment) => ({
          history:
            counts.history +
            (historyPaymentStatuses.includes(payment.status) ? 1 : 0),
          worklist:
            counts.worklist +
            (worklistPaymentStatuses.includes(payment.status) ? 1 : 0),
        }),
        { history: 0, worklist: 0 },
      ),
    [historyPaymentStatuses, matchingPayments, worklistPaymentStatuses],
  );

  const filteredPayments = useMemo(
    () =>
      matchingPayments
        .filter((payment) =>
          paymentView === "HISTORY"
            ? historyPaymentStatuses.includes(payment.status)
            : worklistPaymentStatuses.includes(payment.status),
        )
        .sort(comparePayments),
    [
      historyPaymentStatuses,
      matchingPayments,
      paymentView,
      worklistPaymentStatuses,
    ],
  );

  const selectedReviewPayment = useMemo(
    () =>
      payments.find((payment) => payment.id === selectedPaymentId) ??
      payments.find((payment) => payment.appointment?.id === form.appointmentId) ??
      null,
    [form.appointmentId, payments, selectedPaymentId],
  );
  const selectedReceiptPayment =
    paymentView === "HISTORY" &&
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
  const selectedPaymentHasActiveQr = isPaymentQrActive(
    selectedReviewPayment,
  );
  const showChargeEditor = selectedPaymentCanEditCharge && chargeEditorOpen;
  const showOnsitePaymentForm =
    selectedPaymentCanEditCharge &&
    selectedPaymentIsPosted &&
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
  const selectedPriceRule = useMemo(
    () => billingPriceRules.find((rule) => rule.id === form.servicePriceRuleId),
    [billingPriceRules, form.servicePriceRuleId],
  );

  const additionalServicesTotal = useMemo(
    () =>
      form.additionalServices.reduce(
        (total, service) => total + Number(service.amount || 0),
        0,
      ),
    [form.additionalServices],
  );
  const computedSubtotal = Number(form.subtotal || 0) + additionalServicesTotal;
  const computedDue = Math.max(
    computedSubtotal - Number(form.totalDiscount || 0),
    0,
  );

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
        const rule = billingPriceRules.find(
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
    setForm((current) => ({
      ...current,
      additionalServices: [
        ...current.additionalServices,
        { ...emptyAdditionalService },
      ],
    }));
  }

  function removeAdditionalService(index) {
    setForm((current) => ({
      ...current,
      additionalServices: current.additionalServices.filter(
        (_service, serviceIndex) => serviceIndex !== index,
      ),
    }));
  }

  function updateAdditionalService(index, field, value) {
    setForm((current) => ({
      ...current,
      additionalServices: current.additionalServices.map((service, serviceIndex) =>
        serviceIndex === index ? { ...service, [field]: value } : service,
      ),
    }));
  }

  function searchPayments(event) {
    event.preventDefault();
    setSearchTerm(searchDraft);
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

  function openChargeEditor() {
    setChargeEditorOpen(true);
    setOnsitePaymentOpen(false);
    setForm(getSelectedChargeForm());
  }

  function closeChargeEditor() {
    setChargeEditorOpen(false);
    resetSelectedChargeForm();
  }

  function openOnsitePayment() {
    if (!selectedPaymentIsPosted) {
      setError("Post the bill before recording a received payment.");
      return;
    }

    setError("");
    setChargeEditorOpen(false);
    setOnsitePaymentOpen(true);
    setForm((current) => ({
      ...current,
      paidOnsite: true,
      amountPaid: String(computedDue),
    }));
  }

  function closeOnsitePayment() {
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
      const result = await generateQrWithVerification(payment.id);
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
      setQrError(getSensitiveActionError(requestError));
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
    setSaving(true);
    setError("");
    setMessage("");
    const wasPostedBeforeSave = Boolean(selectedReviewPayment?.isPosted);

    try {
      const additionalServices = form.additionalServices
        .map((service) => ({
          label: service.label.trim(),
          amount: Number(service.amount),
        }))
        .filter((service) => service.label && service.amount > 0);

      const paymentPayload = {
        ...form,
        amountPaid:
          isChargeOnly && !form.paidOnsite ? 0 : Number(form.amountPaid),
        method: form.method,
        paymentProvider:
          isChargeOnly && !form.paidOnsite ? "" : form.paymentProvider,
        externalReference:
          isChargeOnly && !form.paidOnsite ? "" : form.externalReference,
        subtotal: computedSubtotal,
        totalDiscount: Number(form.totalDiscount),
        lineItems: additionalServices,
      };

      if (selectedReviewPayment?.medicalRequest?.id) {
        await saveMedicalRequestPaymentWithVerification(
          selectedReviewPayment.medicalRequest.id,
          paymentPayload,
        );
      } else {
        await savePaymentWithVerification(form.appointmentId, paymentPayload);
      }
      setMessage(
        isChargeOnly
          ? form.paidOnsite
            ? "Payment recorded and verified. It is now in History."
            : wasPostedBeforeSave
              ? "Bill updated. The patient can pay the updated balance."
              : "Bill posted. The patient can now pay from the Payments page."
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
      setError(getSensitiveActionError(requestError));
    } finally {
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
      await verifyPaymentWithVerification(paymentId, {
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
      setError(getSensitiveActionError(requestError));
    }
  }

  return (
    <>
      <section className="space-y-4">
      {headerVariant === "compact" ? (
        <PageHeader
          title={headerTitle}
          description={headerDescription}
          meta={
            <>
              <span>Updated {formatSyncTime(lastUpdated)}</span>
              <span aria-hidden="true">·</span>
              <span>{summary.review} for review</span>
              <span aria-hidden="true">·</span>
              <span>{paymentView === "HISTORY" ? "History" : "Worklist"} view</span>
              <span aria-hidden="true">·</span>
              <span>{filteredPayments.length} records</span>
            </>
          }
        />
      ) : (
      <div className="secretary-hero-card">
        <div
          className={`grid gap-4 ${
            showHeaderControls
              ? "lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end"
              : ""
          }`}
        >
          <div>
            <p className="text-xs uppercase tracking-[0.18em] text-brand-300">
              {headerEyebrow}
            </p>
            <h1 className="mt-1 text-2xl font-medium tracking-tight text-white">
              {headerTitle}
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
              {headerDescription}
            </p>
          </div>

          {showHeaderControls ? (
            <div className="flex flex-wrap items-end gap-3 lg:justify-end">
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
            </div>
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3 text-xs text-slate-300">
          <span>Updated {formatSyncTime(lastUpdated)}</span>
          <span className="h-1 w-1 rounded-full bg-slate-300" />
          <span>{summary.review} for review</span>
          <span className="h-1 w-1 rounded-full bg-slate-300" />
          <span>
            {paymentView === "HISTORY" ? "History" : "Worklist"} view
          </span>
          <span className="h-1 w-1 rounded-full bg-slate-300" />
          <span>{filteredPayments.length} records</span>
        </div>
      </div>
      )}

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div
        className={`grid gap-5 xl:items-start ${
          canRecordPayments && paymentView !== "HISTORY"
            ? "xl:grid-cols-[minmax(0,1.45fr)_minmax(23rem,0.85fr)]"
            : ""
        }`}
      >
        <section className="overflow-hidden rounded-xl border border-brand-100 bg-white shadow-sm shadow-brand-950/5">
          <div className="space-y-4 border-b border-slate-100 p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-slate-500">
                  {paymentView === "HISTORY"
                    ? "Transaction history"
                    : "Payment worklist"}
                </p>
                <h2 className="mt-1 text-xl font-medium tracking-tight text-ink">
                  {paymentView === "HISTORY"
                    ? "Verified transactions"
                    : "Records and verification"}
                </h2>
              </div>

              <div className="flex flex-wrap items-center justify-start gap-3 lg:justify-end">
                <form
                  onSubmit={searchPayments}
                  className="flex flex-wrap items-center gap-2"
                >
                  <select
                    aria-label="Payment type"
                    value={activePaymentType}
                    onChange={(event) => {
                      setActivePaymentType(event.target.value);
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
                  </select>
                  <input
                    type="search"
                    value={searchDraft}
                    onChange={(event) => {
                      setSearchDraft(event.target.value);
                      setSearchTerm(event.target.value);
                    }}
                    className="aesthetic-input h-10 w-52 rounded-lg py-2 text-sm"
                    placeholder="Search patient name"
                  />
                  <button
                    type="submit"
                    className="primary-action h-10 rounded-lg px-4 py-2 text-sm"
                  >
                    Search
                  </button>
                </form>
                <button
                  type="button"
                  aria-pressed={paymentView === "HISTORY"}
                  onClick={() => {
                    const nextView =
                      paymentView === "HISTORY" ? "WORKLIST" : "HISTORY";
                    setPaymentView(nextView);
                    setRejectingPaymentId("");
                    setRejectionReason("");
                    setSelectedPaymentId("");
                    setChargeEditorOpen(false);
                    setOnsitePaymentOpen(false);
                    setBillBreakdownOpen(false);
                    setForm(emptyForm);
                  }}
                  className={`h-10 rounded-lg border px-3 py-2 text-sm font-bold ${
                    paymentView === "HISTORY"
                      ? "border-brand-600 bg-brand-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  History ({viewCounts.history})
                </button>
              </div>
            </div>

            {paymentView === "WORKLIST" ? (
              <SummaryRail summary={summary} />
            ) : null}
          </div>

          <div className="hidden grid-cols-[minmax(0,1.5fr)_0.8fr_auto] gap-4 border-b border-slate-100 bg-slate-50 px-5 py-3 text-xs uppercase tracking-wide text-slate-500 lg:grid">
            <span>Patient</span>
            <span>Amount due</span>
            <span className="text-right">Status</span>
          </div>

          {loading ? (
            <div className="p-8 text-sm text-slate-500">
              Loading payment records...
            </div>
          ) : filteredPayments.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm text-slate-700">No payment records found.</p>
              <p className="mt-1 text-sm text-slate-500">
                {paymentView === "HISTORY"
                  ? "Verified payments will appear here after review."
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
                canSelect={
                  paymentView === "HISTORY"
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
        </section>

        {canRecordPayments && paymentView !== "HISTORY" ? (
          <form
            onSubmit={submitPayment}
            className="rounded-xl border border-brand-100 bg-gradient-to-br from-white to-brand-50/35 shadow-sm shadow-brand-950/5 xl:sticky xl:top-24"
          >
          <div className="border-b border-slate-100 p-5">
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-slate-500">
                {paymentView === "HISTORY"
                  ? "Transaction record"
                  : "Payment entry"}
              </p>
              <h2 className="mt-1 text-xl font-medium tracking-tight text-ink">
                {paymentView === "HISTORY"
                  ? "Receipt and breakdown"
                  : isChargeOnly
                    ? "Charge review"
                    : "New receipt"}
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                {paymentView === "HISTORY"
                  ? "Select a verified transaction to view its read-only receipt and itemized charges."
                  : isChargeOnly
                    ? "Select a patient from the payment worklist to review and adjust the final charge."
                    : "Select the visit, enter the charge, then save the payment record."}
              </p>
            </div>
          </div>

          <div className="space-y-5 p-5">
            {!isChargeOnly ? (
              <label className="sm:col-span-2 xl:col-span-1">
                <FieldLabel>Appointment</FieldLabel>
                <select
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
                </select>
              </label>
            ) : null}

            <div className="border-y border-slate-100 py-4">
              {hasSelectedReviewTarget ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs uppercase tracking-wide text-slate-500">
                        {paymentView === "HISTORY"
                          ? "Payment receipt"
                          : "Patient review"}
                      </p>
                      <p className="mt-1 truncate text-sm font-bold text-ink">
                        {selectedPatientName}
                      </p>
                      <p className="mt-1 truncate text-xs text-slate-500">
                        {selectedPatientContext}
                      </p>
                    </div>
                    <span className="rounded-full border border-brand-100 bg-brand-50 px-3 py-1 text-xs font-bold text-brand-700">
                      {selectedTypeLabel}
                    </span>
                  </div>
                  {paymentView === "HISTORY" && selectedReviewPayment ? (
                    <dl className="mt-4 grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <dt className="text-xs uppercase tracking-wide text-slate-500">
                          Transaction ID
                        </dt>
                        <dd className="mt-1 break-all font-mono text-xs font-bold text-slate-800">
                          {selectedReviewPayment.id}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs uppercase tracking-wide text-slate-500">
                          Paid on
                        </dt>
                        <dd className="mt-1 font-semibold text-slate-800">
                          {formatDateTime(
                            selectedReviewPayment.paidAt ??
                              selectedReviewPayment.verifiedAt,
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs uppercase tracking-wide text-slate-500">
                          Payment method
                        </dt>
                        <dd className="mt-1 font-semibold text-slate-800">
                          {methodLabel(selectedReviewPayment.method)}
                          {selectedReviewPayment.paymentProvider
                            ? ` | ${selectedReviewPayment.paymentProvider}`
                            : ""}
                        </dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="text-xs uppercase tracking-wide text-slate-500">
                          Reference
                        </dt>
                        <dd className="mt-1 break-all font-semibold text-slate-800">
                          {selectedReviewPayment.externalReference ||
                            "No external reference"}
                        </dd>
                      </div>
                    </dl>
                  ) : null}
                  {selectedReviewPayment ? (
                    <div className="mt-4 rounded-lg border border-slate-100 bg-white p-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs uppercase tracking-wide text-slate-500">
                          Bill summary
                        </span>
                        <StatusBadge status={selectedReviewPayment.status} />
                      </div>
                      {selectedReviewPayment.status === "UNPAID" &&
                      !selectedReviewPayment.isPosted ? (
                        <p className="mt-3 rounded-lg border border-pending-100 bg-pending-50 px-3 py-2 text-sm font-semibold text-pending-800">
                          Review and post this bill so it appears in the
                          patient&apos;s Payments page.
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
                          Bill posted. The patient can now pay online or choose
                          Pay onsite, or you can present a payment QR.
                        </p>
                      ) : null}
                      <div className="mt-3 flex items-end justify-between gap-4">
                        <span className="text-sm text-slate-500">
                          Amount due
                        </span>
                        <span className="tabular-nums text-2xl font-black text-ink">
                          {money(selectedAmountDue)}
                        </span>
                      </div>
                      <div className="mt-3 grid gap-2 text-sm">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-slate-500">Amount paid</span>
                          <span className="font-bold tabular-nums text-ink">
                            {money(selectedAmountPaid)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-slate-500">Balance</span>
                          <span
                            className={`font-bold tabular-nums ${
                              selectedBalance > 0
                                ? "text-pending-700"
                                : "text-success-700"
                            }`}
                          >
                            {money(selectedBalance)}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setBillBreakdownOpen((currentOpen) => !currentOpen)
                        }
                        className="mt-3 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50"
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
                        <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 text-sm">
                          <div className="space-y-2">
                            {paymentBillItems(selectedReviewPayment).map(
                              (item) => (
                                <div
                                  key={item.id ?? `${item.label}-${item.sortOrder}`}
                                  className="flex items-center justify-between gap-3"
                                >
                                  <span className="min-w-0 truncate text-slate-600">
                                    {item.label}
                                  </span>
                                  <span className="shrink-0 font-bold tabular-nums text-ink">
                                    {money(item.amount)}
                                  </span>
                                </div>
                              ),
                            )}
                          </div>
                          <dl className="grid gap-2 border-t border-slate-100 pt-3">
                            <div className="flex items-center justify-between gap-3">
                              <dt className="text-slate-500">Subtotal</dt>
                              <dd className="font-bold tabular-nums text-slate-800">
                                {money(selectedReviewPayment.subtotal)}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                              <dt className="text-slate-500">Discount</dt>
                              <dd className="font-bold tabular-nums text-slate-800">
                                {Number(selectedReviewPayment.totalDiscount) > 0
                                  ? `-${money(selectedReviewPayment.totalDiscount)}`
                                  : money(0)}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-2">
                              <dt className="font-bold text-slate-700">
                                Total bill
                              </dt>
                              <dd className="font-black tabular-nums text-ink">
                                {money(selectedReviewPayment.amountDue)}
                              </dd>
                            </div>
                            {paymentView === "HISTORY" ? (
                              <div className="flex items-center justify-between gap-3">
                                <dt className="font-bold text-success-700">
                                  Amount paid
                                </dt>
                                <dd className="font-black tabular-nums text-success-700">
                                  {money(selectedReviewPayment.amountPaid)}
                                </dd>
                              </div>
                            ) : null}
                          </dl>
                          <div className="grid gap-1 border-t border-slate-100 pt-2">
                            <span className="text-xs uppercase tracking-wide text-slate-500">
                              Reference
                            </span>
                            <span className="text-slate-700">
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
                        selectedPaymentIsPosted && generatePaymentQr
                          ? "sm:grid-cols-3"
                          : selectedPaymentIsPosted
                            ? "sm:grid-cols-2"
                            : ""
                      }`}
                    >
                      <button
                        type="button"
                        onClick={openChargeEditor}
                        className="rounded-lg border border-brand-200 bg-white px-3 py-2 text-sm font-bold text-brand-700 hover:bg-brand-50"
                      >
                        {selectedPaymentIsPosted
                          ? "Edit bill"
                          : "Review and post bill"}
                      </button>
                      {selectedPaymentIsPosted ? (
                        generatePaymentQr ? (
                          <button
                            type="button"
                            onClick={() => openPaymentQr(selectedReviewPayment)}
                            className="rounded-lg border border-brand-deep-200 bg-white px-3 py-2 text-sm font-bold text-brand-deep-700 hover:bg-brand-deep-50"
                          >
                            {selectedPaymentHasActiveQr
                              ? "View payment QR"
                              : selectedReviewPayment.paymentQr
                                ? "Generate new QR"
                                : "Generate payment QR"}
                          </button>
                        ) : null
                      ) : null}
                      {selectedPaymentIsPosted ? (
                        <button
                          type="button"
                          onClick={openOnsitePayment}
                          className="rounded-lg border border-pending-200 bg-white px-3 py-2 text-sm font-bold text-pending-700 hover:bg-pending-50"
                        >
                          Record payment received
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
                            className="rounded-md bg-gradient-to-r from-brand-600 to-brand-deep-700 px-3 py-2 text-sm font-bold text-white shadow-sm shadow-brand-deep-700/20 hover:from-brand-700 hover:to-brand-deep-800"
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
                              className="rounded-md border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700"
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
                <p className="text-sm text-slate-500">
                  {paymentView === "HISTORY"
                    ? "Select a transaction to view its receipt and itemized breakdown."
                    : "Select a patient visit to review and adjust the charge."}
                </p>
              )}
            </div>

          </div>
          {showChargeEditor ? (
            <div className="fixed inset-0 z-50 grid place-items-center bg-hero/35 p-4">
              <div
                aria-modal="true"
                role="dialog"
                className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl shadow-slate-950/20"
              >
                <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-5">
                  <div>
                    <p className="text-xs uppercase tracking-[0.18em] text-brand-700">
                      {selectedPaymentIsPosted ? "Edit bill" : "Post bill"}
                    </p>
                    <h3 className="mt-1 text-lg font-bold text-ink">
                      {selectedPatientName}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={closeChargeEditor}
                    className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                    aria-label="Close edit bill"
                    title="Close"
                  >
                    <LineIcon name="x" className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-5 p-5">
                  {selectedPaymentHasActiveQr ? (
                    <p className="rounded-lg border border-info-100 bg-info-50 px-3 py-2 text-sm font-semibold text-info-800">
                      Saving bill changes will cancel the active payment QR. A
                      new QR must be generated for the updated amount.
                    </p>
                  ) : null}
                  <div>
                    <p className="text-xs uppercase tracking-wide text-slate-500">
                      Bill details
                    </p>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <label className="sm:col-span-2">
                        <FieldLabel>
                          {selectedPaymentIsMedicalRequest
                            ? "Medical request fee"
                            : "Base consultation fee"}
                        </FieldLabel>
                        <select
                          name="servicePriceRuleId"
                          value={form.servicePriceRuleId}
                          onChange={updateForm}
                          className="aesthetic-input mt-1 rounded-lg"
                        >
                          <option value="">Manual charge</option>
                          {billingPriceRules.map((rule) => (
                            <option key={rule.id} value={rule.id}>
                              {rule.name} | {money(rule.amount)}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label>
                        <FieldLabel>Subtotal</FieldLabel>
                        <input
                          required
                          min="0"
                          step="0.01"
                          type="number"
                          name="subtotal"
                          value={form.subtotal}
                          onChange={updateForm}
                          readOnly={Boolean(selectedPriceRule)}
                          className="aesthetic-input mt-1 rounded-lg"
                        />
                      </label>

                      <label>
                        <FieldLabel>Discount</FieldLabel>
                        <input
                          required
                          min="0"
                          step="0.01"
                          type="number"
                          name="totalDiscount"
                          value={form.totalDiscount}
                          onChange={updateForm}
                          className="aesthetic-input mt-1 rounded-lg"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="border-y border-slate-100 py-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs uppercase tracking-wide text-slate-500">
                          Additional services
                        </p>
                        <p className="mt-1 text-sm text-slate-500">
                          Add billable services or adjustments when needed.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={addAdditionalService}
                        className="quiet-action inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm"
                      >
                        <LineIcon name="plus" className="h-4 w-4" />
                        Add
                      </button>
                    </div>

                    {form.additionalServices.length > 0 ? (
                      <div className="mt-3 space-y-3">
                        {form.additionalServices.map((service, index) => (
                          <div
                            key={index}
                            className="grid grid-cols-[minmax(0,1fr)_7rem_auto] gap-2"
                          >
                            <input
                              value={service.label}
                              onChange={(event) =>
                                updateAdditionalService(
                                  index,
                                  "label",
                                  event.target.value,
                                )
                              }
                              className="aesthetic-input rounded-lg"
                              placeholder="Service name"
                            />
                            <input
                              min="0"
                              step="0.01"
                              type="number"
                              value={service.amount}
                              onChange={(event) =>
                                updateAdditionalService(
                                  index,
                                  "amount",
                                  event.target.value,
                                )
                              }
                              className="aesthetic-input rounded-lg"
                              placeholder="Amount"
                            />
                            <button
                              type="button"
                              onClick={() => removeAdditionalService(index)}
                              className="grid h-11 w-11 place-items-center rounded-lg border border-danger-200 bg-white text-danger-700 hover:bg-danger-50"
                              aria-label="Remove additional service"
                              title="Remove additional service"
                            >
                              <LineIcon name="trash" className="h-4 w-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-500">
                        No additional services added.
                      </p>
                    )}
                  </div>

                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="flex items-center justify-between gap-4 text-sm">
                      <span className="text-slate-500">Subtotal</span>
                      <span className="tabular-nums text-slate-700">
                        {money(computedSubtotal)}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-4">
                      <span className="text-sm text-slate-500">Amount due</span>
                      <span className="tabular-nums text-lg font-black text-ink">
                        {money(computedDue)}
                      </span>
                    </div>
                  </div>

                  {!selectedPaymentIsPosted ? (
                    <p className="rounded-lg border border-brand-100 bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-800">
                      Posting makes this bill visible in the patient&apos;s
                      Payments page without marking it paid.
                    </p>
                  ) : null}

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={closeChargeEditor}
                      className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      disabled={saving || !canSaveSelectedCharge}
                      className="primary-action rounded-lg px-5 py-2.5 text-sm disabled:opacity-60"
                    >
                      {saving
                        ? "Saving..."
                        : selectedPaymentIsPosted
                          ? "Save bill changes"
                          : "Post bill to patient"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {showOnsitePaymentForm ? (
            <div className="fixed inset-0 z-50 grid place-items-center bg-hero/35 p-4">
              <div
                aria-modal="true"
                role="dialog"
                className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl shadow-slate-950/20"
              >
                <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-5">
                  <div>
                    <p className="text-xs uppercase tracking-[0.18em] text-pending-700">
                      Record received payment
                    </p>
                    <h3 className="mt-1 text-lg font-bold text-ink">
                      {selectedPatientName}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={closeOnsitePayment}
                    className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                    aria-label="Close received payment entry"
                    title="Close"
                  >
                    <LineIcon name="x" className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-5 p-5">
                  <p className="rounded-lg border border-pending-100 bg-pending-50 px-3 py-2 text-sm font-semibold text-pending-900">
                    Use this only after the clinic has received the full
                    payment. Confirming it will mark the bill paid and verified
                    {selectedPaymentHasActiveQr
                      ? " and cancel the active QR to prevent duplicate payment."
                      : "."}
                  </p>
                  <div className="rounded-lg bg-pending-50 p-3">
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-sm text-pending-900">Amount due</span>
                      <span className="tabular-nums text-lg font-black text-ink">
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
                      <select
                        name="method"
                        value={form.method}
                        onChange={updateForm}
                        className="aesthetic-input mt-1 rounded-lg bg-white"
                      >
                        <option value="CASH">Cash</option>
                        <option value="CARD">Card</option>
                        <option value="E_WALLET">E-wallet</option>
                        <option value="ONLINE">Online</option>
                      </select>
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
                      className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50"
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
              </div>
            </div>
          ) : null}
        </form>
        ) : null}
      </div>
      </section>
      {selectedReceiptPayment
        ? createPortal(
            <PaymentReceiptModal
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
