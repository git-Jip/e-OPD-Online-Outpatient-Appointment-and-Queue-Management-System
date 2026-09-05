import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { getApiError } from "../../services/api.js";
import {
  cancelAppointment,
  getAppointments,
  getPatientPayments,
} from "../../services/patientService.js";

const cancellableStatuses = ["PENDING", "CONFIRMED", "IN_QUEUE"];
const historyTabs = [
  { label: "Patient visits", value: "VISITS" },
  { label: "Payment history", value: "PAYMENTS" },
];

function appointmentStatusTone(status) {
  const tones = {
    IN_QUEUE: "border-cyan-200 bg-cyan-50 text-cyan-800",
    CONFIRMED: "border-blue-200 bg-blue-50 text-blue-800",
    PENDING: "border-amber-200 bg-amber-50 text-amber-800",
    REJECTED: "border-red-200 bg-red-50 text-red-700",
    COMPLETED: "border-emerald-200 bg-emerald-50 text-emerald-800",
    CANCELLED: "border-red-200 bg-red-50 text-red-700",
    NO_SHOW: "border-slate-200 bg-slate-100 text-slate-600",
  };

  return tones[status] ?? "border-slate-200 bg-slate-50 text-slate-700";
}

function paymentStatusTone(status) {
  const tones = {
    VERIFIED: "border-emerald-200 bg-emerald-50 text-emerald-800",
    PENDING_VERIFICATION: "border-amber-200 bg-amber-50 text-amber-800",
    REJECTED: "border-red-200 bg-red-50 text-red-700",
    UNPAID: "border-slate-200 bg-slate-50 text-slate-700",
  };

  return tones[status] ?? tones.UNPAID;
}

function formatStatus(status) {
  return status.replaceAll("_", " ");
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

function money(value) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
  }).format(value);
}

function paymentTitle(payment) {
  if (payment.medicalRequest) {
    return formatStatus(payment.medicalRequest.requestType);
  }

  return payment.appointment ? "OPD consultation" : "OPD payment";
}

function paymentContext(payment) {
  if (payment.medicalRequest) {
    const doctor = payment.medicalRequest.doctor?.name ?? "Assigned doctor";
    return `${doctor} | Document request`;
  }

  const appointment = payment.appointment;
  if (!appointment) {
    return "Payment record";
  }

  const time =
    appointment.bookingPath === "SCHEDULE"
      ? "Clinic queue"
      : `${appointment.startTime}-${appointment.endTime}`;
  return `${appointment.doctor?.specialization ?? "OPD consultation"} | ${
    appointment.appointmentDate
  } | ${time}`;
}

function visiblePaymentProvider(provider) {
  return provider === "PayMongo" ? "" : provider;
}

