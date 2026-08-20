import { useCallback, useEffect, useMemo, useState } from "react";
import { getApiError } from "../../services/api.js";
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
};

const emptyPriceRuleLoader = async () => [];

const statusTabs = [
  { value: "", label: "All" },
  { value: "PENDING_VERIFICATION", label: "Review" },
  { value: "UNPAID", label: "Unpaid" },
  { value: "VERIFIED", label: "Verified" },
  { value: "REJECTED", label: "Rejected" },
];

const statusLabels = {
  PENDING_VERIFICATION: "For review",
  REFUNDED: "Refunded",
  REJECTED: "Rejected",
  UNPAID: "Unpaid",
  VERIFIED: "Verified",
};

const statusStyles = {
  PENDING_VERIFICATION: "border-amber-200 bg-amber-50 text-amber-800",
  REFUNDED: "border-violet-200 bg-violet-50 text-violet-800",
  REJECTED: "border-red-200 bg-red-50 text-red-700",
  UNPAID: "border-slate-200 bg-slate-50 text-slate-700",
  VERIFIED: "border-emerald-200 bg-emerald-50 text-emerald-800",
};

const iconPaths = {
  check: "M20 6 9 17l-5-5",
  money: "M4 7h16v10H4V7Zm0 3h16M7 14h4",
  refresh: "M20 6v5h-5M4 18v-5h5M18.2 9A7 7 0 0 0 6.3 6.8M5.8 15a7 7 0 0 0 11.9 2.2",
  review: "M9 5h6M9 13h6M9 17h4M8 3h8l1 3h2v14H5V6h2l1-3Z",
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

function StatusBadge({ status }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2.5 py-1 text-xs uppercase ${
        statusStyles[status] ?? statusStyles.UNPAID
      }`}
    >
      {formatStatus(status)}
    </span>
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
          <p className="mt-2 truncate text-lg tabular-nums text-slate-950">
            {item.value}
          </p>
          <p className="mt-1 text-xs text-slate-500">{item.helper}</p>
        </div>
      ))}
    </div>
  );
}

function StatusTabs({ status, onChange, summary }) {
  const counts = {
    "": summary.records,
    PENDING_VERIFICATION: summary.review,
    REJECTED: summary.rejected,
    UNPAID: summary.unpaid,
    VERIFIED: summary.verifiedCount,
  };

  return (
    <div className="flex gap-2 overflow-x-auto">
      {statusTabs.map((tab) => {
        const isActive = status === tab.value;

        return (
          <button
            key={tab.label}
            type="button"
            onClick={() => onChange(tab.value)}
            className={`flex shrink-0 items-center gap-2 rounded-md border px-3 py-2 text-sm transition ${
              isActive
                ? "border-cyan-600 bg-gradient-to-r from-cyan-600 to-blue-700 text-white shadow-sm shadow-blue-700/20"
                : "border-slate-200 bg-white text-slate-600 hover:border-cyan-300 hover:text-cyan-800"
            }`}
          >
            <span>{tab.label}</span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs ${
                isActive ? "bg-white/15 text-white" : "bg-slate-100 text-slate-600"
              }`}
            >
              {counts[tab.value] ?? 0}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function PaymentRow({
  payment,
  isRejecting,
  rejectionReason,
  onBeginReject,
  onCancelReject,
  onChangeRejectionReason,
  onReview,
}) {
  const amountDue = Number(payment.amountDue ?? 0);
  const amountPaid = Number(payment.amountPaid ?? 0);
  const balance = Math.max(amountDue - amountPaid, 0);
  const reference = payment.externalReference || payment.paymentProvider || "No reference";
  const serviceLabel = payment.servicePriceRule?.name ?? "Manual charge";

  return (
    <article className="border-t border-slate-100 first:border-t-0 hover:bg-slate-50/70">
      <div className="grid gap-4 px-5 py-4 lg:grid-cols-[1.35fr_0.9fr_1fr_0.8fr_auto] lg:items-center">
        <div className="min-w-0">
          <p className="truncate text-sm text-slate-950">
            {payment.appointment.patient.name}
          </p>
          <p className="mt-1 truncate text-sm text-slate-500">
            {payment.appointment.doctor.name} | {payment.appointment.startTime}
          </p>
        </div>

        <div className="tabular-nums">
          <p className="text-sm text-slate-950">
            {money(amountPaid)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Due {money(amountDue)}
            {balance > 0 ? ` | Bal. ${money(balance)}` : ""}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500">{serviceLabel}</p>
        </div>

        <div className="min-w-0">
          <p className="text-sm text-slate-950">
            {methodLabel(payment.method)}
          </p>
          <p className="mt-1 truncate text-sm text-slate-500">{reference}</p>
        </div>

        <div>
          <StatusBadge status={payment.status} />
        </div>

        <div className="flex justify-start gap-2 lg:justify-end">
          {payment.status === "PENDING_VERIFICATION" ? (
            <>
              <button
                type="button"
                onClick={onBeginReject}
                className="rounded-md border border-red-200 bg-white px-3 py-2 text-sm text-red-700 hover:bg-red-50"
              >
                Reject
              </button>
              <button
                type="button"
                onClick={() => onReview(payment.id, "VERIFIED")}
                className="rounded-md bg-gradient-to-r from-cyan-600 to-blue-700 px-3 py-2 text-sm font-bold text-white shadow-sm shadow-blue-700/20 hover:from-cyan-700 hover:to-blue-800"
              >
                Verify
              </button>
            </>
          ) : (
            <span className="text-sm text-slate-400">No action</span>
          )}
        </div>
      </div>

      {payment.rejectionReason ? (
        <div className="border-t border-red-100 bg-red-50 px-5 py-3 text-sm text-red-700">
          {payment.rejectionReason}
        </div>
      ) : null}

      {isRejecting ? (
        <div className="grid gap-3 border-t border-red-100 bg-red-50 px-5 py-4 lg:grid-cols-[1fr_auto]">
          <label>
            <FieldLabel>Rejection reason</FieldLabel>
            <input
              value={rejectionReason}
              onChange={(event) => onChangeRejectionReason(event.target.value)}
              className="mt-1 w-full rounded-md border border-red-200 bg-white px-3 py-2.5 text-sm text-slate-950 outline-none focus:ring-4 focus:ring-red-100"
              placeholder="Reference number does not match"
            />
          </label>
          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={onCancelReject}
              className="rounded-md border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onReview(payment.id, "REJECTED", rejectionReason)}
              className="rounded-md bg-red-700 px-4 py-2.5 text-sm text-white"
            >
              Confirm reject
            </button>
          </div>
        </div>
      ) : null}
    </article>
  );
}

export function PaymentWorkspacePage({
  getAppointmentsForBilling,
  getPaymentRecords,
  savePaymentRecord,
  verifyPaymentRecord,
  getPriceRules = emptyPriceRuleLoader,
  headerEyebrow = "OPD billing",
  headerTitle = "Payment workspace",
  headerDescription = "Review posted payments, verify references, and record outpatient charges.",
}) {
  const [date, setDate] = useState(today);
  const [status, setStatus] = useState("");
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

  const loadData = useCallback(async () => {
    setError("");
    setLoading(true);

    try {
      const [appointmentsForDate, paymentsForDate, activePriceRules] =
        await Promise.all([
          getAppointmentsForBilling({ date }),
          getPaymentRecords(date ? { date } : {}),
          getPriceRules(),
        ]);
      const billable = appointmentsForDate.filter(
        (appointment) => appointment.status !== "CANCELLED",
      );

      setAppointments(billable);
      setPayments(paymentsForDate);
      setPriceRules(activePriceRules);
      setLastUpdated(new Date());
      setForm((current) => {
        const stillAvailable = billable.some(
          (appointment) => appointment.id === current.appointmentId,
        );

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
      setLoading(false);
    }
  }, [date, getAppointmentsForBilling, getPaymentRecords, getPriceRules]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const summary = useMemo(
    () =>
      payments.reduce(
        (totals, payment) => {
          const amountDue = Number(payment.amountDue ?? 0);
          const amountPaid = Number(payment.amountPaid ?? 0);

          return {
            balance: totals.balance + Math.max(amountDue - amountPaid, 0),
            collected: totals.collected + amountPaid,
            records: totals.records + 1,
            rejected:
              totals.rejected + (payment.status === "REJECTED" ? 1 : 0),
            review:
              totals.review +
              (payment.status === "PENDING_VERIFICATION" ? 1 : 0),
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
    [payments],
  );

  const filteredPayments = useMemo(
    () =>
      status
        ? payments.filter((payment) => payment.status === status)
        : payments,
    [payments, status],
  );

  const selectedAppointment = useMemo(
    () =>
      appointments.find((appointment) => appointment.id === form.appointmentId),
    [appointments, form.appointmentId],
  );
  const selectedPriceRule = useMemo(
    () => priceRules.find((rule) => rule.id === form.servicePriceRuleId),
    [form.servicePriceRuleId, priceRules],
  );

  const computedDue = Math.max(
    Number(form.subtotal || 0) - Number(form.totalDiscount || 0),
    0,
  );
  const paidAmount = Number(form.amountPaid || 0);
  const balance = Math.max(computedDue - paidAmount, 0);
  const overpayment = Math.max(paidAmount - computedDue, 0);

  function updateForm(event) {
    const { name, value } = event.target;
    setForm((current) => {
      if (name === "servicePriceRuleId") {
        const rule = priceRules.find((priceRule) => priceRule.id === value);
        return {
          ...current,
          servicePriceRuleId: value,
          subtotal: rule ? String(rule.amount) : current.subtotal,
        };
      }

      return { ...current, [name]: value };
    });
  }

  async function submitPayment(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");

    try {
      await savePaymentRecord(form.appointmentId, {
        ...form,
        amountPaid: Number(form.amountPaid),
        subtotal: Number(form.subtotal),
        totalDiscount: Number(form.totalDiscount),
      });
      setMessage("Payment record saved.");
      setForm((current) => ({
        ...emptyForm,
        appointmentId: current.appointmentId,
      }));
      await loadData();
    } catch (requestError) {
      setError(getApiError(requestError));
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
      await verifyPaymentRecord(paymentId, {
        rejectionReason: reason,
        status: decision,
      });
      setMessage(`Payment marked ${formatStatus(decision).toLowerCase()}.`);
      setRejectingPaymentId("");
      setRejectionReason("");
      await loadData();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  return (
    <section className="space-y-4">
      <div className="secretary-hero-card">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div>
            <p className="text-xs uppercase tracking-[0.18em] text-cyan-700">
              {headerEyebrow}
            </p>
            <h1 className="mt-1 text-2xl font-medium tracking-tight text-slate-950">
              {headerTitle}
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">
              {headerDescription}
            </p>
          </div>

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
              onClick={loadData}
              disabled={loading}
              className="quiet-action inline-flex items-center gap-2 rounded-lg py-2.5 disabled:opacity-50"
            >
              <LineIcon name="refresh" className="h-4 w-4" />
              {loading ? "Refreshing" : "Refresh"}
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <span>Updated {formatSyncTime(lastUpdated)}</span>
          <span className="h-1 w-1 rounded-full bg-slate-300" />
          <span>{summary.review} for review</span>
          <span className="h-1 w-1 rounded-full bg-slate-300" />
          <span>{filteredPayments.length} shown</span>
        </div>
      </div>

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(23rem,0.85fr)] xl:items-start">
        <section className="overflow-hidden rounded-xl border border-cyan-100 bg-white shadow-sm shadow-cyan-950/5">
          <div className="space-y-4 border-b border-slate-100 p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-slate-500">
                  Payment worklist
                </p>
                <h2 className="mt-1 text-xl font-medium tracking-tight text-slate-950">
                  Records and verification
                </h2>
              </div>

              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-800">
                {summary.review} needs review
              </div>
            </div>

            <SummaryRail summary={summary} />
            <StatusTabs status={status} onChange={setStatus} summary={summary} />
          </div>

          <div className="hidden grid-cols-[1.35fr_0.9fr_1fr_0.8fr_auto] gap-4 border-b border-slate-100 bg-slate-50 px-5 py-3 text-xs uppercase tracking-wide text-slate-500 lg:grid">
            <span>Patient</span>
            <span>Payment</span>
            <span>Reference</span>
            <span>Status</span>
            <span className="text-right">Action</span>
          </div>

          {loading ? (
            <div className="p-8 text-sm text-slate-500">
              Loading payment records...
            </div>
          ) : filteredPayments.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm text-slate-700">No payment records found.</p>
              <p className="mt-1 text-sm text-slate-500">
                Change the date or status filter.
              </p>
            </div>
          ) : (
            filteredPayments.map((payment) => (
              <PaymentRow
                key={payment.id}
                payment={payment}
                isRejecting={rejectingPaymentId === payment.id}
                rejectionReason={rejectionReason}
                onBeginReject={() => {
                  setRejectingPaymentId(payment.id);
                  setRejectionReason("");
                }}
                onCancelReject={() => {
                  setRejectingPaymentId("");
                  setRejectionReason("");
                }}
                onChangeRejectionReason={setRejectionReason}
                onReview={review}
              />
            ))
          )}
        </section>

        <form
          onSubmit={submitPayment}
          className="rounded-xl border border-cyan-100 bg-gradient-to-br from-white to-cyan-50/35 shadow-sm shadow-cyan-950/5 xl:sticky xl:top-24"
        >
          <div className="border-b border-slate-100 p-5">
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-slate-500">
                Payment entry
              </p>
              <h2 className="mt-1 text-xl font-medium tracking-tight text-slate-950">
                New receipt
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                Select the visit, enter the charge, then save the payment record.
              </p>
            </div>
          </div>

          <div className="space-y-5 p-5">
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
                    {appointment.startTime} | {appointment.patient.name} |{" "}
                    {appointment.doctor.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="border-y border-slate-100 py-4">
              {selectedAppointment ? (
                <>
                  <p className="truncate text-sm text-slate-950">
                    {selectedAppointment.patient.name}
                  </p>
                  <p className="mt-1 truncate text-xs text-slate-500">
                    {selectedAppointment.doctor.name} |{" "}
                    {selectedAppointment.startTime} - {selectedAppointment.endTime}
                  </p>
                </>
              ) : (
                <p className="text-sm text-slate-500">
                  Select an appointment to attach this payment.
                </p>
              )}
            </div>

            <div>
              <p className="text-xs uppercase tracking-wide text-slate-500">
                Bill details
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="sm:col-span-2">
                  <FieldLabel>Service price</FieldLabel>
                  <select
                    name="servicePriceRuleId"
                    value={form.servicePriceRuleId}
                    onChange={updateForm}
                    className="aesthetic-input mt-1 rounded-lg"
                  >
                    <option value="">Manual charge</option>
                    {priceRules.map((rule) => (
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
                    className="aesthetic-input mt-1 rounded-lg"
                  />
                </label>

                <label>
                  <FieldLabel>Method</FieldLabel>
                  <select
                    name="method"
                    value={form.method}
                    onChange={updateForm}
                    className="aesthetic-input mt-1 rounded-lg"
                  >
                    <option value="CASH">Cash</option>
                    <option value="CARD">Card</option>
                    <option value="E_WALLET">E-wallet</option>
                    <option value="ONLINE">Online</option>
                  </select>
                </label>
              </div>
            </div>

            <div>
              <p className="text-xs uppercase tracking-wide text-slate-500">
                Reference
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                <label>
                  <FieldLabel>Provider</FieldLabel>
                  <input
                    name="paymentProvider"
                    value={form.paymentProvider}
                    onChange={updateForm}
                    placeholder="Optional"
                    className="aesthetic-input mt-1 rounded-lg"
                  />
                </label>

                <label>
                  <FieldLabel>Reference number</FieldLabel>
                  <input
                    name="externalReference"
                    value={form.externalReference}
                    onChange={updateForm}
                    placeholder="Optional"
                    className="aesthetic-input mt-1 rounded-lg"
                  />
                </label>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-4">
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm text-slate-500">Amount due</span>
                <span className="tabular-nums text-lg font-black text-slate-950">
                  {money(computedDue)}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between gap-4 text-sm">
                <span className="text-slate-500">
                  {overpayment > 0 ? "Overpayment" : "Balance"}
                </span>
                <span
                  className={`tabular-nums ${
                    balance > 0 ? "text-amber-700" : "text-emerald-700"
                  }`}
                >
                  {money(overpayment > 0 ? overpayment : balance)}
                </span>
              </div>

              <button
                disabled={saving || !form.appointmentId}
                className="primary-action mt-4 w-full rounded-lg py-3 text-sm disabled:opacity-60"
              >
                {saving ? "Saving..." : "Save record"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </section>
  );
}
