import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { formatDoctorName } from "../../../../shared/doctorName.js";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getDoctorAppointments, getDoctorMedicalRequests } from "../../services/doctorModuleService.js";
import { getHospitalDateText } from "../../utils/appointmentCheckInWindow.js";
import { summarizeSecretaryQueue } from "../../utils/secretaryQueueSummary.js";

const visitStatuses = new Set([
  "PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION", "COMPLETED",
]);
const documentStatuses = new Set(["PENDING", "IN_REVIEW", "READY_FOR_RELEASE"]);
const hospitalDateFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila", weekday: "long", month: "long", day: "numeric",
});
const hospitalHourFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila", hour: "numeric", hourCycle: "h23",
});

function clockTime(value) {
  if (!value) return "";
  const [hours, minutes] = value.split(":").map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

function visitLocation(appointment) {
  if (appointment.bookingPath === "APPOINTMENT") {
    const times = [appointment.startTime, appointment.endTime].filter(Boolean).map(clockTime);
    return `Appointment${times.length ? ` · ${times.join(" – ")}` : ""}`;
  }
  return `Clinic queue · No. ${appointment.queue.queueNumber}`;
}

function visitPath(appointment) {
  return appointment.bookingPath === "APPOINTMENT" ? "/doctor/appointments" : "/doctor/queue";
}

function initials(name = "") {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return [parts[0]?.[0], parts.length > 1 ? parts.at(-1)[0] : ""].join("").toUpperCase();
}

function Metric({ label, value, icon, loading }) {
  return (
    <div className="min-w-0 rounded-2xl border border-hairline bg-white p-4 sm:p-5">
      <dt className="flex items-start justify-between gap-2 text-sm text-ink-soft">
        <span>{label}</span>
        <LineIcon className="h-4 w-4 shrink-0 text-brand-700" name={icon} />
      </dt>
      <dd className="mt-4 text-3xl font-semibold tracking-tight text-ink tabular-nums">
        {loading ? (
          <><span aria-hidden="true" className="block h-9 w-12 animate-pulse rounded-lg bg-canvas-muted motion-reduce:animate-none" /><span className="sr-only">Loading</span></>
        ) : value ?? "—"}
      </dd>
    </div>
  );
}

function EmptyState({ icon, title, description }) {
  return (
    <div className="flex flex-col items-center px-5 py-8 text-center">
      <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-canvas-muted text-ink-soft"><LineIcon name={icon} /></span>
      <p className="text-sm font-semibold text-ink">{title}</p>
      {description ? <p className="mt-1 max-w-sm text-sm leading-6 text-ink-soft">{description}</p> : null}
    </div>
  );
}

function PatientFlow({ appointments, loading }) {
  const { queued, serving } = summarizeSecretaryQueue(appointments ?? []);
  const current = serving ?? queued.find((visit) => visit.queue.status === "CALLED");
  const waiting = queued.filter((visit) => visit.queue.status === "WAITING");

  return (
    <section aria-labelledby="doctor-patients-heading" className="min-w-0 overflow-hidden rounded-2xl border border-hairline bg-white">
      <div className="flex items-start gap-3 border-b border-hairline px-5 py-5 sm:px-6">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><LineIcon name="queue" /></span>
        <div>
          <h2 id="doctor-patients-heading" className="text-lg font-semibold tracking-tight text-ink">Today’s patients</h2>
          <p className="mt-1 text-sm text-ink-soft">Your current consultation and who is waiting next.</p>
        </div>
      </div>
      {appointments === null ? (
        <EmptyState icon="queue" title={loading ? "Loading patients…" : "Patient list unavailable"} description={loading ? "Getting today’s clinic activity." : "The dashboard will retry automatically."} />
      ) : (
        <>
          <div className="p-4 sm:p-6">
            <div className="rounded-xl border border-hairline bg-canvas-soft">
              {current ? (
                <div className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Current patient</p>
                    <StatusBadge kind="queue" status={current.queue.status} label={current.queue.status === "SERVING" ? "In consultation" : "Called"} />
                  </div>
                  <div className="mt-4 flex items-center gap-3">
                    <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-hairline bg-white text-sm font-semibold text-brand-800">{initials(current.patient?.name)}</span>
                    <div className="min-w-0">
                      <h3 className="text-xl font-semibold tracking-tight break-words text-ink">{current.patient?.name ?? "Patient"}</h3>
                      <p className="mt-1 text-sm text-ink-soft">{visitLocation(current)}</p>
                    </div>
                  </div>
                  <div className="mt-4 border-t border-hairline pt-4">
                    <p className="text-xs text-ink-soft">Visit concern</p>
                    <p className="mt-1 text-sm leading-6 break-words text-ink">{current.reasonForVisit || "No visit concern recorded."}</p>
                  </div>
                  <Link className="quiet-action mt-4 inline-flex min-h-11 items-center gap-3" to={visitPath(current)}>
                    {current.queue.status === "SERVING" ? "Open consultation" : "View patient"}<span aria-hidden="true">→</span>
                  </Link>
                </div>
              ) : <EmptyState icon="user" title="No consultation in progress" description="Your current patient will appear here when a consultation starts." />}
            </div>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pb-2 sm:px-6">
            <h3 className="text-sm font-semibold text-ink">Up next</h3>
            {waiting.length > 3 ? <span className="text-xs text-ink-soft">Showing 3 of {waiting.length} waiting patients</span> : null}
          </div>
          {waiting.length ? (
            <ol aria-label="Waiting patients" className="divide-y divide-hairline px-5 sm:px-6">
              {waiting.slice(0, 3).map((visit) => (
                <li key={visit.id}>
                  <Link aria-label={`Open ${visit.bookingPath === "APPOINTMENT" ? "appointments" : "clinic queue"} for ${visit.patient?.name ?? "patient"}`} className="group flex min-h-20 items-center gap-3 rounded-lg py-3 transition hover:bg-canvas-soft" to={visitPath(visit)}>
                    <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-canvas-muted text-xs font-semibold text-ink-soft">{initials(visit.patient?.name)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold break-words text-ink group-hover:text-brand-800">{visit.patient?.name ?? "Patient"}</p>
                      <p className="mt-1 text-xs leading-5 text-ink-soft">{visitLocation(visit)}</p>
                    </div>
                    <span aria-hidden="true" className="shrink-0 text-brand-700">→</span>
                  </Link>
                </li>
              ))}
            </ol>
          ) : <div className="px-5 py-6 text-sm text-ink-soft sm:px-6">No patients waiting</div>}
        </>
      )}
      <Link className="flex min-h-14 items-center justify-between gap-3 border-t border-hairline px-5 py-4 text-sm font-semibold text-brand-800 transition hover:bg-canvas-soft sm:px-6" to="/doctor/queue">Open clinic queue<span aria-hidden="true">→</span></Link>
    </section>
  );
}

function MedicalDocuments({ requests, loading }) {
  return (
    <section aria-labelledby="doctor-documents-heading" className="min-w-0 overflow-hidden rounded-2xl border border-hairline bg-white">
      <div className="border-b border-hairline p-5">
        <h2 id="doctor-documents-heading" className="text-lg font-semibold tracking-tight text-ink">Certificates &amp; Requests</h2>
        <p className="mt-1 text-sm leading-6 text-ink-soft">New requests, documents being prepared, and documents awaiting release.</p>
      </div>
      {requests === null ? (
        <EmptyState icon="document" title={loading ? "Loading documents…" : "Medical requests unavailable"} description={loading ? "Getting your medical request list." : "The dashboard will retry automatically."} />
      ) : requests.length ? (
        <ul aria-label="Documents in progress" className="divide-y divide-hairline px-5">
          {requests.slice(0, 3).map((request) => (
            <li className="py-4" key={request.id}>
              <p className="text-sm font-semibold break-words text-ink">{request.patient?.name ?? "Patient"}</p>
              <p className="mt-1 text-xs leading-5 text-ink-soft">{request.priceRule?.name ?? request.requestType.toLowerCase().replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase())}</p>
              <StatusBadge className="mt-2" kind="medicalRequest" status={request.status} label={request.status === "READY_FOR_RELEASE" ? "Document prepared" : undefined} />
            </li>
          ))}
        </ul>
      ) : <EmptyState icon="document" title="No documents in progress" description="New patient requests will appear here for preparation." />}
      <Link className="flex min-h-14 items-center justify-between gap-3 border-t border-hairline px-5 py-4 text-sm font-semibold text-brand-800 transition hover:bg-canvas-soft" to="/doctor/medical-requests">View certificates &amp; requests<span aria-hidden="true">→</span></Link>
    </section>
  );
}

