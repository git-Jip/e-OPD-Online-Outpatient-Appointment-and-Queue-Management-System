import { useCallback, useEffect, useMemo, useState } from "react";
import { getApiError } from "../../services/api.js";
import {
  getPatientPayments,
  submitPatientPayment,
} from "../../services/patientService.js";

const emptyPaymentForm = {
  paymentProvider: "",
  externalReference: "",
  method: "E_WALLET",
};

const filters = [
  { label: "All", value: "ALL" },
  { label: "To pay", value: "PAYABLE" },
  { label: "Pending", value: "PENDING_VERIFICATION" },
  { label: "Verified", value: "VERIFIED" },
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
  const [payments, setPayments] = useState([]);
  const [activePaymentId, setActivePaymentId] = useState("");
  const [activeFilter, setActiveFilter] = useState("ALL");
  const [form, setForm] = useState(emptyPaymentForm);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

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
            verified:
              totals.verified +
              (payment.status === "VERIFIED" ? payment.amountPaid : 0),
          };
        },
        { balance: 0, pending: 0, verified: 0 },
      ),
    [payments],
  );

  const filteredPayments = useMemo(() => {
    if (activeFilter === "ALL") {
      return payments;
    }
    if (activeFilter === "PAYABLE") {
      return payments.filter((payment) =>
        ["UNPAID", "REJECTED"].includes(payment.status),
      );
    }
    return payments.filter((payment) => payment.status === activeFilter);
  }, [payments, activeFilter]);

  function updateForm(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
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
        ...form,
        amountPaid: payment.amountDue,
      });
      setMessage(
        payment.medicalRequest
          ? "Payment submitted. OPD staff will verify it."
          : "Payment submitted. The doctor's secretary will verify it.",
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
            Review your OPD bill, submit payment details, and monitor staff
            verification.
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

      {message ? <div className="status-success mt-5">{message}</div> : null}
      {error ? <div className="status-error mt-5">{error}</div> : null}

      <div className="mt-6 rounded-xl border border-cyan-100 bg-white p-4 shadow-sm shadow-cyan-900/5">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-amber-100 bg-amber-50/70 p-4">
            <SummaryItem label="To pay" value={money(summary.balance)} />
          </div>
          <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-4">
            <SummaryItem label="Under review" value={money(summary.pending)} />
          </div>
          <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 p-4">
            <SummaryItem label="Verified paid" value={money(summary.verified)} />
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
              onClick={() => setActiveFilter(filter.value)}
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
            No payment records match this view.
          </div>
        ) : (
          filteredPayments.map((payment) => {
            const canPay = ["UNPAID", "REJECTED"].includes(payment.status);
            const isActive = activePaymentId === payment.id;
            const isMedicalRequest = Boolean(payment.medicalRequest);
            const doctor =
              payment.appointment?.doctor ?? payment.medicalRequest?.doctor;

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
                    {payment.paymentProvider ? ` | ${payment.paymentProvider}` : ""}
                    {payment.externalReference
                      ? ` | Ref ${payment.externalReference}`
                      : ""}
                  </div>
                ) : null}

                {isActive ? (
                  <div className="border-t border-cyan-100 bg-cyan-50/60 p-5">
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <label className="text-sm font-bold text-slate-700">
                        Method
                        <select
                          name="method"
                          value={form.method}
                          onChange={updateForm}
                          className="aesthetic-input mt-1"
                        >
                          <option value="E_WALLET">E-wallet</option>
                          <option value="CARD">Card</option>
                          <option value="ONLINE">Online banking</option>
                        </select>
                      </label>
                      <label className="text-sm font-bold text-slate-700">
                        Provider
                        <input
                          required
                          name="paymentProvider"
                          value={form.paymentProvider}
                          onChange={updateForm}
                          className="aesthetic-input mt-1"
                          placeholder="GCash, Maya, bank"
                        />
                      </label>
                      <label className="text-sm font-bold text-slate-700">
                        Reference
                        <input
                          name="externalReference"
                          value={form.externalReference}
                          onChange={updateForm}
                          className="aesthetic-input mt-1"
                          placeholder="Optional"
                        />
                      </label>
                      <div className="flex items-end">
                        <button
                          type="button"
                          disabled={
                            submitting || form.paymentProvider.trim().length < 2
                          }
                          onClick={() => pay(payment)}
                          className="primary-action w-full"
                        >
                          {submitting ? "Submitting..." : "Submit payment"}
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
