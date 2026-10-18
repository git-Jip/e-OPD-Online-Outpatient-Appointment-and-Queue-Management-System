import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { getApiError } from "../../services/api.js";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getReportsPage } from "../../services/operationsService.js";
import { getStaffAppointments } from "../../services/staffService.js";
import { getLocalDateText } from "../../utils/date.js";

const today = getLocalDateText();

function StatusPill({ status }) {
  return <StatusBadge kind="appointment" status={status} />;
}

function Metric({ label, value, detail, tone = "brand" }) {
  /* Keyed by role rather than by hue, so a palette change does not leave a
     prop called "cyan" rendering green. A tile that counts a status uses that
     status's own tone -- the Pending tile and a pending badge should not be
     different colours -- which is also why the action orange is not offered
     here. A tile is a readout, not a control. */
  const tones = {
    brand: "border-brand-100 bg-brand-50 text-brand-900",
    brandDeep: "border-brand-deep-100 bg-brand-deep-50 text-brand-deep-900",
    info: "border-info-100 bg-info-50 text-info-900",
    pending: "border-pending-100 bg-pending-50 text-pending-900",
  };

  return (
    <article className={`rounded-2xl border p-5 ${tones[tone]}`}>
      <p className="text-xs font-semibold opacity-70">
        {label}
      </p>
      <p className="mt-2 text-3xl font-semibold tracking-tight">{value}</p>
      <p className="mt-2 text-sm text-ink-soft">{detail}</p>
    </article>
  );
}

export function StaffDashboard() {
  const [dashboardDate, setDashboardDate] = useState(today);
  const [appointments, setAppointments] = useState([]);
  const [readyReportCount, setReadyReportCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [error, setError] = useState("");
  const [realtimeRevision, setRealtimeRevision] = useState(0);
  useRealtimeRefresh(() => setRealtimeRevision((current) => current + 1));

  useEffect(() => {
    let active = true;

    async function loadDashboard() {
      const results = await Promise.allSettled([
        getStaffAppointments({ date: dashboardDate }),
        getReportsPage({ limit: 1, summary: "true" }),
      ]);
      if (!active) return;

      if (results[0].status === "fulfilled") {
        setAppointments(results[0].value);
      }
      if (results[1].status === "fulfilled") {
        setReadyReportCount(results[1].value.summary.readyCount);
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
  }, [dashboardDate, realtimeRevision]);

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

  return (
    <section className="space-y-6">
      <div className="staff-hero-card">
        <div className="grid gap-5 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <p className="text-sm font-semibold text-(--hero-eyebrow)">
              OPD staff workspace
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
              Patient intake dashboard
            </h1>
            <p className="mt-3 max-w-3xl text-sm leading-6 text-(--hero-body) sm:text-base">
              Register walk-ins, review appointment intake, maintain patient
              records, and prepare operational reports.
            </p>
          </div>
          <label className="text-sm font-semibold text-(--hero-body)">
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
        <p className="mt-4 border-t border-hairline pt-3 text-sm font-semibold text-(--hero-body)">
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
          tone="pending"
        />
        <Metric
          label="Confirmed"
          value={counts.CONFIRMED ?? 0}
          detail="Patients expected for their visit"
          tone="info"
        />
        <Metric
          label="Reports"
          value={readyReportCount}
          detail="Generated files ready to download"
          tone="brandDeep"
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
            className="rounded-xl border border-hairline bg-white px-4 py-4 text-sm font-semibold text-ink transition hover:border-accent-400 hover:text-accent-700"
          >
            {label}
          </Link>
        ))}
      </div>

      <section className="overflow-hidden rounded-xl border border-hairline bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-5 py-4">
          <div>
            <p className="text-sm font-semibold text-accent-700">
              Patient intake
            </p>
            <h2 className="mt-1 text-xl font-semibold text-ink">
              Appointments needing attention
            </h2>
          </div>
          <Link to="/staff/appointments" className="quiet-action px-3 py-2 text-xs">
            View all
          </Link>
        </div>

        {loading ? (
          <div className="p-8 text-sm text-ink-soft">Loading appointments...</div>
        ) : worklist.length === 0 ? (
          <div className="patient-empty-state m-5">
            No appointment action is needed for this date.
          </div>
        ) : (
          <div className="divide-y divide-hairline">
            {worklist.map((appointment) => (
              <article
                key={appointment.id}
                className="grid gap-3 px-5 py-4 sm:grid-cols-[1fr_auto] sm:items-center"
              >
                <div>
                  <p className="font-semibold text-ink">
                    {appointment.patient.name}
                  </p>
                  <p className="mt-1 text-sm text-ink-soft">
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
