import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { getApiError } from "../../services/api.js";
import {
  getAppointments,
  getPatientQueue,
} from "../../services/patientService.js";

const activeAppointmentStatuses = [
  "PENDING",
  "CONFIRMED",
  "CHECKED_IN",
  "IN_QUEUE",
  "IN_CONSULTATION",
];

const quickActions = [
  {
    title: "Payments",
    description: "Review current charges and verified payment history.",
    href: "/patient/payments",
    icon: "wallet",
    meta: "Bills & history",
    tone: "bg-emerald-50 text-emerald-700 ring-emerald-100",
  },
  {
    title: "Medical requests",
    description: "Request and collect approved outpatient documents.",
    href: "/patient/medical-requests",
    icon: "document",
    meta: "Documents",
    tone: "bg-violet-50 text-violet-700 ring-violet-100",
  },
];

function formatQueueStatus(status) {
  if (!status) {
    return "Waiting";
  }

  return status
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/gu, (letter) => letter.toUpperCase());
}

function getFirstName(displayName) {
  return displayName?.trim().split(/\s+/u)[0] ?? "";
}

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) {
    return "Good morning";
  }
  if (hour < 18) {
    return "Good afternoon";
  }
  return "Good evening";
}

function formatToday() {
  return new Intl.DateTimeFormat("en-PH", {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());
}

function getAppointmentDateParts(dateText) {
  const date = new Date(`${dateText}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return { day: "--", month: "Date", weekday: dateText };
  }

  return {
    day: new Intl.DateTimeFormat("en-PH", { day: "2-digit" }).format(date),
    month: new Intl.DateTimeFormat("en-PH", { month: "short" }).format(date),
    weekday: new Intl.DateTimeFormat("en-PH", { weekday: "long" }).format(date),
  };
}

function formatClock(time) {
  if (!time) {
    return "";
  }

  const parsed = new Date(`1970-01-01T${time}:00`);
  if (Number.isNaN(parsed.getTime())) {
    return time;
  }

  return new Intl.DateTimeFormat("en-PH", {
    hour: "numeric",
    minute: "2-digit",
  }).format(parsed);
}

function appointmentTimeLabel(appointment) {
  if (appointment.bookingPath === "SCHEDULE") {
    return "Same-day clinic queue";
  }

  const start = formatClock(appointment.startTime);
  const end = formatClock(appointment.endTime);
  return start && end ? `${start} – ${end}` : start || "Time to be confirmed";
}

function appointmentStatusTone(status) {
  const tones = {
    PENDING: "border-amber-200 bg-amber-50 text-amber-800",
    CONFIRMED: "border-blue-200 bg-blue-50 text-blue-800",
    CHECKED_IN: "border-cyan-200 bg-cyan-50 text-cyan-800",
    IN_QUEUE: "border-violet-200 bg-violet-50 text-violet-800",
    IN_CONSULTATION: "border-emerald-200 bg-emerald-50 text-emerald-800",
  };

  return tones[status] ?? "border-slate-200 bg-slate-50 text-slate-700";
}

function DashboardIcon({ name, className = "h-5 w-5" }) {
  const iconProps = {
    "aria-hidden": "true",
    className,
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round",
    strokeLinejoin: "round",
    strokeWidth: "1.8",
    viewBox: "0 0 24 24",
  };

  if (name === "doctor") {
    return (
      <svg {...iconProps}>
        <path d="M6 3v4a4 4 0 0 0 8 0V3" />
        <path d="M6 3H4m10 0h2m-6 8v2a5 5 0 0 0 10 0v-1" />
        <circle cx="20" cy="10" r="2" />
      </svg>
    );
  }

  if (name === "calendar") {
    return (
      <svg {...iconProps}>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M16 3v4M8 3v4M3 10h18" />
        <path d="m8 15 2 2 5-5" />
      </svg>
    );
  }

  if (name === "wallet") {
    return (
      <svg {...iconProps}>
        <path d="M4 6.5h14a2 2 0 0 1 2 2v10H5a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2h12" />
        <path d="M15 11h6v4h-6a2 2 0 0 1 0-4Z" />
      </svg>
    );
  }

  if (name === "document") {
    return (
      <svg {...iconProps}>
        <path d="M6 3h8l4 4v14H6z" />
        <path d="M14 3v5h5M9 13h6M9 17h4" />
      </svg>
    );
  }

  if (name === "users") {
    return (
      <svg {...iconProps}>
        <circle cx="9" cy="8" r="3" />
        <path d="M3.5 19a5.5 5.5 0 0 1 11 0M16 5.5a3 3 0 0 1 0 5.5M17 14a5 5 0 0 1 3.5 5" />
      </svg>
    );
  }

  if (name === "clock") {
    return (
      <svg {...iconProps}>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    );
  }

  if (name === "pin") {
    return (
      <svg {...iconProps}>
        <path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" />
        <circle cx="12" cy="10" r="2.5" />
      </svg>
    );
  }

  if (name === "arrow") {
    return (
      <svg {...iconProps}>
        <path d="M5 12h14m-5-5 5 5-5 5" />
      </svg>
    );
  }

  return (
    <svg {...iconProps}>
      <path d="M3 12h4l2-5 4 10 2-5h6" />
    </svg>
  );
}

function QueueMonitor({ queues, error, lastUpdated, loading }) {
  const activeQueue = queues[0];

  return (
    <section className="relative overflow-hidden rounded-3xl border border-cyan-100 bg-white p-5 shadow-sm shadow-slate-950/5 sm:p-7">
      <div className="absolute -right-20 -top-24 h-64 w-64 rounded-full bg-cyan-100/60 blur-3xl" />
      <div className="relative flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100">
            <DashboardIcon name="pulse" className="h-6 w-6" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
                Live queue
              </p>
              {activeQueue ? (
                <span className="flex items-center gap-1.5 text-[0.7rem] font-black uppercase tracking-wide text-emerald-700">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                  Live
                </span>
              ) : null}
            </div>
            <h2 className="mt-1 text-2xl font-black tracking-tight text-slate-950">
              {activeQueue ? "Your place in line" : "Queue status"}
            </h2>
          </div>
        </div>
        <p className="rounded-full bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-500 ring-1 ring-slate-200">
          {lastUpdated
            ? `Updated ${lastUpdated.toLocaleTimeString([], {
                hour: "numeric",
                minute: "2-digit",
              })}`
            : "Checking now"}
        </p>
      </div>

      {error ? <div className="status-error">{error}</div> : null}

      {loading && !activeQueue ? (
        <div className="relative mt-7 grid min-h-64 place-items-center rounded-2xl bg-slate-50 ring-1 ring-slate-100">
          <div className="text-center">
            <span className="mx-auto block h-8 w-8 animate-spin rounded-full border-2 border-cyan-100 border-t-cyan-600" />
            <p className="mt-4 text-sm font-bold text-slate-500">
              Checking your queue status...
            </p>
          </div>
        </div>
      ) : activeQueue ? (
        <div className="relative mt-7 overflow-hidden rounded-3xl bg-slate-950 p-5 text-white shadow-xl shadow-slate-950/15 sm:p-7">
          <div className="absolute -right-10 -top-14 h-48 w-48 rounded-full bg-cyan-500/20 blur-3xl" />
          <div className="absolute -bottom-20 left-1/3 h-52 w-52 rounded-full bg-blue-600/20 blur-3xl" />

          <div className="relative grid gap-7 lg:grid-cols-[0.8fr_1.2fr] lg:items-center">
            <div className="border-b border-white/10 pb-6 lg:border-b-0 lg:border-r lg:pb-0 lg:pr-7">
              <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-300">
                Your queue number
              </p>
              <div className="mt-3 flex items-end gap-3">
                <p className="text-7xl font-black leading-none tracking-[-0.08em] sm:text-8xl">
                  {activeQueue.queueNumber ?? "—"}
                </p>
                <span className="mb-2 rounded-full bg-white/10 px-3 py-1 text-xs font-black uppercase tracking-wide text-cyan-100 ring-1 ring-white/15">
                  {formatQueueStatus(activeQueue.status)}
                </span>
              </div>
              <p className="mt-4 text-sm leading-6 text-slate-300">
                Keep this page open. Your position refreshes automatically every 15 seconds.
              </p>
            </div>

            <div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-white/8 p-4 ring-1 ring-white/10">
                  <p className="text-xs font-bold text-slate-400">Now serving</p>
                  <p className="mt-2 text-4xl font-black tracking-tight">
                    {activeQueue.currentlyServingNumber ?? "—"}
                  </p>
                </div>
                <div className="rounded-2xl bg-white/8 p-4 ring-1 ring-white/10">
                  <p className="text-xs font-bold text-slate-400">People ahead</p>
                  <p className="mt-2 text-4xl font-black tracking-tight">
                    {activeQueue.peopleAhead ?? 0}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex items-start gap-3 rounded-2xl bg-white/8 p-4 ring-1 ring-white/10">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-cyan-400/15 text-cyan-200">
                  <DashboardIcon name="doctor" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-black">{activeQueue.doctor.name}</p>
                  <p className="mt-1 text-sm text-slate-300">
                    {activeQueue.doctor.specialization}
                    {activeQueue.doctor.roomNumber
                      ? ` · Room ${activeQueue.doctor.roomNumber}`
                      : ""}
                  </p>
                </div>
              </div>

              <Link
                to="/patient/queue"
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-black text-slate-950 transition hover:-translate-y-0.5 hover:bg-cyan-50"
              >
                View queue details
                <DashboardIcon name="arrow" className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <div className="relative mt-7 flex min-h-64 flex-col items-center justify-center rounded-3xl border border-dashed border-cyan-200 bg-gradient-to-br from-slate-50 to-cyan-50/70 p-7 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-white text-cyan-700 shadow-sm ring-1 ring-cyan-100">
            <DashboardIcon name="users" className="h-7 w-7" />
          </span>
          <h3 className="mt-4 text-lg font-black text-slate-950">
            You are not in a live queue
          </h3>
          <p className="mt-2 max-w-md text-sm leading-6 text-slate-600">
            A queue number appears here when you join today's clinic or when an eligible appointment enters the queue.
          </p>
        </div>
      )}
    </section>
  );
}

function VisitProgress({ status }) {
  const steps = ["Requested", "Confirmed", "In queue", "Consultation"];
  const progressByStatus = {
    PENDING: 0,
    CONFIRMED: 1,
    CHECKED_IN: 1,
    IN_QUEUE: 2,
    IN_CONSULTATION: 3,
  };
  const progress = progressByStatus[status] ?? 0;

  return (
    <div className="mt-6 border-t border-slate-100 pt-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-slate-500">
          Visit progress
        </p>
        <p className="text-xs font-bold text-slate-400">Step {progress + 1} of 4</p>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-1.5" aria-label="Appointment progress">
        {steps.map((step, index) => {
          const reached = index <= progress;
          const current = index === progress;

          return (
            <div key={step} aria-current={current ? "step" : undefined}>
              <span
                className={`block h-1.5 rounded-full ${
                  reached ? "bg-cyan-600" : "bg-slate-200"
                }`}
              />
              <span
                className={`mt-2 block text-[0.68rem] font-bold sm:text-xs ${
                  current
                    ? "text-cyan-800"
                    : reached
                      ? "text-slate-700"
                      : "text-slate-400"
                }`}
              >
                {step}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function UpcomingAppointmentSummary({ appointment, error, loading }) {
  const dateParts = appointment
    ? getAppointmentDateParts(appointment.appointmentDate)
    : null;

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-950/5 sm:p-7">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
            Next visit
          </p>
          <h2 className="mt-1 text-2xl font-black tracking-tight text-slate-950">
            Appointment
          </h2>
        </div>
        <span className="grid h-11 w-11 place-items-center rounded-2xl bg-blue-50 text-blue-700 ring-1 ring-blue-100">
          <DashboardIcon name="calendar" className="h-6 w-6" />
        </span>
      </div>

      {error ? <div className="status-error">{error}</div> : null}

      {loading ? (
        <div className="mt-7 space-y-4 animate-pulse">
          <div className="h-20 rounded-2xl bg-slate-100" />
          <div className="h-12 rounded-2xl bg-slate-100" />
        </div>
      ) : appointment ? (
        <div className="mt-7">
          <div className="flex items-start gap-4">
            <div className="grid h-20 w-20 shrink-0 place-items-center rounded-2xl bg-slate-950 text-white shadow-lg shadow-slate-950/15">
              <span className="text-center">
                <span className="block text-xs font-black uppercase tracking-wider text-cyan-300">
                  {dateParts.month}
                </span>
                <span className="mt-0.5 block text-3xl font-black leading-none">
                  {dateParts.day}
                </span>
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <span
                className={`inline-flex rounded-full border px-2.5 py-1 text-[0.68rem] font-black uppercase tracking-wide ${appointmentStatusTone(
                  appointment.status,
                )}`}
              >
                {formatQueueStatus(appointment.status)}
              </span>
              <h3 className="mt-2 truncate text-lg font-black text-slate-950">
                {appointment.doctor.name}
              </h3>
              <p className="mt-0.5 text-sm font-medium text-slate-500">
                {appointment.doctor.specialization}
              </p>
            </div>
          </div>

          <div className="mt-5 grid gap-2.5">
            <div className="flex items-center gap-3 rounded-2xl bg-slate-50 px-3.5 py-3 text-sm text-slate-700 ring-1 ring-slate-100">
              <DashboardIcon name="clock" className="h-4 w-4 shrink-0 text-cyan-700" />
              <span className="font-bold">
                {dateParts.weekday} · {appointmentTimeLabel(appointment)}
              </span>
            </div>
            <div className="flex items-center gap-3 rounded-2xl bg-slate-50 px-3.5 py-3 text-sm text-slate-700 ring-1 ring-slate-100">
              <DashboardIcon name="pin" className="h-4 w-4 shrink-0 text-cyan-700" />
              <span className="font-bold">
                {appointment.doctor.roomNumber
                  ? `Room ${appointment.doctor.roomNumber}`
                  : "Room will be confirmed by the clinic"}
              </span>
            </div>
          </div>

          <VisitProgress status={appointment.status} />

          <Link
            to="/patient/appointments"
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-black text-slate-800 transition hover:border-cyan-300 hover:bg-cyan-50 hover:text-cyan-900"
          >
            Manage appointment
            <DashboardIcon name="arrow" className="h-4 w-4" />
          </Link>
        </div>
      ) : (
        <div className="mt-7 rounded-3xl border border-dashed border-slate-200 bg-slate-50 p-7 text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-white text-blue-700 shadow-sm ring-1 ring-blue-100">
            <DashboardIcon name="calendar" className="h-7 w-7" />
          </span>
          <p className="mt-4 font-black text-slate-950">No upcoming visit</p>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Browse doctors to join today’s clinic or request a future appointment.
          </p>
        </div>
      )}
    </section>
  );
}

function QuickActionGrid() {
  return (
    <section>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
            More services
          </p>
          <h2 className="mt-1 text-2xl font-black tracking-tight text-slate-950">
            Patient services
          </h2>
        </div>
        <p className="text-sm font-medium text-slate-500">
          Payments and document requests
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {quickActions.map((action) => (
          <Link
            key={action.title}
            to={action.href}
            className="group flex min-h-48 flex-col rounded-3xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-950/5 transition duration-200 hover:-translate-y-1 hover:border-cyan-200 hover:shadow-xl hover:shadow-slate-950/8"
          >
            <span
              className={`grid h-12 w-12 place-items-center rounded-2xl ring-1 ${action.tone}`}
            >
              <DashboardIcon name={action.icon} className="h-6 w-6" />
            </span>

            <span className="mt-5 block">
              <span className="text-xs font-black uppercase tracking-[0.14em] text-slate-400">
                {action.meta}
              </span>
              <span className="mt-1 block text-lg font-black text-slate-950">
                {action.title}
              </span>
              <span className="mt-2 block text-sm leading-6 text-slate-500">
                {action.description}
              </span>
            </span>

            <span className="mt-auto flex items-center justify-between pt-5 text-sm font-black text-cyan-700">
              Open
              <span className="grid h-8 w-8 place-items-center rounded-full bg-slate-50 transition group-hover:bg-cyan-50 group-hover:translate-x-0.5">
                <DashboardIcon name="arrow" className="h-4 w-4" />
              </span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function PatientSummaryHeader({ firstName }) {
  return (
    <header className="relative overflow-hidden rounded-3xl bg-slate-950 p-6 text-white shadow-xl shadow-slate-950/15 sm:p-8">
      <div className="absolute -right-16 -top-28 h-80 w-80 rounded-full bg-blue-600/35 blur-3xl" />
      <div className="absolute -bottom-36 left-1/4 h-80 w-80 rounded-full bg-cyan-500/20 blur-3xl" />

      <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-full bg-cyan-400/10 px-3 py-1.5 text-[0.68rem] font-black uppercase tracking-[0.2em] text-cyan-200 ring-1 ring-cyan-300/20">
              Patient home
            </span>
            <span className="text-xs font-bold text-slate-400">{formatToday()}</span>
          </div>

          <h1 className="mt-5 text-3xl font-black tracking-[-0.035em] text-white sm:text-4xl lg:text-5xl">
            {getGreeting()}{firstName ? `, ${firstName}` : ""}.
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-300 sm:text-base">
            Your next visit, live queue position, and patient services are all in one place.
          </p>
        </div>

        <Link
          to="/patient/doctors"
          className="inline-flex w-fit shrink-0 items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-black text-slate-950 transition hover:-translate-y-0.5 hover:bg-cyan-50"
        >
          Find a doctor
          <DashboardIcon name="arrow" className="h-4 w-4" />
        </Link>
      </div>
    </header>
  );
}

export function PatientDashboard() {
  const { user } = useAuth();
  const firstName = getFirstName(user?.displayName);
  const [queues, setQueues] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [error, setError] = useState("");
  const [appointmentError, setAppointmentError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [loadingQueue, setLoadingQueue] = useState(true);
  const [loadingAppointments, setLoadingAppointments] = useState(true);

  const nextAppointment = useMemo(
    () =>
      appointments
        .filter((appointment) =>
          activeAppointmentStatuses.includes(appointment.status),
        )
        .sort((left, right) => {
          const leftTime = new Date(
            `${left.appointmentDate}T${left.startTime || "00:00"}:00`,
          ).getTime();
          const rightTime = new Date(
            `${right.appointmentDate}T${right.startTime || "00:00"}:00`,
          ).getTime();
          return leftTime - rightTime;
        })[0] ?? null,
    [appointments],
  );

  useEffect(() => {
    let active = true;

    getAppointments()
      .then((result) => {
        if (active) {
          setAppointments(result);
          setAppointmentError("");
        }
      })
      .catch((requestError) => {
        if (active) {
          setAppointmentError(getApiError(requestError));
        }
      })
      .finally(() => {
        if (active) {
          setLoadingAppointments(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function refreshQueue() {
      try {
        const result = await getPatientQueue();
        if (active) {
          setQueues(result);
          setLastUpdated(new Date());
          setError("");
        }
      } catch (requestError) {
        if (active) {
          setError(getApiError(requestError));
        }
      } finally {
        if (active) {
          setLoadingQueue(false);
        }
      }
    }

    refreshQueue();
    const interval = window.setInterval(refreshQueue, 15000);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  return (
    <section className="space-y-7 pb-4">
      <PatientSummaryHeader firstName={firstName} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(21rem,0.75fr)]">
        <QueueMonitor
          queues={queues}
          error={error}
          lastUpdated={lastUpdated}
          loading={loadingQueue}
        />
        <UpcomingAppointmentSummary
          appointment={nextAppointment}
          error={appointmentError}
          loading={loadingAppointments}
        />
      </div>

      <QuickActionGrid />
    </section>
  );
}
