import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import {
  getDoctorAppointments,
  getDoctorPatientSummary,
  getSecretaryMedicalRequests,
  getSecretaryPayments,
  getSecretaryPriorityRequests,
} from "../../services/doctorModuleService.js";
import { getHospitalDateText } from "../../utils/appointmentCheckInWindow.js";
import { isPaymentForReview } from "../../utils/payments.js";
import { summarizeSecretaryQueue } from "../../utils/secretaryQueueSummary.js";

const activeVisitStatuses = new Set([
  "PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION",
]);
const queueStatuses = new Set(["WAITING", "CALLED", "SERVING"]);
const medicalRequestStatuses = new Set(["PENDING", "IN_REVIEW", "READY_FOR_RELEASE"]);
const dateFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila", weekday: "long", month: "long", day: "numeric",
});
const hourFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila", hour: "numeric", hourCycle: "h23",
});
const appointmentOrder = { SERVING: 0, CALLED: 1, WAITING: 2 };

function settled(result) {
  return result.status === "fulfilled"
    ? { value: result.value, failed: false }
    : { value: null, failed: true };
}

function clockTime(value) {
  if (!value) return "—";
  const [hours, minutes] = value.split(":").map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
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
        ) : value ?? "—"}
      </dd>
      {detail ? <p className="mt-2 text-xs leading-5 text-ink-soft">{detail}</p> : null}
    </div>
  );
}

function EmptyState({ icon, title, detail }) {
  return (
    <div className="flex flex-col items-center px-5 py-8 text-center">
      <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-canvas-muted text-ink-soft">
        <LineIcon name={icon} />
      </span>
      <p className="text-sm font-semibold text-ink">{title}</p>
      <p className="mt-1 max-w-sm text-sm leading-6 text-ink-soft">{detail}</p>
    </div>
  );
}

