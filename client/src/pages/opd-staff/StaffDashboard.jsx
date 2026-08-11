import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { getApiError } from "../../services/api.js";
import {
  getPayments,
  getReports,
} from "../../services/operationsService.js";
import {
  getPriorityRequests,
  getQueueSessions,
  getStaffAppointments,
} from "../../services/staffService.js";
import { getLocalDateText } from "../../utils/date.js";

const today = getLocalDateText();

const statusTones = {
  PENDING: "border-amber-200 bg-amber-50 text-amber-800",
  CONFIRMED: "border-blue-200 bg-blue-50 text-blue-800",
  CHECKED_IN: "border-cyan-200 bg-cyan-50 text-cyan-800",
  IN_QUEUE: "border-violet-200 bg-violet-50 text-violet-800",
  IN_CONSULTATION: "border-indigo-200 bg-indigo-50 text-indigo-800",
  COMPLETED: "border-emerald-200 bg-emerald-50 text-emerald-800",
  CANCELLED: "border-red-200 bg-red-50 text-red-700",
  NO_SHOW: "border-slate-200 bg-slate-50 text-slate-700",
  WAITING: "border-amber-200 bg-amber-50 text-amber-800",
  CALLED: "border-blue-200 bg-blue-50 text-blue-800",
  SERVING: "border-cyan-200 bg-cyan-50 text-cyan-800",
  SKIPPED: "border-red-200 bg-red-50 text-red-700",
  OPEN: "border-emerald-200 bg-emerald-50 text-emerald-800",
  PAUSED: "border-amber-200 bg-amber-50 text-amber-800",
  CLOSED: "border-slate-200 bg-slate-50 text-slate-700",
  PENDING_VERIFICATION: "border-amber-200 bg-amber-50 text-amber-800",
  VERIFIED: "border-emerald-200 bg-emerald-50 text-emerald-800",
  REJECTED: "border-red-200 bg-red-50 text-red-700",
  UNPAID: "border-slate-200 bg-slate-50 text-slate-700",
  READY: "border-emerald-200 bg-emerald-50 text-emerald-800",
  FAILED: "border-red-200 bg-red-50 text-red-700",
};

const iconPaths = {
  appointment: "M7 3v4M17 3v4M4 9h16M6 5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z",
  patient: "M20 21a8 8 0 0 0-16 0m12-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  payment: "M4 7h16v10H4V7Zm0 3h16M7 14h4",
  priority: "M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6l7-3Z",
  queue: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  report: "M5 19V9M12 19V5M19 19v-7M4 19h16",
  refresh: "M20 6v5h-5M4 18v-5h5M18.2 9A7 7 0 0 0 6.3 6.8M5.8 15a7 7 0 0 0 11.9 2.2",
  walkIn: "M15 19a6 6 0 0 0-12 0m9-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm5 5v6m-3-3h6",
};

function LineIcon({ name, className = "h-5 w-5" }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24">
      <path
        d={iconPaths[name]}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function formatStatus(status) {
  return status?.replaceAll("_", " ") ?? "Unknown";
}

function formatTimeStamp(date) {
  return date
    ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "Syncing";
}

function countByStatus(items) {
  return items.reduce((counts, item) => {
    counts[item.status] = (counts[item.status] ?? 0) + 1;
    return counts;
  }, {});
}

function peso(value) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    maximumFractionDigits: 0,
  }).format(value);
}

function StatusPill({ status }) {
  return (
    <span
      className={`inline-flex rounded-full border px-3 py-1 text-xs font-black uppercase ${
        statusTones[status] ?? "border-slate-200 bg-slate-50 text-slate-700"
      }`}
    >
      {formatStatus(status)}
    </span>
  );
}

