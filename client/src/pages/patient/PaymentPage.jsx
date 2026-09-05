import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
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
    VERIFIED: "border-emerald-200 bg-emerald-50 text-emerald-800",
    PENDING_VERIFICATION: "border-amber-200 bg-amber-50 text-amber-800",
    REJECTED: "border-red-200 bg-red-50 text-red-700",
    UNPAID: "border-slate-200 bg-slate-50 text-slate-700",
  };

  return tones[status] ?? tones.UNPAID;
}

function methodLabel(method) {
  const labels = {
    CARD: "Card",
    CASH: "Cash",
    E_WALLET: "E-wallet",
    ONLINE: "Online banking",
  };

  return labels[method] ?? method.replaceAll("_", " ");
}

function paymentLineItems(payment) {
  return Array.isArray(payment.lineItems) ? payment.lineItems : [];
}

function visiblePaymentProvider(provider) {
  return provider === "PayMongo" ? "" : provider;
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
  const [payments, setPayments] = useState([]);
  const [activePaymentId, setActivePaymentId] = useState("");
  const [activeFilter, setActiveFilter] = useState("ALL");
  const [form, setForm] = useState(emptyPaymentForm);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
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

  useEffect(() => {
    loadPayments();
  }, [loadPayments]);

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
          setMessage("Payment verified. You can find it in History.");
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

  function selectPaymentMethod(method) {
    setForm((current) => ({ ...current, method }));
  }

  function startPayment(paymentId) {
    setActivePaymentId((current) => (current === paymentId ? "" : paymentId));
    setForm(emptyPaymentForm);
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
        "Pay onsite selected. Please pay cash at the OPD desk.",
      );
      setActivePaymentId("");
      setForm(emptyPaymentForm);
      await loadPayments();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSubmitting(false);
    }
  }

  async function payOnline(payment) {
    setStartingCheckoutId(payment.id);
    setError("");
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

  return (
    <section className="mx-auto max-w-6xl">
      <div className="patient-hero-card grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
            Patient billing
          </p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">
            Payments
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 sm:text-base">
            Review your OPD bill, pay online, or choose cash payment onsite.
          </p>
        </div>
        <div className="rounded-xl border border-blue-100 bg-white/90 p-5 shadow-sm shadow-blue-900/5">
          <p className="text-xs font-black uppercase tracking-wide text-slate-500">
            Current balance
          </p>
          <p className="mt-2 text-3xl font-black text-slate-950">
            {money(summary.balance)}
          </p>
          <p className="mt-1 text-sm font-semibold text-slate-500">
            Pending review: {money(summary.pending)}
          </p>
        </div>
      </div>

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div className="mt-6 rounded-xl border border-cyan-100 bg-white p-4 shadow-sm shadow-cyan-900/5">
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

      <div className="mt-5 overflow-hidden rounded-xl border border-cyan-100 bg-white shadow-sm shadow-cyan-900/5">
        {loading ? (
          <div className="p-6 text-sm font-semibold text-slate-500">
            Loading payments...
          </div>
        ) : filteredPayments.length === 0 ? (
          <div className="patient-empty-state m-5">
            No active payment records match this view.
          </div>
        ) : (
          filteredPayments.map((payment) => {
            const canPay =
              ["UNPAID", "REJECTED"].includes(payment.status);
            const isActive = activePaymentId === payment.id;
            const isMedicalRequest = Boolean(payment.medicalRequest);
            const doctor =
              payment.appointment?.doctor ?? payment.medicalRequest?.doctor;
            const isStartingCheckout = startingCheckoutId === payment.id;
            const isSyncing = syncingPaymentId === payment.id;
            const isWorking =
              form.method === "ONLINE_CHECKOUT"
                ? isStartingCheckout || isSyncing
                : submitting;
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
                        className={`rounded-full border px-3 py-1 text-xs font-black uppercase ${statusTone(payment.status)}`}
                      >
                        {formatStatus(payment.status)}
                      </span>
                      {payment.rejectionReason ? (
                        <span className="text-xs font-bold text-red-600">
                          Needs correction
                        </span>
                      ) : null}
                      {payment.onsitePaymentRequestedAt &&
                      payment.status === "UNPAID" ? (
                        <span className="text-xs font-bold text-amber-700">
                          Pay onsite selected
                        </span>
                      ) : null}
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
                      <dt className="font-semibold text-slate-400">Due</dt>
                      <dd className="mt-1 font-black text-slate-950">
                        {money(payment.amountDue)}
                      </dd>
                    </div>
                  </dl>

                  <div className="flex justify-start lg:justify-end">
                    {canPay ? (
                      <button
                        type="button"
                        onClick={() => startPayment(payment.id)}
                        className={isActive ? "primary-action" : "quiet-action"}
                      >
                        {isActive ? "Close" : "Pay now"}
                      </button>
                    ) : (
                      <span className="text-sm font-bold text-slate-400">
                        {payment.status === "VERIFIED" ? "Settled" : "Submitted"}
                      </span>
                    )}
                  </div>
                </div>

                {payment.paidAt ? (
                  <div className="border-t border-slate-100 bg-slate-50 px-5 py-3 text-sm font-semibold text-slate-600">
                    Paid via {methodLabel(payment.method)}
                    {paymentProvider ? ` | ${paymentProvider}` : ""}
                    {payment.externalReference
                      ? ` | Ref ${payment.externalReference}`
                      : ""}
                  </div>
                ) : null}

                {isActive ? (
                  <div className="border-t border-cyan-100 bg-cyan-50/60 px-5 py-4">
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                      <div className="min-w-0">
                        <p className="text-sm font-black text-slate-950">
                          Payment method
                        </p>
                        <div
                          className="mt-2 inline-flex rounded-lg border border-slate-200 bg-white p-1"
                          role="radiogroup"
                          aria-label="Payment method"
                        >
                          <button
                            type="button"
                            onClick={() => selectPaymentMethod("ONLINE_CHECKOUT")}
                            className={`rounded-md px-3 py-2 text-sm font-black transition ${
                              form.method === "ONLINE_CHECKOUT"
                                ? "bg-cyan-600 text-white shadow-sm"
                                : "text-slate-600 hover:text-cyan-700"
                            }`}
                            aria-pressed={form.method === "ONLINE_CHECKOUT"}
                          >
                            Online
                          </button>
                          <button
                            type="button"
                            onClick={() => selectPaymentMethod("CASH")}
                            className={`rounded-md px-3 py-2 text-sm font-black transition ${
                              form.method === "CASH"
                                ? "bg-cyan-600 text-white shadow-sm"
                                : "text-slate-600 hover:text-cyan-700"
                            }`}
                            aria-pressed={form.method === "CASH"}
                          >
                            Cash onsite
                          </button>
                        </div>
                        <p className="mt-2 text-xs font-semibold text-slate-500">
                          {form.method === "ONLINE_CHECKOUT"
                            ? "Pay by card, e-wallet, or online banking."
                            : "The secretary records the cash after you pay onsite."}
                        </p>
                      </div>
                      <div className="md:w-52">
                        <button
                          type="button"
                          disabled={isWorking}
                          onClick={() => submitSelectedPayment(payment)}
                          className="primary-action w-full"
                        >
                          {isWorking
                            ? form.method === "ONLINE_CHECKOUT"
                              ? "Opening..."
                              : "Submitting..."
                            : form.method === "ONLINE_CHECKOUT"
                              ? payment.paymongoCheckoutUrl
                                ? "Continue payment"
                                : "Pay online"
                              : "Choose pay onsite"}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
