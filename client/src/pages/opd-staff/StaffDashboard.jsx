import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getReportsPage } from "../../services/operationsService.js";
import { getStaffAppointmentsPage, getStaffPatientSummary } from "../../services/staffService.js";
import { getHospitalDateText } from "../../utils/appointmentCheckInWindow.js";

const visitStatuses = ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION", "COMPLETED"];
const intakeStatuses = new Set(["PENDING", "CONFIRMED", "CHECKED_IN"]);
const reportLabels = {
  APPOINTMENTS: "Appointments", QUEUE: "Queue", PAYMENTS: "Payments",
  DOCTOR_SCHEDULES: "Doctor schedules", PATIENT_VISITS: "Completed patient visits",
};
const reportStateLabels = { GENERATING: "Preparing", READY: "Ready", FAILED: "Failed" };
const dateFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Singapore", weekday: "long", month: "long", day: "numeric",
});
const hourFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Singapore", hour: "numeric", hourCycle: "h23",
});
const reportDateFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Singapore", month: "short", day: "numeric", year: "numeric",
  hour: "numeric", minute: "2-digit",
});

function clockTime(value) {
  if (!value) return "—";
  const [hours, minutes] = value.split(":").map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

function reportDate(value) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? reportDateFormatter.format(date) : "Date not recorded";
}

function Metric({ label, value, icon, detail, loading }) {
  return (
    <div className="min-w-0 rounded-2xl border border-hairline bg-white p-4 sm:p-5">
      <dt className="flex items-start justify-between gap-2 text-sm text-ink-soft">
        <span>{label}</span>
        <LineIcon name={icon} className="h-4 w-4 shrink-0 text-brand-700" />
      </dt>
      <dd className="mt-4 text-3xl font-semibold tracking-tight text-ink tabular-nums">
        {loading ? (
          <>
            <span aria-hidden="true" className="block h-9 w-12 animate-pulse rounded-lg bg-canvas-muted motion-reduce:animate-none" />
            <span className="sr-only">Loading</span>
          </>
        ) : value === null ? "—" : value.toLocaleString("en-PH")}
      </dd>
      {detail ? <dd className="mt-2 text-xs leading-5 text-ink-soft">{detail}</dd> : null}
    </div>
  );
}

function EmptyState({ icon, title, detail }) {
  return (
    <div className="flex flex-col items-center px-5 py-8 text-center">
      <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-canvas-muted text-ink-soft"><LineIcon name={icon} /></span>
      <p className="text-sm font-semibold text-ink">{title}</p>
      <p className="mt-1 max-w-sm text-sm leading-6 text-ink-soft">{detail}</p>
    </div>
  );
}

function IntakeVisits({ visits, loading }) {
  return (
    <section aria-labelledby="staff-intake-heading" className="min-w-0 overflow-hidden rounded-2xl border border-hairline bg-white">
      <div className="flex items-start gap-3 border-b border-hairline p-5 sm:px-6">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><LineIcon name="users" /></span>
        <div>
          <h2 id="staff-intake-heading" className="text-lg font-semibold tracking-tight text-ink">Appointment intake</h2>
          <p className="mt-1 text-sm text-ink-soft">Visit details for patient registration and intake.</p>
        </div>
      </div>
      {visits === null ? (
        <EmptyState icon="calendar" title={loading ? "Loading visits…" : "Visit information unavailable"} detail={loading ? "Getting visits for the selected clinic date." : "We’ll try again automatically."} />
      ) : visits.length ? (
        <>
          {visits.length > 5 ? <p className="px-5 pt-4 text-xs text-ink-soft sm:px-6">Showing the first 5 intake visits</p> : null}
          <ol aria-label="Visits awaiting intake" className="divide-y divide-hairline px-5 sm:px-6">
            {visits.slice(0, 5).map((visit) => (
              <li key={visit.id} className="py-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="min-w-0 text-base font-semibold break-words text-ink">{visit.patient.name}</h3>
                  {visit.status === "CHECKED_IN" ? <StatusBadge kind="appointment" status={visit.status} label="Waiting" /> : visit.status === "PENDING" ? <StatusBadge kind="appointment" status={visit.status} label="Pending" /> : null}
                </div>
                <p className="mt-2 text-sm leading-6 break-words text-ink-soft">{visit.doctor.name}{visit.doctor.roomNumber ? ` · Room ${visit.doctor.roomNumber}` : ""}</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <span className="font-semibold text-brand-800">{clockTime(visit.startTime)} – {clockTime(visit.endTime)}</span>
                  <span className="text-ink-soft">{visit.source === "WALK_IN" ? "Walk-in" : "Online"}</span>
                </div>
              </li>
            ))}
          </ol>
        </>
      ) : <EmptyState icon="calendar" title="No visits awaiting intake" detail="Visits for registration and intake will appear here." />}
      <Link to="/staff/appointments" className="flex min-h-14 items-center justify-between gap-3 border-t border-hairline px-5 py-4 text-sm font-semibold text-brand-800 transition hover:bg-canvas-soft sm:px-6">
        Open appointments<span aria-hidden="true">→</span>
      </Link>
    </section>
  );
}

