import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { PaymentMethodSelector } from "../../components/common/PaymentMethodSelector.jsx";
import {
  getSensitiveActionError,
  useReverifiedAction,
} from "../../hooks/useReverifiedAction.js";
import { getApiError } from "../../services/api.js";
import {
  createPayMongoCheckout as createOnlineCheckout,
  getPatientPayments,
  syncOnlinePayment,
  submitPatientPayment,
} from "../../services/patientService.js";

const emptyPaymentForm = {
  method: "ONLINE_CHECKOUT",
};

const filters = [
  { label: "All", value: "ALL" },
  { label: "To pay", value: "PAYABLE" },
  { label: "Pending", value: "PENDING_VERIFICATION" },
  { label: "Needs correction", value: "REJECTED" },
];

const paymentViews = [
  { label: "Current", value: "CURRENT" },
  { label: "Payment history", value: "HISTORY" },
];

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
    label: "Cash onsite",
    description: "Pay at the OPD desk; staff confirms payment after collection.",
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

function statusTone(status) {
  const tones = {
    PAID: "border-emerald-200 bg-emerald-50 text-emerald-800",
    PAYMENT_PENDING: "border-blue-200 bg-blue-50 text-blue-800",
    PAY_ONSITE: "border-amber-200 bg-amber-50 text-amber-800",
    NEEDS_CORRECTION: "border-red-200 bg-red-50 text-red-700",
    UNPAID: "border-slate-200 bg-slate-50 text-slate-700",
  };

  return tones[status] ?? tones.UNPAID;
}

function paymentDisplayStatus(
  payment,
  { isChoosing = false, isStartingCheckout = false } = {},
) {
  if (payment.status === "VERIFIED") {
    return { label: "Paid", tone: "PAID" };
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
  };

  return labels[method] ?? method?.replaceAll("_", " ") ?? "Not recorded";
}

