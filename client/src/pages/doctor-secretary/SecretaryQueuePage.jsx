import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getApiError } from "../../services/api.js";
import {
  assignSecretaryAppointmentQueue,
  autoAssignSecretaryQueues,
  createSecretaryPriorityRequest,
  getDoctorAppointments,
  notifySecretaryQueuePatient,
  updateSecretaryQueueSessionStatus,
  updateSecretaryQueueStatus,
} from "../../services/doctorModuleService.js";
import { formatLongDate, getLocalDateText } from "../../utils/date.js";

const today = getLocalDateText();
const activeQueueStatuses = ["WAITING", "CALLED", "SERVING"];
const queueAssignableStatuses = ["CONFIRMED", "CHECKED_IN"];
const secondaryQueueActions = {
  WAITING: ["SKIPPED", "CANCELLED"],
  CALLED: ["SKIPPED", "CANCELLED"],
  SERVING: ["CANCELLED"],
  SKIPPED: ["CANCELLED"],
};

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

const queueBoardStatusRank = { SERVING: 0, CALLED: 1, WAITING: 2 };

// Board order: active entries, then waiting entries with verified priority
// ahead of regular patients, then finished entries; each by queue number.
function compareQueueBoardEntries(left, right) {
  const rank = ({ queue }) => [
    queueBoardStatusRank[queue.status] ?? 3,
    queue.status === "WAITING" && queue.priority?.status === "APPROVED" ? 0 : 1,
    queue.queueNumber,
  ];
  const leftRank = rank(left);
  const rightRank = rank(right);
  const index = leftRank.findIndex((value, position) => value !== rightRank[position]);
  return index === -1 ? 0 : leftRank[index] - rightRank[index];
}

function formatStatus(status) {
  return status.replaceAll("_", " ");
}

function QueueMetric({ label, value }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 last:border-b-0 sm:block sm:border-b-0 sm:border-r sm:last:border-r-0">
      <p className="text-xs font-bold uppercase text-slate-500">{label}</p>
      <p className="text-xl font-black text-slate-950 sm:mt-1">{value}</p>
    </div>
  );
}

