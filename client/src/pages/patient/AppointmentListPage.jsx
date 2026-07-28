import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { getApiError } from "../../services/api.js";
import {
  cancelAppointment,
  getAppointments,
} from "../../services/patientService.js";

const cancellableStatuses = ["PENDING", "CONFIRMED", "IN_QUEUE"];

function statusTone(status) {
  const tones = {
    IN_QUEUE: "border-cyan-200 bg-cyan-50 text-cyan-800",
    CONFIRMED: "border-blue-200 bg-blue-50 text-blue-800",
    PENDING: "border-amber-200 bg-amber-50 text-amber-800",
    COMPLETED: "border-emerald-200 bg-emerald-50 text-emerald-800",
    CANCELLED: "border-red-200 bg-red-50 text-red-700",
    NO_SHOW: "border-slate-200 bg-slate-100 text-slate-600",
  };

  return tones[status] ?? "border-slate-200 bg-slate-50 text-slate-700";
}

export function AppointmentListPage() {
  const location = useLocation();
  const [appointments, setAppointments] = useState([]);
  const [cancelId, setCancelId] = useState("");
  const [message, setMessage] = useState(location.state?.message ?? "");
  const [error, setError] = useState("");

  function loadAppointments() {
    getAppointments()
      .then(setAppointments)
      .catch((requestError) => setError(getApiError(requestError)));
  }

  useEffect(loadAppointments, []);

  async function handleCancellation(appointmentId) {
    setError("");

    try {
      await cancelAppointment(appointmentId);
      setMessage("Appointment cancelled successfully.");
      setCancelId("");
      loadAppointments();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  return (
    <section>
      <div className="section-card">
        <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
          Patient visits
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">
          My appointments
        </h1>
        <p className="mt-2 text-slate-600">
          Track pending, confirmed, completed, and cancelled visits.
        </p>
      </div>

      {message ? <div className="status-success mt-5">{message}</div> : null}
      {error ? <div className="status-error mt-5">{error}</div> : null}

      <div className="mt-6 grid gap-4">
        {appointments.length === 0 ? (
          <div className="rounded-xl border border-dashed border-cyan-200 bg-white p-8 text-center text-slate-500 shadow-sm shadow-slate-950/5">
            You have no appointments yet.
          </div>
        ) : (
          appointments.map((appointment) => (
            <article
              key={appointment.id}
              className="patient-card overflow-hidden"
            >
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
                    {appointment.appointmentDate} | {appointment.startTime}-
                    {appointment.endTime}
                  </p>
                  {appointment.reasonForVisit ? (
                    <p className="mt-2 text-sm text-slate-600">
                      {appointment.reasonForVisit}
                    </p>
                  ) : null}
                </div>
                <span className={`rounded-full border px-3 py-1 text-sm font-bold ${statusTone(appointment.status)}`}>
                  {appointment.status.replaceAll("_", " ")}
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
        )}
      </div>
    </section>
  );
}
