import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import { getDoctorAppointments } from "../../services/doctorModuleService.js";
import { getHospitalDateText } from "../../utils/appointmentCheckInWindow.js";
import { formatLongDate } from "../../utils/date.js";
import { summarizeSecretaryQueue } from "../../utils/secretaryQueueSummary.js";
import { formatStatusLabel } from "../../utils/statusTone.js";
import { DoctorPostSyncNotes } from "./DoctorPostSyncNotes.jsx";

const priorityLabels = { PENDING: "Pending", APPROVED: "Priority", REJECTED: "Not approved" };

function QueuePatient({ appointment, nextQueueId }) {
  const { queue, patient } = appointment;
  const numberTone = !queue
    ? "border-pending-200 bg-white text-pending-800"
    : queue.priority?.status === "APPROVED"
      ? "border-accent-200 bg-accent-50 text-accent-700"
      : "border-brand-100 bg-brand-50 text-brand-800";
  return (
    <article className={`grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-4 px-5 py-4 ${queue ? "transition hover:bg-canvas-soft/70" : "bg-pending-50/30"}`}>
      <div className={`grid h-11 w-11 place-items-center rounded-lg border text-xl font-semibold ${numberTone}`}>
        {queue?.queueNumber ?? "--"}
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="break-words font-semibold text-ink">{patient.name}</h3>
          {queue ? <StatusBadge kind="queue" status={queue.status} /> : (
            <StatusBadge kind="appointment" status={appointment.status} label={appointment.status === "CONFIRMED" ? "Awaiting arrival" : "Checked in"} />
          )}
          {queue?.boardPosition ? <span className="text-xs font-semibold text-ink-soft">Line #{queue.boardPosition}</span> : null}
          {queue && queue.id === nextQueueId ? <span className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-semibold uppercase text-brand-800">Next up</span> : null}
          {queue?.priority ? (
            <StatusBadge
              kind="priority"
              status={queue.priority.status}
              label={`${formatStatusLabel(queue.priority.category)} · ${priorityLabels[queue.priority.status] ?? formatStatusLabel(queue.priority.status)}`}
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
  ).sort((left, right) => left.startTime.localeCompare(right.startTime));
  // Booked patients are monitored in Appointments, as on the secretary's board.
  const scheduleQueue = queued.filter((appointment) => appointment.queue.lane === "SCHEDULE");
  const queueSession = queued.find((appointment) => appointment.queue.session)?.queue.session;
  const metrics = [
    ["Active line", queued.filter((appointment) => ["WAITING", "CALLED", "SERVING"].includes(appointment.queue.status)).length],
    ["Awaiting check-in", awaitingQueue.length],
    ["Waiting", queued.filter((appointment) => appointment.queue.status === "WAITING").length],
    ["Completed", queued.filter((appointment) => appointment.queue.status === "COMPLETED").length],
  ];

  return (
    <section>
      <PageHeader
        title="Queue"
        description="Monitor your clinic's by-schedule line. View booked patients in Appointments."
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
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline px-5 py-4">
          <div>
            <p className="text-sm font-semibold text-accent-700">Queue board</p>
            <h2 className="mt-1 text-xl font-semibold text-ink">{formatLongDate(date)}</h2>
          </div>
          {queueSession ? (
            <div className="flex flex-col items-start gap-1.5 sm:items-end">
              <span className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase ${queueSession.status === "OPEN" ? "border-success-200 bg-success-50 text-success-800" : "border-hairline bg-canvas-soft text-ink-soft"}`}>
                {queueSession.status}
              </span>
              <p className="text-xs font-semibold text-ink-soft">
                {queueSession.status === "CLOSED"
                  ? "Closed automatically after clinic hours."
                  : "Closes automatically after clinic hours when the active line is clear."}
              </p>
            </div>
          ) : null}
        </div>

        {loading ? <p className="patient-empty-state m-5">Loading queue...</p> : error && !lastUpdatedAt ? (
          <p className="patient-empty-state m-5">The queue could not be loaded. Use Refresh to try again.</p>
        ) : (
          <>
            {serving ? (
              <section aria-label="Now serving" className="flex flex-wrap items-center gap-4 border-b border-active-200 bg-active-50 px-5 py-3">
                <p className="text-xs font-semibold uppercase text-active-800">Now serving</p>
                <span className={`grid h-9 w-9 place-items-center rounded-lg border font-semibold ${serving.queue.priority?.status === "APPROVED" ? "border-accent-200 bg-accent-50 text-accent-700" : "border-active-200 bg-active-50 text-active-800"}`}>
                  {serving.queue.queueNumber}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="break-words font-semibold text-ink">{serving.patient.name}</p>
                    {serving.queue.priority?.status === "APPROVED" ? (
                      <StatusBadge kind="priority" status="APPROVED" label={`${formatStatusLabel(serving.queue.priority.category)} · Priority`} />
                    ) : null}
                  </div>
                  <p className="text-xs text-ink-soft">{serving.startTime} - {serving.endTime}</p>
                </div>
              </section>
            ) : null}
            <div className="divide-y divide-hairline">
              {awaitingQueue.length ? (
                <section aria-label="Awaiting check-in" className="divide-y divide-hairline">
                  {awaitingQueue.map((appointment) => <QueuePatient key={appointment.id} appointment={appointment} />)}
                </section>
              ) : null}
              <section aria-label="By schedule" className="min-w-0">
                <div className="flex items-center justify-between gap-3 border-b border-hairline bg-canvas-soft px-5 py-2.5">
                  <h3 className="text-sm font-medium text-ink-soft">By schedule</h3>
                  <span className="text-xs font-semibold text-ink-soft">{scheduleQueue.length} {scheduleQueue.length === 1 ? "patient" : "patients"}</span>
                </div>
                {scheduleQueue.length ? (
                  <div className="divide-y divide-hairline">
                    {scheduleQueue.map((appointment) => <QueuePatient key={appointment.id} appointment={appointment} nextQueueId={nextWaiting?.queue.id} />)}
                  </div>
                ) : <p className="px-5 py-4 text-sm font-semibold text-ink-soft">No same-day schedule patients in the line.</p>}
              </section>
              <div className="px-5 py-3">
                <Link to="/doctor/appointments" className="text-sm font-semibold text-brand-800 underline underline-offset-4">View booked appointments</Link>
              </div>
            </div>
          </>
        )}
      </div>
      <DoctorPostSyncNotes />
    </section>
  );
}
