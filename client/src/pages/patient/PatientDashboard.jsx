import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { getApiError } from "../../services/api.js";
import { getPatientQueue } from "../../services/patientService.js";

const quickActions = [
  {
    title: "Book appointment",
    description: "Choose a doctor, find open dates, and request a visit.",
    href: "/patient/appointments/new",
    label: "Book",
    tone: "border-cyan-200 bg-cyan-50 text-cyan-800",
  },
  {
    title: "Medical requests",
    description: "Request certificates, abstracts, prescriptions, and lab forms.",
    href: "/patient/medical-requests",
    label: "Docs",
    tone: "border-violet-200 bg-violet-50 text-violet-800",
  },
  {
    title: "Payments",
    description: "View OPD charges and submit payment details for verification.",
    href: "/patient/payments",
    label: "Pay",
    tone: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  {
    title: "History",
    description: "Review appointment status, history, and cancellations.",
    href: "/patient/appointments",
    label: "Visits",
    tone: "border-blue-200 bg-blue-50 text-blue-800",
  },
  {
    title: "Full queue view",
    description: "Open the detailed queue monitor with priority status.",
    href: "/patient/queue",
    label: "Queue",
    tone: "border-amber-200 bg-amber-50 text-amber-800",
  },
];

function formatQueueStatus(status) {
  return status?.replaceAll("_", " ") ?? "Waiting";
}

function getFirstName(displayName) {
  return displayName?.trim().split(/\s+/u)[0] ?? "";
}

function QueueNumber({ label, value, tone = "cyan" }) {
  const tones = {
    cyan: "border-cyan-200 bg-gradient-to-br from-cyan-50 to-white text-cyan-800",
    slate: "border-blue-100 bg-gradient-to-br from-white to-blue-50 text-blue-800",
  };

  return (
    <div className={`patient-kpi-card relative overflow-hidden ${tones[tone]}`}>
      <span className="absolute inset-x-0 top-0 h-1 bg-cyan-600" />
      <p className="text-xs font-black uppercase tracking-wide">{label}</p>
      <p className="mt-2 text-5xl font-black tracking-tight text-slate-950 sm:text-6xl">
        {value ?? "-"}
      </p>
    </div>
  );
}

function QueueMonitor({ queues, error, lastUpdated, loading }) {
  const activeQueue = queues[0];

  return (
    <section className="section-card overflow-hidden bg-gradient-to-br from-white to-cyan-50/45">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
            Live queue
          </p>
          <h2 className="mt-2 text-2xl font-black tracking-tight text-slate-950">
            Monitor your turn
          </h2>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            Your queue number updates automatically while staff moves the line.
          </p>
        </div>
        <div className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-bold text-slate-600">
          {lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString()}` : "Syncing"}
        </div>
      </div>

      {error ? <div className="status-error mt-4">{error}</div> : null}

      {loading && !activeQueue ? (
        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-sm font-semibold text-slate-500">
          Checking your queue status...
        </div>
      ) : activeQueue ? (
        <div className="mt-5 grid gap-5 xl:grid-cols-[1fr_0.75fr]">
          <div className="grid gap-3 sm:grid-cols-2">
            <QueueNumber label="Your number" value={activeQueue.queueNumber} />
            <QueueNumber
              label="Now serving"
              value={activeQueue.currentlyServingNumber}
              tone="slate"
            />
          </div>

          <div className="patient-info-strip">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-black text-slate-950">{activeQueue.doctor.name}</p>
              <span className="rounded-full border border-cyan-200 bg-white px-3 py-1 text-xs font-black uppercase text-cyan-800">
                {formatQueueStatus(activeQueue.status)}
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              {activeQueue.doctor.specialization}
              {activeQueue.doctor.roomNumber ? ` | Room ${activeQueue.doctor.roomNumber}` : ""}
            </p>

            <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-200 pt-4">
              <div>
                <dt className="text-xs font-semibold text-slate-500">People ahead</dt>
                <dd className="mt-1 text-2xl font-black text-slate-950">
                  {activeQueue.peopleAhead}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-slate-500">Visit date</dt>
                <dd className="mt-1 text-lg font-black text-slate-950">
                  {activeQueue.appointment?.date ?? "Today"}
                </dd>
              </div>
            </dl>

            <Link
              to="/patient/queue"
              className="mt-5 inline-flex rounded-xl bg-gradient-to-r from-cyan-600 to-blue-700 px-4 py-2.5 text-sm font-black text-white shadow-sm shadow-blue-700/20 transition hover:-translate-y-0.5 hover:from-cyan-700 hover:to-blue-800"
            >
              Open detailed queue
            </Link>
          </div>
        </div>
      ) : (
        <div className="patient-empty-state mt-5">
          <p className="font-black text-slate-900">No active queue yet</p>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Your number will appear here after you book an appointment.
          </p>
        </div>
      )}
    </section>
  );
}

function QuickActionGrid() {
  return (
    <section className="grid gap-3 sm:grid-cols-2">
      {quickActions.map((action) => (
        <Link
          key={action.title}
          to={action.href}
          className="patient-card group overflow-hidden bg-gradient-to-br from-white to-slate-50"
        >
          <div className="flex items-start gap-3">
            <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl border text-xs font-black uppercase ${action.tone}`}>
              {action.label}
            </span>
            <span className="min-w-0">
              <span className="block font-black text-slate-950">{action.title}</span>
              <span className="mt-1 block text-sm leading-6 text-slate-600">
                {action.description}
              </span>
              <span className="mt-3 inline-flex text-sm font-black text-cyan-700 group-hover:text-cyan-900">
                Open
              </span>
            </span>
          </div>
        </Link>
      ))}
    </section>
  );
}