function StaffReports({ reports, loading }) {
  return (
    <section aria-labelledby="staff-reports-heading" className="min-w-0 overflow-hidden rounded-2xl border border-hairline bg-white">
      <div className="border-b border-hairline p-5">
        <h2 id="staff-reports-heading" className="text-lg font-semibold tracking-tight text-ink">Your reports</h2>
        <p className="mt-1 text-sm leading-6 text-ink-soft">Your report history across all dates.</p>
      </div>
      {reports === null ? (
        <EmptyState icon="chart" title={loading ? "Loading reports…" : "Report information unavailable"} detail={loading ? "Getting your latest report records." : "We’ll try again automatically."} />
      ) : reports.length ? (
        <ul aria-label="Recent reports" className="divide-y divide-hairline px-5">
          {reports.slice(0, 3).map((report) => (
            <li key={report.id} className="py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-brand-800">{report.format}</p>
                <StatusBadge kind="report" status={report.status} label={reportStateLabels[report.status] ?? "Unknown"} />
              </div>
              <p className="mt-2 text-sm font-semibold break-words text-ink">{reportLabels[report.type] ?? "Operational report"}</p>
              <time className="mt-1 block text-xs leading-5 text-ink-soft" dateTime={report.createdAt}>{reportDate(report.createdAt)}</time>
            </li>
          ))}
        </ul>
      ) : <EmptyState icon="chart" title="No reports generated" detail="Your generated report records will appear here." />}
      <Link to="/staff/reports" className="flex min-h-14 items-center justify-between gap-3 border-t border-hairline px-5 py-4 text-sm font-semibold text-brand-800 transition hover:bg-canvas-soft">
        Open reports<span aria-hidden="true">→</span>
      </Link>
    </section>
  );
}

