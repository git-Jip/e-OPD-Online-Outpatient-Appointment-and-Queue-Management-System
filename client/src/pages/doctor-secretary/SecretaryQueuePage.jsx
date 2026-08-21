import { useCallback, useEffect, useMemo, useState } from "react";
import { getApiError } from "../../services/api.js";
import { getDoctorAppointments } from "../../services/doctorModuleService.js";
import { formatLongDate, getLocalDateText } from "../../utils/date.js";

const today = getLocalDateText();
const activeQueueStatuses = ["WAITING", "CALLED", "SERVING"];

function queueTone(status) {
  const tones = {
    WAITING: "border-slate-200 bg-slate-50 text-slate-700",
    CALLED: "border-blue-200 bg-blue-50 text-blue-800",
    SERVING: "border-emerald-200 bg-emerald-50 text-emerald-800",
    COMPLETED: "border-cyan-200 bg-cyan-50 text-cyan-800",
    SKIPPED: "border-amber-200 bg-amber-50 text-amber-800",
    CANCELLED: "border-red-200 bg-red-50 text-red-700",
  };

  return tones[status] ?? tones.WAITING;
}

function formatStatus(status) {
  return status.replaceAll("_", " ");
}

function SummaryCard({ label, value, tone }) {
  return (
    <div className={`rounded-xl border bg-gradient-to-br p-4 shadow-sm ${tone}`}>
      <p className="text-xs font-black uppercase tracking-wide opacity-70">
        {label}
      </p>
      <p className="mt-1 text-3xl font-black tracking-tight">{value}</p>
    </div>
  );
}

export function SecretaryQueuePage() {
  const [appointments, setAppointments] = useState([]);
  const [date, setDate] = useState(today);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const loadQueue = useCallback(async () => {
    setError("");
    try {
      const result = await getDoctorAppointments({ date });
      setAppointments(result.appointments);
      setLastUpdatedAt(new Date());
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    loadQueue();
    const timer = window.setInterval(loadQueue, 10000);
    return () => window.clearInterval(timer);
  }, [loadQueue]);

  const queuedAppointments = useMemo(
    () =>
      appointments
        .filter((appointment) => appointment.queue)
        .sort((left, right) => {
          const leftNumber = left.queue?.queueNumber ?? Number.MAX_SAFE_INTEGER;
          const rightNumber = right.queue?.queueNumber ?? Number.MAX_SAFE_INTEGER;
          return leftNumber - rightNumber;
        }),
    [appointments],
  );
  const waitingAppointments = queuedAppointments.filter(
    (appointment) => appointment.queue.status === "WAITING",
  );
  const calledAppointments = queuedAppointments.filter(
    (appointment) => appointment.queue.status === "CALLED",
  );
  const servingAppointment = queuedAppointments.find(
    (appointment) => appointment.queue.status === "SERVING",
  );
  const activeQueue = queuedAppointments.filter((appointment) =>
    activeQueueStatuses.includes(appointment.queue.status),
  );
  const completedCount = queuedAppointments.filter(
    (appointment) => appointment.queue.status === "COMPLETED",
  ).length;

  return (
    <section className="mx-auto max-w-6xl">
      <div className="secretary-hero-card">
        <div className="grid gap-5 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
              Doctor secretary
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">
              Queue viewing
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600 sm:text-base">
              Monitor the assigned doctor's current queue, called patients, and
              visit progress.
            </p>
          </div>
          <label className="block min-w-56 text-sm font-bold text-slate-700">
            Queue date
            <input
              type="date"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                setLoading(true);
                setLastUpdatedAt(null);
              }}
              className="aesthetic-input mt-1.5 border-slate-200 bg-white/95 py-2.5 focus:border-blue-500 focus:ring-blue-100"
            />
          </label>
        </div>
      </div>

      {error ? <div className="status-error mt-5">{error}</div> : null}

      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="Queued"
          value={queuedAppointments.length}
          tone="border-cyan-100 from-cyan-50 to-white text-cyan-900 shadow-cyan-950/5"
        />
        <SummaryCard
          label="Waiting"
          value={waitingAppointments.length}
          tone="border-slate-200 from-white to-slate-50 text-slate-900 shadow-slate-950/5"
        />
        <SummaryCard
          label="Called"
          value={calledAppointments.length}
          tone="border-blue-100 from-blue-50 to-white text-blue-900 shadow-blue-950/5"
        />
        <SummaryCard
          label="Completed"
          value={completedCount}
          tone="border-emerald-100 from-emerald-50 to-white text-emerald-900 shadow-emerald-950/5"
        />
      </div>

      <div className="mt-6 grid gap-5 xl:grid-cols-[20rem_minmax(0,1fr)]">
        <aside className="surface-card p-5 xl:sticky xl:top-24 xl:self-start">
          <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
            Now serving
          </p>
          {servingAppointment ? (
            <div className="mt-4">
              <div className="grid h-24 w-24 place-items-center rounded-xl border border-emerald-200 bg-emerald-50 text-4xl font-black text-emerald-800">
                {servingAppointment.queue.queueNumber}
              </div>
              <p className="mt-4 text-xl font-black text-slate-950">
                {servingAppointment.patient.name}
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-500">
                {servingAppointment.startTime} - {servingAppointment.endTime}
              </p>
              <p className="mt-3 text-sm leading-6 text-slate-600">
                {servingAppointment.reasonForVisit || "No visit reason listed."}
              </p>
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-5 text-sm font-semibold text-slate-500">
              No patient is marked serving.
            </div>
          )}

          <div className="mt-5 border-t border-slate-100 pt-4">
            <p className="text-sm font-bold text-slate-500">Active queue</p>
            <p className="mt-1 text-3xl font-black text-slate-950">
              {activeQueue.length}
            </p>
          </div>
        </aside>

        <div className="surface-card overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-4">
            <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
              Queue board
            </p>
            <h2 className="mt-1 text-xl font-black tracking-tight text-slate-950">
              {formatLongDate(date)}
            </h2>
            {lastUpdatedAt ? (
              <p className="mt-1 text-sm font-semibold text-slate-500">
                Last refreshed {lastUpdatedAt.toLocaleTimeString()}
              </p>
            ) : null}
          </div>

          {loading ? (
            <div className="patient-empty-state m-5">Loading queue...</div>
          ) : queuedAppointments.length === 0 ? (
            <div className="patient-empty-state m-5">
              No queued patients for this date.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {queuedAppointments.map((appointment) => (
                <article
                  key={appointment.id}
                  className="grid gap-4 p-5 transition hover:bg-cyan-50/35 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:items-center"
                >
                  <div className="grid h-14 w-14 place-items-center rounded-xl border border-cyan-100 bg-cyan-50 text-2xl font-black text-cyan-800">
                    {appointment.queue.queueNumber}
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-black text-slate-950">
                        {appointment.patient.name}
                      </h3>
                      <span className={`rounded-full border px-3 py-1 text-xs font-black uppercase ${queueTone(appointment.queue.status)}`}>
                        {formatStatus(appointment.queue.status)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-slate-500">
                      {appointment.patient.contactNumber} | {appointment.startTime}
                      -{appointment.endTime}
                    </p>
                    {appointment.reasonForVisit ? (
                      <p className="mt-2 text-sm leading-6 text-slate-600">
                        {appointment.reasonForVisit}
                      </p>
                    ) : null}
                  </div>

                  <div className="text-sm font-black text-slate-700 lg:text-right">
                    <p>{formatStatus(appointment.status)}</p>
                    <p className="mt-1 text-xs font-bold uppercase tracking-wide text-slate-400">
                      Appointment
                    </p>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