function ClinicQueue({ visits, loading }) {
  const { queued, serving } = summarizeSecretaryQueue(visits ?? []);
  const current = serving ?? queued.find((visit) => visit.queue.status === "CALLED");
  const waiting = queued.filter((visit) => visit.queue.status === "WAITING");

  return (
    <section aria-labelledby="secretary-queue-heading" className="min-w-0 overflow-hidden rounded-2xl border border-hairline bg-white">
      <div className="flex items-start gap-3 border-b border-hairline p-5 sm:px-6">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
          <LineIcon name="queue" />
        </span>
        <div>
          <h2 id="secretary-queue-heading" className="text-lg font-semibold tracking-tight text-ink">Clinic queue</h2>
          <p className="mt-1 text-sm text-ink-soft">Patients visiting by clinic schedule.</p>
        </div>
      </div>
      {visits === null ? (
        <EmptyState icon="queue" title={loading ? "Loading clinic queue…" : "Clinic queue unavailable"} detail={loading ? "Getting today’s clinic patients." : "We’ll try again automatically."} />
      ) : (
        <>
          <div className="p-4 sm:p-6">
            <div className="rounded-xl border border-hairline bg-canvas-soft">
              {current ? (
                <div className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Current clinic patient</p>
                    <StatusBadge kind="queue" status={current.queue.status} label={current.queue.status === "SERVING" ? "In consultation" : "Called"} />
                  </div>
                  <div className="mt-4 flex items-center gap-3">
                    <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl border border-hairline bg-white text-ink">
                      <span className="sr-only">Queue number</span>
                      <span aria-hidden="true" className="text-[10px] text-ink-soft">NO.</span>
                      <span className="text-2xl font-semibold leading-7 tabular-nums">{current.queue.queueNumber}</span>
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-xl font-semibold tracking-tight break-words text-ink">{current.patient.name}</h3>
                      <p className="mt-1 text-sm text-ink-soft">By clinic schedule</p>
                    </div>
                  </div>
                  <div className="mt-4 border-t border-hairline pt-4">
                    <p className="text-xs text-ink-soft">Visit concern</p>
                    <p className="mt-1 text-sm leading-6 break-words text-ink">{current.reasonForVisit || "No visit concern recorded."}</p>
                  </div>
                </div>
              ) : (
                <EmptyState icon="user" title="No clinic consultation in progress" detail="The current clinic queue patient will appear here when their visit starts." />
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pb-2 sm:px-6">
            <h3 className="text-sm font-semibold text-ink">Next in the clinic queue</h3>
            {waiting.length > 3 ? <span className="text-xs text-ink-soft">Showing 3 of {waiting.length} waiting patients</span> : null}
          </div>
          {waiting.length ? (
            <ol aria-label="Clinic waiting patients" className="divide-y divide-hairline px-5 sm:px-6">
              {waiting.slice(0, 3).map((visit) => (
                <li key={visit.id}>
                  <Link aria-label={`Open clinic queue for ${visit.patient.name}, queue number ${visit.queue.queueNumber}`} to="/secretary/queue" className="group flex min-h-20 items-center gap-3 rounded-lg py-3 transition hover:bg-canvas-soft">
                    <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-canvas-muted text-sm font-semibold text-ink tabular-nums">{visit.queue.queueNumber}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold break-words text-ink group-hover:text-brand-800">{visit.patient.name}</p>
                      <p className="mt-1 line-clamp-1 text-xs leading-5 break-words text-ink-soft">{visit.reasonForVisit || "Clinic visit"}</p>
                    </div>
                    <span aria-hidden="true" className="shrink-0 text-brand-700">→</span>
                  </Link>
                </li>
              ))}
            </ol>
          ) : <p className="px-5 py-6 text-sm text-ink-soft sm:px-6">No patients waiting</p>}
        </>
      )}
      <Link to="/secretary/queue" className="flex min-h-14 items-center justify-between gap-3 border-t border-hairline px-5 py-4 text-sm font-semibold text-brand-800 transition hover:bg-canvas-soft sm:px-6">
        View clinic queue<span aria-hidden="true">→</span>
      </Link>
    </section>
  );
}

function AttentionList({ tasks, loading }) {
  return (
    <section aria-labelledby="secretary-attention-heading" className="overflow-hidden rounded-2xl border border-hairline bg-white">
      <div className="border-b border-hairline p-5">
        <h2 id="secretary-attention-heading" className="text-lg font-semibold tracking-tight text-ink">Needs attention</h2>
        <p className="mt-1 text-sm leading-6 text-ink-soft">Reviews and billing ready for your next step.</p>
      </div>
      <div className="divide-y divide-hairline px-5">
        {tasks.map((task) => (
          <Link key={task.key} to={task.to} aria-label={task.label} aria-describedby={`${task.key}-count ${task.key}-detail`} className="flex min-h-24 items-center gap-3 py-4 transition hover:text-brand-800">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-canvas-soft text-brand-700"><LineIcon name={task.icon} /></span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink">{task.label}</p>
              <p id={`${task.key}-detail`} className="mt-1 text-xs leading-5 text-ink-soft">{loading ? "Getting the latest information…" : task.value === null ? "Temporarily unavailable. We’ll try again automatically." : task.detail}</p>
            </div>
            <span id={`${task.key}-count`} className={`flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-xl border px-2 text-sm font-semibold tabular-nums ${task.value > 0 ? "border-pending-200 bg-pending-50 text-pending-900" : "border-hairline bg-canvas-soft text-ink-soft"}`}>
              {loading ? "…" : task.value ?? "—"}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function TodayAppointments({ visits, loading }) {
  return (
    <section aria-labelledby="secretary-appointments-heading" className="min-w-0 overflow-hidden rounded-2xl border border-hairline bg-white">
      <div className="border-b border-hairline p-5">
        <h2 id="secretary-appointments-heading" className="text-lg font-semibold tracking-tight text-ink">Today’s appointments</h2>
        <p className="mt-1 text-sm leading-6 text-ink-soft">Reserved visits for the assigned doctor.</p>
      </div>
      {visits === null ? (
        <EmptyState icon="calendar" title={loading ? "Loading appointments…" : "Appointments unavailable"} detail={loading ? "Getting today’s booked visits." : "We’ll try again automatically."} />
      ) : visits.length ? (
        <ul aria-label="Today’s booked visits" className="divide-y divide-hairline px-5">
          {visits.slice(0, 3).map((visit) => (
            <li key={visit.id} className="py-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <p className="text-xs font-semibold text-brand-800">{clockTime(visit.startTime)} – {clockTime(visit.endTime)}</p>
                {queueStatuses.has(visit.queue?.status) ? (
                  <StatusBadge kind="queue" status={visit.queue.status} label={visit.queue.status === "SERVING" ? "In consultation" : visit.queue.status === "CALLED" ? "Called" : "Waiting"} />
                ) : null}
              </div>
              <p className="mt-2 text-sm font-semibold break-words text-ink">{visit.patient.name}</p>
              <p className="mt-1 line-clamp-1 text-xs leading-5 break-words text-ink-soft">{visit.reasonForVisit || "Appointment visit"}</p>
            </li>
          ))}
        </ul>
      ) : <EmptyState icon="calendar" title="No appointments left today" detail="Today’s booked visits will appear here." />}
      <Link to="/secretary/appointments" className="flex min-h-14 items-center justify-between gap-3 border-t border-hairline px-5 py-4 text-sm font-semibold text-brand-800 transition hover:bg-canvas-soft">
        View appointments<span aria-hidden="true">→</span>
      </Link>
    </section>
  );
}

export function SecretaryDashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const loadingRef = useRef(false);

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const today = getHospitalDateText();
      const results = await Promise.allSettled([
        getDoctorAppointments({ scope: "ACTIVE" }),
        // Keep all outcomes for the daily appointment and clinic worklists.
        getDoctorAppointments({ view: "TODAY" }),
        getSecretaryMedicalRequests(),
        getSecretaryPriorityRequests({ status: "PENDING", date: today }),
        getSecretaryPayments(),
        getDoctorPatientSummary(),
      ]);
      const [upcoming, todayView, medical, priority, payments, patients] = results.map(settled);
      setData({ upcoming, todayView, medical, priority, payments, patients, now: new Date() });
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, []);

  useRealtimeRefresh(load);
  useEffect(() => {
    load();
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    const timer = window.setInterval(refreshWhenVisible, 30000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [load]);

  const now = data?.now ?? new Date();
  const today = getHospitalDateText(now);
  const todayVisits = data?.todayView.failed === false
    ? data.todayView.value.appointments.filter((visit) => visit.appointmentDate === today && (activeVisitStatuses.has(visit.status) || visit.status === "COMPLETED"))
    : null;
  const clinicVisits = todayVisits?.filter((visit) => visit.queue?.lane === "SCHEDULE" && activeVisitStatuses.has(visit.status) && queueStatuses.has(visit.queue.status) && (visit.queue.status === "SERVING" || visit.queue.session?.status !== "CLOSED")) ?? null;
  const bookedToday = todayVisits?.filter((visit) => visit.bookingPath === "APPOINTMENT") ?? null;
  const remainingAppointments = bookedToday?.filter((visit) => activeVisitStatuses.has(visit.status)).sort((left, right) =>
    (appointmentOrder[left.queue?.status] ?? 3) - (appointmentOrder[right.queue?.status] ?? 3) ||
    (left.startTime ?? "").localeCompare(right.startTime ?? "")) ?? null;
  const upcomingCount = data?.upcoming.failed === false
    ? data.upcoming.value.appointments.filter((visit) => visit.bookingPath === "APPOINTMENT" && activeVisitStatuses.has(visit.status) && visit.appointmentDate > today).length
    : null;
  const waitingCount = clinicVisits?.filter((visit) => visit.queue.status === "WAITING").length ?? null;
  const totalPatients = data?.patients.failed === false && Number.isSafeInteger(data.patients.value.totalPatients)
    ? data.patients.value.totalPatients : null;
  const medicalCount = data?.medical.failed === false
    ? data.medical.value.requests.filter((request) => medicalRequestStatuses.has(request.status)).length
    : null;
  // An old pending claim may no longer be actionable after its patient leaves the line.
  const priorityCount = data?.priority.failed === false
    ? data.priority.value.filter((request) => request.status === "PENDING" && request.canReview && request.queue?.queueDate === today).length
    : null;
  const paymentCount = data?.payments.failed === false ? data.payments.value.filter(isPaymentForReview).length : null;
  const hasFailure = data && [data.upcoming, data.todayView, data.medical, data.priority, data.payments, data.patients].some((source) => source.failed);
  const firstName = user?.firstName || user?.displayName?.split(/\s+/)[0];
  const hour = Number(hourFormatter.format(now));
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const tasks = [
    { key: "secretary-priority", label: "Priority reviews", icon: "shield", value: priorityCount, detail: "Waiting patients requesting priority", to: "/secretary/priorities" },
    { key: "secretary-medical", label: "Certificates & Requests", icon: "document", value: medicalCount, detail: "Patient documents being prepared", to: "/secretary/medical-requests" },
    { key: "secretary-billing", label: "Billing and payments", icon: "payment", value: paymentCount, detail: "Unposted bills and payments to verify", to: "/secretary/payments" },
  ];

  return (
    <div className="min-w-0 space-y-5 sm:space-y-6">
      <header className="rounded-3xl border border-hairline bg-card p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="font-semibold text-accent-700">Secretary workspace</span>
          <span className="text-ink-soft">{dateFormatter.format(now)}</span>
        </div>
        <div className="mt-3 flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight break-words text-ink sm:text-3xl">{firstName ? `${greeting}, ${firstName}.` : "Secretary dashboard"}</h1>
            <p className="mt-2 text-sm leading-6 text-ink-soft">Today’s clinic queue, appointments, and tasks in one place.</p>
          </div>
          <Link to="/secretary/queue" className="primary-action inline-flex min-h-11 shrink-0 items-center gap-3 self-start text-sm xl:self-auto">
            Open clinic queue<span aria-hidden="true">→</span>
          </Link>
        </div>
      </header>
      {hasFailure ? <p role="alert" className="rounded-xl border border-pending-200 bg-pending-50 px-4 py-3 text-sm leading-6 text-pending-900">Some dashboard details are temporarily unavailable. We’ll try again automatically.</p> : null}
      <dl aria-label="Secretary clinic overview" className="grid grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-4">
        <Metric label="Appointments today" value={bookedToday?.length} icon="calendar" loading={loading} />
        <Metric label="Waiting in clinic" value={waitingCount} icon="queue" loading={loading} />
        <Metric label="Total patients" value={totalPatients} icon="user" detail="Assigned doctor, all dates" loading={loading} />
        <Metric label="Upcoming appointments" value={upcomingCount} icon="calendar" loading={loading} />
      </dl>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] xl:gap-6">
        <div className="min-w-0 xl:col-start-1 xl:row-start-1 xl:row-span-2">
          <ClinicQueue visits={clinicVisits} loading={loading} />
        </div>
        <div className="min-w-0 xl:col-start-2 xl:row-start-1">
          <AttentionList tasks={tasks} loading={loading} />
        </div>
        <div className="min-w-0 xl:col-start-2 xl:row-start-2 xl:row-span-2">
          <TodayAppointments visits={remainingAppointments} loading={loading} />
        </div>
        <section aria-labelledby="secretary-tools-heading" className="overflow-hidden rounded-2xl border border-hairline bg-white xl:col-start-1 xl:row-start-3">
          <h2 id="secretary-tools-heading" className="px-5 pt-5 text-sm font-semibold text-ink">Clinic tools</h2>
          <div className="mt-2 divide-y divide-hairline px-5">
            {[
              { title: "Manage schedules", detail: "Clinic hours and changes", icon: "calendar", to: "/secretary/schedules" },
              { title: "Register walk-in", detail: "Add a registered patient to today’s clinic", icon: "userPlus", to: "/secretary/walk-ins" },
              { title: "Patient records", detail: "Past visits and consultation history", icon: "users", to: "/secretary/patients" },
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
