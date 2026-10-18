import { useCallback, useEffect, useRef, useState } from "react";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import { getDoctorAppointments } from "../../services/doctorModuleService.js";
import { getHospitalDateText } from "../../utils/appointmentCheckInWindow.js";
import { formatLongDate } from "../../utils/date.js";
import { summarizeSecretaryQueue } from "../../utils/secretaryQueueSummary.js";
import { formatStatusLabel } from "../../utils/statusTone.js";

const lanes = [
  { key: "APPOINTMENT", label: "By appointment" },
  { key: "SCHEDULE", label: "By schedule" },
];

function QueuePatient({ appointment, nextQueueId }) {
  const { queue, patient } = appointment;
  return (
    <article className="grid grid-cols-[3rem_minmax(0,1fr)] gap-4 border-t border-hairline px-5 py-4">
      <div className="grid h-11 w-11 place-items-center rounded-lg border border-hairline bg-canvas-soft text-xl font-semibold text-ink">
        {queue.queueNumber}
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="break-words font-semibold text-ink">{patient.name}</h3>
          <StatusBadge kind="queue" status={queue.status} />
          {queue.boardPosition ? <span className="text-xs text-ink-soft">Line #{queue.boardPosition}</span> : null}
          {queue.id === nextQueueId ? <span className="soft-pill">Next up</span> : null}
          {queue.priority ? (
            <StatusBadge
              kind="priority"
              status={queue.priority.status}
              label={`${formatStatusLabel(queue.priority.category)} · ${formatStatusLabel(queue.priority.status)}`}
            />
          ) : null}
        </div>
        <p className="mt-1 break-words text-sm text-ink-soft">
          {patient.contactNumber ? `${patient.contactNumber} | ` : ""}
          {appointment.startTime} - {appointment.endTime}
        </p>
        {appointment.reasonForVisit ? <p className="mt-1 break-words text-sm text-ink-soft">{appointment.reasonForVisit}</p> : null}
      </div>
    </article>
  );
}

export function DoctorQueuePage() {
  const [date, setDate] = useState(getHospitalDateText);
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const mountedRef = useRef(false);
  const requestRef = useRef(0);

  const loadQueue = useCallback(async () => {
    const request = ++requestRef.current;
    try {
      const result = await getDoctorAppointments({ date });
      if (!mountedRef.current || request !== requestRef.current) return;
      setAppointments(result.appointments);
      setLastUpdatedAt(new Date());
      setError("");
    } catch (requestError) {
      if (mountedRef.current && request === requestRef.current) setError(getApiError(requestError));
    } finally {
      if (mountedRef.current && request === requestRef.current) setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    mountedRef.current = true;
    loadQueue();
    const timer = window.setInterval(loadQueue, 10000);
    return () => {
      mountedRef.current = false;
      requestRef.current += 1;
      window.clearInterval(timer);
    };
  }, [loadQueue]);
  useRealtimeRefresh(loadQueue);

  const { queued, serving, nextWaiting } = summarizeSecretaryQueue(appointments);
  const awaitingQueue = appointments.filter((appointment) =>
    !appointment.queue && ["CONFIRMED", "CHECKED_IN"].includes(appointment.status),
  );
  const queueSession = queued.find((appointment) => appointment.queue.session)?.queue.session;
  const metrics = [
    ["Active line", queued.filter((appointment) => ["WAITING", "CALLED", "SERVING"].includes(appointment.queue.status)).length],
    ["Awaiting queue number", awaitingQueue.length],
    ["Waiting", queued.filter((appointment) => appointment.queue.status === "WAITING").length],
    ["Completed", queued.filter((appointment) => appointment.queue.status === "COMPLETED").length],
  ];

  return (
    <section>
      <PageHeader
        title="Queue"
        description="Monitor your patients and the queue managed by your secretary."
        actions={<button type="button" onClick={loadQueue} disabled={loading} className="quiet-action px-4 py-2.5 text-sm disabled:opacity-50">Refresh</button>}
        filters={
          <label className="block min-w-56 text-sm font-semibold text-ink">
            Queue date
            <input
              type="date"
              value={date}
              onChange={(event) => {
                if (!event.target.value) return;
                requestRef.current += 1;
                setDate(event.target.value);
                setAppointments([]);
                setLoading(true);
                setError("");
                setLastUpdatedAt(null);
              }}
              className="aesthetic-input mt-1.5 py-2.5"
            />
          </label>
        }
        meta={lastUpdatedAt ? `Updated ${lastUpdatedAt.toLocaleTimeString()}` : null}
      />

      {error ? <div role="alert" className="status-error">{error}</div> : null}

      <div className="surface-card mt-5 grid overflow-hidden sm:grid-cols-4">
        {metrics.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-3 border-b border-hairline px-4 py-3 last:border-b-0 sm:block sm:border-b-0 sm:border-r sm:last:border-r-0">
            <p className="text-xs font-semibold uppercase text-ink-soft">{label}</p>
            <p className="text-xl font-semibold text-ink sm:mt-1">{loading ? "..." : value}</p>
          </div>
        ))}
      </div>

      <div className="surface-card mt-5 overflow-hidden" aria-busy={loading}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-5 py-4">
          <h2 className="text-xl font-semibold text-ink">{formatLongDate(date)}</h2>
          {queueSession ? <p className="text-sm text-ink-soft">Clinic status: <strong>{formatStatusLabel(queueSession.status)}</strong></p> : null}
        </div>

        {loading ? <p className="patient-empty-state m-5">Loading queue...</p> : error && !lastUpdatedAt ? (
          <p className="patient-empty-state m-5">The queue could not be loaded. Use Refresh to try again.</p>
        ) : !queued.length && !awaitingQueue.length ? (
          <p className="patient-empty-state m-5">No queued or booked patients for this date.</p>
        ) : (
          <>
            <section aria-label="Now serving" className="border-b border-hairline bg-active-50 px-5 py-4">
              <p className="text-xs font-semibold uppercase text-active-800">Now serving</p>
              <p className="mt-1 break-words font-semibold text-ink">
                {serving ? `#${serving.queue.queueNumber} · ${serving.patient.name}` : "No patient is currently being served."}
              </p>
            </section>
            <div className="grid divide-y divide-hairline xl:grid-cols-2 xl:divide-x xl:divide-y-0">
              {lanes.map((lane) => {
                const patients = queued.filter((appointment) => appointment.queue.lane === lane.key);
                return (
                  <section key={lane.key} aria-label={lane.label} className="min-w-0">
                    <h2 className="px-5 py-4 font-semibold text-ink">{lane.label}</h2>
                    {patients.length ? patients.map((appointment) => (
                      <QueuePatient key={appointment.id} appointment={appointment} nextQueueId={nextWaiting?.queue.id} />
                    )) : <p className="px-5 pb-5 text-sm text-ink-soft">No patients in this lane.</p>}
                  </section>
                );
              })}
            </div>
            {awaitingQueue.length ? (
              <section aria-label="Awaiting queue number" className="border-t border-hairline">
                <h2 className="px-5 py-4 font-semibold text-ink">Awaiting queue number</h2>
                {awaitingQueue.map((appointment) => (
                  <article key={appointment.id} className="border-t border-hairline px-5 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="break-words font-semibold text-ink">{appointment.patient.name}</h3>
                      <StatusBadge kind="appointment" status={appointment.status} />
                    </div>
                    <p className="mt-1 text-sm text-ink-soft">{appointment.startTime} - {appointment.endTime}</p>
                  </article>
                ))}
              </section>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
