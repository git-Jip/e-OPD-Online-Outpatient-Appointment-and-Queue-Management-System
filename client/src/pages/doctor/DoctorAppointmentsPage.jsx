import { useCallback, useEffect, useState } from "react";
import { getApiError } from "../../services/api.js";
import {
  cancelDoctorAppointment,
  getDoctorAppointments,
} from "../../services/doctorModuleService.js";
import { getLocalDateText } from "../../utils/date.js";

const statuses = [
  "PENDING",
  "CONFIRMED",
  "CHECKED_IN",
  "IN_QUEUE",
  "IN_CONSULTATION",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
];
const cancellable = ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE"];
const today = getLocalDateText();

export function DoctorAppointmentsPage({
  headerEyebrow = "Doctor workspace",
  headerTitle = "Appointment monitoring",
  headerDescription = "Review your patient list, queue status, and appointment state.",
  headerClassName = "section-card",
  defaultDate = "",
  showSecretaryViews = false,
} = {}) {
  const [appointments, setAppointments] = useState([]);
  const [summary, setSummary] = useState({ total: 0 });
  const [view, setView] = useState(showSecretaryViews ? "TODAY" : "FILTERS");
  const [date, setDate] = useState(defaultDate);
  const [status, setStatus] = useState("");
  const [cancelId, setCancelId] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadAppointments = useCallback(async () => {
    setError("");
    try {
      const result = await getDoctorAppointments({
        ...(view === "HISTORY" ? { view: "HISTORY" } : {}),
        ...(view !== "HISTORY" && date ? { date } : {}),
        ...(status ? { status } : {}),
      });
      setAppointments(result.appointments);
      setSummary(result.summary);
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }, [date, status, view]);

  useEffect(() => {
    loadAppointments();
  }, [loadAppointments]);

  async function handleCancellation(appointmentId) {
    setError("");
    setMessage("");
    try {
      await cancelDoctorAppointment(appointmentId, reason);
      setMessage("Appointment cancelled and the patient was notified.");
      setCancelId("");
      setReason("");
      await loadAppointments();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  return (
    <section>
      <div className={headerClassName}>
        <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
          {headerEyebrow}
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">
          {headerTitle}
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600 sm:text-base">
          {headerDescription}
        </p>
      </div>

      {message ? (
        <div className="status-success mt-5">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="status-error mt-5">
          {error}
        </div>
      ) : null}

      {showSecretaryViews ? (
        <div className="mt-6 flex flex-wrap gap-2 rounded-xl border border-cyan-100 bg-white p-2 shadow-sm shadow-cyan-950/5">
          <button
            type="button"
            onClick={() => {
              setView("TODAY");
              setDate(today);
            }}
            className={`rounded-lg px-4 py-2 text-sm font-black transition ${
              view === "TODAY"
                ? "bg-cyan-700 text-white shadow-sm shadow-cyan-700/20"
                : "text-slate-600 hover:bg-cyan-50 hover:text-cyan-800"
            }`}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setView("HISTORY")}
            className={`rounded-lg px-4 py-2 text-sm font-black transition ${
              view === "HISTORY"
                ? "bg-cyan-700 text-white shadow-sm shadow-cyan-700/20"
                : "text-slate-600 hover:bg-cyan-50 hover:text-cyan-800"
            }`}
          >
            Appointment history
          </button>
        </div>
      ) : null}

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-cyan-100 bg-gradient-to-br from-cyan-50 to-white p-5 shadow-sm shadow-cyan-950/5">
          <p className="text-xs font-black uppercase tracking-wide text-cyan-700">
            {view === "HISTORY" ? "History records" : "Matching appointments"}
          </p>
          <p className="mt-1 text-3xl font-black text-cyan-900">
            {summary.total}
          </p>
        </div>
        <label className="rounded-xl border border-slate-200 bg-white p-4 text-sm font-bold text-slate-700 shadow-sm shadow-slate-950/5">
          Appointment date
          <input
            type="date"
            disabled={view === "HISTORY"}
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
              if (showSecretaryViews) {
                setView("FILTERS");
              }
            }}
            className="aesthetic-input mt-2 py-2.5 disabled:bg-slate-100 disabled:text-slate-400"
          />
        </label>
        <label className="rounded-xl border border-slate-200 bg-white p-4 text-sm font-bold text-slate-700 shadow-sm shadow-slate-950/5">
          Status
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="aesthetic-input mt-2 py-2.5"
          >
            <option value="">All statuses</option>
            {statuses.map((item) => (
              <option key={item} value={item}>
                {item.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-6 grid gap-4">
        {appointments.length === 0 ? (
          <div className="patient-empty-state">
            No appointments match these filters.
          </div>
        ) : (
          appointments.map((appointment) => (
            <article
              key={appointment.id}
              className="rounded-xl border border-cyan-100 bg-gradient-to-br from-white to-cyan-50/35 p-5 shadow-sm shadow-cyan-950/5 transition hover:-translate-y-0.5 hover:border-cyan-300"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-lg font-bold text-slate-900">
                    {appointment.patient.name}
                  </p>
                  <p className="text-sm text-slate-500">
                    {appointment.patient.contactNumber} |{" "}
                    {appointment.patient.email}
                  </p>
                  <p className="mt-3 font-medium text-slate-700">
                    {appointment.appointmentDate} | {appointment.startTime} -{" "}
                    {appointment.endTime}
                  </p>
                  <p className="mt-1 text-sm text-slate-500">
                    {appointment.source.replaceAll("_", " ")}
                    {appointment.queue
                      ? ` | Queue #${appointment.queue.queueNumber} (${appointment.queue.status})`
                      : ""}
                  </p>
                  {appointment.reasonForVisit ? (
                    <p className="mt-2 text-sm text-slate-600">
                      Reason: {appointment.reasonForVisit}
                    </p>
                  ) : null}
                  {appointment.cancellationReason ? (
                    <p className="mt-2 text-sm text-red-600">
                      Cancellation: {appointment.cancellationReason}
                    </p>
                  ) : null}
                </div>
                <span className="rounded-full bg-cyan-50 px-3 py-1 text-sm font-semibold text-cyan-800">
                  {appointment.status.replaceAll("_", " ")}
                </span>
              </div>

              {cancellable.includes(appointment.status) ? (
                cancelId === appointment.id ? (
                  <div className="mt-4 rounded-xl border border-red-100 bg-red-50/80 p-4">
                    <p className="text-sm font-black text-red-900">
                      Cancel this appointment
                    </p>
                    <p className="mt-1 text-sm leading-6 text-red-700">
                      This cancels only this patient&apos;s appointment and
                      sends them a notification.
                    </p>
                    <label className="block text-sm font-medium text-slate-700">
                      Note for patient (optional)
                      <textarea
                        rows="2"
                        maxLength="500"
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        className="aesthetic-input mt-2"
                      />
                    </label>
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleCancellation(appointment.id)}
                        className="rounded-xl bg-red-600 px-4 py-2 text-sm font-black text-white shadow-sm shadow-red-700/20 transition hover:bg-red-700"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCancelId("");
                          setReason("");
                        }}
                        className="quiet-action px-4 py-2 text-sm"
                      >
                        Keep appointment
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setCancelId(appointment.id)}
                    className="mt-4 text-sm font-semibold text-red-600 hover:underline"
                  >
                    Cancel appointment
                  </button>
                )
              ) : null}
            </article>
          ))
        )}
      </div>
    </section>
  );
}