function MetricCard({ icon, label, value, detail, tone = "cyan", href }) {
  const tones = {
    amber: "border-amber-200 bg-amber-50 text-amber-800",
    cyan: "border-cyan-200 bg-cyan-50 text-cyan-800",
    emerald: "border-emerald-200 bg-emerald-50 text-emerald-800",
    red: "border-red-200 bg-red-50 text-red-700",
    slate: "border-slate-200 bg-slate-50 text-slate-700",
    violet: "border-violet-200 bg-violet-50 text-violet-800",
  };

  const content = (
    <article className="data-card h-full transition hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-lg hover:shadow-slate-950/8">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-slate-500">
            {label}
          </p>
          <p className="mt-2 text-3xl font-black tracking-tight text-slate-950">
            {value}
          </p>
        </div>
        <span
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl border ${
            tones[tone]
          }`}
        >
          <LineIcon name={icon} className="h-5 w-5" />
        </span>
      </div>
      <p className="mt-3 text-sm leading-6 text-slate-600">{detail}</p>
    </article>
  );

  return href ? (
    <Link to={href} className="block">
      {content}
    </Link>
  ) : (
    content
  );
}

function ActionTile({ icon, title, value, description, href, urgent }) {
  return (
    <Link
      to={href}
      className={`surface-card group flex min-h-32 items-start gap-4 p-4 transition hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-lg hover:shadow-slate-950/8 ${
        urgent ? "border-amber-300" : ""
      }`}
    >
      <span
        className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl border ${
          urgent
            ? "border-amber-200 bg-amber-50 text-amber-800"
            : "border-cyan-200 bg-cyan-50 text-cyan-800"
        }`}
      >
        <LineIcon name={icon} className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-3">
          <span className="font-black text-slate-950">{title}</span>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-black text-slate-700">
            {value}
          </span>
        </span>
        <span className="mt-2 block text-sm leading-6 text-slate-600">
          {description}
        </span>
        <span className="mt-3 inline-flex text-sm font-black text-cyan-700 group-hover:text-cyan-900">
          Open
        </span>
      </span>
    </Link>
  );
}

function EmptyState({ children }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm font-semibold text-slate-500">
      {children}
    </div>
  );
}

function SectionHeader({ eyebrow, title, action }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
          {eyebrow}
        </p>
        <h2 className="mt-2 text-xl font-black tracking-tight text-slate-950">
          {title}
        </h2>
      </div>
      {action}
    </div>
  );
}

function AppointmentRow({ appointment }) {
  const queueLabel = appointment.queue
    ? `Queue #${appointment.queue.queueNumber}`
    : appointment.status === "CHECKED_IN"
      ? "Needs queue"
      : appointment.source.replaceAll("_", " ");

  return (
    <Link
      to="/staff/appointments"
      className="grid gap-3 border-t border-slate-100 px-5 py-4 transition first:border-t-0 hover:bg-slate-50 lg:grid-cols-[6rem_1.15fr_1fr_auto] lg:items-center"
    >
      <div>
        <p className="text-lg font-black text-slate-950">
          {appointment.startTime}
        </p>
        <p className="text-xs font-bold text-slate-500">{appointment.endTime}</p>
      </div>
      <div>
        <p className="font-black text-slate-950">{appointment.patient.name}</p>
        <p className="mt-1 text-sm text-slate-500">
          {appointment.patient.contactNumber || "No contact number"}
        </p>
      </div>
      <div>
        <p className="font-bold text-slate-800">{appointment.doctor.name}</p>
        <p className="mt-1 text-sm text-slate-500">
          {appointment.doctor.roomNumber
            ? `Room ${appointment.doctor.roomNumber}`
            : appointment.doctor.specialization}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 lg:justify-end">
        <StatusPill status={appointment.status} />
        <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-black uppercase text-slate-600">
          {queueLabel}
        </span>
      </div>
    </Link>
  );
}

function QueueLane({ session }) {
  const waiting = session.entries.filter((entry) => entry.status === "WAITING").length;
  const active = session.entries.filter((entry) =>
    ["WAITING", "CALLED", "SERVING"].includes(entry.status),
  ).length;
  const approvedPriority = session.entries.filter(
    (entry) => entry.priority?.status === "APPROVED",
  ).length;

  return (
    <Link
      to="/staff/queue"
      className="grid gap-3 border-t border-slate-100 px-5 py-4 transition first:border-t-0 hover:bg-slate-50 sm:grid-cols-[1fr_auto] sm:items-center"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-black text-slate-950">{session.doctor.name}</p>
          <StatusPill status={session.status} />
        </div>
        <p className="mt-1 text-sm text-slate-500">
          {session.doctor.specialization}
          {session.doctor.roomNumber ? ` | Room ${session.doctor.roomNumber}` : ""}
        </p>
      </div>
      <div className="grid grid-cols-3 gap-3 text-center sm:w-64">
        <div>
          <p className="text-lg font-black text-slate-950">
            {session.currentlyServingNumber
              ? `#${session.currentlyServingNumber}`
              : "-"}
          </p>
          <p className="text-xs font-bold text-slate-500">Serving</p>
        </div>
        <div>
          <p className="text-lg font-black text-slate-950">{waiting}</p>
          <p className="text-xs font-bold text-slate-500">Waiting</p>
        </div>
        <div>
          <p className="text-lg font-black text-slate-950">
            {approvedPriority}/{active}
          </p>
          <p className="text-xs font-bold text-slate-500">Priority</p>
        </div>
      </div>
    </Link>
  );
}

