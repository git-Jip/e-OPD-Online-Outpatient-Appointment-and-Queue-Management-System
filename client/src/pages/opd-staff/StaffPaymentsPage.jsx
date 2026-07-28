import { useCallback, useEffect, useMemo, useState } from "react";
import { getApiError } from "../../services/api.js";
import {
  getPayments,
  savePayment,
  verifyPayment,
} from "../../services/operationsService.js";
import { getStaffAppointments } from "../../services/staffService.js";

const today = new Date().toISOString().slice(0, 10);
const emptyForm = {
  appointmentId: "",
  subtotal: "",
  totalDiscount: "0",
  amountPaid: "",
  method: "CASH",
  paymentProvider: "",
  externalReference: "",
};

function money(value) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
  }).format(value);
}

function formatStatus(status) {
  return status.replaceAll("_", " ");
}

function methodLabel(method) {
  const labels = {
    CARD: "Card",
    CASH: "Cash",
    E_WALLET: "E-wallet",
    ONLINE: "Online",
  };

  return labels[method] ?? method.replaceAll("_", " ");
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

function Metric({ label, value }) {
  return (
    <div>
      <p className="text-xs font-black uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <p className="mt-1 text-xl font-black text-slate-950">{value}</p>
    </div>
  );
}

export function StaffPaymentsPage() {
  const [date, setDate] = useState(today);
  const [status, setStatus] = useState("");
  const [appointments, setAppointments] = useState([]);
  const [payments, setPayments] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [rejectingPaymentId, setRejectingPaymentId] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");

  const loadData = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const [appointmentData, paymentData] = await Promise.all([
        getStaffAppointments({ date }),
        getPayments({
          ...(date ? { date } : {}),
          ...(status ? { status } : {}),
        }),
      ]);
      const billable = appointmentData.filter(
        (appointment) => appointment.status !== "CANCELLED",
      );
      setAppointments(billable);
      setPayments(paymentData);
      setForm((current) => ({
        ...current,
        appointmentId:
          current.appointmentId || billable[0]?.id || "",
      }));
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [date, status]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const summary = useMemo(
    () =>
      payments.reduce(
        (totals, payment) => ({
          review:
            totals.review +
            (payment.status === "PENDING_VERIFICATION" ? 1 : 0),
          collected: totals.collected + payment.amountPaid,
          verified:
            totals.verified +
            (payment.status === "VERIFIED" ? payment.amountPaid : 0),
          records: totals.records + 1,
        }),
        { review: 0, collected: 0, verified: 0, records: 0 },
      ),
    [payments],
  );

  const selectedAppointment = useMemo(
    () => appointments.find((appointment) => appointment.id === form.appointmentId),
    [appointments, form.appointmentId],
  );

  const computedDue = Math.max(
    Number(form.subtotal || 0) - Number(form.totalDiscount || 0),
    0,
  );

  function updateForm(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function submitPayment(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await savePayment(form.appointmentId, {
        ...form,
        subtotal: Number(form.subtotal),
        totalDiscount: Number(form.totalDiscount),
        amountPaid: Number(form.amountPaid),
      });
      setMessage("Payment recorded and the patient was notified.");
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
      await verifyPayment(paymentId, {
        status: decision,
        rejectionReason: reason,
      });
      setMessage(`Payment marked ${decision.toLowerCase()}.`);
      setRejectingPaymentId("");
      setRejectionReason("");
      await loadData();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  return (
    <section className="mx-auto max-w-7xl">
      <div className="grid gap-4 lg:grid-cols-[1fr_auto] lg:items-end">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
            OPD payments
          </p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">
            Payment verification
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600 sm:text-base">
            Record patient charges and verify submitted payment references from
            one billing workspace.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-black text-slate-700 shadow-sm shadow-slate-950/5">
          {date || "All dates"}
        </div>
      </div>

      {message ? <div className="status-success mt-5">{message}</div> : null}
      {error ? <div className="status-error mt-5">{error}</div> : null}

      <div className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-950/5">
        <div className="grid gap-4 sm:grid-cols-4">
          <Metric label="Needs review" value={summary.review} />
          <Metric label="Collected" value={money(summary.collected)} />
          <Metric label="Verified" value={money(summary.verified)} />
          <Metric label="Records" value={summary.records} />
        </div>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[23rem_1fr]">
        <form
          onSubmit={submitPayment}
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-950/5"
        >
          <h2 className="text-lg font-black text-slate-950">Record bill</h2>
          <p className="mt-1 text-sm text-slate-600">
            Add the patient charge and payment received.
          </p>

          <div className="mt-5 grid gap-4">
            <label className="text-sm font-bold text-slate-700">
              Appointment
              <select
                required
                name="appointmentId"
                value={form.appointmentId}
                onChange={updateForm}
                className="aesthetic-input mt-1"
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

            {selectedAppointment ? (
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-sm text-slate-600">
                <p className="font-black text-slate-950">
                  {selectedAppointment.patient.name}
                </p>
                <p>
                  {selectedAppointment.doctor.name} | {selectedAppointment.startTime}
                </p>
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
              <label className="text-sm font-bold text-slate-700">
                Subtotal
                <input
                  required
                  min="0"
                  step="0.01"
                  type="number"
                  name="subtotal"
                  value={form.subtotal}
                  onChange={updateForm}
                  className="aesthetic-input mt-1"
                />
              </label>
              <label className="text-sm font-bold text-slate-700">
                Discount
                <input
                  required
                  min="0"
                  step="0.01"
                  type="number"
                  name="totalDiscount"
                  value={form.totalDiscount}
                  onChange={updateForm}
                  className="aesthetic-input mt-1"
                />
              </label>
              <label className="text-sm font-bold text-slate-700">
                Amount paid
                <input
                  required
                  min="0"
                  step="0.01"
                  type="number"
                  name="amountPaid"
                  value={form.amountPaid}
                  onChange={updateForm}
                  className="aesthetic-input mt-1"
                />
              </label>
              <label className="text-sm font-bold text-slate-700">
                Method
                <select
                  name="method"
                  value={form.method}
                  onChange={updateForm}
                  className="aesthetic-input mt-1"
                >
                  <option value="CASH">Cash</option>
                  <option value="CARD">Card</option>
                  <option value="E_WALLET">E-wallet</option>
                  <option value="ONLINE">Online</option>
                </select>
              </label>
              <label className="text-sm font-bold text-slate-700">
                Provider
                <input
                  name="paymentProvider"
                  value={form.paymentProvider}
                  onChange={updateForm}
                  placeholder="Optional"
                  className="aesthetic-input mt-1"
                />
              </label>
              <label className="text-sm font-bold text-slate-700">
                Reference
                <input
                  name="externalReference"
                  value={form.externalReference}
                  onChange={updateForm}
                  placeholder="Optional"
                  className="aesthetic-input mt-1"
                />
              </label>
            </div>
          </div>

          <div className="mt-5 flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-4 py-3">
            <span className="text-xs font-black uppercase tracking-wide text-slate-500">
              Due
            </span>
            <span className="text-xl font-black text-slate-950">
              {money(computedDue)}
            </span>
          </div>

          <button
            disabled={saving || !form.appointmentId}
            className="primary-action mt-5 w-full"
          >
            {saving ? "Saving..." : "Save bill"}
          </button>
        </form>

        <div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-950/5">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-bold text-slate-700">
                Visit date
                <input
                  type="date"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                  className="aesthetic-input mt-1"
                />
              </label>
              <label className="text-sm font-bold text-slate-700">
                Status
                <select
                  value={status}
                  onChange={(event) => setStatus(event.target.value)}
                  className="aesthetic-input mt-1"
                >
                  <option value="">All statuses</option>
                  <option value="UNPAID">Unpaid</option>
                  <option value="PENDING_VERIFICATION">Pending verification</option>
                  <option value="VERIFIED">Verified</option>
                  <option value="REJECTED">Rejected</option>
                </select>
              </label>
            </div>
          </div>

          <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm shadow-slate-950/5">
            <div className="hidden grid-cols-[1.25fr_0.9fr_0.8fr_0.8fr_auto] gap-4 border-b border-slate-100 bg-slate-50 px-5 py-3 text-xs font-black uppercase tracking-wide text-slate-400 lg:grid">
              <span>Patient</span>
              <span>Payment</span>
              <span>Reference</span>
              <span>Status</span>
              <span className="text-right">Action</span>
            </div>

            {loading ? (
              <div className="p-6 text-sm font-semibold text-slate-500">
                Loading payment records...
              </div>
            ) : payments.length === 0 ? (
              <div className="p-10 text-center text-slate-500">
                No payment records match these filters.
              </div>
            ) : (
              payments.map((payment) => {
                const isRejecting = rejectingPaymentId === payment.id;

                return (
                  <article
                    key={payment.id}
                    className="border-b border-slate-100 last:border-b-0"
                  >
                    <div className="grid gap-4 px-5 py-4 lg:grid-cols-[1.25fr_0.9fr_0.8fr_0.8fr_auto] lg:items-center">
                      <div>
                        <p className="font-black text-slate-950">
                          {payment.appointment.patient.name}
                        </p>
                        <p className="mt-1 text-sm text-slate-500">
                          {payment.appointment.doctor.name} |{" "}
                          {payment.appointment.startTime}
                        </p>
                      </div>

                      <div>
                        <p className="font-black text-slate-950">
                          {money(payment.amountPaid)}
                        </p>
                        <p className="text-sm text-slate-500">
                          due {money(payment.amountDue)}
                        </p>
                      </div>

                      <div className="text-sm text-slate-600">
                        <p className="font-bold text-slate-950">
                          {methodLabel(payment.method)}
                        </p>
                        <p>
                          {payment.externalReference || payment.paymentProvider || "None"}
                        </p>
                      </div>

                      <div>
                        <span
                          className={`inline-flex rounded-full border px-3 py-1 text-xs font-black uppercase ${statusTone(payment.status)}`}
                        >
                          {formatStatus(payment.status)}
                        </span>
                      </div>

                      <div className="flex justify-start gap-2 lg:justify-end">
                        {payment.status === "PENDING_VERIFICATION" ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectingPaymentId(
                                  isRejecting ? "" : payment.id,
                                );
                                setRejectionReason("");
                              }}
                              className="rounded-xl border border-red-200 bg-white px-3 py-2 text-sm font-black text-red-700 hover:bg-red-50"
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              onClick={() => review(payment.id, "VERIFIED")}
                              className="rounded-xl bg-emerald-700 px-3 py-2 text-sm font-black text-white hover:bg-emerald-800"
                            >
                              Verify
                            </button>
                          </>
                        ) : (
                          <span className="text-sm font-bold text-slate-400">
                            No action
                          </span>
                        )}
                      </div>
                    </div>

                    {payment.rejectionReason ? (
                      <div className="border-t border-red-100 bg-red-50 px-5 py-3 text-sm font-semibold text-red-700">
                        {payment.rejectionReason}
                      </div>
                    ) : null}

                    {isRejecting ? (
                      <div className="grid gap-3 border-t border-red-100 bg-red-50 px-5 py-4 sm:grid-cols-[1fr_auto]">
                        <label className="text-sm font-bold text-red-800">
                          Rejection reason
                          <input
                            value={rejectionReason}
                            onChange={(event) =>
                              setRejectionReason(event.target.value)
                            }
                            className="mt-1 w-full rounded-xl border border-red-200 bg-white px-4 py-3 text-slate-950 outline-none focus:ring-4 focus:ring-red-100"
                            placeholder="Example: reference number does not match"
                          />
                        </label>
                        <div className="flex items-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setRejectingPaymentId("");
                              setRejectionReason("");
                            }}
                            className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-black text-slate-700"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              review(payment.id, "REJECTED", rejectionReason)
                            }
                            className="rounded-xl bg-red-700 px-4 py-3 text-sm font-black text-white"
                          >
                            Confirm reject
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </article>
                );
              })
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