export function StaffDashboard() {
  const { user } = useAuth();
  const [dashboardDate, setDashboardDate] = useState(() => getHospitalDateText());
  const [data, setData] = useState(null);
  const loaderRef = useRef(null);
  const refresh = useCallback(() => loaderRef.current?.(), []);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    async function loadDashboard() {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const [visits, reports, patients] = await Promise.allSettled([
          getStaffAppointmentsPage({ date: dashboardDate, limit: 1, summary: "true" }),
          getReportsPage({ limit: 3, summary: "true" }),
          getStaffPatientSummary(),
        ]);
        // A superseded date must never replace the currently selected date.
        if (active) setData({ date: dashboardDate, visits, reports, patients, now: new Date() });
      } finally {
        inFlight = false;
      }
    }
    loaderRef.current = loadDashboard;
    loadDashboard();
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") loadDashboard();
    };
    const timer = window.setInterval(refreshWhenVisible, 15000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      if (loaderRef.current === loadDashboard) loaderRef.current = null;
    };
  }, [dashboardDate]);
  useRealtimeRefresh(refresh);

  const current = data?.date === dashboardDate ? data : null;
  const loading = current === null;
  const visitSummary = current?.visits.status === "fulfilled" ? current.visits.value.summary : null;
  const counts = visitSummary?.counts ?? null;
  const visits = counts ? visitStatuses.reduce((sum, status) => sum + (counts[status] ?? 0), 0) : null;
  const inQueue = counts ? counts.IN_QUEUE ?? 0 : null;
  const totalPatients = current?.patients.status === "fulfilled" && Number.isSafeInteger(current.patients.value.totalPatients)
    ? current.patients.value.totalPatients : null;
  const worklist = visitSummary?.worklist?.filter((visit) => visit.appointmentDate === dashboardDate && intakeStatuses.has(visit.status)).sort((left, right) => (left.startTime ?? "").localeCompare(right.startTime ?? "") || left.id.localeCompare(right.id)) ?? null;
  const reportPage = current?.reports.status === "fulfilled" ? current.reports.value : null;
  const readyReports = Number.isSafeInteger(reportPage?.summary?.readyCount) ? reportPage.summary.readyCount : null;
  const reports = reportPage?.reports ? [...reportPage.reports].sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id)) : null;
  const failed = current && [current.visits, current.reports, current.patients].some(source => source.status === "rejected");
  const now = data?.now ?? new Date();
  const hour = Number(hourFormatter.format(now));
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const firstName = user?.firstName || user?.displayName?.split(/\s+/)[0];

  return (
    <div className="min-w-0 space-y-5 sm:space-y-6">
      <header className="rounded-3xl border border-hairline bg-card p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="font-semibold text-accent-700">OPD staff workspace</span>
          <span className="text-ink-soft">{dateFormatter.format(now)}</span>
        </div>
        <div className="mt-3 flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight break-words text-ink sm:text-3xl">{firstName ? `${greeting}, ${firstName}.` : "OPD staff dashboard"}</h1>
            <p className="mt-2 text-sm leading-6 text-ink-soft">Patient registration, visit intake, and reports in one place.</p>
          </div>
          <Link to="/staff/walk-ins" className="primary-action inline-flex min-h-11 shrink-0 items-center gap-3 self-start text-sm xl:self-auto">
            Register walk-in<span aria-hidden="true">→</span>
          </Link>
        </div>
      </header>
      <section aria-labelledby="staff-clinic-activity-heading" className="flex flex-col gap-4 rounded-2xl border border-hairline bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="staff-clinic-activity-heading" className="text-sm font-semibold text-ink">Clinic activity</h2>
          <p className="mt-1 text-xs leading-5 text-ink-soft">Visit totals follow the selected clinic date.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 text-xs text-ink-soft">
            Clinic date
            <input type="date" value={dashboardDate} onChange={(event) => setDashboardDate(event.target.value || getHospitalDateText())} className="aesthetic-input mt-1 min-h-11 py-2 text-sm" />
          </label>
          {dashboardDate !== getHospitalDateText() ? <button type="button" onClick={() => setDashboardDate(getHospitalDateText())} className="quiet-action min-h-11">Today</button> : null}
        </div>
      </section>
      {failed ? <p role="alert" className="rounded-xl border border-pending-200 bg-pending-50 px-4 py-3 text-sm leading-6 text-pending-900">Some dashboard details are temporarily unavailable. We’ll try again automatically.</p> : null}
      <dl aria-label="OPD activity overview" className="grid grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-4">
        <Metric label="Visits" value={visits} icon="calendar" loading={loading} />
        <Metric label="In queue" value={inQueue} icon="queue" loading={loading} />
        <Metric label="Total patients in OPD" value={totalPatients} icon="user" detail="All dates, unique patients" loading={loading} />
        <Metric label="Reports ready" value={readyReports} icon="chart" detail="All dates, your reports" loading={loading} />
      </dl>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] xl:gap-6">
        <div className="min-w-0 xl:col-start-1 xl:row-start-1 xl:row-span-2"><IntakeVisits visits={worklist} loading={loading} /></div>
        <div className="min-w-0 xl:col-start-2 xl:row-start-1"><StaffReports reports={reports} loading={loading} /></div>
        <section aria-labelledby="staff-services-heading" className="overflow-hidden rounded-2xl border border-hairline bg-white xl:col-start-2 xl:row-start-2">
          <h2 id="staff-services-heading" className="px-5 pt-5 text-sm font-semibold text-ink">Patient services</h2>
          <div className="mt-2 divide-y divide-hairline px-5">
            {[
              { title: "Patient directory", detail: "Patient records and visit history", icon: "users", to: "/staff/patients" },
              { title: "Payments", detail: "Review OPD payment records", icon: "payment", to: "/staff/payments" },
            ].map((tool) => (
              <Link key={tool.to} to={tool.to} aria-label={tool.title} className="flex min-h-20 items-center gap-3 py-4 transition hover:text-brand-800">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-canvas-soft text-brand-700"><LineIcon name={tool.icon} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink">{tool.title}</p>
                  <p className="mt-1 text-xs leading-5 text-ink-soft">{tool.detail}</p>
                </div>
                <span aria-hidden="true" className="text-brand-700">→</span>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
