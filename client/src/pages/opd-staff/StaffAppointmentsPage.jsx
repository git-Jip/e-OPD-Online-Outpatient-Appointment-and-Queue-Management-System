import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { AppointmentDatePicker } from "../../components/appointments/AppointmentDatePicker.jsx";
import { Pager } from "../../components/common/Pager.jsx";
import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import { getStaffAppointmentsPage, getStaffDoctors, getStaffQueueMonitor, getStaffVisitDates } from "../../services/staffService.js";
import { formatLongDate, getHospitalDateText } from "../../utils/date.js";
import { formatStatusLabel } from "../../utils/statusTone.js";
import { StaffClinicQueue } from "./StaffClinicQueue.jsx";

const pageSize = 10;
const activeStatuses = ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"];
const historyStatuses = ["COMPLETED", "CANCELLED", "NO_SHOW", "REJECTED", "EXPIRED"];
const fieldClass = "mt-1.5 w-full min-w-0 rounded-lg border border-hairline bg-white px-3 py-2.5 text-sm font-normal text-ink";

function timeLabel(value) {
  if (!value) return "—";
  const [hour, minute] = value.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour >= 12 ? "PM" : "AM"}`;
}

function visitTime(visit) {
  return visit.bookingPath === "SCHEDULE" ? "By schedule" : `${timeLabel(visit.startTime)} – ${timeLabel(visit.endTime)}`;
}

function VisitStatus({ visit }) {
  if (historyStatuses.includes(visit.status) || visit.status === "PENDING") return <StatusBadge kind="appointment" status={visit.status} />;
  if (visit.status === "IN_CONSULTATION" || visit.queue?.status === "SERVING") return <StatusBadge kind="appointment" status="IN_CONSULTATION" label="In consultation" />;
  if (visit.queue?.status === "CALLED") return <StatusBadge kind="queue" status="CALLED" label="Called" />;
  return <StatusBadge kind="appointment" status="CONFIRMED" label="Booked" />;
}

function Detail({ label, children }) {
  return <div className="min-w-0"><dt className="text-xs text-ink-soft">{label}</dt><dd className="mt-1 break-words text-sm leading-6 text-ink">{children || "Not recorded"}</dd></div>;
}

export function StaffAppointmentsPage() {
  const [today, setToday] = useState(getHospitalDateText);
  const todayRef = useRef(today);
  const [query, setQuery] = useState(() => ({
    view: "APPOINTMENTS", date: getHospitalDateText(), doctorId: "", specialization: "",
    patient: "", source: "", status: "", bookingPath: "", cursor: null, cursors: [],
  }));
  const [search, setSearch] = useState("");
  const [moreFilters, setMoreFilters] = useState(false);
  const [data, setData] = useState({ key: "", appointments: [], sessions: [], dates: [], nextCursor: null });
  const [doctors, setDoctors] = useState([]);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const requestId = useRef(0);
  const inFlight = useRef(null);
  const dataKey = JSON.stringify(query);
  const initialLoading = data.key !== dataKey;

  const loadData = useCallback(async () => {
    if (inFlight.current?.key === dataKey) return;
    const request = { key: dataKey, id: ++requestId.current };
    inFlight.current = request;
    try {
      const common = {
        ...(query.date ? { date: query.date } : {}),
        ...(query.doctorId ? { doctorId: query.doctorId } : {}),
        ...(query.specialization ? { specialization: query.specialization } : {}),
      };
      const [result, availableDoctors, dates] = await Promise.all([
        query.view === "QUEUE" ? getStaffQueueMonitor(common) : getStaffAppointmentsPage({
          ...common, view: query.view === "HISTORY" ? "HISTORY" : "ACTIVE",
          ...(query.view === "APPOINTMENTS" ? { bookingPath: "APPOINTMENT" } : query.bookingPath ? { bookingPath: query.bookingPath } : {}),
          ...(query.patient ? { patient: query.patient } : {}), ...(query.source ? { source: query.source } : {}),
          ...(query.status ? { status: query.status } : {}), ...(query.cursor ? { cursor: query.cursor } : {}), limit: pageSize,
        }),
        getStaffDoctors(),
        getStaffVisitDates({
          view: query.view, ...(query.doctorId ? { doctorId: query.doctorId } : {}),
          ...(query.specialization ? { specialization: query.specialization } : {}),
          ...(query.patient ? { patient: query.patient } : {}),
          ...(query.view !== "QUEUE" ? {
            ...(query.source ? { source: query.source } : {}), ...(query.status ? { status: query.status } : {}),
            ...(query.bookingPath ? { bookingPath: query.bookingPath } : {}),
          } : {}),
        }),
      ]);
      if (request.id !== requestId.current) return;
      setData({ key: dataKey, appointments: result.appointments ?? [], sessions: result.sessions ?? [], dates, nextCursor: result.nextCursor ?? null });
      setSelected((current) => {
        if (!current) return null;
        const stillVisible = current.type === "queue"
          ? result.sessions?.some((session) => session.id === current.session.id && (session.currentPatient?.id === current.entry.id || session.entries.some((entry) => entry.id === current.entry.id)))
          : result.appointments?.some((visit) => visit.id === current.visit.id);
        return stillVisible ? current : null;
      });
      setDoctors(availableDoctors);
      setError("");
    } catch (requestError) {
      if (request.id === requestId.current) setError(getApiError(requestError));
    } finally {
      if (inFlight.current === request) inFlight.current = null;
    }
  }, [dataKey, query]);

  useEffect(() => {
    loadData();
    const interval = window.setInterval(loadData, 15000);
    function resume() { if (document.visibilityState === "visible") loadData(); }
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", resume);
      requestId.current += 1;
      inFlight.current = null;
    };
  }, [loadData]);
  useRealtimeRefresh(loadData);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery((current) => current.patient === search.trim() ? current : { ...current, patient: search.trim(), cursor: null, cursors: [] });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    function updateDay() {
      const next = getHospitalDateText();
      const previous = todayRef.current;
      if (next === previous) return;
      todayRef.current = next;
      setToday(next);
      setQuery((current) => current.date === previous && current.view !== "HISTORY" ? { ...current, date: next, cursor: null, cursors: [] } : current);
    }
    const interval = window.setInterval(updateDay, 30000);
    window.addEventListener("focus", updateDay);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", updateDay); };
  }, []);

  const specializations = useMemo(() => [...new Set(doctors.map((doctor) => doctor.specialization).filter(Boolean))].sort(), [doctors]);
  const matchingDoctors = doctors.filter((doctor) => !query.specialization || doctor.specialization === query.specialization);
  const visitDates = new Set(initialLoading ? [] : data.dates.filter((date) => query.view !== "HISTORY" || date <= today));

  function updateFilter(name, value) {
    setSelected(null);
    setQuery((current) => ({ ...current, [name]: value, ...(name === "specialization" ? { doctorId: "" } : {}), cursor: null, cursors: [] }));
  }

  function changeView(view) {
    if (view === query.view) return;
    setSelected(null);
    setQuery((current) => ({ ...current, view, date: view === "HISTORY" ? "" : current.view === "HISTORY" ? today : current.date,
      status: "", source: "", bookingPath: "", cursor: null, cursors: [] }));
  }

  const selectedSession = selected?.type === "queue" ? data.sessions.find((session) => session.id === selected.session.id) : null;
  const selectedEntry = selectedSession?.entries.find((entry) => entry.id === selected.entry.id)
    ?? (selectedSession?.currentPatient && selectedSession.currentPatient.id === selected?.entry?.id ? selectedSession.currentPatient : null);
  const selectedVisit = selected?.type === "queue"
    ? selectedEntry && { bookingPath: "SCHEDULE", ...selectedEntry.appointment, patient: selectedEntry.patient, doctor: selectedSession.doctor, queue: selectedEntry }
    : data.appointments.find((visit) => visit.id === selected?.visit?.id);
  const selectedQueue = selectedEntry ?? selectedVisit?.queue;

  return (
    <section className="min-w-0 space-y-6">
      <header className="flex items-start gap-4">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-brand-100 bg-brand-50 text-brand-800"><LineIcon name="calendar" /></span>
        <div><p className="text-xs font-semibold uppercase tracking-widest text-brand-800">OPD monitoring</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-ink">Visits &amp; Queue</h1>
          <p className="mt-2 text-sm leading-6 text-ink-soft">Follow appointments and clinic queues across the OPD.</p>
        </div>
      </header>

      <div className="min-w-0 rounded-xl border border-hairline bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline p-4">
          <div className="flex max-w-full flex-wrap gap-1 rounded-xl bg-canvas-soft p-1" aria-label="Visit views">
            {[["APPOINTMENTS", "Appointments"], ["QUEUE", "Clinic queue"], ["HISTORY", "History"]].map(([value, label]) => (
              <button key={value} type="button" data-view-tab aria-pressed={query.view === value} onClick={() => changeView(value)}
                className={`min-h-11 rounded-lg px-4 py-2 text-sm font-medium transition ${query.view === value ? "bg-brand-800 text-white shadow-sm" : "text-ink-soft hover:bg-white hover:text-ink"}`}>{label}</button>
            ))}
          </div>
        </div>

        <div className={`grid min-w-0 gap-3 p-4 md:grid-cols-2 ${query.view === "HISTORY" ? "xl:grid-cols-[minmax(12rem,1.2fr)_10rem_repeat(3,minmax(9rem,1fr))]" : "xl:grid-cols-[minmax(12rem,1.2fr)_10rem_minmax(10rem,1fr)_minmax(11rem,1.1fr)]"}`}>
          <label className="min-w-0 text-xs font-medium text-ink-soft">Patient
            <span className="relative mt-1.5 block"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="pointer-events-none absolute left-3 top-3 h-4 w-4"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></svg>
              <input aria-label="Search patients" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name" className="w-full min-w-0 rounded-lg border border-hairline py-2.5 pl-9 pr-3 text-sm font-normal text-ink" />
            </span>
          </label>
          <div className="min-w-0 text-xs font-medium text-ink-soft">
            <p>{query.view === "HISTORY" ? "Visit date (optional)" : "Visit date"}</p>
            <AppointmentDatePicker value={query.date} bookedDates={visitDates} dateLabel="Visit date"
              dateHint={initialLoading ? error ? "Visit dates unavailable. Use Try again to reload." : "Checking visit dates..." : "Only dates with matching visits can be selected."}
              onChange={(event) => updateFilter("date", event.target.value)} />
            {query.view === "HISTORY" && query.date ? <button type="button" onClick={() => updateFilter("date", "")} className="mt-1 text-xs font-medium text-brand-800 underline">Clear date</button> : null}
          </div>
          {query.view === "HISTORY" ? <label className="min-w-0 text-xs font-medium text-ink-soft">Visit type
            <SearchableSelect value={query.bookingPath} onChange={(event) => updateFilter("bookingPath", event.target.value)} className={fieldClass}><option value="">All visits</option><option value="APPOINTMENT">By appointment</option><option value="SCHEDULE">By schedule</option></SearchableSelect>
          </label> : null}
          <label className="min-w-0 text-xs font-medium text-ink-soft">Specialization
            <SearchableSelect value={query.specialization} onChange={(event) => updateFilter("specialization", event.target.value)} className={fieldClass}>
              <option value="">All specializations</option>{specializations.map((value) => <option key={value} value={value}>{value}</option>)}
            </SearchableSelect>
          </label>
          <label className="min-w-0 text-xs font-medium text-ink-soft">Doctor
            <SearchableSelect value={query.doctorId} onChange={(event) => updateFilter("doctorId", event.target.value)} className={fieldClass}>
              <option value="">All doctors</option>{matchingDoctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
            </SearchableSelect>
          </label>
        </div>

        {query.view !== "QUEUE" ? <div className="px-4 pb-4">
          <button type="button" aria-expanded={moreFilters} aria-controls="staff-visit-extra-filters" onClick={() => setMoreFilters((value) => !value)} className="rounded-md px-1 py-1.5 text-xs font-medium text-brand-800 hover:bg-canvas-soft">{moreFilters ? "Fewer filters" : "More filters"}{query.source || query.status ? " · Applied" : ""}</button>
          {moreFilters ? <div id="staff-visit-extra-filters" className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="min-w-0 text-xs font-medium text-ink-soft">Booked through<SearchableSelect value={query.source} onChange={(event) => updateFilter("source", event.target.value)} className={fieldClass}><option value="">All sources</option><option value="ONLINE">Online</option><option value="WALK_IN">Walk-in</option></SearchableSelect></label>
            <label className="min-w-0 text-xs font-medium text-ink-soft">Status<SearchableSelect value={query.status} onChange={(event) => updateFilter("status", event.target.value)} className={fieldClass}><option value="">All status</option>{(query.view === "HISTORY" ? historyStatuses : activeStatuses).map((status) => <option key={status} value={status}>{status === "CONFIRMED" ? "Booked" : formatStatusLabel(status)}</option>)}</SearchableSelect></label>
          </div> : null}
        </div> : null}
      </div>

      {error ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-pending-200 bg-pending-50 p-4 text-sm text-pending-800"><p>{data.key === dataKey ? "Live updates paused. Showing the last available information." : "Unable to load this view."} {error}</p><button type="button" onClick={loadData} className="quiet-action shrink-0">Try again</button></div> : null}

      {initialLoading ? (!error ? <div role="status" className="rounded-xl border border-hairline bg-white px-5 py-12 text-center text-sm text-ink-soft">Loading {query.view === "QUEUE" ? "clinic queues" : "visits"}…</div> : null) : query.view === "QUEUE" ? (
        <StaffClinicQueue sessions={data.sessions} doctors={doctors} doctorId={query.doctorId} specialization={query.specialization} patientSearch={query.patient} date={query.date} today={today}
          onDoctorSelect={(id) => updateFilter("doctorId", id)} onOpenEntry={(entry, session) => setSelected({ type: "queue", entry, session })} />
      ) : (
        <div className="min-w-0 overflow-hidden rounded-xl border border-hairline bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-5 py-4"><h2 className="text-base font-semibold text-ink">{query.view === "HISTORY" ? "Visit history" : "Booked appointments"}</h2><span className="text-xs text-ink-soft">View only</span></div>
          {!data.appointments.length ? <div className="px-5 py-12 text-center"><LineIcon name="calendar" className="mx-auto h-6 w-6 text-ink-soft" /><p className="mt-4 font-medium text-ink">{query.view === "HISTORY" ? "No past visits found" : "No booked appointments found"}</p><p className="mt-2 text-sm text-ink-soft">Try another date, doctor, or patient search.</p></div> : <div className="max-w-full overflow-x-auto">
            <table className="w-full min-w-[42rem] table-fixed text-left text-sm">
              <caption className="sr-only">{query.view === "HISTORY" ? "Visit history" : "Booked appointments"}. Select a patient to view details.</caption>
              <thead className="border-b border-hairline bg-canvas-soft/70 text-xs font-medium text-ink-soft"><tr><th scope="col" className="w-[23%] px-5 py-3">{query.view === "HISTORY" ? "Date / visit type" : "Booked time"}</th><th scope="col" className="w-[30%] px-5 py-3">Patient</th><th scope="col" className="w-[28%] px-5 py-3">Doctor</th><th scope="col" className="w-[19%] px-5 py-3">Status</th></tr></thead>
              <tbody className="divide-y divide-hairline">{data.appointments.map((visit) => <tr key={visit.id} className="cursor-pointer hover:bg-canvas-soft/70" onClick={() => setSelected({ visit })}>
                <td className="px-5 py-4 align-top"><p className="font-medium text-ink">{query.view === "HISTORY" ? formatLongDate(visit.appointmentDate) : visitTime(visit)}</p><p className="mt-1 text-xs text-ink-soft">{query.view === "HISTORY" ? `${visit.bookingPath === "APPOINTMENT" ? "By appointment · " : ""}${visitTime(visit)}` : formatLongDate(visit.appointmentDate)}</p></td>
                <td className="px-5 py-3 align-top"><button type="button" aria-label={`View visit for ${visit.patient.name}`} onClick={(event) => { event.stopPropagation(); setSelected({ visit }); }} className="min-h-11 w-full rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-700"><span className="block break-words font-semibold text-ink">{visit.patient.name}</span><span className="mt-1 block break-words text-xs text-ink-soft">{visit.patient.contactNumber || "No contact recorded"}</span></button></td>
                <td className="px-5 py-4 align-top"><p className="break-words text-ink">{visit.doctor.name}</p><p className="mt-1 break-words text-xs text-ink-soft">{visit.doctor.specialization}</p></td>
                <td className="px-5 py-4 align-top"><VisitStatus visit={visit} /></td>
              </tr>)}</tbody>
            </table>
          </div>}
          {query.cursors.length || data.nextCursor ? <Pager itemName="visits" page={query.cursors.length + 1} hasPrevious={query.cursors.length > 0} hasNext={Boolean(data.nextCursor)} className="border-t border-hairline px-5 py-3"
            onPrevious={() => setQuery((current) => ({ ...current, cursor: current.cursors.at(-1) ?? null, cursors: current.cursors.slice(0, -1) }))}
            onNext={() => setQuery((current) => ({ ...current, cursor: data.nextCursor, cursors: [...current.cursors, current.cursor] }))} /> : null}
        </div>
      )}

      <FormDialog open={Boolean(selectedVisit)} onClose={() => setSelected(null)} title="Visit details" description="OPD staff can view this visit. Clinic actions are handled by the doctor and secretary." scrollBody maxWidthClassName="max-w-2xl">
        {selectedVisit ? <dl className="grid gap-x-6 gap-y-5 p-1 sm:grid-cols-2">
          <Detail label="Patient">{selectedVisit.patient?.name}</Detail><Detail label="Contact number">{selectedVisit.patient?.contactNumber}</Detail>
          <Detail label="Doctor">{selectedVisit.doctor?.name}</Detail><Detail label="Specialization">{selectedVisit.doctor?.specialization}</Detail>
          <Detail label="Visit date">{formatLongDate(selectedVisit.appointmentDate || selectedSession?.queueDate)}</Detail>
          <Detail label={selectedVisit.bookingPath === "SCHEDULE" ? "Queue number" : "Booked time"}>{selectedVisit.bookingPath === "SCHEDULE" ? selectedQueue?.queueNumber : visitTime(selectedVisit)}</Detail>
          <Detail label="Clinic room">{selectedVisit.doctor?.roomNumber}</Detail>
          <Detail label="Status">{selected?.type === "queue" ? <StatusBadge kind="queue" status={selectedQueue.status} /> : <VisitStatus visit={selectedVisit} />}</Detail>
          <Detail label="Booked through">{selectedVisit.source === "WALK_IN" ? "Walk-in" : "Online"}</Detail>
          <Detail label="Priority">{selectedQueue?.priority ? `${formatStatusLabel(selectedQueue.priority.category)} · ${formatStatusLabel(selectedQueue.priority.status)}` : selectedVisit.priority ? `${formatStatusLabel(selectedVisit.priority.category)} · ${formatStatusLabel(selectedVisit.priority.status)}` : "Regular"}</Detail>
          <div className="sm:col-span-2"><Detail label="Reason for visit">{selectedVisit.reasonForVisit}</Detail></div>
          {selectedVisit.diagnosis ? <div className="sm:col-span-2"><Detail label="Diagnosis">{selectedVisit.diagnosis}</Detail></div> : null}
          {selectedVisit.cancellationReason ? <div className="sm:col-span-2"><Detail label="Cancellation reason">{selectedVisit.cancellationReason}</Detail></div> : null}
        </dl> : null}
      </FormDialog>
    </section>
  );
}