export function SecretaryQueuePage() {
  const [appointments, setAppointments] = useState([]);
  const [date, setDate] = useState(today);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [callingQueueId, setCallingQueueId] = useState("");
  const [notifyingQueueId, setNotifyingQueueId] = useState("");
  const [assigningAppointmentId, setAssigningAppointmentId] = useState("");
  const [updatingQueueAction, setUpdatingQueueAction] = useState("");
  const [updatingSession, setUpdatingSession] = useState(false);
  const [autoAssigning, setAutoAssigning] = useState(false);
  const [prioritySelections, setPrioritySelections] = useState({});
  const autoAssigningRef = useRef(false);

  const loadQueue = useCallback(async () => {
    setError("");
    try {
      const result = await getDoctorAppointments({ date });
      const readyForAutoAssignment = result.appointments.filter(
        (appointment) =>
          !appointment.queue &&
          queueAssignableStatuses.includes(appointment.status),
      );

      if (
        date === today &&
        readyForAutoAssignment.length > 0 &&
        !autoAssigningRef.current
      ) {
        autoAssigningRef.current = true;
        setAutoAssigning(true);

        try {
          const assignedAppointments = await autoAssignSecretaryQueues(date);
          if (assignedAppointments.length > 0) {
            const refreshed = await getDoctorAppointments({ date });
            setAppointments(refreshed.appointments);
          } else {
            setAppointments(result.appointments);
          }
        } catch (assignmentError) {
          setAppointments(result.appointments);
          throw assignmentError;
        } finally {
          autoAssigningRef.current = false;
          setAutoAssigning(false);
        }
      } else {
        setAppointments(result.appointments);
      }

      setLastUpdatedAt(new Date());
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [date]);

  async function callPatient(queueId) {
    setError("");
    setMessage("");
    setCallingQueueId(queueId);
    try {
      const queue = await updateSecretaryQueueStatus(queueId, "CALLED");
      setMessage(`Queue number ${queue.queueNumber} marked called.`);
      await loadQueue();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setCallingQueueId("");
    }
  }

  async function changeQueueStatus(queueId, status) {
    setError("");
    setMessage("");
    setUpdatingQueueAction(`${queueId}:${status}`);
    try {
      const queue = await updateSecretaryQueueStatus(queueId, status);
      setMessage(`Queue number ${queue.queueNumber} marked ${formatStatus(status).toLowerCase()}.`);
      await loadQueue();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setUpdatingQueueAction("");
    }
  }

  async function changeSession(sessionId, status) {
    setError("");
    setMessage("");
    setUpdatingSession(true);
    try {
      await updateSecretaryQueueSessionStatus(sessionId, status);
      setMessage(`Queue session is now ${status.toLowerCase()}.`);
      await loadQueue();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setUpdatingSession(false);
    }
  }

  async function requestPriority(queueId) {
    setError("");
    setMessage("");
    const category = prioritySelections[queueId] ?? "SENIOR_CITIZEN";
    try {
      await createSecretaryPriorityRequest(queueId, category);
      setMessage("Priority request submitted for verification.");
      await loadQueue();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  async function notifyPatient(queueId, noticeType) {
    setError("");
    setMessage("");
    setNotifyingQueueId(`${queueId}:${noticeType}`);
    try {
      const queue = await notifySecretaryQueuePatient(queueId, noticeType);
      setMessage(
        noticeType === "NEAR"
          ? `Queue number ${queue.queueNumber} was notified that their turn is near.`
          : `Queue number ${queue.queueNumber} was notified that it is their turn.`,
      );
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setNotifyingQueueId("");
    }
  }

  async function assignQueue(appointmentId) {
    setError("");
    setMessage("");
    setAssigningAppointmentId(appointmentId);
    try {
      const appointment = await assignSecretaryAppointmentQueue(appointmentId);
      setMessage(`Queue #${appointment.queue.queueNumber} was assigned and the patient was notified.`);
      await loadQueue();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setAssigningAppointmentId("");
    }
  }

  useEffect(() => {
    loadQueue();
    const timer = window.setInterval(loadQueue, 10000);
    return () => window.clearInterval(timer);
  }, [loadQueue]);

  const queuedAppointments = useMemo(
    () => appointments
      .filter((appointment) => appointment.queue)
      .sort(compareQueueBoardEntries),
    [appointments],
  );
  const queueReadyAppointments = useMemo(
    () => appointments
      .filter((appointment) => !appointment.queue && queueAssignableStatuses.includes(appointment.status))
      .sort((left, right) => left.startTime.localeCompare(right.startTime)),
    [appointments],
  );
  const waitingCount = queuedAppointments.filter((appointment) => appointment.queue.status === "WAITING").length;
  const completedCount = queuedAppointments.filter((appointment) => appointment.queue.status === "COMPLETED").length;
  const servingAppointment = queuedAppointments.find((appointment) => appointment.queue.status === "SERVING");
  const activeQueue = queuedAppointments.filter((appointment) => activeQueueStatuses.includes(appointment.queue.status));
  const activePositionByQueueId = useMemo(
    () => new Map(activeQueue.map((appointment, index) => [appointment.queue.id, index + 1])),
    [activeQueue],
  );
  const canAssignForSelectedDate = date === today;
  const hasQueueBoardRecords = queuedAppointments.length > 0 || queueReadyAppointments.length > 0;
  const queueSession = queuedAppointments.find((appointment) => appointment.queue.session)?.queue.session;

  return (
    <section className="mx-auto max-w-6xl">
      <div className="secretary-hero-card">
        <div className="grid gap-4 md:grid-cols-[1fr_auto] md:items-end">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-300">Doctor secretary</p>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-white">Queue</h1>
            <p className="mt-1 text-sm text-slate-300">Call patients and move the assigned doctor's line.</p>
          </div>
          <label className="block min-w-56 text-sm font-bold text-slate-200">
            Queue date
            <input
              type="date"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                setLoading(true);
                setLastUpdatedAt(null);
              }}
              className="aesthetic-input mt-1.5 border-slate-200 bg-white py-2.5"
            />
          </label>
        </div>
      </div>

      {error ? <div className="status-error">{error}</div> : null}
      {message ? <div className="status-success">{message}</div> : null}

      <div className="surface-card mt-5 grid overflow-hidden sm:grid-cols-4">
        <QueueMetric label="Active line" value={activeQueue.length} />
        <QueueMetric label="Ready to assign" value={autoAssigning ? "..." : queueReadyAppointments.length} />
        <QueueMetric label="Waiting" value={waitingCount} />
        <QueueMetric label="Completed" value={completedCount} />
      </div>

      <div className="surface-card mt-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.16em] text-cyan-700">Queue board</p>
            <h2 className="mt-1 text-xl font-black text-slate-950">{formatLongDate(date)}</h2>
            {lastUpdatedAt ? <p className="mt-1 text-xs font-semibold text-slate-500">Updated {lastUpdatedAt.toLocaleTimeString()}</p> : null}
          </div>
          {queueSession ? (
            <div className="flex flex-col items-end gap-1.5">
              <div className="flex items-center gap-2">
                <span className={`rounded-full border px-3 py-1 text-xs font-black uppercase ${queueSession.status === "OPEN" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-50 text-slate-600"}`}>
                  {queueSession.status}
                </span>
                {queueSession.status === "OPEN" ? (
                  <button type="button" disabled={updatingSession} onClick={() => changeSession(queueSession.id, "PAUSED")} className="quiet-action px-3 py-2 text-xs disabled:opacity-50">Pause</button>
                ) : null}
                {queueSession.status === "PAUSED" ? (
                  <button type="button" disabled={updatingSession} onClick={() => changeSession(queueSession.id, "OPEN")} className="quiet-action px-3 py-2 text-xs disabled:opacity-50">Resume</button>
                ) : null}
              </div>
              <p className="text-xs font-semibold text-slate-500">
                {queueSession.status === "CLOSED"
                  ? "Closed automatically after clinic hours."
                  : "Closes automatically after clinic hours when the active line is clear."}
              </p>
            </div>
          ) : null}
        </div>

        {servingAppointment ? (
          <div className="flex flex-wrap items-center gap-4 border-b border-emerald-100 bg-emerald-50/60 px-5 py-3">
            <span className="text-xs font-black uppercase text-emerald-700">Now serving</span>
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-emerald-700 font-black text-white">{servingAppointment.queue.queueNumber}</span>
            <div className="min-w-0">
              <p className="font-black text-slate-950">{servingAppointment.patient.name}</p>
              <p className="text-xs text-slate-500">{servingAppointment.startTime} - {servingAppointment.endTime}</p>
            </div>
          </div>
        ) : null}

        {loading ? (
          <div className="patient-empty-state m-5">Loading queue...</div>
        ) : !hasQueueBoardRecords ? (
          <div className="patient-empty-state m-5">No queued or confirmed patients for this date.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {queueReadyAppointments.map((appointment) => (
              <article key={appointment.id} className="grid gap-4 bg-amber-50/30 px-5 py-4 md:grid-cols-[3rem_minmax(0,1fr)_auto] md:items-center">
                <div className="grid h-11 w-11 place-items-center rounded-lg border border-amber-200 bg-white font-black text-amber-800">--</div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-black text-slate-950">{appointment.patient.name}</h3>
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-black uppercase text-amber-800">Ready</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-500">{appointment.patient.contactNumber} | {appointment.startTime} - {appointment.endTime}</p>
                  {appointment.reasonForVisit ? <p className="mt-1 truncate text-sm text-slate-600">{appointment.reasonForVisit}</p> : null}
                </div>
                <button
                  type="button"
                  onClick={() => assignQueue(appointment.id)}
                  disabled={!canAssignForSelectedDate || assigningAppointmentId === appointment.id || autoAssigning}
                  className="primary-action px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {assigningAppointmentId === appointment.id || autoAssigning ? "Assigning..." : canAssignForSelectedDate ? "Assign number" : "Available on visit day"}
                </button>
              </article>
            ))}

            {queuedAppointments.map((appointment) => {
              const queueId = appointment.queue.id;
              const queueStatus = appointment.queue.status;
              const canNotify = ["WAITING", "SKIPPED", "CALLED"].includes(queueStatus);
              const activePosition = activePositionByQueueId.get(queueId);
              const isThirdInLine = queueStatus === "WAITING" && activePosition === 3;
              const canAddPriority = !appointment.queue.priority && ["WAITING", "CALLED"].includes(queueStatus);
              const secondaryActions = secondaryQueueActions[queueStatus] ?? [];
              const hasMoreActions = canAddPriority || secondaryActions.length > 0;

              return (
                <article key={appointment.id} className="grid gap-4 px-5 py-4 transition hover:bg-slate-50/70 md:grid-cols-[3rem_minmax(0,1fr)_auto] md:items-center">
                  <div className="grid h-11 w-11 place-items-center rounded-lg border border-cyan-100 bg-cyan-50 text-xl font-black text-cyan-800">{appointment.queue.queueNumber}</div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-black text-slate-950">{appointment.patient.name}</h3>
                      <span className={`rounded-full border px-2.5 py-1 text-xs font-black uppercase ${queueTone(queueStatus)}`}>{formatStatus(queueStatus)}</span>
                      {activePosition ? <span className="text-xs font-bold text-slate-400">Line #{activePosition}</span> : null}
                      {appointment.queue.priority ? <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-black uppercase text-amber-800">{formatStatus(appointment.queue.priority.category)}</span> : null}
                    </div>
                    <p className="mt-1 text-sm text-slate-500">{appointment.patient.contactNumber} | {appointment.startTime} - {appointment.endTime}</p>
                    {appointment.reasonForVisit ? <p className="mt-1 truncate text-sm text-slate-600">{appointment.reasonForVisit}</p> : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 md:max-w-md md:justify-end">
                    {isThirdInLine ? (
                      <button type="button" onClick={() => notifyPatient(queueId, "NEAR")} disabled={notifyingQueueId === `${queueId}:NEAR`} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-black text-amber-800 disabled:opacity-50">
                        {notifyingQueueId === `${queueId}:NEAR` ? "Notifying..." : "Notify near"}
                      </button>
                    ) : null}
                    {canNotify ? (
                      <button type="button" onClick={() => notifyPatient(queueId, "TURN")} disabled={notifyingQueueId === `${queueId}:TURN`} className="quiet-action px-3 py-2 text-sm disabled:opacity-50">
                        {notifyingQueueId === `${queueId}:TURN` ? "Notifying..." : "Notify patient"}
                      </button>
                    ) : null}
                    {["WAITING", "SKIPPED"].includes(queueStatus) ? (
                      <button type="button" onClick={() => callPatient(queueId)} disabled={callingQueueId === queueId} className="primary-action px-3 py-2 text-sm disabled:opacity-50">
                        {callingQueueId === queueId ? "Updating..." : "Mark called"}
                      </button>
                    ) : null}
                    {queueStatus === "CALLED" ? (
                      <button type="button" onClick={() => changeQueueStatus(queueId, "SERVING")} disabled={updatingQueueAction === `${queueId}:SERVING`} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-black text-white disabled:opacity-50">Start visit</button>
                    ) : null}
                    {queueStatus === "SERVING" ? (
                      <button
                        type="button"
                        onClick={() => changeQueueStatus(queueId, "COMPLETED")}
                        disabled={
                          !appointment.diagnosis?.trim() ||
                          updatingQueueAction === `${queueId}:COMPLETED`
                        }
                        title={
                          appointment.diagnosis?.trim()
                            ? "Mark the appointment completed"
                            : "The doctor must record a diagnosis first"
                        }
                        className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-black text-white disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {updatingQueueAction === `${queueId}:COMPLETED`
                          ? "Updating..."
                          : "Complete"}
                      </button>
                    ) : null}
                    {queueStatus === "SERVING" && !appointment.diagnosis?.trim() ? (
                      <span className="text-xs font-bold text-amber-700">
                        Waiting for doctor&apos;s diagnosis
                      </span>
                    ) : null}

                    {hasMoreActions ? (
                      <details className="w-full sm:relative sm:w-auto">
                        <summary className="quiet-action inline-flex cursor-pointer list-none px-3 py-2 text-sm">More</summary>
                        <div className="mt-2 w-full rounded-lg border border-slate-200 bg-white p-3 shadow-xl sm:absolute sm:right-0 sm:z-20 sm:w-64">
                          {secondaryActions.map((action) => (
                            <button
                              key={action}
                              type="button"
                              onClick={() => changeQueueStatus(queueId, action)}
                              disabled={updatingQueueAction === `${queueId}:${action}`}
                              className="mb-2 block w-full rounded-lg border border-red-100 px-3 py-2 text-left text-sm font-bold text-red-700 last:mb-0 disabled:opacity-50"
                            >
                              {updatingQueueAction === `${queueId}:${action}` ? "Updating..." : formatStatus(action)}
                            </button>
                          ))}
                          {canAddPriority ? (
                            <div className="mt-2 border-t border-slate-100 pt-3">
                              <p className="mb-2 text-xs font-black uppercase text-slate-500">Priority</p>
                              <select
                                value={prioritySelections[queueId] ?? "SENIOR_CITIZEN"}
                                onChange={(event) => setPrioritySelections((current) => ({ ...current, [queueId]: event.target.value }))}
                                className="w-full rounded-lg border border-slate-300 px-2 py-2 text-sm"
                              >
                                <option value="SENIOR_CITIZEN">Senior citizen</option>
                                <option value="PERSON_WITH_DISABILITY">PWD</option>
                                <option value="PREGNANT">Pregnant</option>
                              </select>
                              <button type="button" onClick={() => requestPriority(queueId)} className="mt-2 w-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-black text-amber-800">Add priority</button>
                            </div>
                          ) : null}
                        </div>
                      </details>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
