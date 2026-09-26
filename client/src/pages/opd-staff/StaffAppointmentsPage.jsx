import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import {
  getStaffAppointments,
  getStaffDoctors,
  processStaffAppointment,
} from "../../services/staffService.js";
import {
  getAppointmentCheckInWindow,
  getHospitalDateText,
} from "../../utils/appointmentCheckInWindow.js";

const today = getHospitalDateText();
const statuses = [
  "PENDING",
  "REJECTED",
  "CONFIRMED",
  "CHECKED_IN",
  "IN_QUEUE",
  "IN_CONSULTATION",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
  "EXPIRED",
];

export function StaffAppointmentsPage() {
  const [appointments, setAppointments] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [view, setView] = useState("WORKLIST");
  const [filters, setFilters] = useState({
    date: today,
    doctorId: "",
    status: "",
  });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [currentTime, setCurrentTime] = useState(() => new Date());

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

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useRealtimeRefresh(loadAppointments);

  async function process(appointmentId, status) {
    let cancellationReason = "";
    if (status === "CANCELLED") {
      cancellationReason =
        window.prompt("Enter the cancellation reason:") ?? "";
      if (cancellationReason.trim().length < 3) return;
    }
    setError("");
    try {
      const appointment = await processStaffAppointment(appointmentId, {
        status,
        cancellationReason,
      });
      setMessage(
        status === "CHECKED_IN"
          ? `Patient checked in. Queue #${appointment.queue.queueNumber} was assigned.`
          : `Appointment marked ${status.toLowerCase().replaceAll("_", " ")}.`,
      );
      await loadAppointments();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  function changeView(nextView) {
    setView(nextView);
    setFilters((current) => ({
      ...current,
      date: nextView === "HISTORY" ? "" : today,
      status: nextView === "HISTORY" ? "COMPLETED" : "",
    }));
  }

  return (
    <section>
      <div className="module-hero-card">
        <p className="text-xs font-black uppercase tracking-[0.2em] text-brand-300">
          OPD staff
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-white">
          Appointment processing
        </h1>
        <p className="mt-2 text-slate-300">
          Monitor requests, check in confirmed patients, and review completed consultations across the OPD.
        </p>
      </div>
      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div className="mt-6 flex flex-wrap gap-2 rounded-xl border border-brand-100 bg-white p-2 shadow-sm shadow-brand-950/5">
        <button
          type="button"
          onClick={() => changeView("WORKLIST")}
          className={`rounded-lg px-4 py-2 text-sm font-black transition ${
            view === "WORKLIST"
              ? "bg-brand-700 text-white shadow-sm shadow-brand-700/20"
              : "text-slate-600 hover:bg-brand-50 hover:text-brand-800"
          }`}
        >
          Appointment worklist
        </button>
        <button
          type="button"
          onClick={() => changeView("HISTORY")}
          className={`rounded-lg px-4 py-2 text-sm font-black transition ${
            view === "HISTORY"
              ? "bg-brand-700 text-white shadow-sm shadow-brand-700/20"
              : "text-slate-600 hover:bg-brand-50 hover:text-brand-800"
          }`}
        >
          Completed consultation history
        </button>
      </div>

      <div className="mt-6 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-3">
        <label className="text-sm font-bold text-slate-700">
          {view === "HISTORY" ? "History date (optional)" : "Appointment date"}
          <input type="date" max={view === "HISTORY" ? today : undefined} value={filters.date} onChange={(event) => setFilters((current) => ({ ...current, date: event.target.value }))} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2" />
        </label>
        <select value={filters.doctorId} onChange={(event) => setFilters((current) => ({ ...current, doctorId: event.target.value }))} className="rounded-xl border border-slate-300 px-3 py-2">
          <option value="">All doctors</option>
          {doctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
        </select>
        <select disabled={view === "HISTORY"} value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))} className="rounded-xl border border-slate-300 px-3 py-2 disabled:bg-slate-100 disabled:text-slate-500">
          {view === "HISTORY" ? <option value="COMPLETED">Completed consultations</option> : <option value="">All statuses</option>}
          {view === "WORKLIST" ? statuses.map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>) : null}
        </select>
      </div>

      <div className="mt-5 grid gap-4">
        {appointments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">No appointments match these filters.</div>
        ) : appointments.map((appointment) => {
          const checkInWindow = getAppointmentCheckInWindow(
            appointment,
            currentTime,
          );

          return (
          <article key={appointment.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-lg font-bold text-ink-soft">{appointment.patient.name}</p>
                <p className="text-sm text-slate-500">{appointment.patient.contactNumber} | {appointment.source.replaceAll("_", " ")}</p>
                <p className="mt-2 font-medium text-slate-700">{appointment.appointmentDate} | {appointment.startTime} - {appointment.endTime} | {appointment.doctor.name}</p>
                {appointment.queue ? <p className="mt-1 text-sm text-brand-700">Queue #{appointment.queue.queueNumber} ({appointment.queue.status})</p> : null}
                {appointment.reasonForVisit ? <p className="mt-2 text-sm text-slate-600">Checkup concern: {appointment.reasonForVisit}</p> : null}
                {view === "HISTORY" ? <p className="mt-2 rounded-lg border border-success-100 bg-success-50 px-3 py-2 text-sm font-semibold text-success-800">Diagnosis: {appointment.diagnosis || "Not recorded"}</p> : null}
              </div>
              <span className="rounded-full bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-800">{appointment.status.replaceAll("_", " ")}</span>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {appointment.status === "CONFIRMED" && checkInWindow.canCheckIn ? <button type="button" onClick={() => process(appointment.id, "CHECKED_IN")} className="rounded-lg bg-brand-700 px-3 py-2 text-sm font-semibold text-white">Check in and issue queue</button> : null}
              {appointment.status === "CONFIRMED" && checkInWindow.phase === "EARLY" ? (
                <p className="rounded-lg border border-pending-200 bg-pending-50 px-3 py-2 text-sm font-semibold text-pending-800">
                  Check-in opens at {checkInWindow.opensAt}, 30 minutes before the appointment.
                </p>
              ) : null}
              {appointment.status === "CONFIRMED" && checkInWindow.phase === "LATE" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-pending-800">
                    The reserved check-in window ended at {checkInWindow.closesAt}. Register the patient as a walk-in for the next available position.
                  </p>
                  <Link to="/staff/walk-ins" className="rounded-lg border border-pending-300 bg-pending-50 px-3 py-2 text-sm font-semibold text-pending-900">
                    Register walk-in
                  </Link>
                </div>
              ) : null}
              {appointment.status === "CONFIRMED" && checkInWindow.phase === "OTHER_DATE" ? (
                <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-600">
                  Check-in is available on the appointment date.
                </p>
              ) : null}
              {["CONFIRMED", "CHECKED_IN"].includes(appointment.status) ? <button type="button" onClick={() => process(appointment.id, "CANCELLED")} className="rounded-lg border border-danger-300 px-3 py-2 text-sm font-semibold text-danger-600">Cancel</button> : null}
            </div>
          </article>
          );
        })}
      </div>
    </section>
  );
}
