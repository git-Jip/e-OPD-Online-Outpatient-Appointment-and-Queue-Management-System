import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { getApiError } from "../../services/api.js";
import { getReports } from "../../services/operationsService.js";
import { getStaffAppointments } from "../../services/staffService.js";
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
  EXPIRED: "border-slate-200 bg-slate-50 text-slate-700",
  REJECTED: "border-red-200 bg-red-50 text-red-700",
};

function formatStatus(status) {
  return status?.replaceAll("_", " ") ?? "Unknown";
}

function StatusPill({ status }) {
  return (
    <span
      className={`rounded-full border px-3 py-1 text-xs font-black uppercase ${
        statusTones[status] ?? "border-slate-200 bg-slate-50 text-slate-700"
      }`}
    >
      {formatStatus(status)}
    </span>
  );
}

function Metric({ label, value, detail, tone = "cyan" }) {
  const tones = {
    amber: "border-amber-100 from-amber-50 to-white text-amber-900",
    blue: "border-blue-100 from-blue-50 to-white text-blue-900",
    cyan: "border-cyan-100 from-cyan-50 to-white text-cyan-900",
    emerald: "border-emerald-100 from-emerald-50 to-white text-emerald-900",
  };

  return (
    <article className={`rounded-xl border bg-gradient-to-br p-5 shadow-sm ${tones[tone]}`}>
      <p className="text-xs font-black uppercase tracking-[0.18em] opacity-70">
        {label}
      </p>
      <p className="mt-2 text-3xl font-black tracking-tight">{value}</p>
      <p className="mt-2 text-sm text-slate-600">{detail}</p>
    </article>
  );
}

export function StaffDashboard() {
  const [dashboardDate, setDashboardDate] = useState(today);
  const [appointments, setAppointments] = useState([]);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadDashboard() {
      const results = await Promise.allSettled([
        getStaffAppointments({ date: dashboardDate }),
        getReports(),
      ]);
      if (!active) return;

      if (results[0].status === "fulfilled") {
        setAppointments(results[0].value);
      }
      if (results[1].status === "fulfilled") {
        setReports(results[1].value);
      }

      const errors = results
        .filter((result) => result.status === "rejected")
        .map((result) => getApiError(result.reason));
      setError([...new Set(errors)].join(" "));
      setLastUpdated(new Date());
      setLoading(false);
    }

    loadDashboard();
    const timer = window.setInterval(loadDashboard, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [dashboardDate]);

  const counts = useMemo(
    () =>
      appointments.reduce((summary, appointment) => {
        summary[appointment.status] = (summary[appointment.status] ?? 0) + 1;
        return summary;
      }, {}),
    [appointments],
  );
  const worklist = appointments
    .filter((appointment) =>
      ["PENDING", "CONFIRMED", "CHECKED_IN"].includes(appointment.status),
    )
    .slice()
    .sort((left, right) => left.startTime.localeCompare(right.startTime))
    .slice(0, 8);
  const readyReports = reports.filter((report) => report.status === "READY");

  return (
    <section className="space-y-6">
      <div className="module-hero-card">
        <div className="grid gap-5 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-300">
              OPD staff workspace
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">
              Patient intake dashboard
            </h1>
            <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300 sm:text-base">
              Register walk-ins, review appointment intake, maintain patient
              records, and prepare operational reports.
            </p>
          </div>
          <label className="text-sm font-bold text-slate-200">
            Dashboard date
            <input
              type="date"
              value={dashboardDate}
              onChange={(event) => {
                setDashboardDate(event.target.value);
                setLoading(true);
              }}
              className="aesthetic-input mt-1 py-2.5"
            />
          </label>
        </div>
        <p className="mt-4 border-t border-white/10 pt-3 text-sm font-semibold text-slate-300">
          {lastUpdated
            ? `Updated ${lastUpdated.toLocaleTimeString()}`
            : "Loading current records"}
        </p>
      </div>

      {error ? <div className="status-error">{error}</div> : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          label="Appointments"
          value={appointments.length}
          detail="Records for the selected date"
        />
        <Metric
          label="Pending"
          value={counts.PENDING ?? 0}
          detail="Requests awaiting intake review"
          tone="amber"
        />
        <Metric
          label="Confirmed"
          value={counts.CONFIRMED ?? 0}
          detail="Patients expected for their visit"
          tone="blue"
        />
        <Metric
          label="Reports"
          value={readyReports.length}
          detail="Generated files ready to download"
          tone="emerald"
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Register walk-in", "/staff/walk-ins"],
          ["Review appointments", "/staff/appointments"],
          ["Patient directory", "/staff/patients"],
          ["Open reports", "/staff/reports"],
        ].map(([label, href]) => (
          <Link
            key={href}
            to={href}
            className="rounded-xl border border-slate-200 bg-white px-4 py-4 text-sm font-black text-slate-800 shadow-sm transition hover:border-cyan-300 hover:text-cyan-800"
          >
            {label}
          </Link>
        ))}
      </div>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
              Patient intake
            </p>
            <h2 className="mt-1 text-xl font-black text-slate-950">
              Appointments needing attention
            </h2>
          </div>
          <Link to="/staff/appointments" className="quiet-action px-3 py-2 text-xs">
            View all
          </Link>
        </div>

        {loading ? (
          <div className="p-8 text-sm text-slate-500">Loading appointments...</div>
        ) : worklist.length === 0 ? (
          <div className="patient-empty-state m-5">
            No appointment action is needed for this date.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {worklist.map((appointment) => (
              <article
                key={appointment.id}
                className="grid gap-3 px-5 py-4 sm:grid-cols-[1fr_auto] sm:items-center"
              >
                <div>
                  <p className="font-black text-slate-950">
                    {appointment.patient.name}
                  </p>
                  <p className="mt-1 text-sm text-slate-500">
                    {appointment.startTime} - {appointment.endTime} |{" "}
                    {appointment.doctor.name}
                  </p>
                </div>
                <StatusPill status={appointment.status} />
              </article>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