function NextStepGuide() {
  const steps = [
    "Book your appointment and receive a queue number.",
    "Check your number before going to OPD.",
    "Monitor your queue number from this dashboard.",
  ];

  return (
    <section className="section-card bg-gradient-to-br from-white to-emerald-50/45">
      <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
        Today at OPD
      </p>
      <h2 className="mt-2 text-xl font-black tracking-tight text-slate-950">
        What to do next
      </h2>
      <div className="mt-5 grid gap-3">
        {steps.map((step, index) => (
          <div key={step} className="flex items-center gap-3 rounded-xl border border-emerald-100 bg-white/80 p-3 shadow-sm shadow-emerald-900/5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-sm font-black text-cyan-800 ring-1 ring-cyan-200">
              {index + 1}
            </span>
            <p className="text-sm font-semibold text-slate-700">{step}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function PatientDashboard() {
  const { user } = useAuth();
  const firstName = getFirstName(user?.displayName);
  const [queues, setQueues] = useState([]);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [loadingQueue, setLoadingQueue] = useState(true);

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
    <section className="space-y-6">
      <div className="patient-hero-card">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div className="max-w-3xl">
            <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
              Patient overview
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950 sm:text-4xl">
              Good day{firstName ? `, ${firstName}` : ""}!
            </h1>
            <p className="mt-3 text-sm leading-6 text-slate-600 sm:text-base">
              See your queue position, manage appointment tasks, and keep the next step clear.
            </p>
          </div>
          <Link
            to="/patient/profile"
            className="rounded-xl border border-cyan-200 bg-white px-4 py-2.5 text-sm font-black text-cyan-900 shadow-sm shadow-cyan-900/5 hover:border-cyan-300 hover:bg-cyan-50"
          >
            Update profile
          </Link>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.35fr_0.85fr]">
        <QueueMonitor
          queues={queues}
          error={error}
          lastUpdated={lastUpdated}
          loading={loadingQueue}
        />
        <div className="space-y-6">
          <QuickActionGrid />
          <NextStepGuide />
        </div>
      </div>
    </section>
  );
}
