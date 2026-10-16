import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Pager } from "../../components/common/Pager.jsx";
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

/* Completed visits are read in bulk, so the history is paged. */
const appointmentsPerPage = 10;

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
  const [page, setPage] = useState(1);
  /* Narrowing applied to the rows already fetched. The date, doctor and
   * status go to the server; specialization, source and the patient term only
   * decide which of the returned rows are worth reading. */
  const [listFilters, setListFilters] = useState({
    specialization: "ALL",
    source: "ALL",
    patient: "",
  });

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

  const specializations = useMemo(
    () =>
      Array.from(
        new Set(doctors.map((doctor) => doctor.specialization).filter(Boolean)),
      ).sort((left, right) => left.localeCompare(right)),
    [doctors],
  );

  const filteredAppointments = useMemo(() => {
    const term = listFilters.patient.trim().toLowerCase();

    return appointments.filter((appointment) => {
      if (
        listFilters.specialization !== "ALL" &&
        appointment.doctor.specialization !== listFilters.specialization
      ) {
        return false;
      }

      if (
        listFilters.source !== "ALL" &&
        appointment.source !== listFilters.source
      ) {
        return false;
      }

      return (
        !term ||
        `${appointment.patient.name} ${appointment.patient.contactNumber ?? ""}`
          .toLowerCase()
          .includes(term)
      );
    });
  }, [appointments, listFilters]);

  const pageCount = Math.max(
    1,
    Math.ceil(filteredAppointments.length / appointmentsPerPage),
  );
  /* A filter can shorten the list under the open page, so the shown page is
   * clamped rather than left blank. */
  const currentPage = Math.min(page, pageCount);
  const pagedAppointments = filteredAppointments.slice(
    (currentPage - 1) * appointmentsPerPage,
    currentPage * appointmentsPerPage,
  );

  useEffect(() => {
    setPage(1);
  }, [view, filters.date, filters.doctorId, filters.status, listFilters]);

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
      <div className="staff-hero-card">
        <p className="text-sm font-semibold text-(--hero-eyebrow)">
          OPD staff
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Appointment processing
        </h1>
        <p className="mt-2 text-(--hero-body)">
          Monitor requests, check in confirmed patients, and review completed consultations across the OPD.
        </p>
      </div>
      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div className="mt-6 flex flex-wrap gap-2 rounded-xl border border-brand-100 bg-white p-2">
        <button
          type="button"
          onClick={() => changeView("WORKLIST")}
          className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
            view === "WORKLIST"
              ? "bg-accent-cta text-white"
              : "text-ink-soft hover:bg-brand-50 hover:text-brand-800"
          }`}
        >
          Appointment worklist
        </button>
        <button
          type="button"
          onClick={() => changeView("HISTORY")}
          className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
            view === "HISTORY"
              ? "bg-accent-cta text-white"
              : "text-ink-soft hover:bg-brand-50 hover:text-brand-800"
          }`}
        >
          Completed consultation history
        </button>
      </div>

      <div className="mt-6 grid gap-3 rounded-2xl border border-hairline bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm font-semibold text-ink">
          {view === "HISTORY" ? "History date (optional)" : "Appointment date"}
          <input type="date" max={view === "HISTORY" ? today : undefined} value={filters.date} onChange={(event) => setFilters((current) => ({ ...current, date: event.target.value }))} className="mt-2 w-full rounded-xl border border-hairline px-3 py-2" />
        </label>
        <label className="text-sm font-semibold text-ink">
          Specialization
          <select
            value={listFilters.specialization}
            onChange={(event) =>
              setListFilters((current) => ({
                ...current,
                specialization: event.target.value,
              }))
            }
            className="mt-2 w-full rounded-xl border border-hairline px-3 py-2"
          >
            <option value="ALL">All specializations</option>
            {specializations.map((specialization) => (
              <option key={specialization} value={specialization}>
                {specialization}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-semibold text-ink">
          Booked through
          <select
            value={listFilters.source}
            onChange={(event) =>
              setListFilters((current) => ({
                ...current,
                source: event.target.value,
              }))
            }
            className="mt-2 w-full rounded-xl border border-hairline px-3 py-2"
          >
            <option value="ALL">All sources</option>
            <option value="ONLINE">Online</option>
            <option value="WALK_IN">Walk-in</option>
          </select>
        </label>
        <label className="text-sm font-semibold text-ink">
          Patient
          <input
            type="search"
            value={listFilters.patient}
            onChange={(event) =>
              setListFilters((current) => ({
                ...current,
                patient: event.target.value,
              }))
            }
            placeholder="Name or contact number"
            className="mt-2 w-full rounded-xl border border-hairline px-3 py-2"
          />
        </label>
      </div>

      <p className="mt-3 text-sm font-medium text-ink-soft">
        {filteredAppointments.length}
        {filteredAppointments.length === appointments.length
          ? ""
          : ` of ${appointments.length}`}{" "}
        {view === "HISTORY" ? "completed consultations" : "appointments"}
      </p>

      <div
        className={
          view === "HISTORY" && filteredAppointments.length > 0
            ? "mt-5 divide-y divide-hairline overflow-hidden rounded-2xl border border-hairline bg-white"
            : "mt-5 grid gap-4"
        }
      >
        {view === "HISTORY" && filteredAppointments.length > 0 ? (
          <div className="hidden grid-cols-[11rem_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1.2fr)_7rem] gap-4 bg-canvas-soft/80 px-5 py-2.5 text-xs font-medium text-ink-soft md:grid">
            <span>Date and time</span>
            <span>Patient</span>
            <span>Doctor</span>
            <span>Diagnosis</span>
            <span className="text-right">Status</span>
          </div>
        ) : null}
        {filteredAppointments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-hairline bg-white p-8 text-center text-ink-soft">No appointments match these filters.</div>
        ) : pagedAppointments.map((appointment) => {
          /* A completed visit is a record to scan, not to act on, so it is one
           * line; the worklist keeps the card, which carries the actions. */
          if (view === "HISTORY") {
            return (
              <div
                key={appointment.id}
                title={`Checkup concern: ${appointment.reasonForVisit || "Not recorded"}`}
                className="grid items-center gap-1 px-5 py-3 text-sm md:grid-cols-[11rem_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1.2fr)_7rem] md:gap-4"
              >
                <span className="font-medium text-ink">
                  {appointment.appointmentDate} | {appointment.startTime}-{appointment.endTime}
                </span>
                <span className="truncate font-semibold text-ink">
                  {appointment.patient.name}
                </span>
                <span className="truncate text-ink-soft">
                  {appointment.doctor.name}
                </span>
                <span className="truncate text-ink-soft">
                  {appointment.diagnosis || "Diagnosis not recorded"}
                </span>
                <span className="justify-self-start rounded-full bg-success-50 px-3 py-1 text-xs font-semibold text-success-800 md:justify-self-end">
                  {appointment.status.replaceAll("_", " ")}
                </span>
              </div>
            );
          }

          const checkInWindow = getAppointmentCheckInWindow(
            appointment,
            currentTime,
          );

          return (
          <article key={appointment.id} className="rounded-2xl border border-hairline bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-lg font-semibold text-ink-soft">{appointment.patient.name}</p>
                <p className="text-sm text-ink-soft">{appointment.patient.contactNumber} | {appointment.source.replaceAll("_", " ")}</p>
                <p className="mt-2 font-medium text-ink">{appointment.appointmentDate} | {appointment.startTime} - {appointment.endTime} | {appointment.doctor.name}</p>
                {appointment.queue ? <p className="mt-1 text-sm text-brand-700">Queue #{appointment.queue.queueNumber} ({appointment.queue.status})</p> : null}
                {appointment.reasonForVisit ? <p className="mt-2 text-sm text-ink-soft">Checkup concern: {appointment.reasonForVisit}</p> : null}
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
                <p className="rounded-lg border border-hairline bg-canvas-soft px-3 py-2 text-sm font-semibold text-ink-soft">
                  Check-in is available on the appointment date.
                </p>
              ) : null}
              {["CONFIRMED", "CHECKED_IN"].includes(appointment.status) ? <button type="button" onClick={() => process(appointment.id, "CANCELLED")} className="rounded-lg border border-danger-300 px-3 py-2 text-sm font-semibold text-danger-600">Cancel</button> : null}
            </div>
          </article>
          );
        })}

        {filteredAppointments.length > appointmentsPerPage ? (
          <Pager
            className={
              view === "HISTORY" ? "px-5 py-3" : "rounded-2xl border border-hairline bg-white px-5 py-3"
            }
            itemName="appointments"
            page={currentPage}
            pageCount={pageCount}
            hasPrevious={currentPage > 1}
            hasNext={currentPage < pageCount}
            onPrevious={() => setPage(currentPage - 1)}
            onNext={() => setPage(currentPage + 1)}
          />
        ) : null}
      </div>
    </section>
  );
}
