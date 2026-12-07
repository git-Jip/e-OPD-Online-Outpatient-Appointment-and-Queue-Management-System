import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { PaymentMethodSelector } from "../../components/common/PaymentMethodSelector.jsx";
import { Pager } from "../../components/common/Pager.jsx";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { getApiError } from "../../services/api.js";
import { formatClinicTime } from "../../utils/weeklySchedule.js";
import {
  createPayMongoCheckout as createOnlineCheckout,
  getPatientPayments,
  syncOnlinePayment,
  submitPatientPayment,
} from "../../services/patientService.js";

const emptyPaymentForm = {
  method: "ONLINE_CHECKOUT",
};

const paymentViews = [
  { label: "Current", value: "CURRENT" },
  { label: "Payment history", value: "HISTORY" },
];

const emptyHistoryFilters = {
  type: "ALL",
  method: "ALL",
  dateFrom: "",
  dateTo: "",
};

const patientPaymentMethods = [
  {
    id: "ONLINE_CHECKOUT",
    icon: (
      <svg aria-hidden="true" className="h-6 w-6" fill="none" viewBox="0 0 24 24">
        <path
          d="M3 7.5h18v10H3v-10Zm0 3.5h18M7 15h3"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
        />
      </svg>
    ),
    label: "Online payment",
    description: "Pay securely by card, e-wallet, or online banking.",
  },
  {
    id: "CASH",
    icon: (
      <svg aria-hidden="true" className="h-6 w-6" fill="none" viewBox="0 0 24 24">
        <path
          d="M4 6.5h16v11H4v-11Zm3 3h.01M17 14.5h.01M9 12h6M12 9.5v5"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
        />
      </svg>
    ),
    label: "Cash",
    description: "Pay directly to the doctor’s secretary, who confirms payment after collection.",
  },
];

function money(value) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
  }).format(value);
}

function formatStatus(status) {
  return status.replaceAll("_", " ");
}

function paymentDisplayStatus(
  payment,
  { isChoosing = false, isStartingCheckout = false } = {},
) {
  if (payment.status === "REFUNDED") return { label: "Refunded", tone: "REFUNDED" };
  if (payment.status === "VERIFIED") {
    return { label: payment.method === "FULL_DISCOUNT" ? "Fully discounted" : "Paid", tone: "PAID" };
  }

  if (payment.status === "PENDING_VERIFICATION" || isStartingCheckout) {
    return { label: "Payment pending", tone: "PAYMENT_PENDING" };
  }

  const checkoutStatus = String(payment.paymongoStatus ?? "").toLowerCase();
  const qrExpiresAt = new Date(payment.paymentQr?.expiresAt ?? 0).getTime();
  const hasPendingPaymentQr =
    Boolean(payment.paymentQr?.active) &&
    Number.isFinite(qrExpiresAt) &&
    qrExpiresAt > Date.now();
  const hasPendingOnlineCheckout =
    payment.method === "ONLINE" &&
    (Boolean(payment.paymongoCheckoutSessionId) || hasPendingPaymentQr) &&
    !["cancelled", "expired", "paid"].includes(checkoutStatus);

  if (hasPendingOnlineCheckout) {
    return { label: "Payment pending", tone: "PAYMENT_PENDING" };
  }

  if (isChoosing) {
    return payment.status === "REJECTED"
      ? { label: "Needs correction", tone: "NEEDS_CORRECTION" }
      : { label: "Unpaid", tone: "UNPAID" };
  }

  if (
    payment.status === "UNPAID" &&
    payment.onsitePaymentRequestedAt
  ) {
    return { label: "Pay onsite", tone: "PAY_ONSITE" };
  }

  if (payment.status === "REJECTED") {
    return { label: "Needs correction", tone: "NEEDS_CORRECTION" };
  }

  return { label: "Unpaid", tone: "UNPAID" };
}

function hasActivePaymentQr(payment) {
  const expiresAt = new Date(payment?.paymentQr?.expiresAt ?? 0).getTime();
  return (
    Boolean(payment?.paymentQr?.active) &&
    Number.isFinite(expiresAt) &&
    expiresAt > Date.now()
  );
}

function methodLabel(method) {
  const labels = {
    CARD: "Card",
    CASH: "Cash",
    E_WALLET: "E-wallet",
    ONLINE: "Online banking",
    FULL_DISCOUNT: "Full discount",
  };

  return labels[method] ?? method?.replaceAll("_", " ") ?? "Not recorded";
}

function paymentLineItems(payment) {
  return Array.isArray(payment.lineItems) ? payment.lineItems : [];
}

function PaymentLineDescription({ item }) {
  const quantity = Number(item.quantity ?? 1);
  return (
    <span className="min-w-0 break-words font-medium text-ink">
      {item.label}
      {quantity > 1 ? (
        <span className="mt-1 block text-xs font-normal text-ink-soft">
          {quantity} × {money(item.unitAmount ?? Number(item.amount) / quantity)}
        </span>
      ) : null}
    </span>
  );
}

