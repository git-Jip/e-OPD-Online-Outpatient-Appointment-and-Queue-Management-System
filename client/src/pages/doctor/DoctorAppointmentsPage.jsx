import { useCallback, useEffect, useState } from "react";
import { getApiError } from "../../services/api.js";
import {
  cancelDoctorAppointment,
  getDoctorAppointments,
} from "../../services/doctorModuleService.js";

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

export function DoctorAppointmentsPage() {
  const [appointments, setAppointments] = useState([]);
  const [summary, setSummary] = useState({ total: 0 });
  const [date, setDate] = useState("");
  const [status, setStatus] = useState("");
  const [cancelId, setCancelId] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadAppointments = useCallback(async () => {
    setError("");
    try {
      const result = await getDoctorAppointments({
        ...(date ? { date } : {}),
        ...(status ? { status } : {}),
      });
      setAppointments(result.appointments);
      setSummary(result.summary);
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }, [date, status]);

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
      <h1 className="text-3xl font-bold text-slate-900">
        Appointment monitoring
      </h1>
      <p className="mt-2 text-slate-600">
        Review your patient list, queue status, and appointment state.
      </p>

      {message ? (
        <div className="mt-5 rounded-xl bg-emerald-50 p-3 text-emerald-700">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="mt-5 rounded-xl bg-red-50 p-3 text-red-700">
          {error}
        </div>
      ) : null}

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-sm text-slate-500">Matching appointments</p>
          <p className="mt-1 text-3xl font-bold text-cyan-800">
            {summary.total}
          </p>
        </div>
        <label className="rounded-2xl border border-slate-200 bg-white p-4 text-sm font-medium text-slate-700 shadow-sm">
          Appointment date
          <input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2"
          />
        </label>
        <label className="rounded-2xl border border-slate-200 bg-white p-4 text-sm font-medium text-slate-700 shadow-sm">
          Status
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2"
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
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
            No appointments match these filters.
          </div>
        ) : (
          appointments.map((appointment) => (
            <article
              key={appointment.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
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
                  <div className="mt-4 rounded-xl bg-red-50 p-4">
                    <label className="block text-sm font-medium text-slate-700">
                      Reason for doctor cancellation
                      <textarea
                        rows="2"
                        maxLength="500"
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
                      />
                    </label>
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        disabled={reason.trim().length < 3}
                        onClick={() => handleCancellation(appointment.id)}
                        className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        Confirm cancellation
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCancelId("");
                          setReason("");
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm"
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
