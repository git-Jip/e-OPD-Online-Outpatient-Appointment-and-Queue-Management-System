import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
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
import { formatLongDate } from "../../utils/date.js";
import {
  getAppointmentCheckInWindow,
  getHospitalDateText,
} from "../../utils/appointmentCheckInWindow.js";

const today = getHospitalDateText();
const activeQueueStatuses = ["WAITING", "CALLED", "SERVING"];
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

const queueLaneLabels = {
  APPOINTMENT: "By appointment",
  SCHEDULE: "By schedule",
};

function formatStatus(status) {
  return status.replaceAll("_", " ");
}

function QueueMetric({ label, value }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-hairline px-4 py-3 last:border-b-0 sm:block sm:border-b-0 sm:border-r sm:last:border-r-0">
      <p className="text-xs font-semibold uppercase text-ink-soft">{label}</p>
      <p className="text-xl font-semibold text-ink sm:mt-1">{value}</p>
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
  const [verificationNotes, setVerificationNotes] = useState({});
  /* Ticked rows. The occasional work -- notifying, skipping, cancelling -- is
     the same action for many patients, so it is done from one toolbar instead
     of repeating three buttons on every row. */
  const [selectedQueueIds, setSelectedQueueIds] = useState([]);
  const [bulkAction, setBulkAction] = useState("");
  const [bulkConfirm, setBulkConfirm] = useState("");
  const [verifyingRequestId, setVerifyingRequestId] = useState("");
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const autoAssigningRef = useRef(false);

  const loadQueue = useCallback(async () => {
    setError("");
    try {
      const result = await getDoctorAppointments({ date });
      const readyForAutoAssignment = result.appointments.filter(
        (appointment) =>
          !appointment.queue &&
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

  useEffect(() => {
    setSelectedQueueIds([]);
    setBulkConfirm("");
  }, [date]);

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

  async function reviewPriority(requestId, decision) {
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

  const bulkNotifiableStatuses = ["WAITING", "CALLED", "SKIPPED"];
  const bulkStatusTargets = {
    SKIPPED: ["WAITING", "CALLED"],
    CANCELLED: ["WAITING", "CALLED", "SERVING", "SKIPPED"],
  };

  function selectedWithStatus(allowedStatuses) {
    return queuedAppointments.filter(
      (appointment) =>
        selectedQueueIds.includes(appointment.queue.id) &&
        allowedStatuses.includes(appointment.queue.status),
    );
  }

  async function notifySelected() {
    const targets = selectedWithStatus(bulkNotifiableStatuses);
    if (targets.length === 0) return;

    setError("");
    setMessage("");
    setBulkAction("NOTIFY");

    const refusals = [];
    let notified = 0;

    for (const appointment of targets) {
      try {
        await notifySecretaryQueuePatient(appointment.queue.id, "TURN");
        notified += 1;
      } catch (requestError) {
        refusals.push(`${appointment.patient.name}: ${getApiError(requestError)}`);
      }
    }

    setBulkAction("");
    if (notified > 0) {
      setMessage(
        notified === 1
          ? "1 patient was notified that it is their turn."
          : `${notified} patients were notified that it is their turn.`,
      );
      setSelectedQueueIds([]);
    }
    if (refusals.length > 0) {
      setError(refusals.join(" "));
    }
  }

  async function applyStatusToSelected(status) {
    const targets = selectedWithStatus(bulkStatusTargets[status] ?? []);
    if (targets.length === 0) {
      setBulkConfirm("");
      return;
    }

    setError("");
    setMessage("");
    setBulkAction(status);

    const refusals = [];
    let changed = 0;

    for (const appointment of targets) {
      try {
        await updateSecretaryQueueStatus(appointment.queue.id, status);
        changed += 1;
      } catch (requestError) {
        refusals.push(`${appointment.patient.name}: ${getApiError(requestError)}`);
      }
    }

    setBulkAction("");
    setBulkConfirm("");
    if (changed > 0) {
      const label = formatStatus(status).toLowerCase();
      setMessage(
        changed === 1
          ? `1 patient was marked ${label}.`
          : `${changed} patients were marked ${label}.`,
      );
      setSelectedQueueIds([]);
      await loadQueue();
    }
    if (refusals.length > 0) {
      setError(refusals.join(" "));
    }
  }

  async function assignQueue(appointmentId) {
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

  /* The server returns boardPosition, so the lane split and the every-third
   * priority rule live in one place instead of being reimplemented here. */
  const queuedAppointments = useMemo(
    () => appointments
      .filter((appointment) => appointment.queue)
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
      .filter((appointment) => !appointment.queue && queueReadyStatuses.includes(appointment.status))
      .sort((left, right) => left.startTime.localeCompare(right.startTime)),
    [appointments],
  );
  const waitingCount = queuedAppointments.filter((appointment) => appointment.queue.status === "WAITING").length;
  const completedCount = queuedAppointments.filter((appointment) => appointment.queue.status === "COMPLETED").length;
  const servingAppointment = queuedAppointments.find((appointment) => appointment.queue.status === "SERVING");
  const servingPriority = servingAppointment?.queue.priority;
  const isServingPriorityApproved = servingPriority?.status === "APPROVED";
  const activeQueue = queuedAppointments.filter((appointment) => activeQueueStatuses.includes(appointment.queue.status));
  const pendingPriorityCount = queuedAppointments.filter(
    (appointment) =>
      appointment.queue.priority?.status === "PENDING" &&
      ["WAITING", "CALLED"].includes(appointment.queue.status),
  ).length;
  // The single next patient across both lanes, so one combined serving order
  // stays readable even though the board is split in two.
  const nextUpQueueId = queuedAppointments.find(
    (appointment) => appointment.queue.status === "WAITING",
  )?.queue.id;
  /* Booked patients are called from Appointments, so the board carries the
     by-schedule line only. The Now serving banner still shows whoever is in
     the room, whichever lane they came from. */
  const queueLanes = ["SCHEDULE"].map((key) => ({
    key,
    label: queueLaneLabels[key],
    emptyLabel:
      key === "APPOINTMENT"
        ? "No booked appointments in the line."
        : "No same-day schedule patients in the line.",
    appointments: queuedAppointments.filter(
      (appointment) => appointment.queue.lane === key,
    ),
  }));
  const selectableQueueIds = queuedAppointments
    .filter(
      (appointment) =>
        activeQueueStatuses.includes(appointment.queue.status) &&
        appointment.queue.lane === "SCHEDULE",
    )
    .map((appointment) => appointment.queue.id);
  const allSelectableChosen =
    selectableQueueIds.length > 0 &&
    selectableQueueIds.every((id) => selectedQueueIds.includes(id));
  const hasQueueBoardRecords = queuedAppointments.length > 0 || queueReadyAppointments.length > 0;
  const queueSession = queuedAppointments.find((appointment) => appointment.queue.session)?.queue.session;

  /* One board row. Lifted out of the JSX so the by-appointment and by-schedule
   * lanes can each render it without duplicating the markup. */
  function renderQueueRow(appointment) {
    const queueId = appointment.queue.id;
    const queueStatus = appointment.queue.status;
    const canNotify = ["WAITING", "SKIPPED", "CALLED"].includes(queueStatus);
    const activePosition = appointment.queue.boardPosition;
    const isThirdInLine = queueStatus === "WAITING" && activePosition === 3;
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
    /* One row, one visible action: the next step of the line. Notifying,
     * skipping, cancelling and the priority controls are real but occasional,
     * so they live behind the overflow instead of four buttons deep. */
    /* Notify, skip and cancel moved to the toolbar, so the overflow only
       carries what belongs to this one patient. */
    const hasMoreActions = isThirdInLine || canAddPriority || canReviewPriority;
    const isSelectable = activeQueueStatuses.includes(queueStatus);

    return (
      <article key={appointment.id} className="grid gap-4 px-5 py-4 transition hover:bg-canvas-soft/70 md:grid-cols-[auto_3rem_minmax(0,1fr)_auto] md:items-center">
        <div className="flex items-center">
          {isSelectable ? (
            <input
              type="checkbox"
              aria-label={`Select ${appointment.patient.name}`}
              checked={selectedQueueIds.includes(queueId)}
              onChange={() =>
                setSelectedQueueIds((current) =>
                  current.includes(queueId)
                    ? current.filter((id) => id !== queueId)
                    : [...current, queueId],
                )
              }
              className="h-4 w-4 accent-[var(--color-accent-cta)]"
            />
          ) : (
            <span className="block h-4 w-4" />
          )}
        </div>
        <div className={`grid h-11 w-11 place-items-center rounded-lg border text-xl font-semibold ${isApprovedPriority ? "border-accent-200 bg-accent-50 text-accent-700" : "border-brand-100 bg-brand-50 text-brand-800"}`}>{appointment.queue.queueNumber}</div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-ink">{appointment.patient.name}</h3>
            <StatusBadge kind="queue" status={queueStatus} />
            {activePosition ? <span className="text-xs font-semibold text-ink-soft">Line #{activePosition}</span> : null}
            {queueId === nextUpQueueId ? <span className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-semibold uppercase text-brand-800">Next up</span> : null}
            {priorityClaim ? <StatusBadge kind="priority" label={`${formatStatus(priorityClaim.category)} \u00b7 ${priorityStateLabel(priorityClaim.status)}`} status={priorityClaim.status} /> : null}
          </div>
          <p className="mt-1 text-sm text-ink-soft">{appointment.patient.contactNumber} | {appointment.startTime} - {appointment.endTime}</p>
          {appointment.reasonForVisit ? <p className="mt-1 truncate text-sm text-ink-soft">{appointment.reasonForVisit}</p> : null}
          {queueStatus === "SERVING" && !appointment.diagnosis?.trim() ? (
            <p className="mt-1 text-xs font-semibold text-pending-700">
              Waiting for the doctor&apos;s diagnosis
            </p>
          ) : null}
        </div>

        <div className="flex items-center justify-start gap-2 md:justify-end">
          {["WAITING", "SKIPPED"].includes(queueStatus) ? (
            <button type="button" onClick={() => callPatient(queueId)} disabled={callingQueueId === queueId} className="primary-action inline-flex h-10 items-center px-4 py-0 text-sm disabled:opacity-50">
              {callingQueueId === queueId ? "Updating..." : "Call patient"}
            </button>
          ) : null}
          {queueStatus === "CALLED" ? (
            <button type="button" onClick={() => changeQueueStatus(queueId, "SERVING")} disabled={updatingQueueAction === `${queueId}:SERVING`} className="inline-flex h-10 items-center rounded-full bg-success-700 px-4 text-sm font-semibold text-white disabled:opacity-50">Serve now</button>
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
              className="inline-flex h-10 items-center rounded-full bg-success-700 px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {updatingQueueAction === `${queueId}:COMPLETED`
                ? "Updating..."
                : "Complete"}
            </button>
          ) : null}
          {hasMoreActions ? (
            <details className="relative">
              <summary
                aria-label={`More actions for ${appointment.patient.name}`}
                title="More actions"
                className="grid h-10 w-10 cursor-pointer list-none place-items-center rounded-full border border-hairline bg-white text-ink-soft transition hover:border-accent-400 hover:text-accent-700 [&::-webkit-details-marker]:hidden"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-5 w-5">
                  <path d="M5 12h.01M12 12h.01M19 12h.01" stroke="currentColor" strokeLinecap="round" strokeWidth="2.5" />
                </svg>
              </summary>
              <div className="absolute right-0 z-20 mt-2 w-72 rounded-xl border border-hairline bg-white p-2 shadow-lg">
                {isThirdInLine ? (
                  <button
                    type="button"
                    onClick={() => notifyPatient(queueId, "NEAR")}
                    disabled={notifyingQueueId === `${queueId}:NEAR`}
                    className="block w-full rounded-lg px-2 py-2 text-left text-sm font-semibold text-ink transition hover:bg-canvas-soft disabled:opacity-50"
                  >
                    {notifyingQueueId === `${queueId}:NEAR`
                      ? "Notifying..."
                      : "Tell them their turn is near"}
                  </button>
                ) : null}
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
                    <select
                      value={prioritySelections[queueId] ?? "SENIOR_CITIZEN"}
                      onChange={(event) => setPrioritySelections((current) => ({ ...current, [queueId]: event.target.value }))}
                      className="w-full rounded-lg border border-hairline px-2 py-2 text-sm"
                    >
                      <option value="SENIOR_CITIZEN">Senior citizen</option>
                      <option value="PERSON_WITH_DISABILITY">PWD</option>
                      <option value="PREGNANT">Pregnant</option>
                    </select>
                    <button type="button" onClick={() => requestPriority(queueId)} className="mt-2 w-full rounded-lg border border-pending-200 bg-pending-50 px-3 py-2 text-sm font-semibold text-pending-800">Add priority</button>
                  </div>
                ) : null}
              </div>
            </details>
          ) : null}
        </div>
      </article>
    );
  }

  return (
    <section>
      <PageHeader
        title="Queue"
        description="Call patients and move the assigned doctor's line."
        actions={
          <Link to="/secretary/walk-ins" className="primary-action px-4 py-2.5 text-sm">
            Register walk-in
          </Link>
        }
        filters={
          <label className="block min-w-56 text-sm font-semibold text-ink">
            Queue date
            <input
              type="date"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                setLoading(true);
                setLastUpdatedAt(null);
              }}
              className="aesthetic-input mt-1.5 py-2.5"
            />
          </label>
        }
        meta={
          pendingPriorityCount > 0 || lastUpdatedAt ? (
            <>
              {pendingPriorityCount > 0 ? (
                <span className="font-semibold text-pending-800">
                  {pendingPriorityCount} priority{" "}
                  {pendingPriorityCount === 1 ? "claim" : "claims"} to verify
                </span>
              ) : null}
              {lastUpdatedAt ? <span>Updated {lastUpdatedAt.toLocaleTimeString()}</span> : null}
            </>
          ) : null
        }
      />

      {error ? <div className="status-error">{error}</div> : null}
      {message ? <div className="status-success">{message}</div> : null}

      <div className="surface-card mt-5 grid overflow-hidden sm:grid-cols-4">
        <QueueMetric label="Active line" value={activeQueue.length} />
        <QueueMetric label="Awaiting check-in" value={autoAssigning ? "..." : queueReadyAppointments.length} />
        <QueueMetric label="Waiting" value={waitingCount} />
        <QueueMetric label="Completed" value={completedCount} />
      </div>

      <div className="surface-card mt-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline px-5 py-4">
          <div>
            <p className="text-sm font-semibold text-accent-700">Queue board</p>
            <h2 className="mt-1 text-xl font-semibold text-ink">{formatLongDate(date)}</h2>
          </div>
          {queueSession ? (
            <div className="flex flex-col items-end gap-1.5">
              <div className="flex items-center gap-2">
                <span className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase ${queueSession.status === "OPEN" ? "border-success-200 bg-success-50 text-success-800" : "border-hairline bg-canvas-soft text-ink-soft"}`}>
                  {queueSession.status}
                </span>
                {queueSession.status === "OPEN" ? (
                  <button type="button" disabled={updatingSession} onClick={() => changeSession(queueSession.id, "PAUSED")} className="quiet-action px-3 py-2 text-xs disabled:opacity-50">Pause</button>
                ) : null}
                {queueSession.status === "PAUSED" ? (
                  <button type="button" disabled={updatingSession} onClick={() => changeSession(queueSession.id, "OPEN")} className="quiet-action px-3 py-2 text-xs disabled:opacity-50">Resume</button>
                ) : null}
              </div>
              <p className="text-xs font-semibold text-ink-soft">
                {queueSession.status === "CLOSED"
                  ? "Closed automatically after clinic hours."
                  : "Closes automatically after clinic hours when the active line is clear."}
              </p>
            </div>
          ) : null}
        </div>

        {servingAppointment ? (
          <div className="flex flex-wrap items-center gap-4 border-b border-success-100 bg-success-50/60 px-5 py-3">
            <span className="text-xs font-semibold uppercase text-success-700">Now serving</span>
            <span className={`grid h-9 w-9 place-items-center rounded-lg font-semibold ${isServingPriorityApproved ? "border border-accent-200 bg-accent-50 text-accent-700" : "bg-success-700 text-white"}`}>{servingAppointment.queue.queueNumber}</span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-ink">{servingAppointment.patient.name}</p>
                {isServingPriorityApproved ? <StatusBadge kind="priority" label={`${formatStatus(servingPriority.category)} · Priority`} status="APPROVED" /> : null}
              </div>
              <p className="text-xs text-ink-soft">{servingAppointment.startTime} - {servingAppointment.endTime}</p>
            </div>
          </div>
        ) : null}

        {loading ? (
          <div className="patient-empty-state m-5">Loading queue...</div>
        ) : !hasQueueBoardRecords ? (
          <div className="patient-empty-state m-5">No queued or booked patients for this date.</div>
        ) : (
          <div className="divide-y divide-hairline">
            {queueReadyAppointments.map((appointment) => {
              const checkInWindow = getAppointmentCheckInWindow(
                appointment,
                currentTime,
              );

              return (
              <article key={appointment.id} className="grid gap-4 bg-pending-50/30 px-5 py-4 md:grid-cols-[3rem_minmax(0,1fr)_auto] md:items-center">
                <div className="grid h-11 w-11 place-items-center rounded-lg border border-pending-200 bg-white font-semibold text-pending-800">--</div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-ink">{appointment.patient.name}</h3>
                    <span className="rounded-full border border-pending-200 bg-pending-50 px-2.5 py-1 text-xs font-semibold uppercase text-pending-800">
                      {appointment.status === "CONFIRMED" ? "Awaiting arrival" : "Checked in"}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-ink-soft">{appointment.patient.contactNumber} | {appointment.startTime} - {appointment.endTime}</p>
                  {appointment.reasonForVisit ? <p className="mt-1 truncate text-sm text-ink-soft">{appointment.reasonForVisit}</p> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2 md:max-w-md md:justify-end">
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
                      <Link to="/secretary/walk-ins" className="rounded-lg border border-pending-300 bg-pending-50 px-3 py-2 text-sm font-semibold text-pending-900">
                        Register walk-in
                      </Link>
                    </div>
                  ) : null}
                  {checkInWindow.phase === "OTHER_DATE" ? (
                    <p className="rounded-lg border border-hairline bg-canvas-soft px-3 py-2 text-sm font-semibold text-ink-soft">
                      Check-in is available on the appointment date.
                    </p>
                  ) : null}
                </div>
              </article>
              );
            })}

            {selectableQueueIds.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-canvas-soft/70 px-5 py-3">
                <label className="flex items-center gap-3 text-sm font-medium text-ink-soft">
                  <input
                    type="checkbox"
                    checked={allSelectableChosen}
                    onChange={() =>
                      setSelectedQueueIds(
                        allSelectableChosen ? [] : selectableQueueIds,
                      )
                    }
                    className="h-4 w-4 accent-[var(--color-accent-cta)]"
                  />
                  {selectedQueueIds.length > 0
                    ? `${selectedQueueIds.length} selected`
                    : "Select patients"}
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  {bulkConfirm ? (
                    <>
                      <span className="text-sm font-semibold text-ink">
                        {bulkConfirm === "SKIPPED" ? "Skip" : "Cancel"}{" "}
                        {selectedQueueIds.length === 1
                          ? "this patient"
                          : `these ${selectedQueueIds.length} patients`}
                        ?
                      </span>
                      <button
                        type="button"
                        disabled={Boolean(bulkAction)}
                        onClick={() => applyStatusToSelected(bulkConfirm)}
                        className="inline-flex h-9 items-center rounded-full bg-danger-600 px-4 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {bulkAction ? "Working..." : "Yes, continue"}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(bulkAction)}
                        onClick={() => setBulkConfirm("")}
                        className="quiet-action h-9 px-4 py-0 text-sm disabled:opacity-50"
                      >
                        Keep them
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={selectedQueueIds.length === 0 || Boolean(bulkAction)}
                        onClick={notifySelected}
                        className="quiet-action h-9 px-4 py-0 text-sm disabled:opacity-50"
                      >
                        {bulkAction === "NOTIFY" ? "Notifying..." : "Notify"}
                      </button>
                      <button
                        type="button"
                        disabled={selectedQueueIds.length === 0 || Boolean(bulkAction)}
                        onClick={() => setBulkConfirm("SKIPPED")}
                        className="quiet-action h-9 px-4 py-0 text-sm disabled:opacity-50"
                      >
                        Skip
                      </button>
                      <button
                        type="button"
                        disabled={selectedQueueIds.length === 0 || Boolean(bulkAction)}
                        onClick={() => setBulkConfirm("CANCELLED")}
                        className="inline-flex h-9 items-center rounded-full border border-danger-200 px-4 text-sm font-semibold text-danger-700 transition hover:bg-danger-50 disabled:opacity-50"
                      >
                        Cancel visit
                      </button>
                    </>
                  )}
                </div>
              </div>
            ) : null}

            {queueLanes.map((lane) => (
              <section key={lane.key}>
                <div className="flex items-center justify-between gap-3 border-b border-hairline bg-canvas-soft px-5 py-2.5">
                  <p className="text-sm font-medium text-ink-soft">{lane.label}</p>
                  <span className="text-xs font-semibold text-ink-soft">
                    {lane.appointments.length} {lane.appointments.length === 1 ? "patient" : "patients"}
                  </span>
                </div>
                {lane.appointments.length === 0 ? (
                  <p className="px-5 py-4 text-sm font-semibold text-ink-soft">{lane.emptyLabel}</p>
                ) : (
                  <div className="divide-y divide-hairline">{lane.appointments.map(renderQueueRow)}</div>
                )}
              </section>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