function visiblePaymentProvider(provider) {
  return provider === "PayMongo" ? "" : provider;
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

function paymentTitle(payment) {
  if (payment.medicalRequest) {
    return payment.medicalRequest.serviceName ?? formatStatus(payment.medicalRequest.requestType);
  }

  return payment.appointment?.doctor?.name ?? "OPD consultation";
}

function paymentTypeLabel(payment) {
  if (payment.medicalRequest) return "Medical request";
  return payment.appointment?.bookingPath === "SCHEDULE"
    ? "Clinic queue"
    : "Appointment";
}

function paymentDoctorName(payment) {
  return (
    payment.appointment?.doctor?.name ??
    payment.medicalRequest?.doctor?.name ??
    "Assigned doctor"
  );
}

function paymentContext(payment) {
  if (payment.medicalRequest) {
    return `${paymentDoctorName(payment)} · Document request`;
  }

  const appointment = payment.appointment;
  const visitTime =
    appointment?.bookingPath === "SCHEDULE"
      ? "Clinic queue"
      : [appointment?.startTime, appointment?.endTime]
          .filter(Boolean)
          .map(formatClinicTime)
          .join(" – ");

  const visitDate = appointment?.appointmentDate
    ? new Date(`${appointment.appointmentDate}T00:00:00Z`)
    : null;
  const dateLabel = visitDate && !Number.isNaN(visitDate.getTime())
    ? visitDate.toLocaleDateString("en-PH", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })
    : appointment?.appointmentDate;

  return [
    appointment?.doctor?.specialization ?? "OPD consultation",
    dateLabel,
    visitTime,
  ]
    .filter(Boolean)
    .join(" · ");
}

function receiptLineItems(payment) {
  const items = paymentLineItems(payment);
  if (items.length > 0) return items;

  return [
    {
      id: `fallback-${payment.id}`,
      label:
        payment.servicePriceRule?.name ??
        (payment.medicalRequest ? "Medical request" : "OPD consultation"),
      amount: payment.subtotal ?? payment.amountDue,
    },
  ];
}

function PaymentHistoryRow({ payment, onOpen }) {
  const fullDiscount = payment.method === "FULL_DISCOUNT";
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-label={`View ${fullDiscount ? "settlement record" : "receipt"} for ${paymentTitle(payment)}`}
      className="group grid w-full gap-3 px-4 py-4 text-left transition hover:bg-brand-50/60 focus-visible:bg-brand-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 sm:px-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(10rem,0.65fr)_minmax(9rem,0.55fr)_auto] lg:items-center lg:gap-5"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-success-200 bg-success-50 text-success-700">
          <svg
            aria-hidden="true"
            className="h-5 w-5"
            fill="none"
            viewBox="0 0 24 24"
          >
            <path
              d="m5 12 4 4L19 6"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
            />
          </svg>
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-accent-700">
            {paymentTypeLabel(payment)}{payment.status === "REFUNDED" ? " · Refunded" : ""}
          </p>
          <h2 className="mt-0.5 truncate font-semibold text-ink">
            {paymentTitle(payment)}
          </h2>
          <p className="mt-0.5 truncate text-sm text-ink-soft">
            {paymentContext(payment)}
          </p>
        </div>
      </div>

      <div className="pl-[3.25rem] lg:pl-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
          {fullDiscount ? "Settled" : "Paid"}
        </p>
        <p className="mt-1 text-sm font-semibold text-ink">
          {formatDateTime(payment.paidAt ?? payment.verifiedAt)}
        </p>
      </div>

      <div className="pl-[3.25rem] lg:pl-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
          Method
        </p>
        <p className="mt-1 text-sm font-semibold text-ink">
          {methodLabel(payment.method)}
        </p>
      </div>

      <div className="flex items-center justify-between gap-4 pl-[3.25rem] lg:justify-end lg:pl-0">
        <div className="lg:text-right">
          <p className="text-xs font-semibold uppercase tracking-wide text-success-700">
            {fullDiscount ? "Received" : "Paid"}
          </p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-ink">
            {money(payment.amountPaid)}
          </p>
        </div>
        <svg
          aria-hidden="true"
          className="h-5 w-5 shrink-0 text-ink-soft transition group-hover:translate-x-0.5 group-hover:text-brand-700"
          fill="none"
          viewBox="0 0 24 24"
        >
          <path
            d="m9 18 6-6-6-6"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
          />
        </svg>
      </div>
    </button>
  );
}

