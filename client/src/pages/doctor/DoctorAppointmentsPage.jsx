import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { useCallback, useEffect, useState } from "react";
import { DiagnosisInput } from "../../components/common/DiagnosisInput.jsx";
import { Link } from "react-router-dom";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { PriorityRequestSummary } from "../../components/appointments/PriorityRequestSummary.jsx";
import { getApiError } from "../../services/api.js";
import {
  assignSecretaryAppointmentQueue,
  cancelDoctorAppointment,
  getDoctorAppointments,
  reviewDoctorAppointment,
  saveDoctorAppointmentDiagnosis,
  updateSecretaryQueueStatus,
} from "../../services/doctorModuleService.js";
import {
  getAppointmentCheckInWindow,
  getHospitalDateText,
} from "../../utils/appointmentCheckInWindow.js";
import { Pager } from "../../components/common/Pager.jsx";

const statuses = [
  "PENDING",
  "REJECTED",
  "CONFIRMED",
  "CHECKED_IN",
  "IN_QUEUE",
  "IN_CONSULTATION",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
  "EXPIRED",
];
const historyStatuses = [
  "COMPLETED",
  "CANCELLED",
  "REJECTED",
  "NO_SHOW",
  "EXPIRED",
];
const closedStatuses = new Set(historyStatuses);
const activeTodayStatuses = new Set([
  "PENDING",
  "CONFIRMED",
  "CHECKED_IN",
  "IN_QUEUE",
  "IN_CONSULTATION",
]);
const cancellable = ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE"];
const queueAssignableStatuses = ["CONFIRMED", "CHECKED_IN"];
const today = getHospitalDateText();
const defaultDoctorView = "TODAY";

function isNowServing(appointment) {
  return (
    appointment?.status === "IN_CONSULTATION" &&
    appointment.queue?.status === "SERVING"
  );
}

/* Completed visits are read in bulk, so the history is paged. */
const historyPerPage = 10;

function SecretaryHistoryGroup({
  appointments,
  emptyText,
  page,
  onPageChange,
}) {
  const pageCount = Math.max(1, Math.ceil(appointments.length / historyPerPage));
  const currentPage = Math.min(page, pageCount);
  const rows = appointments.slice(
    (currentPage - 1) * historyPerPage,
    currentPage * historyPerPage,
  );

  if (appointments.length === 0) {
    return <p className="px-5 py-8 text-center text-sm text-ink-soft">{emptyText}</p>;
  }

  return (
    <>
      <div className="hidden grid-cols-[10rem_minmax(0,1fr)_minmax(0,1.3fr)_8rem] gap-4 border-y border-hairline bg-canvas-soft/80 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-ink-soft md:grid">
        <span>Visit</span>
        <span>Patient</span>
        <span>Visit details</span>
        <span className="text-right">Outcome</span>
      </div>
      <div className="divide-y divide-hairline">
        {rows.map((appointment) => (
          <div
            key={appointment.id}
            className="grid gap-2 px-5 py-4 text-sm md:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1.3fr)_8rem] md:items-center md:gap-4"
          >
            <div className="text-ink">
              <p className="font-semibold">{appointment.appointmentDate}</p>
              <p className="text-xs text-ink-soft">
                {appointment.startTime}–{appointment.endTime}
              </p>
            </div>
            <p className="min-w-0 font-semibold text-ink md:truncate">
              {appointment.patient.name}
            </p>
            <div className="min-w-0 text-ink-soft">
              <p className="md:truncate">
                {appointment.diagnosis ||
                  appointment.cancellationReason ||
                  appointment.rejectionReason ||
                  appointment.reasonForVisit ||
                  "No visit details recorded"}
              </p>
            </div>
            <span className="md:justify-self-end">
              <StatusBadge kind="appointment" status={appointment.status} />
            </span>
          </div>
        ))}
      </div>
      {appointments.length > historyPerPage ? (
        <Pager
          className="border-t border-hairline px-5 py-3"
          itemName="history records"
          page={currentPage}
          pageCount={pageCount}
          hasPrevious={currentPage > 1}
          hasNext={currentPage < pageCount}
          onPrevious={() => onPageChange(currentPage - 1)}
          onNext={() => onPageChange(currentPage + 1)}
        />
      ) : null}
    </>
  );
}

