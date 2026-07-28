import { useCallback, useEffect, useState } from "react";
import { getApiError } from "../../services/api.js";
import {
  assignAppointmentQueue,
  getStaffAppointments,
  getStaffDoctors,
  processStaffAppointment,
} from "../../services/staffService.js";
import { getLocalDateText } from "../../utils/date.js";

const today = getLocalDateText();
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

export function StaffAppointmentsPage() {
  const [appointments, setAppointments] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [filters, setFilters] = useState({
    date: today,
    doctorId: "",
    status: "",
  });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadAppointments = useCallback(async () => {
    setError("");
    try {
      setAppointments(
        await getStaffAppointments({
          ...(filters.date ? { date: filters.date } : {}),
          ...(filters.doctorId ? { doctorId: filters.doctorId } : {}),
          ...(filters.status ? { status: filters.status } : {}),
        }),
      );
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }, [filters.date, filters.doctorId, filters.status]);

  useEffect(() => {
    getStaffDoctors().then(setDoctors).catch((requestError) => setError(getApiError(requestError)));
  }, []);

  useEffect(() => {
    loadAppointments();
  }, [loadAppointments]);

  async function process(appointmentId, status) {
    let cancellationReason = "";
    if (status === "CANCELLED") {
      cancellationReason = window.prompt("Enter the cancellation reason:") ?? "";
      if (cancellationReason.trim().length < 3) return;
    }
    setError("");
    try {
      await processStaffAppointment(appointmentId, {
        status,
        cancellationReason,
      });
      setMessage(`Appointment marked ${status.toLowerCase().replaceAll("_", " ")}.`);
      await loadAppointments();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  async function assignQueue(appointmentId) {
    setError("");
    try {
      const queue = await assignAppointmentQueue(appointmentId);
      setMessage(`Queue number ${queue.queueNumber} assigned.`);
      await loadAppointments();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  return (
    <section>
      <h1 className="text-3xl font-bold text-slate-900">
        Appointment processing
      </h1>
      <p className="mt-2 text-slate-600">
        Confirm requests, check patients in, and send them to the queue.
      </p>
      {message ? <div className="mt-5 rounded-xl bg-emerald-50 p-3 text-emerald-700">{message}</div> : null}
      {error ? <div className="mt-5 rounded-xl bg-red-50 p-3 text-red-700">{error}</div> : null}

      <div className="mt-6 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-3">
        <input type="date" value={filters.date} onChange={(event) => setFilters((current) => ({ ...current, date: event.target.value }))} className="rounded-xl border border-slate-300 px-3 py-2" />
        <select value={filters.doctorId} onChange={(event) => setFilters((current) => ({ ...current, doctorId: event.target.value }))} className="rounded-xl border border-slate-300 px-3 py-2">
          <option value="">All doctors</option>
          {doctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
        </select>
        <select value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))} className="rounded-xl border border-slate-300 px-3 py-2">
          <option value="">All statuses</option>
          {statuses.map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}
        </select>
      </div>

      <div className="mt-5 grid gap-4">
        {appointments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">No appointments match these filters.</div>
        ) : appointments.map((appointment) => (
          <article key={appointment.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-lg font-bold text-slate-900">{appointment.patient.name}</p>
                <p className="text-sm text-slate-500">{appointment.patient.contactNumber} | {appointment.source.replaceAll("_", " ")}</p>
                <p className="mt-2 font-medium text-slate-700">{appointment.startTime} - {appointment.endTime} | {appointment.doctor.name}</p>
                {appointment.queue ? <p className="mt-1 text-sm text-cyan-700">Queue #{appointment.queue.queueNumber} ({appointment.queue.status})</p> : null}
              </div>
              <span className="rounded-full bg-cyan-50 px-3 py-1 text-sm font-semibold text-cyan-800">{appointment.status.replaceAll("_", " ")}</span>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {appointment.status === "PENDING" ? <button type="button" onClick={() => process(appointment.id, "CONFIRMED")} className="rounded-lg bg-cyan-700 px-3 py-2 text-sm font-semibold text-white">Confirm</button> : null}
              {appointment.status === "CONFIRMED" ? <button type="button" onClick={() => process(appointment.id, "CHECKED_IN")} className="rounded-lg bg-cyan-700 px-3 py-2 text-sm font-semibold text-white">Check in</button> : null}
              {["CONFIRMED", "CHECKED_IN"].includes(appointment.status) && !appointment.queue ? <button type="button" onClick={() => assignQueue(appointment.id)} className="rounded-lg border border-cyan-700 px-3 py-2 text-sm font-semibold text-cyan-700">Assign queue</button> : null}
              {["PENDING", "CONFIRMED", "CHECKED_IN"].includes(appointment.status) ? <button type="button" onClick={() => process(appointment.id, "CANCELLED")} className="rounded-lg border border-red-300 px-3 py-2 text-sm font-semibold text-red-600">Cancel</button> : null}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
