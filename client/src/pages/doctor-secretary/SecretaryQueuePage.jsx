import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { getApiError } from "../../services/api.js";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import {
  assignSecretaryAppointmentQueue,
  autoAssignSecretaryQueues,
  createSecretaryPriorityRequest,
  getDoctorAppointments,
  notifySecretaryQueuePatient,
  updateSecretaryQueueSessionStatus,
  updateSecretaryQueueStatus,
  verifySecretaryPriorityRequest,
} from "../../services/doctorModuleService.js";
import {
  getAppointmentCheckInWindow,
  getHospitalDateText,
} from "../../utils/appointmentCheckInWindow.js";

const queueReadyStatuses = ["CONFIRMED", "CHECKED_IN"];
const legacyAutoAssignStatuses = ["CHECKED_IN"];
const secondaryQueueActions = {
  WAITING: ["SKIPPED", "CANCELLED"],
  CALLED: ["SKIPPED", "CANCELLED"],
  SERVING: ["CANCELLED"],
  SKIPPED: ["CANCELLED"],
};

function priorityStateLabel(status) {
  const labels = {
    PENDING: "Pending",
    APPROVED: "Priority",
    REJECTED: "Not approved",
  };
  return labels[status] ?? status;
}

function formatStatus(status) {
  return status.replaceAll("_", " ");
}