function paymentLineItems(payment) {
  return Array.isArray(payment.lineItems) ? payment.lineItems : [];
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
    return formatStatus(payment.medicalRequest.requestType);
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
    return `${paymentDoctorName(payment)} | Document request`;
  }

  const appointment = payment.appointment;
  const visitTime =
    appointment?.bookingPath === "SCHEDULE"
      ? "Clinic queue"
      : [appointment?.startTime, appointment?.endTime]
          .filter(Boolean)
          .join(" - ");

  return [
    appointment?.doctor?.specialization ?? "OPD consultation",
    appointment?.appointmentDate,
    visitTime,
  ]
    .filter(Boolean)
    .join(" | ");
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
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-label={`View receipt for ${paymentTitle(payment)}`}
      className="group grid w-full gap-3 px-4 py-4 text-left transition hover:bg-cyan-50/60 focus-visible:bg-cyan-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-500 sm:px-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(10rem,0.65fr)_minmax(9rem,0.55fr)_auto] lg:items-center lg:gap-5"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700">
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
          <p className="text-[11px] font-black uppercase tracking-[0.14em] text-cyan-700">
            {paymentTypeLabel(payment)}
          </p>
          <h2 className="mt-0.5 truncate font-black text-slate-950">
            {paymentTitle(payment)}
          </h2>
          <p className="mt-0.5 truncate text-sm text-slate-500">
            {paymentContext(payment)}
          </p>
        </div>
      </div>

      <div className="pl-[3.25rem] lg:pl-0">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
          Paid
        </p>
        <p className="mt-1 text-sm font-semibold text-slate-700">
          {formatDateTime(payment.paidAt ?? payment.verifiedAt)}
        </p>
      </div>

      <div className="pl-[3.25rem] lg:pl-0">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
          Method
        </p>
        <p className="mt-1 text-sm font-semibold text-slate-700">
          {methodLabel(payment.method)}
        </p>
      </div>

      <div className="flex items-center justify-between gap-4 pl-[3.25rem] lg:justify-end lg:pl-0">
        <div className="lg:text-right">
          <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
            Paid
          </p>
          <p className="mt-1 text-lg font-black tabular-nums text-slate-950">
            {money(payment.amountPaid)}
          </p>
        </div>
        <svg
          aria-hidden="true"
          className="h-5 w-5 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-cyan-700"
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

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-hidden bg-slate-950/55 p-2 backdrop-blur-[2px] sm:p-6"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="patient-payment-receipt-title"
        className="flex h-[calc(100dvh-1rem)] w-full max-w-7xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-950/25 sm:h-[calc(100dvh-3rem)]"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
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
              <p className="text-xs font-black uppercase tracking-[0.16em] text-emerald-700">
                Paid transaction
              </p>
              <h2
                id="patient-payment-receipt-title"
                className="mt-1 text-xl font-black tracking-tight text-slate-950"
              >
                Payment receipt
              </h2>
              <p className="mt-1 truncate text-sm font-medium text-slate-500">
                {paymentTitle(payment)} | {paymentTypeLabel(payment)}
              </p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close payment receipt"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xl font-medium text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            ×
          </button>
        </header>

        <div className="min-h-0 flex-1 overscroll-contain overflow-y-auto px-5 py-5 sm:px-6">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-start">
            <div className="space-y-5">
              <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-emerald-950">
                      Payment completed
                    </p>
                    <p className="mt-1 text-xs font-medium text-emerald-700">
                      Paid {formatDateTime(payment.paidAt ?? payment.verifiedAt)}
                    </p>
                  </div>
                  <p className="text-2xl font-black tabular-nums text-emerald-800">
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
                      Doctor
                    </dt>
                    <dd className="mt-1 text-sm font-bold text-slate-800">
                      {paymentDoctorName(payment)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                      Transaction type
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-700">
                      {paymentTypeLabel(payment)}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                      Visit or request
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-700">
                      {paymentContext(payment)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                      Payment method
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-700">
                      {methodLabel(payment.method)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                      Payment provider
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-700">
                      {payment.paymentProvider || "Not recorded"}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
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
                  <p className="text-xs font-black uppercase tracking-[0.16em] text-cyan-700">
                    Receipt breakdown
                  </p>
                  <h3 className="mt-1 text-lg font-black text-slate-950">
                    Itemized charges
                  </h3>
                </div>
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-black uppercase text-emerald-800">
                  Paid
                </span>
              </div>

              <div className="mt-4 overflow-hidden rounded-lg border border-slate-200 bg-white">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-xs font-black uppercase tracking-wide text-slate-400">
                  <span>Description</span>
                  <span>Amount</span>
                </div>
                <div className="divide-y divide-slate-100">
                  {items.map((item) => (
                    <div
                      key={item.id ?? `${item.label}-${item.sortOrder}`}
                      className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 px-4 py-3 text-sm"
                    >
                      <span className="min-w-0 break-words font-medium text-slate-700">
                        {item.label}
                      </span>
                      <span className="font-bold tabular-nums text-slate-950">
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
                  <dd className="text-lg font-black tabular-nums text-slate-950">
                    {money(amountDue)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="font-bold text-emerald-700">Amount paid</dt>
                  <dd className="text-lg font-black tabular-nums text-emerald-700">
                    {money(amountPaid)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 border-t border-slate-200 pt-3">
                  <dt className="font-bold text-slate-700">Balance</dt>
                  <dd className="font-black tabular-nums text-slate-950">
                    {money(balance)}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-5 py-4 sm:px-6">
          <p className="text-xs font-semibold text-slate-500">
            This verified transaction is read-only.
          </p>
          <button type="button" onClick={onClose} className="quiet-action">
            Close receipt
          </button>
        </footer>
      </section>
    </div>
  );
}

function SummaryItem({ label, value }) {
  return (
    <div>
      <p className="text-xs font-black uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <p className="mt-1 text-xl font-black text-slate-950">{value}</p>
    </div>
  );
}

export function PaymentPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const savePatientPayment = useReverifiedAction(submitPatientPayment);
  const startOnlineCheckout = useReverifiedAction(createOnlineCheckout);
  const [payments, setPayments] = useState([]);
  const [paymentView, setPaymentView] = useState("CURRENT");
  const [selectedReceiptPayment, setSelectedReceiptPayment] = useState(null);
  const [activePaymentId, setActivePaymentId] = useState("");
  const [activeFilter, setActiveFilter] = useState("ALL");
  const [form, setForm] = useState(emptyPaymentForm);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [updatingChoiceId, setUpdatingChoiceId] = useState("");
  const [startingCheckoutId, setStartingCheckoutId] = useState("");
  const [syncingPaymentId, setSyncingPaymentId] = useState("");
  const handledCheckoutReturnRef = useRef("");

  const loadPayments = useCallback(async () => {
    setError("");
    try {
      setPayments(await getPatientPayments());
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, []);
  const hasPendingSecretaryQr = useMemo(
    () => payments.some((payment) => hasActivePaymentQr(payment)),
    [payments],
  );

  useEffect(() => {
    loadPayments();
  }, [loadPayments]);

  useEffect(() => {
    if (!hasPendingSecretaryQr) return undefined;

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") loadPayments();
    }, 10000);
    return () => window.clearInterval(intervalId);
  }, [hasPendingSecretaryQr, loadPayments]);

  useEffect(() => {
    const checkoutStatus = searchParams.get("checkout");
    const paymentId = searchParams.get("payment");
    const returnKey = `${checkoutStatus ?? ""}:${paymentId ?? ""}`;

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
      setMessage("Checking online payment status...");

      try {
        const syncedPayment = await syncOnlinePayment(paymentId);
        if (syncedPayment.status === "VERIFIED") {
          setMessage("Payment verified. It is now in Payment history.");
          setPaymentView("HISTORY");
          setActivePaymentId("");
        } else {
          setMessage("Payment received and is waiting for review.");
        }
        await loadPayments();
      } catch (requestError) {
        setError(getApiError(requestError));
        setMessage("");
      } finally {
        setSyncingPaymentId("");
        setSearchParams({}, { replace: true });
      }
    }

    syncReturnedPayment();
  }, [loadPayments, searchParams, setSearchParams]);

  const summary = useMemo(
    () =>
      payments.reduce(
        (totals, payment) => {
          const payable = ["UNPAID", "REJECTED"].includes(payment.status);
          return {
            balance: totals.balance + (payable ? payment.amountDue : 0),
            pending:
              totals.pending +
              (payment.status === "PENDING_VERIFICATION" ? payment.amountDue : 0),
          };
        },
        { balance: 0, pending: 0 },
      ),
    [payments],
  );

  const filteredPayments = useMemo(() => {
    const activePayments = payments.filter(
      (payment) => payment.status !== "VERIFIED",
    );

    if (activeFilter === "ALL") {
      return activePayments;
    }
    if (activeFilter === "PAYABLE") {
      return activePayments.filter((payment) =>
        ["UNPAID", "REJECTED"].includes(payment.status),
      );
    }
    return activePayments.filter((payment) => payment.status === activeFilter);
  }, [payments, activeFilter]);

  const verifiedPayments = useMemo(
    () =>
      payments
        .filter((payment) => payment.status === "VERIFIED")
        .sort((left, right) => {
          const leftTime = new Date(
            left.verifiedAt ?? left.paidAt ?? 0,
          ).getTime();
          const rightTime = new Date(
            right.verifiedAt ?? right.paidAt ?? 0,
          ).getTime();
          return rightTime - leftTime;
        }),
    [payments],
  );

  const visiblePayments =
    paymentView === "HISTORY" ? verifiedPayments : filteredPayments;

  const closeReceipt = useCallback(() => {
    setSelectedReceiptPayment(null);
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
      const updatedPayment = await savePatientPayment(payment.id, {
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
      setError(getSensitiveActionError(requestError));
    } finally {
      setUpdatingChoiceId("");
    }
  }

  function startPayment(payment) {
    const isOpening = activePaymentId !== payment.id;
    setActivePaymentId(isOpening ? payment.id : "");
    setForm({
      method:
        isOpening && payment.onsitePaymentRequestedAt
          ? "CASH"
          : "ONLINE_CHECKOUT",
    });
    setMessage("");
    setError("");
  }

  async function pay(payment) {
    setSubmitting(true);
    setError("");
    setMessage("");

    try {
      await savePatientPayment(payment.id, {
        amountPaid: 0,
        method: "CASH",
        paymentProvider: "",
        externalReference: "",
      });
      setMessage(
        "Pay onsite selected. Please pay cash at the OPD desk.",
      );
      setActivePaymentId("");
      setForm(emptyPaymentForm);
      await loadPayments();
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setSubmitting(false);
    }
  }

  async function payOnline(payment) {
    setStartingCheckoutId(payment.id);
    setError("");
    setMessage("");

    try {
      const checkout = await startOnlineCheckout(payment.id);
      window.location.assign(checkout.checkoutUrl);
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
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

  return (
    <section className="mx-auto max-w-6xl">
      <div className="patient-hero-card">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-300">
            Patient billing
          </p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-white">
            Payments
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300 sm:text-base">
            Review current OPD bills, submit payments, and view verified payment history.
          </p>
        </div>
      </div>

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div className="mt-6 flex flex-wrap gap-2">
        {paymentViews.map((view) => {
          const selected = paymentView === view.value;
          const count =
            view.value === "HISTORY"
              ? verifiedPayments.length
              : payments.filter((payment) => payment.status !== "VERIFIED").length;

          return (
            <button
              key={view.value}
              type="button"
              onClick={() => {
                setPaymentView(view.value);
                setActivePaymentId("");
                setSelectedReceiptPayment(null);
              }}
              className={`rounded-xl border px-4 py-2 text-sm font-black transition ${
                selected
                  ? "border-cyan-600 bg-gradient-to-r from-cyan-600 to-blue-700 text-white shadow-sm shadow-blue-700/20"
                  : "border-slate-200 bg-white text-slate-600 hover:border-cyan-300 hover:text-cyan-700"
              }`}
            >
              {view.label} ({count})
            </button>
          );
        })}
      </div>

      {paymentView === "CURRENT" ? (
        <>
          <div className="mt-5 rounded-xl border border-cyan-100 bg-white p-4 shadow-sm shadow-cyan-900/5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-amber-100 bg-amber-50/70 p-4">
                <SummaryItem label="To pay" value={money(summary.balance)} />
              </div>
              <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-4">
                <SummaryItem label="Under review" value={money(summary.pending)} />
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            {filters.map((filter) => {
              const selected = activeFilter === filter.value;
              return (
                <button
                  key={filter.value}
                  type="button"
                  onClick={() => {
                    setActiveFilter(filter.value);
                    setActivePaymentId("");
                  }}
                  className={`rounded-xl border px-4 py-2 text-sm font-black transition ${
                    selected
                      ? "border-cyan-600 bg-gradient-to-r from-cyan-600 to-blue-700 text-white shadow-sm shadow-blue-700/20"
                      : "border-slate-200 bg-white text-slate-600 hover:border-cyan-300 hover:text-cyan-700"
                  }`}
                >
                  {filter.label}
                </button>
              );
            })}
          </div>
        </>
      ) : null}

      <div className="mt-5 overflow-hidden rounded-xl border border-cyan-100 bg-white shadow-sm shadow-cyan-900/5">
        {loading ? (
          <div className="p-6 text-sm font-semibold text-slate-500">
            Loading payments...
          </div>
        ) : visiblePayments.length === 0 ? (
          <div className="patient-empty-state m-5">
            {paymentView === "HISTORY"
              ? "No verified payment records yet."
              : "No active payment records match this view."}
          </div>
        ) : paymentView === "HISTORY" ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3 sm:px-5">
              <div>
                <p className="text-sm font-black text-slate-900">
                  Verified transactions
                </p>
                <p className="mt-0.5 text-xs font-medium text-slate-500">
                  Select a transaction to view the complete receipt.
                </p>
              </div>
              <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-bold text-slate-500">
                {verifiedPayments.length} records
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {verifiedPayments.map((payment) => (
                <PaymentHistoryRow
                  key={payment.id}
                  payment={payment}
                  onOpen={() => setSelectedReceiptPayment(payment)}
                />
              ))}
            </div>
          </>
        ) : (
          filteredPayments.map((payment) => {
            const qrPaymentPending = hasActivePaymentQr(payment);
            const canPay =
              ["UNPAID", "REJECTED"].includes(payment.status) &&
              !qrPaymentPending;
            const isActive = activePaymentId === payment.id;
            const isMedicalRequest = Boolean(payment.medicalRequest);
            const doctor =
              payment.appointment?.doctor ?? payment.medicalRequest?.doctor;
            const isStartingCheckout = startingCheckoutId === payment.id;
            const isSyncing = syncingPaymentId === payment.id;
            const isUpdatingChoice = updatingChoiceId === payment.id;
            const isWorking =
              isUpdatingChoice ||
              (form.method === "ONLINE_CHECKOUT"
                ? isStartingCheckout || isSyncing
                : submitting);
            const displayStatus = paymentDisplayStatus(payment, {
              isChoosing: isActive,
              isStartingCheckout,
            });
            const paymentProvider = visiblePaymentProvider(
              payment.paymentProvider,
            );

            return (
              <article
                key={payment.id}
                className="border-b border-slate-100 last:border-b-0"
              >
                <div className="grid gap-4 p-5 lg:grid-cols-[1.4fr_0.8fr_auto] lg:items-center">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full border px-3 py-1 text-xs font-black uppercase ${statusTone(displayStatus.tone)}`}
                      >
                        {displayStatus.label}
                      </span>
                    </div>
                    <h2 className="mt-3 font-black text-slate-950">
                      {isMedicalRequest
                        ? formatStatus(payment.medicalRequest.requestType)
                        : doctor?.name ?? "OPD payment"}
                    </h2>
                    <p className="mt-1 text-sm text-slate-500">
                      {isMedicalRequest
                        ? `${doctor?.name ?? "Assigned doctor"} | Document request`
                        : `${doctor?.specialization ?? "OPD consultation"} | ${payment.appointment?.appointmentDate ?? ""} | ${
                            payment.appointment?.bookingPath === "SCHEDULE"
                              ? "Clinic queue"
                              : `${payment.appointment?.startTime ?? ""}-${payment.appointment?.endTime ?? ""}`
                          }`}
                    </p>
                    {payment.servicePriceRule ? (
                      <p className="mt-1 text-sm font-semibold text-slate-600">
                        {payment.servicePriceRule.name}
                      </p>
                    ) : null}
                    {payment.rejectionReason ? (
                      <p className="mt-2 text-sm font-semibold text-red-700">
                        {payment.rejectionReason}
                      </p>
                    ) : null}
                    {paymentLineItems(payment).length > 0 ? (
                      <div className="mt-3 max-w-xl rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                        <p className="text-xs font-black uppercase tracking-wide text-slate-400">
                          Bill breakdown
                        </p>
                        <div className="mt-2 space-y-1 text-sm">
                          {paymentLineItems(payment).map((item) => (
                            <div
                              key={item.id ?? `${item.label}-${item.sortOrder}`}
                              className="flex items-center justify-between gap-3"
                            >
                              <span className="min-w-0 truncate text-slate-600">
                                {item.label}
                              </span>
                              <span className="shrink-0 font-bold tabular-nums text-slate-900">
                                {money(item.amount)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>

                  <dl className="grid grid-cols-3 gap-3 text-sm lg:text-right">
                    <div>
                      <dt className="font-semibold text-slate-400">Subtotal</dt>
                      <dd className="mt-1 font-black text-slate-950">
                        {money(payment.subtotal)}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-semibold text-slate-400">Discount</dt>
                      <dd className="mt-1 font-black text-slate-950">
                        {money(payment.totalDiscount)}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-semibold text-slate-400">
                        {paymentView === "HISTORY" ? "Paid" : "Due"}
                      </dt>
                      <dd className="mt-1 font-black text-slate-950">
                        {money(
                          paymentView === "HISTORY"
                            ? payment.amountPaid
                            : payment.amountDue,
                        )}
                      </dd>
                    </div>
                  </dl>

                  <div className="flex justify-start lg:justify-end">
                    {canPay ? (
                      <button
                        type="button"
                        onClick={() => startPayment(payment)}
                        className={isActive ? "primary-action" : "quiet-action"}
                      >
                        {isActive ? "Close" : "Pay now"}
                      </button>
                    ) : (
                      <span className="text-sm font-bold text-slate-400">
                        {payment.status === "VERIFIED"
                          ? "Settled"
                          : qrPaymentPending
                            ? "Awaiting QR payment"
                            : "Submitted"}
                      </span>
                    )}
                  </div>
                </div>

                {payment.paidAt ? (
                  <div className="border-t border-slate-100 bg-slate-50 px-5 py-3 text-sm font-semibold text-slate-600">
                    Paid {new Date(payment.paidAt).toLocaleString()} via{" "}
                    {methodLabel(payment.method)}
                    {paymentProvider ? ` | ${paymentProvider}` : ""}
                    {payment.externalReference
                      ? ` | Ref ${payment.externalReference}`
                      : ""}
                  </div>
                ) : null}

                {isActive ? (
                  <div className="border-t border-cyan-100 bg-cyan-50/60 p-4 sm:p-5">
                    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_15rem] lg:items-stretch">
                      <PaymentMethodSelector
                        title="Choose how to pay"
                        methods={patientPaymentMethods}
                        selectedId={form.method}
                        onSelectionChange={(method) =>
                          selectPaymentMethod(payment, method)
                        }
                        disabled={isUpdatingChoice}
                      />

                      <aside className="flex flex-col rounded-2xl border border-cyan-200 bg-gradient-to-br from-cyan-950 to-blue-900 p-5 text-white shadow-sm shadow-cyan-950/15">
                        <p className="text-xs font-black uppercase tracking-[0.14em] text-cyan-200">
                          Amount due
                        </p>
                        <p className="mt-2 text-3xl font-black tabular-nums">
                          {money(payment.amountDue)}
                        </p>
                        <p className="mt-3 text-xs font-medium leading-5 text-cyan-100">
                          {form.method === "ONLINE_CHECKOUT"
                            ? "You will continue to a secure checkout to choose a supported online method."
                            : "Choosing cash does not mark this bill paid. Staff confirms it after receiving your payment."}
                        </p>

                        <button
                          type="button"
                          disabled={isWorking}
                          onClick={() => submitSelectedPayment(payment)}
                          className="mt-5 w-full rounded-xl bg-white px-4 py-3 text-sm font-black text-cyan-950 shadow-sm transition hover:-translate-y-0.5 hover:bg-cyan-50 disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60 lg:mt-auto"
                        >
                          {isWorking
                            ? isUpdatingChoice
                              ? "Updating choice..."
                              : form.method === "ONLINE_CHECKOUT"
                              ? "Opening..."
                              : "Submitting..."
                            : form.method === "ONLINE_CHECKOUT"
                              ? payment.paymongoCheckoutUrl
                                ? "Continue online payment"
                                : "Pay online"
                              : "Choose pay onsite"}
                        </button>
                      </aside>
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })
        )}
      </div>

      {selectedReceiptPayment
        ? createPortal(
            <PaymentReceiptModal
              payment={selectedReceiptPayment}
              onClose={closeReceipt}
            />,
            document.body,
          )
        : null}
    </section>
  );
}