function PaymentReceiptModal({ payment, onClose }) {
  const closeButtonRef = useRef(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previouslyFocusedElement = document.activeElement;

    function closeOnEscape(event) {
      if (event.key === "Escape") onClose();
    }

    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);
    closeButtonRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
      if (previouslyFocusedElement?.isConnected) {
        previouslyFocusedElement.focus();
      }
    };
  }, [onClose]);

  if (!payment) return null;

  const items = receiptLineItems(payment);
  const amountDue = Number(payment.amountDue ?? 0);
  const amountPaid = Number(payment.amountPaid ?? 0);
  const discount = Number(payment.totalDiscount ?? 0);
  const balance = Math.max(amountDue - amountPaid, 0);
  const fullDiscount = payment.method === "FULL_DISCOUNT";

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-hidden bg-hero/55 p-2 sm:p-6"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="patient-payment-receipt-title"
        className="flex h-[calc(100dvh-1rem)] w-full max-w-7xl flex-col overflow-hidden rounded-2xl border border-hairline bg-white sm:h-[calc(100dvh-3rem)]"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-hairline px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-success-50 text-success-700 ring-1 ring-success-100">
              <svg
                aria-hidden="true"
                className="h-6 w-6"
                fill="none"
                viewBox="0 0 24 24"
              >
                <path
                  d="m5 12 4 4L19 6"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-success-700">
                {payment.status === "REFUNDED" ? "Refunded transaction" : fullDiscount ? "Fully discounted bill" : "Paid transaction"}
              </p>
              <h2
                id="patient-payment-receipt-title"
                className="mt-1 text-xl font-semibold tracking-tight text-ink"
              >
                {fullDiscount ? "Bill settlement" : "Payment receipt"}
              </h2>
              <p className="mt-1 truncate text-sm font-medium text-ink-soft">
                {paymentTitle(payment)} | {paymentTypeLabel(payment)}
              </p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close payment receipt"
            className="grid h-12 w-12 shrink-0 place-items-center rounded-lg text-ink-soft transition hover:bg-canvas-muted hover:text-ink"
          >
            <svg aria-hidden="true" className="h-6 w-6" fill="none" viewBox="0 0 24 24">
              <path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeLinecap="round" strokeWidth="2" />
            </svg>
          </button>
        </header>

        <div className="min-h-0 flex-auto overscroll-contain overflow-y-auto px-5 py-5 sm:px-6">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-start">
            <div className="space-y-5">
              <div className="rounded-xl border border-success-100 bg-success-50/70 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-success-950">
                      {fullDiscount ? "Bill settled by full discount" : "Payment completed"}
                    </p>
                    <p className="mt-1 text-xs font-medium text-success-700">
                      {fullDiscount ? "Settled" : "Paid"} {formatDateTime(payment.paidAt ?? payment.verifiedAt)}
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
                      Doctor
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-ink">
                      {paymentDoctorName(payment)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      Transaction type
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-ink">
                      {paymentTypeLabel(payment)}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      Visit or request
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-ink">
                      {paymentContext(payment)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      Payment method
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-ink">
                      {methodLabel(payment.method)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      Payment provider
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-ink">
                      {payment.paymentProvider || "Not recorded"}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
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
                <span className="rounded-full border border-success-200 bg-success-50 px-3 py-1 text-xs font-semibold uppercase text-success-800">
                  {fullDiscount ? "Settled" : "Paid"}
                </span>
              </div>

              <div className="mt-4 overflow-hidden rounded-lg border border-hairline bg-white">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 border-b border-hairline bg-canvas-soft px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  <span>Description</span>
                  <span>Amount</span>
                </div>
                <div className="divide-y divide-hairline">
                  {items.map((item) => (
                    <div
                      key={item.id ?? `${item.label}-${item.sortOrder}`}
                      className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 px-4 py-3 text-sm"
                    >
                      <PaymentLineDescription item={item} />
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
                  <dt className="text-ink-soft">Discount</dt>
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

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-hairline bg-canvas-soft px-5 py-4 sm:px-6">
          <p className="text-xs font-semibold text-ink-soft">
            This paid transaction is read-only.
          </p>
        </footer>
      </section>
    </div>
  );
}

/* Current bills show their charges together with the available payment action
 * or the instructions for the payment already in progress. */
function BillBreakdownModal({
  payment,
  status,
  errorMessage,
  payBody,
  payAction,
  onClose,
}) {
  const closeButtonRef = useRef(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previouslyFocusedElement = document.activeElement;

    function closeOnEscape(event) {
      if (event.key === "Escape") onClose();
    }

    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);
    closeButtonRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
      if (previouslyFocusedElement?.isConnected) {
        previouslyFocusedElement.focus();
      }
    };
  }, [onClose]);

  if (!payment) return null;

  const items = receiptLineItems(payment);
  const discount = Number(payment.totalDiscount ?? 0);

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-hidden bg-hero/55 p-2 sm:p-6"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="patient-bill-breakdown-title"
        className="flex max-h-[calc(100dvh-1rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-hairline bg-white sm:max-h-[calc(100dvh-3rem)]"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-hairline px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <StatusBadge
              kind="patientPayment"
              label={status.label}
              status={status.tone}
            />
            <h2
              id="patient-bill-breakdown-title"
              className="mt-2 text-xl font-semibold tracking-tight text-ink"
            >
              Bill breakdown
            </h2>
            <p className="mt-1 truncate text-sm font-medium text-ink-soft">
              {paymentTitle(payment)} | {paymentTypeLabel(payment)}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close bill breakdown"
            className="grid h-12 w-12 shrink-0 place-items-center rounded-lg text-ink-soft transition hover:bg-canvas-muted hover:text-ink"
          >
            <svg aria-hidden="true" className="h-6 w-6" fill="none" viewBox="0 0 24 24">
              <path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeLinecap="round" strokeWidth="2" />
            </svg>
          </button>
        </header>

        <div className="min-h-0 flex-auto overscroll-contain overflow-y-auto px-5 py-5 sm:px-6">
          <dl className="grid gap-x-5 gap-y-4 rounded-xl border border-hairline p-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                Doctor
              </dt>
              <dd className="mt-1 text-sm font-semibold text-ink">
                {paymentDoctorName(payment)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                Transaction type
              </dt>
              <dd className="mt-1 text-sm font-semibold text-ink">
                {paymentTypeLabel(payment)}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                Visit or request
              </dt>
              <dd className="mt-1 text-sm font-semibold text-ink">
                {paymentContext(payment)}
              </dd>
            </div>
          </dl>

          {payment.rejectionReason ? (
            <p className="mt-4 rounded-xl border border-danger-100 bg-danger-50 px-4 py-3 text-sm font-semibold text-danger-700">
              {payment.rejectionReason}
            </p>
          ) : null}

          <div className="mt-5 overflow-hidden rounded-lg border border-hairline">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 border-b border-hairline bg-canvas-soft px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
              <span>Description</span>
              <span>Amount</span>
            </div>
            <div className="divide-y divide-hairline">
              {items.map((item) => (
                <div
                  key={item.id ?? `${item.label}-${item.sortOrder}`}
                  className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 px-4 py-3 text-sm"
                >
                  <PaymentLineDescription item={item} />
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
              <dt className="text-ink-soft">Discount</dt>
              <dd className="font-semibold tabular-nums text-ink">
                {discount > 0 ? `-${money(discount)}` : money(0)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 border-t border-hairline pt-3">
              <dt className="font-semibold text-ink">Amount due</dt>
              <dd className="text-lg font-semibold tabular-nums text-ink">
                {money(payment.amountDue)}
              </dd>
            </div>
          </dl>

          {errorMessage ? (
            <p className="mt-4 rounded-xl border border-danger-100 bg-danger-50 px-4 py-3 text-sm font-semibold text-danger-700">
              {errorMessage}
            </p>
          ) : null}

          {payBody}
        </div>

        {payAction ? (
          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-hairline bg-canvas-soft px-5 py-4 sm:px-6">
            <p className="text-xs font-semibold text-ink-soft">Nothing is charged until you confirm.</p>
            {payAction}
          </footer>
        ) : null}
      </section>
    </div>
  );
}

export function PaymentPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [payments, setPayments] = useState([]);
  const [paymentPage, setPaymentPage] = useState(1);
  const [paymentPageCount, setPaymentPageCount] = useState(1);
  const [paymentTotal, setPaymentTotal] = useState(0);
  const [paymentCounts, setPaymentCounts] = useState({ current: 0, history: 0 });
  const paymentRequestRef = useRef(0);
  const [paymentView, setPaymentView] = useState("CURRENT");
  const [selectedReceiptPayment, setSelectedReceiptPayment] = useState(null);
  const [breakdownPaymentId, setBreakdownPaymentId] = useState("");
  const [historyFilters, setHistoryFilters] = useState(emptyHistoryFilters);
  const [form, setForm] = useState(emptyPaymentForm);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [checkoutReturnError, setCheckoutReturnError] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [updatingChoiceId, setUpdatingChoiceId] = useState("");
  const [startingCheckoutId, setStartingCheckoutId] = useState("");
  const [syncingPaymentId, setSyncingPaymentId] = useState("");
  // The bill returned from checkout while gateway confirmation is pending.
  const [awaitingCheckoutId, setAwaitingCheckoutId] = useState("");
  const [awaitingCheckoutHistoryId, setAwaitingCheckoutHistoryId] = useState("");
  const handledCheckoutReturnRef = useRef("");
  const openedRequestBill = useRef("");
  const invalidHistoryDateRange = paymentView === "HISTORY" && Boolean(
    historyFilters.dateFrom && historyFilters.dateTo &&
    historyFilters.dateFrom > historyFilters.dateTo,
  );

  const loadPayments = useCallback(async () => {
    const request = ++paymentRequestRef.current;
    setError("");
    if (invalidHistoryDateRange) {
      setLoading(false);
      return;
    }
    try {
      const result = await getPatientPayments({
        page: paymentPage,
        pageSize: 10,
        view: paymentView,
        filter: "ALL",
        ...(paymentView === "HISTORY" ? historyFilters : {}),
      });
      if (request !== paymentRequestRef.current) return;
      setPayments(result.payments);
      setPaymentPageCount(result.pageInfo.pageCount);
      setPaymentTotal(result.pageInfo.total);
      setPaymentCounts(result.counts);
      if (paymentPage > result.pageInfo.pageCount) {
        setPaymentPage(result.pageInfo.pageCount);
      }
    } catch (requestError) {
      if (request === paymentRequestRef.current) setError(getApiError(requestError));
    } finally {
      if (request === paymentRequestRef.current) setLoading(false);
    }
  }, [paymentPage, paymentView, historyFilters, invalidHistoryDateRange]);
  const hasPendingSecretaryQr = useMemo(
    () => payments.some((payment) => hasActivePaymentQr(payment)),
    [payments],
  );

  useEffect(() => {
    loadPayments();
  }, [loadPayments]);

  useRealtimeRefresh(loadPayments);

  useEffect(() => {
    const billId = searchParams.get("bill");
    if (!billId || loading || openedRequestBill.current === billId) return;
    const bill = payments.find(payment => payment.id === billId);
    if (!bill) return;
    openedRequestBill.current = billId;
    setBreakdownPaymentId(bill.id);
    setForm({ method: bill.onsitePaymentRequestedAt ? "CASH" : "ONLINE_CHECKOUT" });
    setMessage("Your request is saved. Complete payment to start processing your document.");
  }, [loading, payments, searchParams]);

  useEffect(() => {
    if (!hasPendingSecretaryQr) return undefined;

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") loadPayments();
    }, 10000);
    return () => window.clearInterval(intervalId);
  }, [hasPendingSecretaryQr, loadPayments]);

  /* A same-tab checkout return can arrive before PayMongo confirms payment.
   * Keep checking that bill while this page is open; a redirect alone never
   * verifies it, and the webhook remains the source of truth. */
  useEffect(() => {
    if (!awaitingCheckoutId) return undefined;

    let active = true;

    async function reconcileCheckout() {
      if (document.visibilityState !== "visible") return;

      setSyncingPaymentId(awaitingCheckoutId);
      try {
        const synced = await syncOnlinePayment(
          awaitingCheckoutId,
          awaitingCheckoutHistoryId,
        );
        if (!active) return;

        if (synced.status === "VERIFIED") {
          setAwaitingCheckoutId("");
          setAwaitingCheckoutHistoryId("");
          setError("");
          setMessage(synced.reconciliationRequired
            ? "This bill is verified, but a checkout also needs staff review."
            : "Payment verified. It is now in Payment history.");
          setPaymentView("HISTORY");
          setPaymentPage(1);
        } else if (synced.reconciliationRequired) {
          setAwaitingCheckoutId("");
          setAwaitingCheckoutHistoryId("");
          setError("");
          setMessage("This checkout needs staff review. Your bill has not been changed.");
        } else if (synced.checkoutReviewCompleted) {
          setAwaitingCheckoutId("");
          setAwaitingCheckoutHistoryId("");
          setError("");
          setMessage("Staff reviewed this checkout. Your bill has not been changed.");
        } else if (synced.status === "PENDING_VERIFICATION") {
          setAwaitingCheckoutId("");
          setAwaitingCheckoutHistoryId("");
          setError("");
          setMessage("Payment received and is waiting for review.");
        }
        await loadPayments();
      } catch (requestError) {
        const status = requestError.response?.status;
        if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
          if (!active) return;
          setAwaitingCheckoutId("");
          setAwaitingCheckoutHistoryId("");
          setMessage("");
          setCheckoutReturnError(getApiError(requestError));
        }
        // Temporary gateway or network failures can be checked again.
      } finally {
        if (active) setSyncingPaymentId("");
      }
    }

    window.addEventListener("focus", reconcileCheckout);
    document.addEventListener("visibilitychange", reconcileCheckout);
    const checkoutIntervalId = window.setInterval(reconcileCheckout, 10000);

    return () => {
      active = false;
      window.removeEventListener("focus", reconcileCheckout);
      document.removeEventListener("visibilitychange", reconcileCheckout);
      window.clearInterval(checkoutIntervalId);
    };
  }, [awaitingCheckoutId, awaitingCheckoutHistoryId, loadPayments]);

  useEffect(() => {
    const checkoutStatus = searchParams.get("checkout");
    const paymentId = searchParams.get("payment");
    const checkoutHistoryId = searchParams.get("history") ?? "";
    const returnKey = `${checkoutStatus ?? ""}:${paymentId ?? ""}:${checkoutHistoryId}`;

    if (!checkoutStatus || handledCheckoutReturnRef.current === returnKey) {
      return;
    }

    handledCheckoutReturnRef.current = returnKey;

    if (checkoutStatus === "cancelled") {
      setMessage("Online payment was cancelled.");
      setSearchParams({}, { replace: true });
      return;
    }

    if (checkoutStatus !== "success" || !paymentId) {
      setSearchParams({}, { replace: true });
      return;
    }

    async function syncReturnedPayment() {
      setSyncingPaymentId(paymentId);
      setError("");
      setCheckoutReturnError("");
      setMessage("Checking online payment status...");

      try {
        const syncedPayment = await syncOnlinePayment(paymentId, checkoutHistoryId);
        if (syncedPayment.status === "VERIFIED") {
          setMessage(syncedPayment.reconciliationRequired
            ? "This bill is verified, but a checkout also needs staff review."
            : "Payment verified. It is now in Payment history.");
          setPaymentView("HISTORY");
          setPaymentPage(1);
          setBreakdownPaymentId("");
        } else if (syncedPayment.reconciliationRequired) {
          setMessage("This checkout needs staff review. Your bill has not been changed.");
        } else if (syncedPayment.checkoutReviewCompleted) {
          setMessage("Staff reviewed this checkout. Your bill has not been changed.");
        } else if (syncedPayment.status === "PENDING_VERIFICATION") {
          setMessage("Payment received and is waiting for review.");
        } else {
          setMessage("Payment confirmation is pending. We'll keep checking.");
          setAwaitingCheckoutId(paymentId);
          setAwaitingCheckoutHistoryId(checkoutHistoryId);
        }
        await loadPayments();
      } catch (requestError) {
        const status = requestError.response?.status;
        if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
          setMessage("");
          setCheckoutReturnError(getApiError(requestError));
        } else {
          setError(getApiError(requestError));
          setMessage("Payment confirmation is pending. We'll keep checking.");
          setAwaitingCheckoutId(paymentId);
          setAwaitingCheckoutHistoryId(checkoutHistoryId);
        }
      } finally {
        setSyncingPaymentId("");
        setSearchParams({}, { replace: true });
      }
    }

    syncReturnedPayment();
  }, [loadPayments, searchParams, setSearchParams]);

  const visiblePayments = payments;

  const closeReceipt = useCallback(() => {
    setSelectedReceiptPayment(null);
  }, []);

  /* Held by id, not by object: the list reloads on realtime events and every
     10s, and an open panel must follow the refreshed bill rather than keep
     rendering the copy that was captured when the row was clicked. */
  const breakdownPayment = useMemo(
    () =>
      payments.find((payment) => payment.id === breakdownPaymentId) ?? null,
    [breakdownPaymentId, payments],
  );

  const closeBreakdown = useCallback(() => {
    setBreakdownPaymentId("");
  }, []);

  async function selectPaymentMethod(payment, method) {
    if (method === form.method) return;

    setError("");
    setMessage("");

    if (method !== "ONLINE_CHECKOUT" || !payment.onsitePaymentRequestedAt) {
      setForm((current) => ({ ...current, method }));
      return;
    }

    setUpdatingChoiceId(payment.id);
    try {
      const updatedPayment = await submitPatientPayment(payment.id, {
        amountPaid: 0,
        method: "ONLINE",
        paymentProvider: "",
        externalReference: "",
      });
      setPayments((current) =>
        current.map((entry) =>
          entry.id === updatedPayment.id ? updatedPayment : entry,
        ),
      );
      setForm((current) => ({ ...current, method }));
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setUpdatingChoiceId("");
    }
  }

  /* Pay now opens the bill details and payment-method form together. */
  function openBill(payment) {
    setBreakdownPaymentId(payment.id);
    setForm({
      method: payment.onsitePaymentRequestedAt ? "CASH" : "ONLINE_CHECKOUT",
    });
    setMessage("");
    setError("");
  }

  async function pay(payment) {
    setSubmitting(true);
    setError("");
    setMessage("");

    try {
      await submitPatientPayment(payment.id, {
        amountPaid: 0,
        method: "CASH",
        paymentProvider: "",
        externalReference: "",
      });
      setMessage(
        "Cash selected. Please pay directly to the doctor’s secretary.",
      );
      setBreakdownPaymentId("");
      setForm(emptyPaymentForm);
      await loadPayments();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSubmitting(false);
    }
  }

  /* Create the checkout session first, then take this tab to PayMongo.
   * The public return page brings the patient back after checkout. */
  async function payOnline(payment) {
    setStartingCheckoutId(payment.id);
    setError("");
    setCheckoutReturnError("");
    setMessage("");

    try {
      const checkout = await createOnlineCheckout(payment.id);
      window.location.assign(checkout.checkoutUrl);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setStartingCheckoutId("");
    }
  }

  function submitSelectedPayment(payment) {
    if (form.method === "ONLINE_CHECKOUT") {
      payOnline(payment);
      return;
    }

    pay(payment);
  }

  /* The open panel is where a payment is now chosen, so the working flags that
     used to belong to the expanded row are derived once for it here. */
  const breakdownHasActiveQr = hasActivePaymentQr(breakdownPayment);
  const breakdownCanPay =
    Boolean(breakdownPayment) &&
    ["UNPAID", "REJECTED"].includes(breakdownPayment.status) &&
    !breakdownHasActiveQr;
  const breakdownUpdatingChoice = updatingChoiceId === breakdownPaymentId;
  const breakdownWorking =
    breakdownUpdatingChoice ||
    (form.method === "ONLINE_CHECKOUT"
      ? startingCheckoutId === breakdownPaymentId ||
        syncingPaymentId === breakdownPaymentId
      : submitting);
  const messageNeedsAttention =
    Boolean(awaitingCheckoutId || syncingPaymentId) ||
    message === "Online payment was cancelled.";
  const hasHistoryFilters = Object.entries(emptyHistoryFilters).some(
    ([key, value]) => historyFilters[key] !== value,
  );

  function changeHistoryFilter(event) {
    const { name, value } = event.target;
    setHistoryFilters((current) => ({ ...current, [name]: value }));
    setPaymentPage(1);
    setLoading(true);
  }

  function selectPaymentView(nextView) {
    if (paymentView === nextView) return;
    setPaymentView(nextView);
    setPaymentPage(1);
    setLoading(true);
    setBreakdownPaymentId("");
    setSelectedReceiptPayment(null);
  }

  function clearHistoryFilters() {
    setHistoryFilters(emptyHistoryFilters);
    setPaymentPage(1);
    setLoading(true);
  }

  return (
    <section className="mx-auto max-w-6xl space-y-5">
      <PageHeader
        icon="payment"
        eyebrow="Patient services"
        title="Payments"
        description="View your bills, choose how to pay, and find your receipts."
      />

      {message ? (
        <div className={messageNeedsAttention ? "status-warning" : "status-success"}>
          {message}
        </div>
      ) : null}
      {error ? <div className="status-error">{error}</div> : null}
      {checkoutReturnError ? (
        <div className="status-error">{checkoutReturnError}</div>
      ) : null}
      <div className="overflow-hidden rounded-2xl border border-hairline bg-white">
      <nav aria-label="Payment views" className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
        <div className="inline-flex max-w-full gap-1 rounded-xl bg-canvas-muted p-1">
        {paymentViews.map((view) => {
          const selected = paymentView === view.value;

          return (
            <button
              key={view.value}
              type="button"
              aria-pressed={selected}
              data-view-tab
              onClick={() => selectPaymentView(view.value)}
              className={`inline-flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:px-4 ${
                selected
                  ? "bg-white text-brand-800 shadow-sm"
                  : "text-ink-soft hover:text-ink"
              }`}
            >
              {view.label}
            </button>
          );
        })}
        </div>
        <p className="text-xs text-ink-soft">{paymentView === "HISTORY" ? "Your payment records and receipts" : "Bills ready for payment"}</p>
      </nav>

      {paymentView === "HISTORY" ? (
        <section className="border-t border-hairline bg-canvas-soft/60 p-4 sm:p-5" aria-label="Payment history filters">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">Filter payment history</h2>
            <p role="status" className="text-xs font-medium text-ink-soft">
              {invalidHistoryDateRange ? "Check date range" : loading ? "Loading results..." : `${paymentTotal} of ${paymentCounts.history} records`}
            </p>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-sm font-medium text-ink">
              Transaction type
              <SearchableSelect name="type" value={historyFilters.type} onChange={changeHistoryFilter} className="mt-1 w-full rounded-xl border border-hairline bg-white px-3 py-2">
                <option value="ALL">All types</option>
                <option value="APPOINTMENT">Appointment</option>
                <option value="SCHEDULE">Clinic queue</option>
                <option value="MEDICAL_REQUEST">Medical request</option>
              </SearchableSelect>
            </label>
            <label className="text-sm font-medium text-ink">
              Payment method
              <SearchableSelect name="method" value={historyFilters.method} onChange={changeHistoryFilter} className="mt-1 w-full rounded-xl border border-hairline bg-white px-3 py-2">
                <option value="ALL">All methods</option>
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
                <option value="E_WALLET">E-wallet</option>
                <option value="ONLINE">Online banking</option>
                <option value="FULL_DISCOUNT">Full discount</option>
              </SearchableSelect>
            </label>
            <label className="text-sm font-medium text-ink">
              Date from
              <input
                type="date"
                name="dateFrom"
                value={historyFilters.dateFrom}
                max={historyFilters.dateTo || undefined}
                onChange={changeHistoryFilter}
                aria-invalid={invalidHistoryDateRange || undefined}
                aria-describedby={invalidHistoryDateRange ? "payment-history-date-error" : undefined}
                className="mt-1 w-full rounded-xl border border-hairline px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium text-ink">
              Date to
              <input
                type="date"
                name="dateTo"
                value={historyFilters.dateTo}
                min={historyFilters.dateFrom || undefined}
                onChange={changeHistoryFilter}
                aria-invalid={invalidHistoryDateRange || undefined}
                aria-describedby={invalidHistoryDateRange ? "payment-history-date-error" : undefined}
                className="mt-1 w-full rounded-xl border border-hairline px-3 py-2"
              />
            </label>
          </div>
          <p className="mt-3 text-xs text-ink-soft">Dates use Philippine time, including both selected days.</p>
          {invalidHistoryDateRange ? (
            <p id="payment-history-date-error" role="alert" className="mt-2 text-sm text-danger-700">Date to must be on or after date from.</p>
          ) : null}
        </section>
      ) : null}
      </div>

      <div hidden={invalidHistoryDateRange} className="overflow-hidden rounded-2xl border border-hairline bg-white">
        {loading ? (
          <div role="status" className="flex min-h-64 flex-col items-center justify-center gap-3 p-6 text-sm text-ink-soft">
            <span aria-hidden="true" className="h-7 w-7 animate-spin rounded-full border-2 border-brand-100 border-t-brand-700 motion-reduce:animate-none" />
            Loading payments…
          </div>
        ) : visiblePayments.length === 0 ? (
          <div className="flex min-h-80 flex-col items-center justify-center px-6 py-12 text-center">
            <span className="grid h-16 w-16 place-items-center rounded-2xl border border-brand-100 bg-brand-50 text-brand-700">
              <LineIcon name={paymentView === "HISTORY" ? "document" : "payment"} className="h-7 w-7" />
            </span>
            <h2 className="mt-5 text-lg font-semibold tracking-tight text-ink">
              {error ? "Unable to load payments" : paymentView === "HISTORY"
                ? hasHistoryFilters ? "No matching payments" : "No payment history yet"
                : "No bills to pay"}
            </h2>
            <p className="mt-2 max-w-md text-sm leading-6 text-ink-soft">
              {error ? "Please try again to view your payment records." : paymentView === "HISTORY"
                ? hasHistoryFilters
                  ? "No payments match these filters. Try another date, type, or payment method."
                  : "Your receipts will appear here once your payments are complete."
                : "Any bills ready for payment will appear here. You can find your previous payments in Payment history."}
            </p>
            {error ? (
              <button type="button" onClick={() => { setLoading(true); loadPayments(); }} className="quiet-action mt-5">Try again</button>
            ) : paymentView === "HISTORY" && hasHistoryFilters ? (
              <button type="button" onClick={clearHistoryFilters} className="quiet-action mt-5">Clear filters</button>
            ) : paymentView === "CURRENT" && paymentCounts.history > 0 ? (
              <button type="button" onClick={() => selectPaymentView("HISTORY")} className="quiet-action mt-5 inline-flex items-center gap-2">View payment history <span aria-hidden="true">→</span></button>
            ) : null}
          </div>
        ) : paymentView === "HISTORY" ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-canvas-soft/70 px-4 py-3 sm:px-5">
              <div>
                <p className="text-sm font-semibold text-ink-soft">
                  Paid transactions
                </p>
                <p className="mt-0.5 text-xs font-medium text-ink-soft">
                  Select a transaction to view the complete receipt.
                </p>
              </div>
              <span className="rounded-full border border-hairline bg-white px-3 py-1 text-xs font-semibold text-ink-soft">
                {paymentTotal} records
              </span>
            </div>
            <div className="divide-y divide-hairline">
              {payments.map((payment) => (
                <PaymentHistoryRow
                  key={payment.id}
                  payment={payment}
                  onOpen={() => setSelectedReceiptPayment(payment)}
                />
              ))}
            </div>
          </>
        ) : (
          payments.map((payment) => {
            const qrPaymentPending = hasActivePaymentQr(payment);
            const canPay =
              ["UNPAID", "REJECTED"].includes(payment.status) &&
              !qrPaymentPending;
            const isMedicalRequest = Boolean(payment.medicalRequest);
            const doctor =
              payment.appointment?.doctor ?? payment.medicalRequest?.doctor;
            const displayStatus = paymentDisplayStatus(payment, {
              isStartingCheckout: startingCheckoutId === payment.id,
            });
            const paymentProvider = visiblePaymentProvider(
              payment.paymentProvider,
            );

            return (
              <article key={payment.id} className="border-b border-hairline last:border-b-0">
                <div className="grid gap-4 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:items-center lg:gap-8">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-ink-soft">{paymentTypeLabel(payment)}</span>
                      <StatusBadge
                        kind="patientPayment"
                        label={displayStatus.label}
                        status={displayStatus.tone}
                        className="normal-case"
                      />
                    </div>
                    <h2 className="mt-2 break-words text-base font-semibold text-ink">
                      {isMedicalRequest
                        ? payment.medicalRequest.serviceName ?? formatStatus(payment.medicalRequest.requestType)
                        : doctor?.name ?? "OPD payment"}
                    </h2>
                    <p className="mt-1 break-words text-sm leading-6 text-ink-soft">
                      {paymentContext(payment)}
                    </p>
                    {qrPaymentPending ? (
                      <p className="mt-2 text-sm text-ink-soft">Scan the clinic QR code to pay.</p>
                    ) : null}
                    {payment.rejectionReason ? (
                      <p className="mt-2 text-sm font-semibold text-danger-700">
                        {payment.rejectionReason}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex items-baseline justify-between gap-3 lg:block lg:text-right">
                    <p className="text-xs text-ink-soft">Amount due</p>
                    <p className="text-2xl font-semibold tabular-nums text-ink lg:mt-1">{money(payment.amountDue)}</p>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => openBill(payment)}
                      aria-haspopup="dialog"
                      className={`${canPay ? "primary-action" : "quiet-action"} min-w-28 text-sm`}
                    >
                      {canPay ? "Pay now" : "View payment"}
                    </button>
                  </div>
                </div>

                {payment.paidAt ? (
                  <div className="border-t border-hairline bg-canvas-soft px-5 py-3 text-sm font-semibold text-ink-soft">
                    Paid {new Date(payment.paidAt).toLocaleString()} via{" "}
                    {methodLabel(payment.method)}
                    {paymentProvider ? ` | ${paymentProvider}` : ""}
                    {payment.externalReference
                      ? ` | Ref ${payment.externalReference}`
                      : ""}
                  </div>
                ) : null}

              </article>
            );
          })
        )}
      </div>

      {!invalidHistoryDateRange && !loading && paymentTotal > 0 && paymentPageCount > 1 ? (
        <Pager
        className="mt-3"
        itemName="payments"
        page={paymentPage}
        pageCount={paymentPageCount}
        hasPrevious={paymentPage > 1}
        hasNext={paymentPage < paymentPageCount}
        onPrevious={() => { setLoading(true); setPaymentPage(paymentPage - 1); }}
        onNext={() => { setLoading(true); setPaymentPage(paymentPage + 1); }}
        />
      ) : null}

      {selectedReceiptPayment
        ? createPortal(
            <PaymentReceiptModal
              payment={selectedReceiptPayment}
              onClose={closeReceipt}
            />,
            document.body,
          )
        : null}

      {breakdownPayment
        ? createPortal(
            <BillBreakdownModal
              payment={breakdownPayment}
              status={paymentDisplayStatus(breakdownPayment, {
                isChoosing: breakdownCanPay,
                isStartingCheckout: startingCheckoutId === breakdownPaymentId,
              })}
              errorMessage={error}
              payBody={
                breakdownCanPay ? (
                  <div className="mt-5 border-t border-hairline pt-5">
                    <PaymentMethodSelector
                      title="Choose how to pay"
                      methods={patientPaymentMethods}
                      selectedId={form.method}
                      onSelectionChange={(method) =>
                        selectPaymentMethod(breakdownPayment, method)
                      }
                      disabled={breakdownUpdatingChoice}
                    />
                    <p className="mt-3 text-xs font-medium leading-5 text-ink-soft">
                      {form.method === "ONLINE_CHECKOUT"
                        ? "You will continue to a secure checkout to choose a supported online method."
                        : "The doctor’s secretary confirms payment after receiving your cash."}
                    </p>
                  </div>
                ) : breakdownHasActiveQr ? (
                  <section className="mt-5 rounded-xl border border-hairline bg-canvas-soft p-4">
                    <h3 className="font-semibold text-ink">Pay using the clinic QR</h3>
                    <p className="mt-2 text-sm leading-6 text-ink-soft">
                      Ask your doctor’s secretary for the QR code for this bill and scan it to pay {money(breakdownPayment.amountDue)}.
                    </p>
                    <p className="mt-2 text-sm leading-6 text-ink-soft">
                      To pay cash or use online checkout, ask the secretary to cancel the QR or wait until it expires.
                    </p>
                    <p className="mt-2 text-xs text-ink-soft">
                      QR expires {formatDateTime(breakdownPayment.paymentQr.expiresAt)}. Payment is confirmed automatically after it succeeds.
                    </p>
                  </section>
                ) : breakdownPayment.status === "PENDING_VERIFICATION" ? (
                  <section className="mt-5 rounded-xl border border-hairline bg-canvas-soft p-4">
                    <h3 className="font-semibold text-ink">Payment verification pending</h3>
                    <p className="mt-2 text-sm leading-6 text-ink-soft">
                      Your payment is awaiting verification. Contact your doctor’s secretary to check its progress.
                    </p>
                  </section>
                ) : null
              }
              payAction={
                breakdownCanPay ? (
                  <button
                    type="button"
                    disabled={breakdownWorking}
                    onClick={() => submitSelectedPayment(breakdownPayment)}
                    className="primary-action disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {breakdownWorking
                      ? breakdownUpdatingChoice
                        ? "Updating choice..."
                        : form.method === "ONLINE_CHECKOUT"
                          ? "Opening..."
                          : "Submitting..."
                      : form.method === "ONLINE_CHECKOUT"
                        ? breakdownPayment.paymongoCheckoutUrl
                          ? "Continue online payment"
                          : "Pay online"
                        : "Pay Cash"}
                  </button>
                ) : null
              }
              onClose={closeBreakdown}
            />,
            document.body,
          )
        : null}
    </section>
  );
}
