import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ConfirmDialog } from "../../components/common/ConfirmDialog.jsx";
import { CancellationReasonField } from "../../components/appointments/CancellationReasonField.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { QueueHistory } from "../../components/queue/QueueHistory.jsx";
import { QueuePrioritySettings } from "../../components/queue/QueuePrioritySettings.jsx";
import { AppointmentPatientButton, AppointmentPatientDialog } from "../../components/patient/AppointmentPatientDialog.jsx";
import { getApiError } from "../../services/api.js";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import {
  addDoctorUnavailability,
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
import { formatLongDate } from "../../utils/date.js";

const queueReadyStatuses = ["CONFIRMED", "CHECKED_IN"];
const legacyAutoAssignStatuses = ["CHECKED_IN"];
const closedQueueStatuses = ["COMPLETED", "CANCELLED", "SKIPPED", "NO_SHOW", "EXPIRED"];
const emptyAppointments = [];

function formatStatus(status) {
  return status.replaceAll("_", " ");
}

function queueDataForDate(date, result) {
  return {
    date,
    appointments: result.appointments,
    clinicDateCancelled: Boolean(result.clinicDateCancelled),
    offlineSnapshot: Boolean(result.offlineSnapshot),
    priorityInterval: result.priorityInterval,
    session: result.queueSession === undefined
      ? result.appointments.find((appointment) => appointment.queue?.session)?.queue.session
      : result.queueSession,
  };
}

export function SecretaryQueuePage() {
  const [view, setView] = useState("QUEUE");
  const [patientAppointment, setPatientAppointment] = useState(null);
  const [queueData, setQueueData] = useState(null);
  const [date, setDate] = useState(getHospitalDateText);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [callingQueueId, setCallingQueueId] = useState("");
  const [notifyingQueueId, setNotifyingQueueId] = useState("");
  const [assigningAppointmentId, setAssigningAppointmentId] = useState("");
  const [updatingQueueAction, setUpdatingQueueAction] = useState("");
  const [absenceCandidate, setAbsenceCandidate] = useState(null);
  const [absenceError, setAbsenceError] = useState("");
  const [updatingSession, setUpdatingSession] = useState(false);
  const [clinicCancellationDate, setClinicCancellationDate] = useState("");
  const [clinicCancellationReason, setClinicCancellationReason] = useState("");
  const [cancellingClinic, setCancellingClinic] = useState(false);
  const [clinicCancellationError, setClinicCancellationError] = useState("");
  const [autoAssigning, setAutoAssigning] = useState(false);
  const [prioritySelections, setPrioritySelections] = useState({});
  const [verificationNotes, setVerificationNotes] = useState({});
  const [verifyingRequestId, setVerifyingRequestId] = useState("");
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const today = getHospitalDateText(currentTime);
  const isPastDate = date < today;
  const appointments = queueData?.date === date ? queueData.appointments : emptyAppointments;
  const queueSession = queueData?.date === date ? queueData.session : null;
  const clinicDateCancelled = queueData?.date === date && queueData.clinicDateCancelled;
  const canCancelClinic = !loading && !isPastDate && !clinicDateCancelled && queueData?.date === date &&
    !queueData.offlineSnapshot && queueSession?.status !== "CLOSED";
  const autoAssigningRef = useRef(false);
  const callingQueueRef = useRef(false);
  const notifyingQueueRef = useRef(false);
  const updatingQueueRef = useRef(false);
  const cancellingClinicRef = useRef(false);
  const viewRef = useRef(view);
  const dateRef = useRef(date);
  const requestRef = useRef(0);

  const loadQueue = useCallback(async () => {
    if (viewRef.current !== "QUEUE" || dateRef.current !== date) return;
    const requestId = ++requestRef.current;
    setError("");
    try {
      const result = await getDoctorAppointments({ date });
      if (requestId !== requestRef.current || viewRef.current !== "QUEUE") return;
      const readyForAutoAssignment = result.appointments.filter(
        (appointment) =>
          !appointment.queue &&
          appointment.bookingPath === "SCHEDULE" &&
          legacyAutoAssignStatuses.includes(appointment.status),
      );

      if (
        date === today &&
        !result.clinicDateCancelled &&
        readyForAutoAssignment.length > 0 &&
        !autoAssigningRef.current
      ) {
        autoAssigningRef.current = true;
        setAutoAssigning(true);

        try {
          const assignedAppointments = await autoAssignSecretaryQueues(date);
          if (assignedAppointments.length > 0) {
            const refreshed = await getDoctorAppointments({ date });
            if (requestId === requestRef.current) setQueueData(queueDataForDate(date, refreshed));
          } else {
            if (requestId === requestRef.current) setQueueData(queueDataForDate(date, result));
          }
        } catch (assignmentError) {
          if (requestId === requestRef.current) setQueueData(queueDataForDate(date, result));
          throw assignmentError;
        } finally {
          autoAssigningRef.current = false;
          setAutoAssigning(false);
        }
      } else {
        setQueueData(queueDataForDate(date, result));
      }

    } catch (requestError) {
      if (requestId === requestRef.current) setError(getApiError(requestError));
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [date, today]);

  function changeView(nextView) {
    if (viewRef.current === nextView) return;
    viewRef.current = nextView;
    requestRef.current += 1;
    setError("");
    setMessage("");
    setLoading(true);
    setView(nextView);
  }

  async function callPatient(queueId) {
    if (date !== getHospitalDateText() || !canCallPatient || callingQueueRef.current) return;
    callingQueueRef.current = true;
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
      callingQueueRef.current = false;
      setCallingQueueId("");
    }
  }

  async function changeQueueStatus(queueId, status, { confirmAbsence = false } = {}) {
    if (updatingQueueRef.current || date < getHospitalDateText()) return;
    if (status === "COMPLETED") {
      const appointment = appointments.find((entry) => entry.queue?.id === queueId);
      if (date !== getHospitalDateText() || appointment?.status !== "IN_CONSULTATION" || appointment.queue.status !== "SERVING") return;
    }
    updatingQueueRef.current = true;
    setError("");
    setMessage("");
    if (confirmAbsence) setAbsenceError("");
    setUpdatingQueueAction(`${queueId}:${status}`);
    try {
      const queue = await updateSecretaryQueueStatus(queueId, status, { confirmAbsence });
      const statusLabel = status === "SKIPPED" ? "as no show" : formatStatus(status).toLowerCase();
      setMessage(queue.offlinePending && confirmAbsence
        ? `No-show confirmation for queue #${queue.queueNumber} saved on this device. It will sync when you reconnect.`
        : `Queue number ${queue.queueNumber} marked ${statusLabel}.`);
      if (confirmAbsence) setAbsenceCandidate(null);
      await loadQueue();
    } catch (requestError) {
      if (confirmAbsence) setAbsenceError(getApiError(requestError));
      else setError(getApiError(requestError));
    } finally {
      updatingQueueRef.current = false;
      setUpdatingQueueAction("");
    }
  }

  function markNoShow(appointment) {
    const { queue, patient } = appointment;
    if (queue.status === "CALLED" && queue.calledAt && appointment.source === "ONLINE" && appointment.bookingPath === "SCHEDULE") {
      setAbsenceError("");
      setAbsenceCandidate({ queueId: queue.id, patientName: patient.name, date });
      return;
    }
    void changeQueueStatus(queue.id, "SKIPPED");
  }

  function confirmNoShow() {
    if (!absenceCandidate || absenceCandidate.date !== getHospitalDateText() || clinicDateCancelled) {
      setAbsenceError("Confirm absences only on the visit date during clinic hours.");
      return;
    }
    return changeQueueStatus(absenceCandidate.queueId, "SKIPPED", { confirmAbsence: true });
  }

  async function changeSession(sessionId, status) {
    if (date < getHospitalDateText()) return;
    setError("");
    setMessage("");
    setUpdatingSession(true);
    try {
      const updatedSession = await updateSecretaryQueueSessionStatus(sessionId, status);
      if (dateRef.current !== date || viewRef.current !== "QUEUE") return;
      requestRef.current += 1;
      setQueueData((current) => current?.date === date && current.session?.id === sessionId
        ? { ...current, session: { ...current.session, ...updatedSession } }
        : current);
      setMessage(`Queue session is now ${updatedSession.status.toLowerCase()}.`);
      await loadQueue();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setUpdatingSession(false);
    }
  }

  async function cancelClinicDate() {
    const reason = clinicCancellationReason.trim();
    if (cancellingClinicRef.current || !reason) return;
    if (clinicCancellationDate < getHospitalDateText()) {
      setClinicCancellationError("Select today or a future clinic date.");
      return;
    }
    cancellingClinicRef.current = true;
    setCancellingClinic(true);
    setClinicCancellationError("");
    try {
      const { cancelledAppointments } = await addDoctorUnavailability({
        exceptionDate: clinicCancellationDate,
        reason,
      });
      requestRef.current += 1;
      setQueueData((current) => current?.date === clinicCancellationDate
        ? { ...current, clinicDateCancelled: true }
        : current);
      setClinicCancellationDate("");
      const count = cancelledAppointments;
      setMessage(`Clinic cancelled for ${formatLongDate(clinicCancellationDate)}. ${count} ${count === 1 ? "visit" : "visits"} cancelled.`);
      await loadQueue();
    } catch (requestError) {
      setClinicCancellationError(getApiError(requestError));
      await loadQueue();
    } finally {
      cancellingClinicRef.current = false;
      setCancellingClinic(false);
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
          ? "Priority approved. The patient will follow the priority rotation."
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

  async function notifyPatient(queueId, menu) {
    if (date !== getHospitalDateText() || notifyingQueueRef.current) return;
    notifyingQueueRef.current = true;
    setError("");
    setMessage("");
    setNotifyingQueueId(queueId);
    try {
      const result = await notifySecretaryQueuePatient(queueId, "TURN");
      setMessage(result.message);
      if (menu?.open) {
        const hadFocus = menu.contains(document.activeElement);
        menu.open = false;
        if (hadFocus) menu.querySelector("summary")?.focus();
      }
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      notifyingQueueRef.current = false;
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
    if (view !== "QUEUE") return undefined;
    loadQueue();
    const timer = window.setInterval(loadQueue, 10000);
    return () => { requestRef.current += 1; window.clearInterval(timer); };
  }, [loadQueue, view]);
  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  useRealtimeRefresh(loadQueue);

  /* The appointment lane is managed in Appointments. Keep the server's global
   * position so the schedule line still follows the shared serving order. */
  const queuedAppointments = useMemo(
    () => appointments
      .filter((appointment) => appointment.queue?.lane === "SCHEDULE" &&
        !closedQueueStatuses.includes(appointment.queue.status) &&
        (!clinicDateCancelled || appointment.queue.status === "SERVING"))
      .sort((left, right) => {
        // Finished entries carry no position and settle at the end.
        const leftPosition = left.queue.boardPosition ?? Number.MAX_SAFE_INTEGER;
        const rightPosition = right.queue.boardPosition ?? Number.MAX_SAFE_INTEGER;
        return (
          leftPosition - rightPosition ||
          left.queue.queueNumber - right.queue.queueNumber
        );
      }),
    [appointments, clinicDateCancelled],
  );
  const queueReadyAppointments = useMemo(
    () => appointments
      .filter((appointment) =>
        !clinicDateCancelled && !appointment.queue &&
        appointment.bookingPath === "SCHEDULE" &&
        queueReadyStatuses.includes(appointment.status))
      .sort((left, right) => left.startTime.localeCompare(right.startTime)),
    [appointments, clinicDateCancelled],
  );
  const pendingPriorityCount = queuedAppointments.filter(
    (appointment) =>
      appointment.queue.priority?.status === "PENDING" &&
      ["WAITING", "CALLED"].includes(appointment.queue.status),
  ).length;
  const nextAppointment = appointments
    .filter((appointment) => appointment.queue?.status === "WAITING")
    .sort((left, right) =>
      (left.queue.boardPosition ?? Number.MAX_SAFE_INTEGER) -
      (right.queue.boardPosition ?? Number.MAX_SAFE_INTEGER),
    )[0];
  const nextUpQueueId = nextAppointment?.queue.id;
  const hasQueueBoardRecords = queuedAppointments.length > 0 || queueReadyAppointments.length > 0;
  const activePatient = appointments.find((appointment) => ["CALLED", "SERVING"].includes(appointment.queue?.status));
  const callUnavailableReason = clinicDateCancelled
    ? "The clinic day was cancelled."
    : loading
    ? "Loading queue."
    : date !== today
      ? "Patients can only be called on their visit date."
      : queueSession?.status !== "OPEN"
        ? "Open the queue before calling a patient."
        : activePatient
          ? activePatient.queue.status === "SERVING" ? "Consultation in progress." : "A patient has already been called."
          : callingQueueId || updatingQueueAction || updatingSession
            ? "A queue action is in progress."
            : "";
  const canCallPatient = !callUnavailableReason;

  /* One row in the same-day schedule line. */
  function renderQueueRow(appointment) {
    const queueId = appointment.queue.id;
    const queueStatus = appointment.queue.status;
    const canNotify = date === today && ["WAITING", "SKIPPED", "CALLED"].includes(queueStatus) && queueSession?.status !== "CLOSED";
    const priorityClaim = appointment.queue.priority;
    const isApprovedPriority = priorityClaim?.status === "APPROVED";
    const canAddPriority = !priorityClaim && ["WAITING", "CALLED"].includes(queueStatus);
    // Mirrors the server's isPriorityClaimReviewable: priority only
    // changes order while the patient is still in line today.
    const canReviewPriority =
      priorityClaim?.status === "PENDING" &&
      ["WAITING", "CALLED"].includes(queueStatus) &&
      date === today;
    const canMarkNoShow = ["WAITING", "CALLED"].includes(queueStatus);
    const canRecall = queueStatus === "SKIPPED";
    const hasMoreActions = canNotify || canAddPriority || canReviewPriority || canMarkNoShow;

    return (
      <article key={appointment.id} className={`grid grid-cols-[3rem_minmax(0,1fr)] gap-x-4 gap-y-3 px-5 py-5 transition sm:px-6 xl:grid-cols-[3rem_minmax(0,1fr)_auto] xl:items-center ${queueStatus === "SERVING" ? "bg-brand-50/60" : "hover:bg-canvas-soft/70"}`}>
        <div className={`grid h-11 w-11 place-items-center rounded-lg border text-xl font-semibold ${isApprovedPriority ? "border-accent-200 bg-accent-50 text-accent-700" : "border-brand-100 bg-brand-50 text-brand-800"}`}>{appointment.queue.queueNumber}</div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-words font-semibold text-ink">
              <AppointmentPatientButton appointment={appointment} onOpen={setPatientAppointment} />
            </h3>
            {queueStatus !== "WAITING" ? <StatusBadge kind="queue" status={queueStatus} label={queueStatus === "SERVING" ? "Now serving" : undefined} /> : null}
            {queueId === nextUpQueueId ? <span className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-semibold uppercase text-brand-800">Next up</span> : null}
          </div>
          <p className="mt-2 break-words text-sm text-ink-soft">{appointment.patient.contactNumber || "No contact recorded"}</p>
          {appointment.reasonForVisit ? <p className="mt-2 break-words text-sm text-ink-soft">{appointment.reasonForVisit}</p> : null}
        </div>

        {!isPastDate ? <div className="col-start-2 flex min-w-0 flex-wrap items-center justify-end gap-2 xl:col-start-auto xl:max-w-sm">
          {queueStatus === "CALLED" ? (
            <button type="button" onClick={() => changeQueueStatus(queueId, "SERVING")} disabled={updatingQueueAction === `${queueId}:SERVING`} className="rounded-lg bg-success-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Serve now</button>
          ) : null}
          {queueStatus === "SERVING" && appointment.status === "IN_CONSULTATION" && date === today ? (
            <button type="button" onClick={() => changeQueueStatus(queueId, "COMPLETED")} disabled={Boolean(updatingQueueAction)} aria-busy={updatingQueueAction === `${queueId}:COMPLETED`} className="primary-action inline-flex h-10 items-center px-4 py-0 text-sm disabled:opacity-50">
              {updatingQueueAction === `${queueId}:COMPLETED` ? "Finishing..." : "Finish"}
            </button>
          ) : null}

          {hasMoreActions ? (
            <details className="w-full sm:relative sm:w-auto">
              <summary aria-label={`Actions for ${appointment.patient.name}`} title="Patient actions" className="quiet-action ml-auto flex h-10 w-10 shrink-0 cursor-pointer list-none items-center justify-center p-0 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 [&::-webkit-details-marker]:hidden">
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 shrink-0 fill-current"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>
              </summary>
              <div className="mt-2 w-full rounded-lg border border-hairline bg-white p-3 shadow-sm sm:absolute sm:right-0 sm:z-20 sm:w-64">
                {canRecall ? (
                  <button type="button" onClick={() => callPatient(queueId)} disabled={!canCallPatient} title={callUnavailableReason || undefined} aria-busy={callingQueueId === queueId} className="mb-2 block w-full rounded-lg border border-hairline px-3 py-2 text-left text-sm font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50">
                    Recall patient
                  </button>
                ) : null}
                {canNotify ? (
                  <button type="button" title="Send an SMS to the patient's contact number" onClick={(event) => notifyPatient(queueId, event.currentTarget.closest("details"))} disabled={Boolean(notifyingQueueId)} className="mb-2 block w-full rounded-lg border border-hairline px-3 py-2 text-left text-sm font-semibold text-ink disabled:opacity-50">
                    {notifyingQueueId === queueId ? "Notifying..." : "Notify patient"}
                  </button>
                ) : null}
                {canMarkNoShow ? (
                  <button
                    type="button"
                    onClick={() => markNoShow(appointment)}
                    disabled={updatingQueueAction === `${queueId}:SKIPPED`}
                    className="mb-2 block w-full rounded-lg border border-danger-100 px-3 py-2 text-left text-sm font-semibold text-danger-700 last:mb-0 disabled:opacity-50"
                  >
                    {updatingQueueAction === `${queueId}:SKIPPED` ? "Updating..." : "No show"}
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
            <p className="mt-2 text-sm leading-6 text-ink-soft">{view === "HISTORY" ? "Review past clinic queue visits for your assigned doctor." : "Same-day patients and walk-ins for your assigned doctor."}</p>
          </div>
        </div>
        {view === "QUEUE" ? <div className="flex flex-wrap items-center gap-2">
          <Link to="/secretary/queue-display" target="_blank" rel="noopener noreferrer" className="quiet-action inline-flex items-center gap-2 px-4 py-2.5 text-sm" aria-label="Open queue display (opens in a new tab)">
            <LineIcon name="display" className="h-4 w-4" />
            Open queue display
          </Link>
        {!isPastDate && !(date === today && clinicDateCancelled) ? <Link to="/secretary/walk-ins" className="primary-action inline-flex shrink-0 items-center gap-2 self-start px-4 py-2.5 text-sm sm:self-center">
          <LineIcon name="userPlus" className="h-4 w-4" />
          Register walk-in
        </Link> : null}
        </div> : null}
      </div>

      <div role="tablist" aria-label="Clinic queue views" className="mb-5 inline-flex max-w-full gap-1 rounded-xl border border-hairline bg-canvas-soft/60 p-1" onKeyDown={(event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const nextView = event.key === "Home" ? "QUEUE" : event.key === "End" ? "HISTORY" : view === "QUEUE" ? "HISTORY" : "QUEUE";
        changeView(nextView);
        document.getElementById(`queue-tab-${nextView}`)?.focus();
      }}>
        {[{ value: "QUEUE", label: "Queue" }, { value: "HISTORY", label: "History" }].map((tab) => <button key={tab.value} id={`queue-tab-${tab.value}`} type="button" role="tab" aria-selected={view === tab.value} aria-controls={`queue-panel-${tab.value}`} tabIndex={view === tab.value ? 0 : -1} onClick={() => { if (view !== tab.value) changeView(tab.value); }} className={`rounded-lg px-5 py-2.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 ${view === tab.value ? "bg-brand-900 text-white shadow-sm" : "text-ink-soft hover:bg-canvas-soft"}`}>{tab.label}</button>)}
      </div>

      {view === "HISTORY" ? <div role="tabpanel" id="queue-panel-HISTORY" aria-labelledby="queue-tab-HISTORY"><QueueHistory onOpenPatient={setPatientAppointment} /></div> : <div role="tabpanel" id="queue-panel-QUEUE" aria-labelledby="queue-tab-QUEUE">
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
                dateRef.current = event.target.value;
                requestRef.current += 1;
                setDate(event.target.value);
                setLoading(true);
              }}
              className="aesthetic-input mt-1.5 w-full py-2.5 text-sm"
            />
          </label>
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            {date === today ? <QueuePrioritySettings priorityInterval={queueData?.priorityInterval} disabled={loading || Boolean(queueData?.offlineSnapshot)} onSaved={async result => {
              setQueueData(null); setLoading(true);
              await loadQueue();
              setMessage(`Priority interval saved: every ${result.priorityInterval} patients.`);
            }} /> : null}
            {isPastDate ? <span className="text-sm text-ink-soft">Past queue · View only</span> : null}
            {date === today && pendingPriorityCount > 0 ? (
              <Link to="/secretary/priorities" className="inline-flex items-center gap-2 text-sm font-medium text-brand-800 underline-offset-4 hover:underline">
                <LineIcon name="shield" className="h-4 w-4" />Review priority claims
              </Link>
            ) : null}
          {clinicDateCancelled ? (
            <span className="rounded-full border border-danger-200 bg-danger-50 px-3 py-1 text-xs font-semibold text-danger-700">Clinic cancelled</span>
          ) : queueSession || canCancelClinic ? (
            <div className="flex flex-col gap-1.5 sm:items-end">
              <div className="flex flex-wrap items-center gap-2">
                {queueSession && queueSession.status !== "OPEN" ? <span className="rounded-full border border-hairline bg-canvas-soft px-3 py-1 text-xs font-semibold uppercase text-ink-soft">
                  {queueSession.status}
                </span> : null}
                {!isPastDate && queueSession?.status === "OPEN" ? (
                  <button type="button" disabled={updatingSession} onClick={() => changeSession(queueSession.id, "PAUSED")} className="quiet-action px-3 py-2 text-xs disabled:opacity-50">Pause</button>
                ) : null}
                {!isPastDate && queueSession?.status === "PAUSED" ? (
                  <button type="button" disabled={updatingSession} onClick={() => changeSession(queueSession.id, "OPEN")} className="quiet-action px-3 py-2 text-xs disabled:opacity-50">Resume</button>
                ) : null}
                {canCancelClinic ? (
                  <button type="button" disabled={updatingSession || Boolean(callingQueueId || updatingQueueAction)} onClick={() => { setClinicCancellationError(""); setClinicCancellationReason(""); setClinicCancellationDate(date); }} className="quiet-action px-3 py-2 text-xs text-danger-700 disabled:opacity-50">Cancel clinic day</button>
                ) : null}
              </div>
              {queueSession?.status === "CLOSED" ? <p className="text-xs text-ink-soft">Closed after clinic hours.</p> : null}
            </div>
          ) : null}
            {!clinicDateCancelled && !loading && date === today && nextAppointment?.queue.lane === "SCHEDULE" ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs text-ink-soft">{activePatient
                  ? activePatient.queue.status === "SERVING" ? "Consultation in progress" : "Patient already called"
                  : `Next · #${nextAppointment.queue.queueNumber}`}</span>
                <button type="button" onClick={() => callPatient(nextUpQueueId)} disabled={!canCallPatient} title={callUnavailableReason || undefined} aria-busy={callingQueueId === nextUpQueueId} className="primary-action inline-flex items-center gap-2 px-4 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-50">
                  <LineIcon name="user" className="h-4 w-4" />
                  Call next patient
                </button>
              </div>
            ) : !clinicDateCancelled && !loading && date === today && nextAppointment?.queue.lane === "APPOINTMENT" ? (
              <Link to="/secretary/appointments" className="text-sm font-medium text-brand-800 underline-offset-4 hover:underline">Next patient is in Appointments</Link>
            ) : null}
          </div>
        </div>

        {loading ? (
          <p role="status" className="px-6 py-16 text-center text-sm text-ink-soft">Loading queue...</p>
        ) : !hasQueueBoardRecords ? (
          <div className="flex flex-col items-center px-6 py-16 text-center">
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-canvas-soft text-ink-soft"><LineIcon name="queue" className="h-7 w-7" /></span>
            <h2 className="mt-5 text-base font-semibold text-ink">{clinicDateCancelled ? "Clinic closed for this date" : "No patients in this queue"}</h2>
            <p className="mt-2 max-w-sm text-sm leading-6 text-ink-soft">{clinicDateCancelled ? "Bookings and walk-ins are closed for this date." : "Same-day patients and walk-ins will appear here after registration."}</p>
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
                    <h3 className="break-words font-semibold text-ink">
                      <AppointmentPatientButton appointment={appointment} onOpen={setPatientAppointment} />
                    </h3>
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
      </div>}
      <ConfirmDialog
        open={Boolean(absenceCandidate)}
        onCancel={() => { if (!updatingQueueRef.current) setAbsenceCandidate(null); }}
        onConfirm={confirmNoShow}
        title="Confirm no-show?"
        description={`Confirm that ${absenceCandidate?.patientName ?? "the patient"} was called and did not arrive for service. Confirmed absences can affect the patient’s online booking access.`}
        confirmLabel="Confirm no-show"
        cancelLabel="Keep in queue"
        tone="danger"
        busy={Boolean(updatingQueueAction)}
        error={absenceError}
      />
      <ConfirmDialog
        open={Boolean(clinicCancellationDate)}
        onCancel={() => { if (!cancellingClinicRef.current) setClinicCancellationDate(""); }}
        onConfirm={cancelClinicDate}
        title="Cancel clinic day?"
        description={`Cancel this doctor’s clinic on ${formatLongDate(clinicCancellationDate)}? Patients with remaining appointments or queue visits will be notified. New bookings and walk-ins will be closed for that date. Any consultation already in progress can finish.`}
        confirmLabel="Cancel clinic day"
        cancelLabel="Keep clinic open"
        tone="danger"
        busy={cancellingClinic}
        confirmDisabled={!clinicCancellationReason.trim()}
        error={clinicCancellationError}
      >
        <CancellationReasonField value={clinicCancellationReason} onChange={setClinicCancellationReason} disabled={cancellingClinic} />
      </ConfirmDialog>
      {patientAppointment ? (
        <AppointmentPatientDialog key={patientAppointment.id} appointment={patientAppointment} onClose={() => setPatientAppointment(null)} />
      ) : null}
    </section>
  );
}