export function DoctorAppointmentsPage({
  headerEyebrow = "Doctor workspace",
  headerTitle = "Appointment monitoring",
  headerDescription = "Review your patient list, queue status, and appointment state.",
  headerClassName = "doctor-hero-card",
  headerVariant = "hero",
  defaultDate = today,
  showSecretaryViews = false,
} = {}) {
  const [appointments, setAppointments] = useState([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [otherHistoryPage, setOtherHistoryPage] = useState(1);
  const [summary, setSummary] = useState({ total: 0 });
  /* Today first for everyone: the secretary opens on the board that runs the
     line, and the request list is one tab away with its own notification. */
  const [view, setView] = useState(defaultDoctorView);
  const [date, setDate] = useState(showSecretaryViews ? "" : defaultDate);
  const [status, setStatus] = useState("");
  const [cancelId, setCancelId] = useState("");
  const [reason, setReason] = useState("");
  const [rejectId, setRejectId] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [suggestedDate, setSuggestedDate] = useState("");
  const [suggestedTime, setSuggestedTime] = useState("");
  const [diagnosisId, setDiagnosisId] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [assigningAppointmentId, setAssigningAppointmentId] = useState("");
  const [queueActionKey, setQueueActionKey] = useState("");
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const visibleStatuses = view === "HISTORY" ? historyStatuses : statuses;
  const statusDefaultLabel = view === "REQUESTS"
    ? "Pending requests"
    : view === "HISTORY"
      ? "All history statuses"
      : "Active statuses";

  const loadAppointments = useCallback(async () => {
    setError("");
    try {
      const isSecretaryHistory = showSecretaryViews && view === "HISTORY";
      const isSecretaryTodayWorklist =
        showSecretaryViews && view === "TODAY" && !status;
      const useActiveScope =
        !status && (view === "TODAY" || view === "FILTERS") &&
        !isSecretaryTodayWorklist;
      const result = await getDoctorAppointments({
        ...(!isSecretaryHistory &&
        ["HISTORY", "REQUESTS", "TODAY"].includes(view)
          ? { view }
          : {}),
        ...((view === "FILTERS" ||
          (showSecretaryViews && view === "HISTORY")) &&
        date
          ? { date }
          : {}),
        ...(isSecretaryHistory
          ? { scope: "CLOSED" }
          : useActiveScope
            ? { scope: "ACTIVE" }
            : {}),
        ...(view === "REQUESTS"
          ? { status: "PENDING" }
          : !isSecretaryHistory && status
            ? { status }
            : {}),
      });
      const scoped = result.appointments.filter(
        (appointment) => appointment.bookingPath === "APPOINTMENT",
      );
      const listed = isSecretaryHistory
        ? scoped
            .filter((appointment) => closedStatuses.has(appointment.status))
            .sort(
              (left, right) =>
                right.appointmentDate.localeCompare(left.appointmentDate) ||
                right.startTime.localeCompare(left.startTime),
            )
        : isSecretaryTodayWorklist
          ? scoped.filter(
            (appointment) =>
              activeTodayStatuses.has(appointment.status) ||
              appointment.queue?.status === "SKIPPED",
          )
          : scoped;
      setAppointments(listed);
      setSummary({ ...result.summary, total: listed.length });
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }, [date, showSecretaryViews, status, view]);

  useEffect(() => {
    setHistoryPage(1);
    setOtherHistoryPage(1);
  }, [date, status, view]);

  useEffect(() => {
    loadAppointments();
  }, [loadAppointments]);

  useRealtimeRefresh(loadAppointments);

  useEffect(() => {
    if (!showSecretaryViews) {
      return undefined;
    }

    const timer = window.setInterval(() => setCurrentTime(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, [showSecretaryViews]);

  useEffect(() => {
    if (!diagnosisId) {
      return;
    }

    const selectedAppointment = appointments.find(
      (appointment) => appointment.id === diagnosisId,
    );
    if (!isNowServing(selectedAppointment)) {
      setDiagnosisId("");
      setDiagnosis("");
    }
  }, [appointments, diagnosisId]);

  async function handleCancellation(appointmentId) {
    setError("");
    setMessage("");
    try {
      await cancelDoctorAppointment(appointmentId, reason);
      setMessage("Appointment cancelled and the patient was notified.");
      setCancelId("");
      setReason("");
      await loadAppointments();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  async function handleReview(appointmentId, nextStatus) {
    setError("");
    setMessage("");
    const suggestionParts = [
      suggestedDate ? `date: ${suggestedDate}` : "",
      suggestedTime ? `time: ${suggestedTime}` : "",
    ].filter(Boolean);
    const rejectionNote = [
      rejectionReason.trim(),
      suggestionParts.length
        ? `Suggested next appointment ${suggestionParts.join(", ")}.`
        : "",
    ]
      .filter(Boolean)
      .join(" ");

    try {
      await reviewDoctorAppointment(appointmentId, {
        status: nextStatus,
        rejectionReason: nextStatus === "REJECTED" ? rejectionNote : "",
      });
      setMessage(
        nextStatus === "CONFIRMED"
          ? "Appointment approved. The patient must check in at the clinic before receiving a queue number."
          : "Appointment rejected and the patient was notified.",
      );
      setRejectId("");
      setRejectionReason("");
      setSuggestedDate("");
      setSuggestedTime("");
      await loadAppointments();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  async function handleAssignQueue(appointmentId) {
    setError("");
    setMessage("");
    setAssigningAppointmentId(appointmentId);

    try {
      const appointment = await assignSecretaryAppointmentQueue(appointmentId);
      setMessage(
        `Patient checked in. Queue #${appointment.queue.queueNumber} was assigned and the patient was notified.`,
      );
      await loadAppointments();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setAssigningAppointmentId("");
    }
  }

  /* Secretaries can run the appointment lane beside the booking details. */
  async function handleQueueStatus(queueId, status) {
    setError("");
    setMessage("");
    setQueueActionKey(`${queueId}:${status}`);

    try {
      const queue = await updateSecretaryQueueStatus(queueId, status);
      setMessage(
        `Queue number ${queue.queueNumber} marked ${status.toLowerCase().replaceAll("_", " ")}.`,
      );
      await loadAppointments();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setQueueActionKey("");
    }
  }

  async function handleDiagnosis(appointmentId) {
    setError("");
    setMessage("");

    const selectedAppointment = appointments.find(
      (appointment) => appointment.id === appointmentId,
    );
    if (!isNowServing(selectedAppointment)) {
      setDiagnosisId("");
      setDiagnosis("");
      setError(
        "Diagnosis can only be recorded for the patient currently being served.",
      );
      return;
    }

    try {
      await saveDoctorAppointmentDiagnosis(appointmentId, diagnosis);
      setMessage("Diagnosis saved to the patient record.");
      setDiagnosisId("");
      setDiagnosis("");
      await loadAppointments();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  const isCompactHeader = headerVariant === "compact";

  const tabButtonClass = (isActive) =>
    `rounded-lg px-4 py-2.5 text-sm font-semibold transition ${
      isActive
        ? "bg-brand-800 text-white shadow-sm"
        : "text-ink-soft hover:bg-brand-50 hover:text-brand-800"
    }`;

  /* History is a long read-only list, so it is paged; the live views stay
     whole, because the doctor works down them. */
  const isHistoryView = view === "HISTORY";
  const secretaryCompleted = showSecretaryViews && isHistoryView
    ? appointments.filter((appointment) => appointment.status === "COMPLETED")
    : [];
  const secretaryOtherOutcomes = showSecretaryViews && isHistoryView
    ? appointments.filter((appointment) => appointment.status !== "COMPLETED")
    : [];
  const historyPageCount = Math.max(
    1,
    Math.ceil(appointments.length / historyPerPage),
  );
  const currentHistoryPage = Math.min(historyPage, historyPageCount);
  /* Everyone the secretary can still move today, in the order the server
     put them in. These leave the card list and go on the board instead, so a
     patient is never shown twice. */
  const activeQueueStatuses = ["WAITING", "CALLED", "SERVING"];
  const nextWaitingPosition = appointments.reduce(
    (position, appointment) =>
      appointment.queue?.status === "WAITING"
        ? Math.min(position, appointment.queue.boardPosition ?? Infinity)
        : position,
    Infinity,
  );
  const boardAppointments = appointments
    .filter(
      (appointment) =>
        appointment.queue?.lane === "APPOINTMENT" &&
        activeQueueStatuses.includes(appointment.queue.status),
    )
    .sort(
      (left, right) =>
        (left.queue.boardPosition ?? left.queue.queueNumber) -
        (right.queue.boardPosition ?? right.queue.queueNumber),
    );
  const showAppointmentBoard =
    showSecretaryViews && view === "TODAY" && boardAppointments.length > 0;
  const cardAppointments = showAppointmentBoard
    ? appointments.filter(
        (appointment) =>
          !boardAppointments.some((queued) => queued.id === appointment.id),
      )
    : appointments;

  /* The patient in the room comes first. Sort is stable, so everyone else
     keeps the order the server sent. History is left alone: it is read by
     date, and nobody is in consultation in it. */
  const liveAppointments = isHistoryView
    ? appointments
    : showSecretaryViews && view === "TODAY"
      ? [...cardAppointments].sort((left, right) =>
          left.startTime.localeCompare(right.startTime),
        )
    : [...cardAppointments].sort(
        (left, right) =>
          Number(right.status === "IN_CONSULTATION") -
          Number(left.status === "IN_CONSULTATION"),
      );
  const listedAppointments = isHistoryView
    ? appointments.slice(
        (currentHistoryPage - 1) * historyPerPage,
        currentHistoryPage * historyPerPage,
      )
    : liveAppointments;

  return (
    <section>
      {isCompactHeader ? (
        <>
          <PageHeader title={headerTitle} description={headerDescription} />
          <div className="mt-5 overflow-hidden rounded-2xl border border-hairline bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 sm:px-4">
              <nav aria-label="Appointment views" className="flex flex-wrap gap-1 rounded-xl bg-canvas-soft p-1">
                {[
                  ["REQUESTS", "Requests"],
                  ["TODAY", "Today's appointments"],
                  ["HISTORY", "History"],
                ].map(([nextView, label]) => (
                  <button
                    key={nextView}
                    type="button"
                    aria-pressed={view === nextView}
                    onClick={() => setView(nextView)}
                    className={tabButtonClass(view === nextView)}
                  >
                    {label}
                  </button>
                ))}
              </nav>
              <p className="px-1 text-sm font-medium text-ink-soft">
                {view === "HISTORY"
                  ? `${secretaryCompleted.length} completed · ${secretaryOtherOutcomes.length} other outcomes`
                  : view === "TODAY"
                    ? `${summary.total} booked ${summary.total === 1 ? "appointment" : "appointments"} today`
                    : `${summary.total} pending ${summary.total === 1 ? "request" : "requests"}`}
              </p>
            </div>
            {isHistoryView ? (
              <div className="flex flex-wrap items-end gap-3 border-t border-hairline bg-canvas-soft/40 px-4 py-3 sm:justify-end">
                <label className="w-full max-w-56 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  History date
                  <input
                    type="date"
                    max={today}
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                    className="aesthetic-input mt-1.5 py-2"
                  />
                </label>
                {date ? (
                  <button type="button" onClick={() => setDate("")} className="quiet-action mb-0.5 px-4 py-2 text-sm">
                    Clear date
                  </button>
                ) : (
                  <span className="pb-2 text-sm text-ink-soft">Showing all dates</span>
                )}
              </div>
            ) : null}
          </div>
        </>
      ) : (
        <div className={headerClassName}>
          <p className="text-sm font-semibold text-(--hero-eyebrow)">
            {headerEyebrow}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">
            {headerTitle}
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-(--hero-body) sm:text-base">
            {headerDescription}
          </p>
        </div>
      )}

      {message ? (
        <div className="status-success">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="status-error">
          {error}
        </div>
      ) : null}

      {isCompactHeader ? null : showSecretaryViews ? (
        <div className="mt-6 flex flex-wrap gap-2 rounded-xl border border-brand-100 bg-white p-2">
          <button
            type="button"
            onClick={() => {
              setView("REQUESTS");
              setStatus("");
            }}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              view === "REQUESTS"
                ? "bg-accent-cta text-white"
                : "text-ink-soft hover:bg-brand-50 hover:text-brand-800"
            }`}
          >
            Requests
          </button>
          <button
            type="button"
            onClick={() => {
              setView("TODAY");
              setStatus("");
            }}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              view === "TODAY"
                ? "bg-accent-cta text-white"
                : "text-ink-soft hover:bg-brand-50 hover:text-brand-800"
            }`}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => {
              setView("HISTORY");
              setStatus("COMPLETED");
            }}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              view === "HISTORY"
                ? "bg-accent-cta text-white"
                : "text-ink-soft hover:bg-brand-50 hover:text-brand-800"
            }`}
          >
            Appointment history
          </button>
        </div>
      ) : (
        <div className="mt-6 flex flex-wrap gap-2 rounded-xl border border-brand-100 bg-white p-2">
          <button
            type="button"
            onClick={() => {
              setView("TODAY");
              setDate(today);
            }}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              view === "TODAY"
                ? "bg-accent-cta text-white"
                : "text-ink-soft hover:bg-brand-50 hover:text-brand-800"
            }`}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setView("FILTERS")}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              view === "FILTERS"
                ? "bg-accent-cta text-white"
                : "text-ink-soft hover:bg-brand-50 hover:text-brand-800"
            }`}
          >
            Other date
          </button>
          <button
            type="button"
            onClick={() => setView("HISTORY")}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              view === "HISTORY"
                ? "bg-accent-cta text-white"
                : "text-ink-soft hover:bg-brand-50 hover:text-brand-800"
            }`}
          >
            History
          </button>
        </div>
      )}

      {isCompactHeader ? null : (
      <div
        className={`mt-6 grid gap-4 ${
          (showSecretaryViews && view === "HISTORY") ||
          (!showSecretaryViews && view === "FILTERS")
            ? "sm:grid-cols-3"
            : "sm:grid-cols-2"
        }`}
      >
        <div className="rounded-xl border border-brand-100 bg-white p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">
            {view === "HISTORY"
              ? status === "COMPLETED"
                ? "Completed consultations"
                : "History records"
              : view === "TODAY"
                ? "Today's appointments"
                : "Matching appointments"}
          </p>
          <p className="mt-1 text-3xl font-semibold text-brand-900">
            {summary.total}
          </p>
        </div>
        {(showSecretaryViews && view === "HISTORY") ||
        (!showSecretaryViews && view === "FILTERS") ? (
          <label className="rounded-xl border border-hairline bg-white p-4 text-sm font-semibold text-ink">
            {showSecretaryViews ? "History date (optional)" : "Appointment date"}
            <input
              type="date"
              max={showSecretaryViews ? today : undefined}
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className="aesthetic-input mt-2 py-2.5"
            />
          </label>
        ) : null}
        <label className="rounded-xl border border-hairline bg-white p-4 text-sm font-semibold text-ink">
          Status
          <SearchableSelect
            value={status}
            disabled={view === "REQUESTS"}
            onChange={(event) => setStatus(event.target.value)}
            className="aesthetic-input mt-2 py-2.5 disabled:bg-canvas-muted disabled:text-ink-soft"
          >
            {showSecretaryViews && view === "HISTORY" ? null : (
              <option value="" disabled={showSecretaryViews} hidden={showSecretaryViews}>
                {statusDefaultLabel}
              </option>
            )}
            {visibleStatuses.map((item) => (
              <option key={item} value={item}>
                {item.replaceAll("_", " ")}
              </option>
            ))}
          </SearchableSelect>
        </label>
      </div>
      )}

      {showAppointmentBoard ? (
        <section className="mt-6 overflow-hidden rounded-xl border border-hairline bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-5 py-4">
            <div>
              <p className="text-sm font-semibold text-accent-700">
                Appointment board
              </p>
              <h2 className="mt-1 text-xl font-semibold text-ink">
                Booked patients in the line
              </h2>
            </div>
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
              {boardAppointments.length}{" "}
              {boardAppointments.length === 1 ? "patient" : "patients"}
            </span>
          </div>

          <div className="divide-y divide-hairline">
            {boardAppointments.map((appointment) => {
              const queue = appointment.queue;
              const isServing = queue.status === "SERVING";
              const isNextUp =
                queue.status === "WAITING" &&
                queue.boardPosition === nextWaitingPosition;
              const busy = (status) =>
                queueActionKey === `${queue.id}:${status}`;
              const queueBusy = queueActionKey.startsWith(`${queue.id}:`);

              return (
                <div
                  key={appointment.id}
                  className={`grid gap-4 px-5 py-4 md:grid-cols-[3rem_minmax(0,1fr)_auto] md:items-center ${
                    isServing ? "bg-success-50/60" : ""
                  }`}
                >
                  <div
                    className={`grid h-11 w-11 place-items-center rounded-lg border text-xl font-semibold ${
                      isServing
                        ? "border-success-200 bg-success-100 text-success-800"
                        : "border-brand-100 bg-brand-50 text-brand-800"
                    }`}
                  >
                    {queue.queueNumber}
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-ink">
                        {appointment.patient.name}
                      </h3>
                      <StatusBadge kind="queue" status={queue.status} />
                      {isServing ? (
                        <span className="rounded-full border border-success-200 bg-success-50 px-2.5 py-1 text-xs font-semibold uppercase text-success-800">
                          Now serving
                        </span>
                      ) : null}
                      {isNextUp ? (
                        <span className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-semibold uppercase text-brand-800">
                          Next up
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-sm text-ink-soft">
                      {appointment.startTime} - {appointment.endTime}
                      {appointment.patient.contactNumber
                        ? ` | ${appointment.patient.contactNumber}`
                        : ""}
                    </p>
                    {appointment.reasonForVisit ? (
                      <p className="mt-1 truncate text-sm text-ink-soft">
                        {appointment.reasonForVisit}
                      </p>
                    ) : null}
                    {showSecretaryViews ? (
                      <PriorityRequestSummary priority={appointment.priority} canView />
                    ) : null}
                    {isServing && !appointment.diagnosis?.trim() ? (
                      <p className="mt-1 text-xs font-semibold text-pending-700">
                        Waiting for the doctor&apos;s diagnosis
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 md:justify-end">
                    {["WAITING", "SKIPPED"].includes(queue.status) ? (
                      <button
                        type="button"
                        onClick={() => handleQueueStatus(queue.id, "CALLED")}
                        disabled={queueBusy}
                        className="primary-action inline-flex h-10 items-center px-4 py-0 text-sm disabled:opacity-60"
                      >
                        {busy("CALLED") ? "Updating..." : "Call patient"}
                      </button>
                    ) : null}
                    {queue.status === "CALLED" ? (
                      <button
                        type="button"
                        onClick={() => handleQueueStatus(queue.id, "SERVING")}
                        disabled={queueBusy}
                        className="inline-flex h-10 items-center rounded-full bg-success-700 px-4 text-sm font-semibold text-white disabled:opacity-60"
                      >
                        {busy("SERVING") ? "Updating..." : "Serve now"}
                      </button>
                    ) : null}
                    {isServing ? (
                      <button
                        type="button"
                        onClick={() => handleQueueStatus(queue.id, "COMPLETED")}
                        disabled={
                          !appointment.diagnosis?.trim() || queueBusy
                        }
                        title={
                          appointment.diagnosis?.trim()
                            ? "Mark the appointment completed"
                            : "The doctor must record a diagnosis first"
                        }
                        className="inline-flex h-10 items-center rounded-full bg-success-700 px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {busy("COMPLETED") ? "Updating..." : "Complete"}
                      </button>
                    ) : null}
                    {["WAITING", "CALLED"].includes(queue.status) ? (
                      <button
                        type="button"
                        onClick={() => handleQueueStatus(queue.id, "SKIPPED")}
                        disabled={queueBusy}
                        className="quiet-action h-10 px-4 py-0 text-sm disabled:opacity-60"
                      >
                        {busy("SKIPPED") ? "Updating..." : "Skip"}
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {showSecretaryViews && isHistoryView ? (
        <div className="mt-6 space-y-4">
          <section className="overflow-hidden rounded-2xl border border-hairline bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
              <div>
                <h2 className="text-lg font-semibold text-ink">Completed visits</h2>
                <p className="mt-0.5 text-sm text-ink-soft">Booked consultations with this doctor, including today.</p>
              </div>
              <span className="text-sm font-medium text-ink-soft">
                {secretaryCompleted.length} {secretaryCompleted.length === 1 ? "visit" : "visits"}
              </span>
            </div>
            <SecretaryHistoryGroup
              appointments={secretaryCompleted}
              emptyText={date ? "No completed booked visits on this date." : "No completed booked visits yet."}
              page={historyPage}
              onPageChange={setHistoryPage}
            />
          </section>
          {secretaryOtherOutcomes.length > 0 ? (
            <details className="group overflow-hidden rounded-2xl border border-hairline bg-white">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 marker:content-none">
                <div>
                  <h2 className="text-base font-semibold text-ink">Other outcomes</h2>
                  <p className="mt-0.5 text-sm text-ink-soft">Cancelled, rejected, expired, and missed appointments.</p>
                </div>
                <span className="flex shrink-0 items-center gap-2 text-sm font-medium text-ink-soft">
                  {secretaryOtherOutcomes.length}
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-4 w-4 transition group-open:rotate-180">
                    <path d="m5 9 7 7 7-7" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
                  </svg>
                </span>
              </summary>
              <SecretaryHistoryGroup
                appointments={secretaryOtherOutcomes}
                emptyText="No other outcomes on this date."
                page={otherHistoryPage}
                onPageChange={setOtherHistoryPage}
              />
            </details>
          ) : null}
        </div>
      ) : showAppointmentBoard && listedAppointments.length === 0 ? null : (
      <div
        className={
          isHistoryView && appointments.length > 0
            ? "mt-6 divide-y divide-hairline overflow-hidden rounded-xl border border-hairline bg-white"
            : "mt-6 grid gap-4"
        }
      >
        {isHistoryView && appointments.length > 0 ? (
          <div className="hidden grid-cols-[11rem_minmax(0,1fr)_minmax(0,1.2fr)_8rem] gap-4 bg-canvas-soft/80 px-5 py-2.5 text-xs font-medium text-ink-soft md:grid">
            <span>Date and time</span>
            <span>Patient</span>
            <span>Diagnosis</span>
            <span className="text-right">Status</span>
          </div>
        ) : null}
        {listedAppointments.length === 0 ? (
          <div className="patient-empty-state">
            {showSecretaryViews && view === "REQUESTS"
              ? "No appointment requests are waiting for review."
              : showSecretaryViews && view === "TODAY"
                ? "No booked appointments for today. New requests will appear in Requests."
                : "No appointments match these filters."}
          </div>
        ) : (
          listedAppointments.map((appointment) => {
            /* A past visit is a record to scan, so it is one line. The live
               views keep the card, which carries diagnosis entry. */
            if (isHistoryView) {
              return (
                <div
                  key={appointment.id}
                  title={`Checkup concern: ${appointment.reasonForVisit || "Not recorded"}`}
                  className="grid items-center gap-1 px-5 py-3 text-sm md:grid-cols-[11rem_minmax(0,1fr)_minmax(0,1.2fr)_8rem] md:gap-4"
                >
                  <span className="font-medium text-ink">
                    {appointment.appointmentDate} |{" "}
                    {appointment.bookingPath === "SCHEDULE"
                      ? "Clinic queue"
                      : `${appointment.startTime}-${appointment.endTime}`}
                  </span>
                  <span className="truncate font-semibold text-ink">
                    {appointment.patient.name}
                  </span>
                  <span className="truncate text-ink-soft">
                    {appointment.diagnosis
                      || appointment.cancellationReason
                      || "No diagnosis recorded"}
                  </span>
                  <span className="md:justify-self-end">
                    <StatusBadge kind="appointment" status={appointment.status} />
                  </span>
                </div>
              );
            }

            const checkInWindow = getAppointmentCheckInWindow(
              appointment,
              currentTime,
            );
            const canAssignQueue =
              showSecretaryViews &&
              !appointment.queue &&
              queueAssignableStatuses.includes(appointment.status) &&
              checkInWindow.canCheckIn;
            const canRecordDiagnosis =
              !showSecretaryViews && isNowServing(appointment);
            /* The booked patient's line is run from here now. Only a
               secretary gets these: a doctor records the diagnosis, the
               counter moves the queue. */
            const queueStatus = appointment.queue?.status;
            const runsQueueFromCard =
              showSecretaryViews && appointment.queue?.lane === "APPOINTMENT";
            const queueBusy = appointment.queue &&
              queueActionKey.startsWith(`${appointment.queue.id}:`);
            const canCallQueue =
              runsQueueFromCard && ["WAITING", "SKIPPED"].includes(queueStatus);
            const canServeQueue = runsQueueFromCard && queueStatus === "CALLED";
            const canCompleteQueue =
              runsQueueFromCard && queueStatus === "SERVING";
            const canSkipQueue =
              runsQueueFromCard && ["WAITING", "CALLED"].includes(queueStatus);
            const isWaitingForTurn =
              !showSecretaryViews &&
              ["WAITING", "CALLED"].includes(appointment.queue?.status);

            return (
              <article
                key={appointment.id}
                className={showSecretaryViews
                  ? "rounded-2xl border border-hairline bg-white p-5"
                  : "rounded-xl border border-brand-100 bg-white p-5 transition hover:border-brand-300"}
              >
              {showSecretaryViews ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline pb-4">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">
                        {view === "REQUESTS" ? "Appointment request" : "Booked appointment"}
                      </p>
                      <h2 className="mt-1 text-lg font-semibold text-ink">{appointment.patient.name}</h2>
                      <p className="mt-1 text-sm text-ink-soft">
                        {[appointment.patient.contactNumber, appointment.patient.email].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <StatusBadge kind="appointment" status={appointment.status} />
                  </div>
                  <div className="mt-4 grid gap-4 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)]">
                    <div>
                      <p className="text-xs font-medium text-ink-soft">Visit date</p>
                      <p className="mt-1 font-semibold text-ink">{appointment.appointmentDate}</p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-ink-soft">Booked time</p>
                      <p className="mt-1 font-semibold text-ink">{appointment.startTime}–{appointment.endTime}</p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-ink-soft">Checkup concern</p>
                      <p className="mt-1 text-ink">{appointment.reasonForVisit || "Not provided"}</p>
                    </div>
                  </div>
                  {appointment.queue ? (
                    <p className="mt-3 text-xs font-medium text-ink-soft">Queue #{appointment.queue.queueNumber}</p>
                  ) : null}
                </>
              ) : (
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-lg font-semibold text-ink-soft">
                      {appointment.patient.name}
                    </p>
                    <p className="text-sm text-ink-soft">
                      {appointment.patient.contactNumber} |{" "}
                      {appointment.patient.email}
                    </p>
                    <p className="mt-3 font-medium text-ink">
                      {appointment.appointmentDate} |{" "}
                      {appointment.bookingPath === "SCHEDULE"
                        ? "Clinic queue"
                        : `${appointment.startTime} - ${appointment.endTime}`}
                    </p>
                    <p className="mt-1 text-sm text-ink-soft">
                      {appointment.source.replaceAll("_", " ")}
                      {appointment.queue
                        ? ` | Queue #${appointment.queue.queueNumber} (${appointment.queue.status})`
                        : ""}
                    </p>
                    {appointment.reasonForVisit ? (
                      <p className="mt-2 text-sm text-ink-soft">
                        Checkup concern: {appointment.reasonForVisit}
                      </p>
                    ) : null}
                    {appointment.diagnosis ? (
                      <p className="mt-2 rounded-lg border border-success-100 bg-success-50 px-3 py-2 text-sm font-semibold text-success-800">
                        Diagnosis: {appointment.diagnosis}
                      </p>
                    ) : null}
                    {appointment.cancellationReason ? (
                      <p className="mt-2 text-sm text-danger-600">
                        Cancellation: {appointment.cancellationReason}
                      </p>
                    ) : null}
                  </div>
                  <StatusBadge
                    kind="appointment"
                    size="md"
                    status={appointment.status}
                  />
                </div>
              )}

              {showSecretaryViews ? <PriorityRequestSummary priority={appointment.priority} canView /> : null}
              {appointment.rejectionReason ? (
                <p className="mt-3 text-sm font-semibold text-danger-700">
                  Rejection: {appointment.rejectionReason}
                </p>
              ) : null}

              {canRecordDiagnosis ? (
                diagnosisId === appointment.id ? (
                  <div className="mt-4 rounded-xl border border-success-100 bg-success-50/80 p-4">
                    <p className="text-sm font-semibold text-success-900">
                      Record diagnosis
                    </p>
                    <p className="mt-1 text-sm leading-6 text-success-700">
                      Save the doctor&apos;s diagnosis for this OPD visit.
                    </p>
                    <DiagnosisInput value={diagnosis} onChange={(event) => setDiagnosis(event.target.value)} />
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleDiagnosis(appointment.id)}
                        disabled={diagnosis.trim().length < 3}
                        className="primary-action rounded-xl px-4 py-2 text-sm disabled:opacity-60"
                      >
                        Save diagnosis
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDiagnosisId("");
                          setDiagnosis("");
                        }}
                        className="quiet-action px-4 py-2 text-sm"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDiagnosisId(appointment.id);
                        setDiagnosis(appointment.diagnosis ?? "");
                      }}
                      className="primary-action rounded-xl px-4 py-2 text-sm"
                    >
                      {appointment.diagnosis ? "Edit diagnosis" : "Record diagnosis"}
                    </button>
                  </div>
                )
              ) : isWaitingForTurn ? (
                <p className="mt-4 text-sm font-semibold text-ink-soft">
                  Diagnosis entry becomes available when this patient is Now serving.
                </p>
              ) : showSecretaryViews && appointment.status === "PENDING" ? (
                rejectId === appointment.id ? (
                  <div className="mt-4 rounded-xl border border-danger-100 bg-danger-50/80 p-4">
                    <p className="text-sm font-semibold text-danger-900">
                      Reject this appointment request
                    </p>
                    <p className="mt-1 text-sm leading-6 text-danger-700">
                      The patient will be notified and the time slot will become available again.
                    </p>
                    <label className="block text-sm font-medium text-ink">
                      Note for patient (optional)
                      <textarea
                        rows="2"
                        maxLength="500"
                        value={rejectionReason}
                        onChange={(event) => setRejectionReason(event.target.value)}
                        className="aesthetic-input mt-2"
                        placeholder="Example: Doctor is unavailable at this time."
                      />
                    </label>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <label className="block text-sm font-medium text-ink">
                        Suggested date (optional)
                        <input
                          type="date"
                          min={today}
                          value={suggestedDate}
                          onChange={(event) => setSuggestedDate(event.target.value)}
                          className="aesthetic-input mt-2"
                        />
                      </label>
                      <label className="block text-sm font-medium text-ink">
                        Suggested time (optional)
                        <input
                          type="time"
                          value={suggestedTime}
                          onChange={(event) => setSuggestedTime(event.target.value)}
                          className="aesthetic-input mt-2"
                        />
                      </label>
                    </div>
                    {suggestedDate || suggestedTime ? (
                      <p className="mt-3 rounded-lg border border-pending-200 bg-pending-50 px-3 py-2 text-sm font-semibold text-pending-800">
                        Patient note preview:{" "}
                        {[
                          rejectionReason.trim(),
                          `Suggested next appointment ${[
                            suggestedDate ? `date: ${suggestedDate}` : "",
                            suggestedTime ? `time: ${suggestedTime}` : "",
                          ]
                            .filter(Boolean)
                            .join(", ")}.`,
                        ]
                          .filter(Boolean)
                          .join(" ")}
                      </p>
                    ) : null}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleReview(appointment.id, "REJECTED")}
                        className="rounded-xl bg-danger-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-danger-700"
                      >
                        Reject request
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectId("");
                          setRejectionReason("");
                          setSuggestedDate("");
                          setSuggestedTime("");
                        }}
                        className="quiet-action px-4 py-2 text-sm"
                      >
                        Keep pending
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleReview(appointment.id, "CONFIRMED")}
                      className="rounded-xl bg-success-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-success-700"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRejectId(appointment.id);
                        setRejectionReason("");
                        setSuggestedDate("");
                        setSuggestedTime("");
                      }}
                      className="rounded-xl border border-danger-200 bg-white px-4 py-2 text-sm font-semibold text-danger-700 transition hover:border-danger-300 hover:bg-danger-50"
                    >
                      Reject
                    </button>
                  </div>
                )
              ) : cancellable.includes(appointment.status) ? (
                cancelId === appointment.id ? (
                  <div className="mt-4 rounded-xl border border-danger-100 bg-danger-50/80 p-4">
                    <p className="text-sm font-semibold text-danger-900">
                      Cancel this appointment
                    </p>
                    <p className="mt-1 text-sm leading-6 text-danger-700">
                      This cancels only this patient&apos;s appointment and
                      sends them a notification.
                    </p>
                    <label className="block text-sm font-medium text-ink">
                      Note for patient (optional)
                      <textarea
                        rows="2"
                        maxLength="500"
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        className="aesthetic-input mt-2"
                      />
                    </label>
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleCancellation(appointment.id)}
                        className="rounded-xl bg-danger-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-danger-700"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCancelId("");
                          setReason("");
                        }}
                        className="quiet-action px-4 py-2 text-sm"
                      >
                        Keep appointment
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {canCallQueue ? (
                      <button
                        type="button"
                        onClick={() => handleQueueStatus(appointment.queue.id, "CALLED")}
                        disabled={queueBusy}
                        className="primary-action rounded-xl px-4 py-2 text-sm disabled:opacity-60"
                      >
                        {queueActionKey === `${appointment.queue.id}:CALLED`
                          ? "Updating..."
                          : "Call patient"}
                      </button>
                    ) : null}
                    {canServeQueue ? (
                      <button
                        type="button"
                        onClick={() => handleQueueStatus(appointment.queue.id, "SERVING")}
                        disabled={queueBusy}
                        className="rounded-xl bg-success-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                      >
                        {queueActionKey === `${appointment.queue.id}:SERVING`
                          ? "Updating..."
                          : "Serve now"}
                      </button>
                    ) : null}
                    {canCompleteQueue ? (
                      <button
                        type="button"
                        onClick={() => handleQueueStatus(appointment.queue.id, "COMPLETED")}
                        disabled={
                          !appointment.diagnosis?.trim() ||
                          queueBusy
                        }
                        title={
                          appointment.diagnosis?.trim()
                            ? "Mark the appointment completed"
                            : "The doctor must record a diagnosis first"
                        }
                        className="rounded-xl bg-success-700 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {queueActionKey === `${appointment.queue.id}:COMPLETED`
                          ? "Updating..."
                          : "Complete"}
                      </button>
                    ) : null}
                    {canSkipQueue ? (
                      <button
                        type="button"
                        onClick={() => handleQueueStatus(appointment.queue.id, "SKIPPED")}
                        disabled={queueBusy}
                        className="quiet-action rounded-xl px-4 py-2 text-sm disabled:opacity-60"
                      >
                        {queueActionKey === `${appointment.queue.id}:SKIPPED`
                          ? "Updating..."
                          : "Skip"}
                      </button>
                    ) : null}
                    {canAssignQueue ? (
                      <button
                        type="button"
                        onClick={() => handleAssignQueue(appointment.id)}
                        disabled={assigningAppointmentId === appointment.id}
                        className="primary-action rounded-xl px-4 py-2 text-sm disabled:opacity-60"
                      >
                        {assigningAppointmentId === appointment.id
                          ? "Checking in..."
                          : appointment.status === "CONFIRMED"
                            ? "Check in and issue queue"
                            : "Issue queue number"}
                      </button>
                    ) : null}
                    {showSecretaryViews &&
                    !appointment.queue &&
                    appointment.status === "CONFIRMED" &&
                    checkInWindow.phase === "EARLY" ? (
                      <p className="rounded-xl border border-pending-200 bg-pending-50 px-4 py-2 text-sm font-semibold text-pending-800">
                        Check-in opens at {checkInWindow.opensAt}, 30 minutes before the appointment.
                      </p>
                    ) : null}
                    {showSecretaryViews &&
                    !appointment.queue &&
                    appointment.status === "CONFIRMED" &&
                    checkInWindow.phase === "LATE" ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-pending-800">
                          The reserved check-in window ended at {checkInWindow.closesAt}. Register the patient as a walk-in for the next available position.
                        </p>
                        <Link
                          to="/secretary/walk-ins"
                          className="rounded-xl border border-pending-300 bg-pending-50 px-4 py-2 text-sm font-semibold text-pending-900"
                        >
                          Register walk-in
                        </Link>
                      </div>
                    ) : null}
                    {showSecretaryViews &&
                    !appointment.queue &&
                    appointment.status === "CONFIRMED" &&
                    checkInWindow.phase === "OTHER_DATE" ? (
                      <p className="rounded-xl border border-hairline bg-canvas-soft px-4 py-2 text-sm font-semibold text-ink-soft">
                        Check-in is available on the appointment date.
                      </p>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setCancelId(appointment.id)}
                      className="rounded-xl border border-danger-200 bg-white px-4 py-2 text-sm font-semibold text-danger-700 transition hover:border-danger-300 hover:bg-danger-50"
                    >
                      Cancel appointment
                    </button>
                  </div>
                )
              ) : null}
            </article>
          );
        })
        )}

        {isHistoryView && appointments.length > historyPerPage ? (
          <Pager
            className="px-5 py-3"
            itemName="history records"
            page={currentHistoryPage}
            pageCount={historyPageCount}
            hasPrevious={currentHistoryPage > 1}
            hasNext={currentHistoryPage < historyPageCount}
            onPrevious={() => setHistoryPage(currentHistoryPage - 1)}
            onNext={() => setHistoryPage(currentHistoryPage + 1)}
          />
        ) : null}
      </div>
      )}
    </section>
  );
}