export function AppointmentListPage() {
  const location = useLocation();
  const [appointments, setAppointments] = useState([]);
  const [payments, setPayments] = useState([]);
  const [activeTab, setActiveTab] = useState("VISITS");
  const [cancelId, setCancelId] = useState("");
  const [message, setMessage] = useState(location.state?.message ?? "");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const verifiedPayments = useMemo(
    () => payments.filter((payment) => payment.status === "VERIFIED"),
    [payments],
  );

  const loadHistory = useCallback(async () => {
    setError("");
    try {
      const [appointmentData, paymentData] = await Promise.all([
        getAppointments(),
        getPatientPayments(),
      ]);
      setAppointments(appointmentData);
      setPayments(paymentData);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  async function handleCancellation(appointmentId) {
    setError("");

    try {
      await cancelAppointment(appointmentId);
      setMessage("Appointment cancelled successfully.");
      setCancelId("");
      loadHistory();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  return (
    <section>
      <div className="patient-hero-card">
        <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
          Patient history
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">
          History
        </h1>
        <p className="mt-2 text-slate-600">
          Review your OPD visit records and payment records separately.
        </p>
      </div>

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div className="mt-6 flex flex-wrap gap-2">
        {historyTabs.map((tab) => {
          const selected = activeTab === tab.value;
          const count =
            tab.value === "VISITS" ? appointments.length : verifiedPayments.length;

          return (
            <button
              key={tab.value}
              type="button"
              onClick={() => setActiveTab(tab.value)}
              className={`rounded-xl border px-4 py-2 text-sm font-black transition ${
                selected
                  ? "border-cyan-600 bg-gradient-to-r from-cyan-600 to-blue-700 text-white shadow-sm shadow-blue-700/20"
                  : "border-slate-200 bg-white text-slate-600 hover:border-cyan-300 hover:text-cyan-700"
              }`}
            >
              {tab.label} ({count})
            </button>
          );
        })}
      </div>

      <div className="mt-6 grid gap-4">
        {loading ? (
          <div className="patient-empty-state">
            Loading history...
          </div>
        ) : activeTab === "VISITS" && appointments.length === 0 ? (
          <div className="patient-empty-state">
            You have no appointments yet.
          </div>
        ) : activeTab === "VISITS" ? (
          appointments.map((appointment) => (
            <article
              key={appointment.id}
              className="patient-card overflow-hidden bg-gradient-to-br from-white to-blue-50/45"
            >
              <span className="mb-5 block h-1 w-24 rounded-full bg-gradient-to-r from-cyan-500 to-blue-700" />
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
                    OPD visit
                  </p>
                  <p className="text-lg font-black text-slate-950">
                    {appointment.doctor.name}
                  </p>
                  <p className="text-sm text-slate-500">
                    {appointment.doctor.specialization}
                  </p>
                  <p className="mt-3 font-bold text-slate-700">
                    {appointment.appointmentDate} |{" "}
                    {appointment.bookingPath === "SCHEDULE"
                      ? "Clinic queue"
                      : `${appointment.startTime}-${appointment.endTime}`}
                  </p>
                  {appointment.reasonForVisit ? (
                    <p className="mt-2 text-sm text-slate-600">
                      Checkup concern: {appointment.reasonForVisit}
                    </p>
                  ) : null}
                  {appointment.diagnosis ? (
                    <p className="mt-2 rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
                      Diagnosis: {appointment.diagnosis}
                    </p>
                  ) : null}
                  {appointment.rejectionReason ? (
                    <p className="mt-2 text-sm font-semibold text-red-700">
                      Rejection: {appointment.rejectionReason}
                    </p>
                  ) : null}
                </div>
                <span className={`rounded-full border px-3 py-1 text-sm font-bold ${appointmentStatusTone(appointment.status)}`}>
                  {formatStatus(appointment.status)}
                </span>
              </div>

              {appointment.queue ? (
                <div className="mt-4 inline-flex items-center gap-3 rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-3 shadow-sm shadow-cyan-900/5">
                  <span className="text-xs font-black uppercase tracking-wide text-cyan-800">
                    Queue number
                  </span>
                  <span className="text-2xl font-black text-slate-950">
                    {appointment.queue.queueNumber}
                  </span>
                </div>
              ) : null}

              {cancellableStatuses.includes(appointment.status) ? (
                cancelId === appointment.id ? (
                  <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 shadow-sm shadow-slate-950/5">
                    <p className="text-sm font-semibold text-slate-700">
                      Cancel this appointment?
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleCancellation(appointment.id)}
                        className="rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white shadow-sm shadow-red-600/15 disabled:opacity-50"
                      >
                        Confirm cancellation
                      </button>
                      <button
                        type="button"
                        onClick={() => setCancelId("")}
                        className="quiet-action"
                      >
                        Keep appointment
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setCancelId(appointment.id)}
                    className="mt-4 text-sm font-bold text-red-600 hover:underline"
                  >
                    Cancel appointment
                  </button>
                )
              ) : null}
            </article>
          ))
        ) : verifiedPayments.length === 0 ? (
          <div className="patient-empty-state">
            You have no verified payment records yet.
          </div>
        ) : (
          verifiedPayments.map((payment) => {
            const provider = visiblePaymentProvider(payment.paymentProvider);

            return (
              <article
                key={payment.id}
                className="patient-card overflow-hidden bg-gradient-to-br from-white to-emerald-50/45"
              >
                <span className="mb-5 block h-1 w-24 rounded-full bg-gradient-to-r from-emerald-500 to-cyan-600" />
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
                      OPD payment
                    </p>
                    <p className="text-lg font-black text-slate-950">
                      {paymentTitle(payment)}
                    </p>
                    <p className="text-sm text-slate-500">
                      {paymentContext(payment)}
                    </p>
                  </div>
                  <span className={`rounded-full border px-3 py-1 text-sm font-bold ${paymentStatusTone(payment.status)}`}>
                    {formatStatus(payment.status)}
                  </span>
                </div>

                <dl className="mt-4 grid gap-3 rounded-xl border border-emerald-100 bg-white/80 p-4 text-sm shadow-sm shadow-emerald-900/5 sm:grid-cols-3">
                  <div>
                    <dt className="font-semibold text-slate-400">Amount due</dt>
                    <dd className="mt-1 font-black text-slate-950">
                      {money(payment.amountDue)}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-400">
                      Amount paid
                    </dt>
                    <dd className="mt-1 font-black text-slate-950">
                      {money(payment.amountPaid)}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-400">Method</dt>
                    <dd className="mt-1 font-black text-slate-950">
                      {methodLabel(payment.method)}
                    </dd>
                  </div>
                </dl>

                {payment.paidAt ||
                payment.paymentProvider ||
                payment.externalReference ? (
                  <div className="mt-4 rounded-xl border border-cyan-100 bg-cyan-50/70 p-4 text-sm font-semibold text-slate-700">
                    {payment.paidAt ? (
                      <p>
                        Paid on {new Date(payment.paidAt).toLocaleString()}
                      </p>
                    ) : null}
                    {provider ? <p>Provider: {provider}</p> : null}
                    {payment.externalReference ? (
                      <p>Reference: {payment.externalReference}</p>
                    ) : null}
                  </div>
                ) : null}

                {payment.rejectionReason ? (
                  <p className="mt-3 text-sm font-semibold text-red-700">
                    {payment.rejectionReason}
                  </p>
                ) : null}
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