export function SecretaryQueuePage() {
  const [appointments, setAppointments] = useState([]);
  const [date, setDate] = useState(getHospitalDateText);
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
  const [verificationNotes, setVerificationNotes] = useState({});
  const [verifyingRequestId, setVerifyingRequestId] = useState("");
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const today = getHospitalDateText(currentTime);
  const isPastDate = date < today;
  const autoAssigningRef = useRef(false);

  const loadQueue = useCallback(async () => {
    setError("");
    try {
      const result = await getDoctorAppointments({ date });
      const readyForAutoAssignment = result.appointments.filter(
        (appointment) =>
          !appointment.queue &&
          appointment.bookingPath === "SCHEDULE" &&
          legacyAutoAssignStatuses.includes(appointment.status),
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

    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [date, today]);

  async function callPatient(queueId) {
    if (date < getHospitalDateText()) return;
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
    if (date < getHospitalDateText()) return;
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
    if (date < getHospitalDateText()) return;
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
    if (date < getHospitalDateText()) return;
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

  async function reviewPriority(requestId, decision) {
    if (date < getHospitalDateText()) return;
    setError("");
    setMessage("");
    setVerifyingRequestId(requestId);
    try {
      await verifySecretaryPriorityRequest(requestId, {
        status: decision,
        verificationNote: verificationNotes[requestId] ?? "",
      });
      setMessage(
        decision === "APPROVED"
          ? "Priority approved. The patient now waits ahead of regular patients."
          : "Priority was not approved. Queue order is unchanged.",
      );
      setVerificationNotes((current) => {
        const next = { ...current };
        delete next[requestId];
        return next;
      });
      await loadQueue();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setVerifyingRequestId("");
    }
  }

  async function notifyPatient(queueId, noticeType) {
    if (date < getHospitalDateText()) return;
    setError("");
    setMessage("");
    setNotifyingQueueId(`${queueId}:${noticeType}`);
    try {
      const queue = await notifySecretaryQueuePatient(queueId, noticeType);
      setMessage(
        noticeType === "NEAR"
          ? queue.smsStatus === "PENDING"
            ? `Queue #${queue.queueNumber} received an in-app notice. SMS queued for delivery.`
            : `Queue #${queue.queueNumber} received an in-app notice, but SMS could not be queued. Check the patient's mobile number.`
          : `Queue number ${queue.queueNumber} was notified that it is their turn.`,
      );
      if (noticeType === "NEAR") await loadQueue();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setNotifyingQueueId("");
    }
  }

  async function assignQueue(appointmentId) {
    if (date < getHospitalDateText()) return;
    setError("");
    setMessage("");
    setAssigningAppointmentId(appointmentId);
    try {
      const appointment = await assignSecretaryAppointmentQueue(appointmentId);
      setMessage(`Patient checked in. Queue #${appointment.queue.queueNumber} was assigned and the patient was notified.`);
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
  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  useRealtimeRefresh(loadQueue);

  /* The appointment lane is managed in Appointments. Keep the server's global
   * position so the schedule line still follows the shared serving order. */
  const queuedAppointments = useMemo(
    () => appointments
      .filter((appointment) => appointment.queue?.lane === "SCHEDULE")
      .sort((left, right) => {
        // Finished entries carry no position and settle at the end.
        const leftPosition = left.queue.boardPosition ?? Number.MAX_SAFE_INTEGER;
        const rightPosition = right.queue.boardPosition ?? Number.MAX_SAFE_INTEGER;
        return (
          leftPosition - rightPosition ||
          left.queue.queueNumber - right.queue.queueNumber
        );
      }),
    [appointments],
  );
  const queueReadyAppointments = useMemo(
    () => appointments
      .filter((appointment) =>
        !appointment.queue &&
        appointment.bookingPath === "SCHEDULE" &&
        queueReadyStatuses.includes(appointment.status))
      .sort((left, right) => left.startTime.localeCompare(right.startTime)),
    [appointments],
  );
  const pendingPriorityCount = queuedAppointments.filter(
    (appointment) =>
      appointment.queue.priority?.status === "PENDING" &&
      ["WAITING", "CALLED"].includes(appointment.queue.status),
  ).length;
  const nextUpQueueId = appointments
    .filter((appointment) => appointment.queue?.status === "WAITING")
    .sort((left, right) =>
      (left.queue.boardPosition ?? Number.MAX_SAFE_INTEGER) -
      (right.queue.boardPosition ?? Number.MAX_SAFE_INTEGER),
    )[0]?.queue.id;
  const hasQueueBoardRecords = queuedAppointments.length > 0 || queueReadyAppointments.length > 0;
  const queueSession = appointments.find((appointment) => appointment.queue?.session)?.queue.session;

  /* One row in the same-day schedule line. */
  function renderQueueRow(appointment) {
    const queueId = appointment.queue.id;
    const queueStatus = appointment.queue.status;
    const canNotify = ["WAITING", "SKIPPED", "CALLED"].includes(queueStatus);
    const activePosition = appointment.queue.boardPosition;
    const priorityClaim = appointment.queue.priority;
    const isApprovedPriority = priorityClaim?.status === "APPROVED";
    const canAddPriority = !priorityClaim && ["WAITING", "CALLED"].includes(queueStatus);
    // Mirrors the server's isPriorityClaimReviewable: priority only
    // changes order while the patient is still in line today.
    const canReviewPriority =
      priorityClaim?.status === "PENDING" &&
      ["WAITING", "CALLED"].includes(queueStatus) &&
      date === today;
    const secondaryActions = secondaryQueueActions[queueStatus] ?? [];
    const hasMoreActions = canNotify || canAddPriority || canReviewPriority || secondaryActions.length > 0;

    return (
      <article key={appointment.id} className={`grid grid-cols-[3rem_minmax(0,1fr)] gap-x-4 gap-y-3 px-5 py-5 transition sm:px-6 xl:grid-cols-[3rem_minmax(0,1fr)_auto] xl:items-center ${queueStatus === "SERVING" ? "bg-brand-50/60" : "hover:bg-canvas-soft/70"}`}>
        <div className={`grid h-11 w-11 place-items-center rounded-lg border text-xl font-semibold ${isApprovedPriority ? "border-accent-200 bg-accent-50 text-accent-700" : "border-brand-100 bg-brand-50 text-brand-800"}`}>{appointment.queue.queueNumber}</div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-words font-semibold text-ink">{appointment.patient.name}</h3>
            <StatusBadge kind="queue" status={queueStatus} label={queueStatus === "SERVING" ? "Now serving" : undefined} />
            {queueId === nextUpQueueId ? <span className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-semibold uppercase text-brand-800">Next up</span> : null}
            {priorityClaim ? <StatusBadge kind="priority" label={`${formatStatus(priorityClaim.category)} \u00b7 ${priorityStateLabel(priorityClaim.status)}`} status={priorityClaim.status} /> : null}
          </div>
          <p className="mt-2 break-words text-sm text-ink-soft">{appointment.patient.contactNumber || "No contact recorded"}</p>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-soft">
            <span>{appointment.startTime} - {appointment.endTime}</span>
            {activePosition ? <span>Position {activePosition}</span> : null}
          </div>
          {appointment.reasonForVisit ? <p className="mt-2 break-words text-sm text-ink-soft">{appointment.reasonForVisit}</p> : null}
        </div>

        {!isPastDate ? <div className="col-start-2 flex min-w-0 flex-wrap items-center gap-2 xl:col-start-auto xl:max-w-sm xl:justify-end">
          {["WAITING", "SKIPPED"].includes(queueStatus) ? (
            <button type="button" onClick={() => callPatient(queueId)} disabled={callingQueueId === queueId} className="primary-action px-3 py-2 text-sm disabled:opacity-50">
              {callingQueueId === queueId ? "Updating..." : "Call patient"}
            </button>
          ) : null}
          {queueStatus === "CALLED" ? (
            <button type="button" onClick={() => changeQueueStatus(queueId, "SERVING")} disabled={updatingQueueAction === `${queueId}:SERVING`} className="rounded-lg bg-success-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Serve now</button>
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
              className="rounded-lg bg-success-700 px-3 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {updatingQueueAction === `${queueId}:COMPLETED`
                ? "Updating..."
                : "Complete"}
            </button>
          ) : null}
          {queueStatus === "SERVING" && !appointment.diagnosis?.trim() ? (
            <span className="text-xs font-semibold text-pending-700">
              Waiting for doctor&apos;s diagnosis
            </span>
          ) : null}

          {hasMoreActions ? (
            <details className="w-full sm:relative sm:w-auto">
              <summary className="quiet-action inline-flex cursor-pointer list-none px-3 py-2 text-sm">More</summary>
              <div className="mt-2 w-full rounded-lg border border-hairline bg-white p-3 shadow-sm sm:absolute sm:right-0 sm:z-20 sm:w-64">
                {canNotify ? (
                  <button type="button" onClick={() => notifyPatient(queueId, "TURN")} disabled={notifyingQueueId === `${queueId}:TURN`} className="mb-2 block w-full rounded-lg border border-hairline px-3 py-2 text-left text-sm font-semibold text-ink disabled:opacity-50">
                    {notifyingQueueId === `${queueId}:TURN` ? "Notifying..." : "Notify patient"}
                  </button>
                ) : null}
                {secondaryActions.map((action) => (
                  <button
                    key={action}
                    type="button"
                    onClick={() => changeQueueStatus(queueId, action)}
                    disabled={updatingQueueAction === `${queueId}:${action}`}
                    className="mb-2 block w-full rounded-lg border border-danger-100 px-3 py-2 text-left text-sm font-semibold text-danger-700 last:mb-0 disabled:opacity-50"
                  >
                    {updatingQueueAction === `${queueId}:${action}` ? "Updating..." : formatStatus(action)}
                  </button>
                ))}
                {canReviewPriority ? (
                  <div className="mt-2 border-t border-hairline pt-3">
                    <p className="mb-2 text-xs font-semibold uppercase text-ink-soft">Verify {formatStatus(priorityClaim.category).toLowerCase()}</p>
                    <textarea
                      rows="2"
                      value={verificationNotes[priorityClaim.id] ?? ""}
                      onChange={(event) => setVerificationNotes((current) => ({ ...current, [priorityClaim.id]: event.target.value }))}
                      placeholder="ID or record checked"
                      className="w-full rounded-lg border border-hairline px-2 py-2 text-sm"
                    />
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        onClick={() => reviewPriority(priorityClaim.id, "APPROVED")}
                        disabled={verifyingRequestId === priorityClaim.id}
                        className="flex-1 rounded-lg bg-success-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => reviewPriority(priorityClaim.id, "REJECTED")}
                        disabled={verifyingRequestId === priorityClaim.id || (verificationNotes[priorityClaim.id]?.trim().length ?? 0) < 3}
                        className="flex-1 rounded-lg border border-danger-300 px-3 py-2 text-sm font-semibold text-danger-600 disabled:opacity-50"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ) : null}
                {canAddPriority ? (
                  <div className="mt-2 border-t border-hairline pt-3">
                    <p className="mb-2 text-xs font-semibold uppercase text-ink-soft">Priority</p>
                    <SearchableSelect
                      value={prioritySelections[queueId] ?? "SENIOR_CITIZEN"}
                      onChange={(event) => setPrioritySelections((current) => ({ ...current, [queueId]: event.target.value }))}
                      className="w-full rounded-lg border border-hairline px-2 py-2 text-sm"
                    >
                      <option value="SENIOR_CITIZEN">Senior citizen</option>
                      <option value="PERSON_WITH_DISABILITY">PWD</option>
                      <option value="PREGNANT">Pregnant</option>
                    </SearchableSelect>
                    <button type="button" onClick={() => requestPriority(queueId)} className="mt-2 w-full rounded-lg border border-pending-200 bg-pending-50 px-3 py-2 text-sm font-semibold text-pending-800">Add priority</button>
                  </div>
                ) : null}
              </div>
            </details>
          ) : null}
        </div> : null}
      </article>
    );
  }

  return (
    <section>
      <div className="mb-8 flex flex-col gap-5 pt-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-brand-100 bg-brand-50 text-brand-800">
            <LineIcon name="queue" className="h-6 w-6" />
          </span>
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-ink">Clinic queue</h1>
            <p className="mt-2 text-sm leading-6 text-ink-soft">Same-day patients and walk-ins for your assigned doctor.</p>
          </div>
        </div>
        {!isPastDate ? <Link to="/secretary/walk-ins" className="primary-action inline-flex shrink-0 items-center gap-2 self-start px-4 py-2.5 text-sm sm:self-center">
          <LineIcon name="userPlus" className="h-4 w-4" />
          Register walk-in
        </Link> : null}
      </div>

      {error ? <div className="status-error">{error}</div> : null}
      {message ? <div className="status-success">{message}</div> : null}

      <div className="rounded-xl border border-hairline bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline px-5 py-4 sm:px-6">
          <label className="block w-full text-xs font-medium text-ink-soft sm:w-56">
            Queue date
            <input
              type="date"
              value={date}
              onChange={(event) => {
                if (!event.target.value) return;
                setDate(event.target.value);
                setLoading(true);
              }}
              className="aesthetic-input mt-1.5 w-full py-2.5 text-sm"
            />
          </label>
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            {isPastDate ? <span className="text-sm text-ink-soft">Past queue · View only</span> : null}
            {date === today && pendingPriorityCount > 0 ? (
              <Link to="/secretary/priorities" className="inline-flex items-center gap-2 text-sm font-medium text-brand-800 underline-offset-4 hover:underline">
                <LineIcon name="shield" className="h-4 w-4" />Review priority claims
              </Link>
            ) : null}
          {queueSession ? (
            <div className="flex flex-col gap-1.5 sm:items-end">
              <div className="flex items-center gap-2">
                <span className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase ${queueSession.status === "OPEN" ? "border-success-200 bg-success-50 text-success-800" : "border-hairline bg-canvas-soft text-ink-soft"}`}>
                  {queueSession.status}
                </span>
                {!isPastDate && queueSession.status === "OPEN" ? (
                  <button type="button" disabled={updatingSession} onClick={() => changeSession(queueSession.id, "PAUSED")} className="quiet-action px-3 py-2 text-xs disabled:opacity-50">Pause</button>
                ) : null}
                {!isPastDate && queueSession.status === "PAUSED" ? (
                  <button type="button" disabled={updatingSession} onClick={() => changeSession(queueSession.id, "OPEN")} className="quiet-action px-3 py-2 text-xs disabled:opacity-50">Resume</button>
                ) : null}
              </div>
              {queueSession.status === "CLOSED" ? <p className="text-xs text-ink-soft">Closed after clinic hours.</p> : null}
            </div>
          ) : null}
          </div>
        </div>

        {loading ? (
          <p role="status" className="px-6 py-16 text-center text-sm text-ink-soft">Loading queue...</p>
        ) : !hasQueueBoardRecords ? (
          <div className="flex flex-col items-center px-6 py-16 text-center">
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-canvas-soft text-ink-soft"><LineIcon name="queue" className="h-7 w-7" /></span>
            <h2 className="mt-5 text-base font-semibold text-ink">No patients in this queue</h2>
            <p className="mt-2 max-w-sm text-sm leading-6 text-ink-soft">Same-day patients and walk-ins will appear here after registration.</p>
          </div>
        ) : (
          <div className="divide-y divide-hairline">
            {queueReadyAppointments.map((appointment) => {
              const checkInWindow = getAppointmentCheckInWindow(
                appointment,
                currentTime,
              );

              return (
              <article key={appointment.id} className="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-4 gap-y-3 bg-pending-50/30 px-5 py-5 sm:px-6 xl:grid-cols-[3rem_minmax(0,1fr)_auto] xl:items-center">
                <div className="grid h-11 w-11 place-items-center rounded-lg border border-pending-200 bg-white font-semibold text-pending-800">--</div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="break-words font-semibold text-ink">{appointment.patient.name}</h3>
                    <span className="rounded-full border border-pending-200 bg-pending-50 px-2.5 py-1 text-xs font-semibold uppercase text-pending-800">
                      {appointment.status === "CONFIRMED" ? "Awaiting arrival" : "Checked in"}
                    </span>
                  </div>
                  <p className="mt-2 break-words text-sm text-ink-soft">{appointment.patient.contactNumber} | {appointment.startTime} - {appointment.endTime}</p>
                  {appointment.reasonForVisit ? <p className="mt-1 break-words text-sm text-ink-soft">{appointment.reasonForVisit}</p> : null}
                </div>
                {!isPastDate ? <div className="col-start-2 flex min-w-0 flex-wrap items-center gap-2 xl:col-start-auto xl:max-w-sm xl:justify-end">
                  {checkInWindow.canCheckIn ? (
                    <button
                      type="button"
                      onClick={() => assignQueue(appointment.id)}
                      disabled={assigningAppointmentId === appointment.id || autoAssigning}
                      className="primary-action px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {assigningAppointmentId === appointment.id || autoAssigning
                        ? "Checking in..."
                        : appointment.status === "CONFIRMED"
                          ? "Check in and issue queue"
                          : "Issue queue number"}
                    </button>
                  ) : null}
                  {checkInWindow.phase === "EARLY" ? (
                    <p className="rounded-lg border border-pending-200 bg-pending-50 px-3 py-2 text-sm font-semibold text-pending-800">
                      Check-in opens at {checkInWindow.opensAt}, 30 minutes before the appointment.
                    </p>
                  ) : null}
                  {checkInWindow.phase === "LATE" ? (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <p className="text-sm font-semibold text-pending-800">
                        The reserved check-in window ended at {checkInWindow.closesAt}. Register the patient as a walk-in for the next available position.
                      </p>
                    </div>
                  ) : null}
                  {checkInWindow.phase === "OTHER_DATE" ? (
                    <p className="rounded-lg border border-hairline bg-canvas-soft px-3 py-2 text-sm font-semibold text-ink-soft">
                      Check-in is available on the appointment date.
                    </p>
                  ) : null}
                </div> : null}
              </article>
              );
            })}

            {queuedAppointments.map(renderQueueRow)}
          </div>
        )}
      </div>
    </section>
  );
}