export function DoctorDashboard() {
  const { user } = useAuth();
  const [overview, setOverview] = useState({ appointments: null, requests: null, failed: false, now: new Date() });
  const [refreshing, setRefreshing] = useState(true);
  const loadingRef = useRef(false);

  const loadOverview = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setRefreshing(true);
    try {
      const [visits, documents] = await Promise.allSettled([
        getDoctorAppointments({ view: "TODAY" }), getDoctorMedicalRequests(),
      ]);
      const failed = visits.status === "rejected" || documents.status === "rejected";
      setOverview({
        appointments: visits.status === "fulfilled" ? visits.value.appointments : null,
        requests: documents.status === "fulfilled" ? documents.value.requests : null,
        failed, now: new Date(),
      });
    } finally {
      loadingRef.current = false;
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") loadOverview();
    };
    const timer = window.setInterval(refreshWhenVisible, 30000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [loadOverview]);
  useRealtimeRefresh(loadOverview);

  const today = getHospitalDateText(overview.now);
  const visits = overview.appointments?.filter((visit) => visit.appointmentDate === today && visitStatuses.has(visit.status)) ?? null;
  // An ended session can still have a consultation to finish, but cannot supply waiting patients.
  const activePatients = visits?.filter((visit) => visit.status !== "COMPLETED" && visit.queue && (visit.queue.status === "SERVING" || visit.queue.session?.status !== "CLOSED")) ?? null;
  const waitingCount = activePatients?.filter((visit) => visit.queue.status === "WAITING").length ?? null;
  const completedCount = visits?.filter((visit) => visit.status === "COMPLETED").length ?? null;
  const documents = overview.requests?.filter((request) => documentStatuses.has(request.status)).sort((left, right) =>
    String(right.createdAt ?? "").localeCompare(String(left.createdAt ?? "")) || String(right.id).localeCompare(String(left.id))) ?? null;
  const hour = Number(hospitalHourFormatter.format(overview.now));
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const doctorName = formatDoctorName(user?.displayName);

  return (
    <div className="min-w-0 space-y-5 sm:space-y-6">
      <header className="rounded-3xl border border-hairline bg-card p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="font-semibold text-accent-700">Doctor workspace</span>
          <span className="text-ink-soft">{hospitalDateFormatter.format(overview.now)}</span>
        </div>
        <div className="mt-3 flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight break-words text-ink sm:text-3xl">{doctorName ? `${greeting}, ${doctorName}` : "Doctor dashboard"}</h1>
            <p className="mt-2 text-sm leading-6 text-ink-soft">Today’s patients, consultations, and medical documents at a glance.</p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link className="primary-action inline-flex min-h-11 items-center gap-3 text-sm" to="/doctor/appointments">View appointments<span aria-hidden="true">→</span></Link>
          </div>
        </div>
      </header>
      {overview.failed ? <p className="rounded-xl border border-pending-200 bg-pending-50 px-4 py-3 text-sm leading-6 text-pending-900" role="alert">Some clinic information could not be loaded. The dashboard will retry automatically.</p> : null}
      <dl aria-label="Clinic overview" className="grid grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-4">
        <Metric label="Visits today" value={visits?.length} icon="calendar" loading={refreshing && overview.appointments === null} />
        <Metric label="Waiting patients" value={waitingCount} icon="queue" loading={refreshing && overview.appointments === null} />
        <Metric label="Completed today" value={completedCount} icon="clipboard" loading={refreshing && overview.appointments === null} />
        <Metric label="Documents in progress" value={documents?.length} icon="document" loading={refreshing && overview.requests === null} />
      </dl>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] xl:gap-6">
        <PatientFlow appointments={activePatients} loading={refreshing} />
        <div className="min-w-0 space-y-5 xl:space-y-6">
          <MedicalDocuments requests={documents} loading={refreshing} />
          <section aria-labelledby="doctor-tools-heading" className="overflow-hidden rounded-2xl border border-hairline bg-white">
            <h2 id="doctor-tools-heading" className="px-5 pt-5 text-sm font-semibold text-ink">Clinic tools</h2>
            <div className="mt-2 divide-y divide-hairline px-5">
              {[
                { title: "Manage schedules", description: "Clinic hours and changes", icon: "calendar", path: "/doctor/schedules" },
                { title: "Patient records", description: "Past consultations and diagnoses", icon: "users", path: "/doctor/patients" },
              ].map((item) => (
                <Link className="flex min-h-20 items-center gap-3 py-4 transition hover:text-brand-800" key={item.path} to={item.path}>
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-canvas-soft text-brand-700"><LineIcon name={item.icon} /></span>
                  <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-ink">{item.title}</p><p className="mt-1 text-xs leading-5 text-ink-soft">{item.description}</p></div>
                  <span aria-hidden="true" className="text-brand-700">→</span>
                </Link>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