function PaymentRow({ payment }) {
  return (
    <Link
      to="/staff/payments"
      className="grid gap-3 border-t border-slate-100 px-5 py-4 transition first:border-t-0 hover:bg-slate-50 sm:grid-cols-[1fr_auto] sm:items-center"
    >
      <div>
        <p className="font-black text-slate-950">
          {payment.appointment.patient.name}
        </p>
        <p className="mt-1 text-sm text-slate-500">
          {payment.appointment.doctor.name} | {payment.appointment.startTime}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        <span className="font-black text-slate-950">
          {peso(payment.amountPaid)}
        </span>
        <StatusPill status={payment.status} />
      </div>
    </Link>
  );
}

function ReportRow({ report }) {
  return (
    <Link
      to="/staff/reports"
      className="grid gap-3 border-t border-slate-100 px-5 py-4 transition first:border-t-0 hover:bg-slate-50 sm:grid-cols-[1fr_auto] sm:items-center"
    >
      <div>
        <p className="font-black text-slate-950">
          {formatStatus(report.type)}
        </p>
        <p className="mt-1 text-sm text-slate-500">
          {new Date(report.createdAt).toLocaleString()}
        </p>
      </div>
      <StatusPill status={report.status} />
    </Link>
  );
}

export function StaffDashboard() {
  const [dashboardDate, setDashboardDate] = useState(today);
  const [appointments, setAppointments] = useState([]);
  const [queueSessions, setQueueSessions] = useState([]);
  const [priorityRequests, setPriorityRequests] = useState([]);
  const [payments, setPayments] = useState([]);
  const [reports, setReports] = useState([]);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadDashboard(showLoading = false) {
      if (showLoading) {
        setLoading(true);
      }
      setRefreshing(true);

      const results = await Promise.allSettled([
        getStaffAppointments({ date: dashboardDate }),
        getQueueSessions({ date: dashboardDate }),
        getPriorityRequests({ date: dashboardDate }),
        getPayments({ date: dashboardDate }),
        getReports(),
      ]);

      if (!active) {
        return;
      }

      const [
        appointmentsResult,
        queueSessionsResult,
        priorityRequestsResult,
        paymentsResult,
        reportsResult,
      ] = results;

      if (appointmentsResult.status === "fulfilled") {
        setAppointments(appointmentsResult.value);
      }
      if (queueSessionsResult.status === "fulfilled") {
        setQueueSessions(queueSessionsResult.value);
      }
      if (priorityRequestsResult.status === "fulfilled") {
        setPriorityRequests(priorityRequestsResult.value);
      }
      if (paymentsResult.status === "fulfilled") {
        setPayments(paymentsResult.value);
      }
      if (reportsResult.status === "fulfilled") {
        setReports(reportsResult.value);
      }

      const errors = results
        .filter((result) => result.status === "rejected")
        .map((result) => getApiError(result.reason));

      setError([...new Set(errors)].join(" "));
      setLastUpdated(new Date());
      setLoading(false);
      setRefreshing(false);
    }

    loadDashboard(true);
    const timer = window.setInterval(() => loadDashboard(false), 15000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [dashboardDate]);

  const appointmentCounts = useMemo(
    () => countByStatus(appointments),
    [appointments],
  );

  const queueSummary = useMemo(
    () =>
      queueSessions.reduce(
        (summary, session) => {
          const entries = session.entries ?? [];

          return {
            sessions: summary.sessions + 1,
            open: summary.open + (session.status === "OPEN" ? 1 : 0),
            paused: summary.paused + (session.status === "PAUSED" ? 1 : 0),
            waiting:
              summary.waiting +
              entries.filter((entry) => entry.status === "WAITING").length,
            active:
              summary.active +
              entries.filter((entry) =>
                ["WAITING", "CALLED", "SERVING"].includes(entry.status),
              ).length,
            serving:
              summary.serving +
              entries.filter((entry) =>
                ["CALLED", "SERVING"].includes(entry.status),
              ).length,
            completed:
              summary.completed +
              entries.filter((entry) => entry.status === "COMPLETED").length,
          };
        },
        {
          sessions: 0,
          open: 0,
          paused: 0,
          waiting: 0,
          active: 0,
          serving: 0,
          completed: 0,
        },
      ),
    [queueSessions],
  );

  const paymentSummary = useMemo(
    () =>
      payments.reduce(
        (summary, payment) => ({
          pending:
            summary.pending +
            (payment.status === "PENDING_VERIFICATION" ? 1 : 0),
          unpaid: summary.unpaid + (payment.status === "UNPAID" ? 1 : 0),
          verified: summary.verified + (payment.status === "VERIFIED" ? 1 : 0),
          collected: summary.collected + Number(payment.amountPaid ?? 0),
        }),
        { pending: 0, unpaid: 0, verified: 0, collected: 0 },
      ),
    [payments],
  );

  const pendingPriorities = priorityRequests.filter(
    (request) => request.status === "PENDING",
  );

  const queueReadyAppointments = appointments.filter(
    (appointment) =>
      ["CONFIRMED", "CHECKED_IN"].includes(appointment.status) &&
      !appointment.queue,
  );

  const appointmentsNeedingAction = appointments
    .filter((appointment) =>
      ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE"].includes(
        appointment.status,
      ),
    )
    .slice()
    .sort((left, right) => left.startTime.localeCompare(right.startTime))
    .slice(0, 6);

  const pendingPaymentRows = payments
    .filter((payment) => payment.status === "PENDING_VERIFICATION")
    .slice(0, 4);

  const recentReports = reports.slice(0, 4);

  const actionItems = [
    {
      icon: "appointment",
      title: "Confirm requests",
      value: appointmentCounts.PENDING ?? 0,
      description: "Approve new appointment requests or cancel invalid bookings.",
      href: "/staff/appointments",
    },
    {
      icon: "patient",
      title: "Check in patients",
      value: appointmentCounts.CONFIRMED ?? 0,
      description: "Mark arrived patients before they receive a queue number.",
      href: "/staff/appointments",
    },
    {
      icon: "queue",
      title: "Assign queue numbers",
      value: queueReadyAppointments.length,
      description: "Send confirmed or checked-in patients into the active queue.",
      href: "/staff/appointments",
    },
    {
      icon: "priority",
      title: "Verify priority claims",
      value: pendingPriorities.length,
      description: "Review senior citizen, PWD, and pregnancy priority requests.",
      href: "/staff/priorities",
    },
    {
      icon: "payment",
      title: "Review payments",
      value: paymentSummary.pending,
      description: "Check references and verify paid OPD bills.",
      href: "/staff/payments",
    },
    {
      icon: "report",
      title: "Prepare reports",
      value: reports.filter((report) => report.status === "READY").length,
      description: "Download recent CSV outputs for daily operations review.",
      href: "/staff/reports",
    },
  ];

  const urgentCount =
    (appointmentCounts.PENDING ?? 0) +
    queueReadyAppointments.length +
    pendingPriorities.length +
    paymentSummary.pending;

  return (
    <section className="space-y-6">
      <div className="section-card">
        <div className="grid gap-5 xl:grid-cols-[1fr_auto] xl:items-end">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
              OPD staff workspace
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950 sm:text-4xl">
              Shift command dashboard
            </h1>
            <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600 sm:text-base">
              Monitor today's appointment intake, patient queue, priority claims,
              payment review, and report output from one staff view.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-[auto_auto] xl:justify-end">
            <label className="text-sm font-bold text-slate-700">
              Dashboard date
              <input
                type="date"
                value={dashboardDate}
                onChange={(event) => setDashboardDate(event.target.value)}
                className="aesthetic-input mt-1 py-2.5"
              />
            </label>
            <div className="flex items-end gap-2">
              <Link
                to="/staff/walk-ins"
                className="primary-action inline-flex items-center gap-2 px-4 py-2.5 text-sm"
              >
                <LineIcon name="walkIn" className="h-4 w-4" />
                Walk-in
              </Link>
              <Link
                to="/staff/queue"
                className="quiet-action inline-flex items-center gap-2 py-2.5"
              >
                <LineIcon name="queue" className="h-4 w-4" />
                Queue
              </Link>
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4 text-sm">
          <span
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 font-black uppercase ${
              urgentCount > 0
                ? "border-amber-200 bg-amber-50 text-amber-800"
                : "border-emerald-200 bg-emerald-50 text-emerald-800"
            }`}
          >
            <LineIcon name="refresh" className="h-4 w-4" />
            {urgentCount > 0 ? `${urgentCount} needs action` : "No urgent items"}
          </span>
          <span className="font-semibold text-slate-500">
            Updated {formatTimeStamp(lastUpdated)}
            {refreshing && !loading ? " | refreshing" : ""}
          </span>
        </div>
      </div>

      {error ? <div className="status-error">{error}</div> : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          icon="appointment"
          label="Appointments"
          value={appointments.length}
          detail={`${appointmentCounts.PENDING ?? 0} pending, ${
            appointmentCounts.CONFIRMED ?? 0
          } confirmed`}
          tone="cyan"
          href="/staff/appointments"
        />
        <MetricCard
          icon="queue"
          label="Active queue"
          value={queueSummary.active}
          detail={`${queueSummary.open} open lanes, ${queueSummary.waiting} waiting`}
          tone={queueSummary.active > 0 ? "amber" : "slate"}
          href="/staff/queue"
        />
        <MetricCard
          icon="priority"
          label="Priority review"
          value={pendingPriorities.length}
          detail="Pending senior, PWD, or pregnancy claim checks"
          tone={pendingPriorities.length > 0 ? "violet" : "slate"}
          href="/staff/priorities"
        />
        <MetricCard
          icon="payment"
          label="Payment review"
          value={paymentSummary.pending}
          detail={`${paymentSummary.verified} verified, ${peso(
            paymentSummary.collected,
          )} collected`}
          tone={paymentSummary.pending > 0 ? "emerald" : "slate"}
          href="/staff/payments"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {actionItems.map((item) => (
          <ActionTile
            key={item.title}
            {...item}
            urgent={Number(item.value) > 0 && item.title !== "Prepare reports"}
          />
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <section className="surface-card overflow-hidden">
          <div className="px-5 py-5">
            <SectionHeader
              eyebrow="Patient intake"
              title="Appointments needing staff attention"
              action={
                <Link to="/staff/appointments" className="quiet-action px-3 py-2 text-xs">
                  View all
                </Link>
              }
            />
          </div>

          {loading ? (
            <div className="px-5 pb-5">
              <EmptyState>Loading today's appointment work...</EmptyState>
            </div>
          ) : appointmentsNeedingAction.length === 0 ? (
            <div className="px-5 pb-5">
              <EmptyState>No appointment action needed for this date.</EmptyState>
            </div>
          ) : (
            appointmentsNeedingAction.map((appointment) => (
              <AppointmentRow key={appointment.id} appointment={appointment} />
            ))
          )}
        </section>

        <section className="surface-card overflow-hidden">
          <div className="px-5 py-5">
            <SectionHeader
              eyebrow="Queue lanes"
              title="Doctor queue status"
              action={
                <Link to="/staff/queue" className="quiet-action px-3 py-2 text-xs">
                  Open board
                </Link>
              }
            />
          </div>

          {loading ? (
            <div className="px-5 pb-5">
              <EmptyState>Loading queue lanes...</EmptyState>
            </div>
          ) : queueSessions.length === 0 ? (
            <div className="px-5 pb-5">
              <EmptyState>No queue sessions for this date.</EmptyState>
            </div>
          ) : (
            queueSessions.slice(0, 6).map((session) => (
              <QueueLane key={session.id} session={session} />
            ))
          )}
        </section>
      </div>

      <div className="grid gap-6 xl:grid-cols-[0.95fr_1.05fr]">
        <section className="surface-card overflow-hidden">
          <div className="px-5 py-5">
            <SectionHeader
              eyebrow="Billing"
              title="Pending payment verification"
              action={
                <Link to="/staff/payments" className="quiet-action px-3 py-2 text-xs">
                  Review
                </Link>
              }
            />
          </div>

          {loading ? (
            <div className="px-5 pb-5">
              <EmptyState>Loading payment records...</EmptyState>
            </div>
          ) : pendingPaymentRows.length === 0 ? (
            <div className="px-5 pb-5">
              <EmptyState>No payments pending verification.</EmptyState>
            </div>
          ) : (
            pendingPaymentRows.map((payment) => (
              <PaymentRow key={payment.id} payment={payment} />
            ))
          )}
        </section>

        <section className="surface-card overflow-hidden">
          <div className="px-5 py-5">
            <SectionHeader
              eyebrow="Reports"
              title="Recent generated files"
              action={
                <Link to="/staff/reports" className="quiet-action px-3 py-2 text-xs">
                  Reports
                </Link>
              }
            />
          </div>

          {loading ? (
            <div className="px-5 pb-5">
              <EmptyState>Loading report history...</EmptyState>
            </div>
          ) : recentReports.length === 0 ? (
            <div className="px-5 pb-5">
              <EmptyState>No generated reports yet.</EmptyState>
            </div>
          ) : (
            recentReports.map((report) => (
              <ReportRow key={report.id} report={report} />
            ))
          )}
        </section>
      </div>
    </section>
  );
}
