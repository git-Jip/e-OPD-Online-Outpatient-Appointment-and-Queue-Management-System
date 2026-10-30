import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Pager } from "../../components/common/Pager.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { AppointmentVisitStatus } from "../../components/appointments/AppointmentVisitState.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import {
  getStaffAppointmentsPage,
  getStaffDoctors,
  processStaffAppointment,
} from "../../services/staffService.js";
import {
  getAppointmentCheckInWindow,
  getHospitalDateText,
} from "../../utils/appointmentCheckInWindow.js";

const today = getHospitalDateText();

const appointmentsPerPage = 10;
const statuses = [
  "PENDING", "REJECTED", "CONFIRMED", "CHECKED_IN", "IN_QUEUE",
  "IN_CONSULTATION", "COMPLETED", "CANCELLED", "NO_SHOW", "EXPIRED",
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
  const [loading, setLoading] = useState(true);
  const [cursor, setCursor] = useState(null);
  const [cursorHistory, setCursorHistory] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [appliedPatient, setAppliedPatient] = useState("");
  const requestId = useRef(0);
  const [listFilters, setListFilters] = useState({
    specialization: "ALL",
    source: "ALL",
    patient: "",
  });

  const loadAppointments = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const result = await getStaffAppointmentsPage({
        ...(filters.date ? { date: filters.date } : {}),
        ...(filters.doctorId ? { doctorId: filters.doctorId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(listFilters.specialization !== "ALL"
          ? { specialization: listFilters.specialization }
          : {}),
        ...(listFilters.source !== "ALL" ? { source: listFilters.source } : {}),
        ...(appliedPatient ? { patient: appliedPatient } : {}),
        ...(cursor ? { cursor } : {}),
        limit: appointmentsPerPage,
      });
      if (currentRequest !== requestId.current) return;
      setAppointments(result.appointments);
      setNextCursor(result.nextCursor);
    } catch (requestError) {
      if (currentRequest === requestId.current) setError(getApiError(requestError));
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [appliedPatient, cursor, filters.date, filters.doctorId, filters.status, listFilters.source, listFilters.specialization]);

  function resetPaging() {
    setCursor(null);
    setCursorHistory([]);
  }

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
          ? appointment.bookingPath === "SCHEDULE"
            ? `Patient is waiting. Queue #${appointment.queue.queueNumber} was assigned.`
            : "Patient marked as waiting."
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

  function changeView(nextView) {
    setView(nextView);
    resetPaging();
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
          Review booked visits and completed consultations across the OPD.
        </p>
      </div>
      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div className="mt-6 flex flex-wrap gap-2 rounded-xl border border-brand-100 bg-white p-2">
        <button
          type="button"
          data-view-tab
          aria-pressed={view === "WORKLIST"}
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
          data-view-tab
          aria-pressed={view === "HISTORY"}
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

      <div className="mt-6 grid gap-3 rounded-2xl border border-hairline bg-white p-4 sm:grid-cols-2 lg:grid-cols-3">
        <label className="text-sm font-semibold text-ink">
          {view === "HISTORY" ? "History date (optional)" : "Appointment date"}
          <input type="date" max={view === "HISTORY" ? today : undefined} value={filters.date} onChange={(event) => { setFilters((current) => ({ ...current, date: event.target.value })); resetPaging(); }} className="mt-2 w-full rounded-xl border border-hairline px-3 py-2" />
        </label>
        <label className="text-sm font-semibold text-ink">
          Doctor
          <SearchableSelect value={filters.doctorId} onChange={(event) => { setFilters((current) => ({ ...current, doctorId: event.target.value })); resetPaging(); }} className="mt-2 w-full rounded-xl border border-hairline px-3 py-2">
            <option value="">All doctors</option>
            {doctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
          </SearchableSelect>
        </label>
        <label className="text-sm font-semibold text-ink">
          Specialization
          <SearchableSelect
            value={listFilters.specialization}
            onChange={(event) => {
              setListFilters((current) => ({
                ...current,
                specialization: event.target.value,
              }));
              resetPaging();
            }}
            className="mt-2 w-full rounded-xl border border-hairline px-3 py-2"
          >
            <option value="ALL">All specializations</option>
            {specializations.map((specialization) => (
              <option key={specialization} value={specialization}>
                {specialization}
              </option>
            ))}
          </SearchableSelect>
        </label>
        <label className="text-sm font-semibold text-ink">
          Booked through
          <SearchableSelect
            value={listFilters.source}
            onChange={(event) => {
              setListFilters((current) => ({
                ...current,
                source: event.target.value,
              }));
              resetPaging();
            }}
            className="mt-2 w-full rounded-xl border border-hairline px-3 py-2"
          >
            <option value="ALL">All sources</option>
            <option value="ONLINE">Online</option>
            <option value="WALK_IN">Walk-in</option>
          </SearchableSelect>
        </label>
        <label className="text-sm font-semibold text-ink">
          Status
          <SearchableSelect disabled={view === "HISTORY"} value={filters.status} onChange={(event) => { setFilters((current) => ({ ...current, status: event.target.value })); resetPaging(); }} className="mt-2 w-full rounded-xl border border-hairline px-3 py-2 disabled:bg-canvas-muted">
            {view === "HISTORY" ? <option value="COMPLETED">Completed consultations</option> : <option value="">All statuses</option>}
            {view === "WORKLIST" ? statuses.map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>) : null}
          </SearchableSelect>
        </label>
        <form onSubmit={(event) => { event.preventDefault(); setAppliedPatient(listFilters.patient.trim()); resetPaging(); }} className="text-sm font-semibold text-ink">
          <label htmlFor="staff-appointment-patient-search">Patient</label>
          <div className="mt-2 flex gap-2">
            <input id="staff-appointment-patient-search" type="search" value={listFilters.patient} onChange={(event) => setListFilters((current) => ({ ...current, patient: event.target.value }))} placeholder="Name or contact number" className="min-w-0 flex-1 rounded-xl border border-hairline px-3 py-2" />
            <button type="submit" className="quiet-action px-4">Search</button>
          </div>
        </form>
      </div>

      <p className="mt-3 text-sm font-medium text-ink-soft">
        Showing {appointments.length} {view === "HISTORY" ? "completed consultations" : "appointments"} on page {cursorHistory.length + 1}
      </p>

      <div
        className={
          view === "HISTORY" && appointments.length > 0
            ? "mt-5 divide-y divide-hairline overflow-hidden rounded-2xl border border-hairline bg-white"
            : "mt-5 grid gap-4"
        }
      >
        {view === "HISTORY" && appointments.length > 0 ? (
          <div className="hidden grid-cols-[11rem_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1.2fr)_7rem] gap-4 bg-canvas-soft/80 px-5 py-2.5 text-xs font-medium text-ink-soft md:grid">
            <span>Date and time</span>
            <span>Patient</span>
            <span>Doctor</span>
            <span>Diagnosis</span>
            <span className="text-right">Status</span>
          </div>
        ) : null}
        {loading ? (
          <div className="rounded-2xl border border-hairline bg-white p-8 text-center text-ink-soft">Loading appointments...</div>
        ) : appointments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-hairline bg-white p-8 text-center text-ink-soft">No appointments match these filters.</div>
        ) : appointments.map((appointment) => {
          /* A completed visit is a record to scan, not to act on, so it is one
           * line; the worklist keeps the card, which carries the actions. */
          if (view === "HISTORY") {
            return (
              <div
                key={appointment.id}
                className="grid items-center gap-1 px-5 py-3 text-sm md:grid-cols-[11rem_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1.2fr)_7rem] md:gap-4"
              >
                <span className="font-medium text-ink">
                  {appointment.appointmentDate} | {appointment.startTime}-{appointment.endTime}
                </span>
                <div className="min-w-0">
                  <p className="truncate font-semibold text-ink">{appointment.patient.name}</p>
                  <p className="text-xs text-ink-soft">Checkup concern: {appointment.reasonForVisit || "Not recorded"}</p>
                </div>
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
                {appointment.queue && appointment.bookingPath === "SCHEDULE" ? <p className="mt-1 text-sm text-brand-700">Queue #{appointment.queue.queueNumber} ({appointment.queue.status})</p> : null}
                {appointment.reasonForVisit ? <p className="mt-2 text-sm text-ink-soft">Checkup concern: {appointment.reasonForVisit}</p> : null}
                {view === "HISTORY" ? <p className="mt-2 rounded-lg border border-success-100 bg-success-50 px-3 py-2 text-sm font-semibold text-success-800">Diagnosis: {appointment.diagnosis || "Not recorded"}</p> : null}
              </div>
              {appointment.bookingPath === "SCHEDULE"
                ? <StatusBadge kind="appointment" status={appointment.status} />
                : <AppointmentVisitStatus appointment={appointment} audience="personnel" />}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {appointment.bookingPath === "SCHEDULE" && appointment.status === "CONFIRMED" && !appointment.queue && checkInWindow.canCheckIn ? <button type="button" onClick={() => process(appointment.id, "CHECKED_IN")} className="rounded-lg bg-brand-700 px-3 py-2 text-sm font-semibold text-white">Register patient</button> : null}
              {appointment.bookingPath === "SCHEDULE" && appointment.status === "CONFIRMED" && checkInWindow.phase === "EARLY" ? (
                <p className="rounded-lg border border-pending-200 bg-pending-50 px-3 py-2 text-sm font-semibold text-pending-800">
                  Registration opens at {checkInWindow.opensAt}, once the patient is at the clinic.
                </p>
              ) : null}
              {appointment.bookingPath === "SCHEDULE" && appointment.status === "CONFIRMED" && checkInWindow.phase === "LATE" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-pending-800">
                    The appointment arrival period ended at {checkInWindow.closesAt}. Register the patient as a walk-in for the next available position.
                  </p>
                  <Link to="/staff/walk-ins" className="rounded-lg border border-pending-300 bg-pending-50 px-3 py-2 text-sm font-semibold text-pending-900">
                    Register walk-in
                  </Link>
                </div>
              ) : null}
              {appointment.bookingPath === "SCHEDULE" && appointment.status === "CONFIRMED" && checkInWindow.phase === "OTHER_DATE" ? (
                <p className="rounded-lg border border-hairline bg-canvas-soft px-3 py-2 text-sm font-semibold text-ink-soft">
                  Register on the visit date, once the patient is at the clinic.
                </p>
              ) : null}
              {appointment.bookingPath === "APPOINTMENT" && appointment.status === "CONFIRMED" ? (
                <p className="text-sm text-ink-soft">The secretary calls the patient for the booked visit.</p>
              ) : null}
              {["CONFIRMED", "CHECKED_IN"].includes(appointment.status) ? <button type="button" onClick={() => process(appointment.id, "CANCELLED")} className="rounded-lg border border-danger-300 px-3 py-2 text-sm font-semibold text-danger-600">Cancel</button> : null}
            </div>
          </article>
          );
        })}

        {cursorHistory.length > 0 || nextCursor ? (
          <Pager
            className={
              view === "HISTORY" ? "px-5 py-3" : "rounded-2xl border border-hairline bg-white px-5 py-3"
            }
            itemName="appointments"
            page={cursorHistory.length + 1}
            hasPrevious={!loading && cursorHistory.length > 0}
            hasNext={!loading && Boolean(nextCursor)}
            onPrevious={() => {
              setCursor(cursorHistory.at(-1) ?? null);
              setCursorHistory((history) => history.slice(0, -1));
            }}
            onNext={() => {
              setCursorHistory((history) => [...history, cursor]);
              setCursor(nextCursor);
            }}
          />
        ) : null}
      </div>
    </section>
  );
}
