import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { getApiError } from "../../services/api.js";
import {
  assignSecretaryAppointmentQueue,
  cancelDoctorAppointment,
  getDoctorAppointments,
  reviewDoctorAppointment,
  saveDoctorAppointmentDiagnosis,
} from "../../services/doctorModuleService.js";
import {
  getAppointmentCheckInWindow,
  getHospitalDateText,
} from "../../utils/appointmentCheckInWindow.js";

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

export function DoctorAppointmentsPage({
  headerEyebrow = "Doctor workspace",
  headerTitle = "Appointment monitoring",
  headerDescription = "Review your patient list, queue status, and appointment state.",
  headerClassName = "module-hero-card",
  headerVariant = "hero",
  defaultDate = today,
  showSecretaryViews = false,
} = {}) {
  const [appointments, setAppointments] = useState([]);
  const [summary, setSummary] = useState({ total: 0 });
  const [view, setView] = useState(
    showSecretaryViews ? "REQUESTS" : defaultDoctorView,
  );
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
  const [currentTime, setCurrentTime] = useState(() => new Date());

  const loadAppointments = useCallback(async () => {
    setError("");
    try {
      const isSecretaryHistory = showSecretaryViews && view === "HISTORY";
      const useActiveScope =
        !status && (view === "TODAY" || view === "FILTERS");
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
        ...(useActiveScope ? { scope: "ACTIVE" } : {}),
        ...(view === "REQUESTS"
          ? { status: "PENDING" }
          : isSecretaryHistory
            ? { status: status || "COMPLETED" }
          : status
            ? { status }
            : {}),
      });
      setAppointments(result.appointments);
      setSummary(result.summary);
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }, [date, showSecretaryViews, status, view]);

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
        ? `Suggested next booking ${suggestionParts.join(", ")}.`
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
    `rounded-lg px-4 py-2 text-sm font-black transition ${
      isActive
        ? "bg-brand-700 text-white shadow-sm shadow-brand-700/20"
        : "text-slate-600 hover:bg-brand-50 hover:text-brand-800"
    }`;

  const showDateFilter =
    (showSecretaryViews && view === "HISTORY") ||
    (!showSecretaryViews && view === "FILTERS");

  const countLabel =
    view === "HISTORY"
      ? status === "COMPLETED"
        ? "Completed consultations"
        : "History records"
      : view === "TODAY"
        ? "Today's appointments"
        : "Matching appointments";

  return (
    <section>
      {isCompactHeader ? (
        <PageHeader
          title={headerTitle}
          description={headerDescription}
          filters={
            <>
              {/* Buttons, not ARIA tabs: there is no tabpanel, so aria-pressed
                  is the honest state. */}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={view === "REQUESTS"}
                  onClick={() => {
                    setView("REQUESTS");
                    setStatus("");
                  }}
                  className={tabButtonClass(view === "REQUESTS")}
                >
                  Requests
                </button>
                <button
                  type="button"
                  aria-pressed={view === "TODAY"}
                  onClick={() => {
                    setView("TODAY");
                    setStatus("");
                  }}
                  className={tabButtonClass(view === "TODAY")}
                >
                  Today
                </button>
                <button
                  type="button"
                  aria-pressed={view === "HISTORY"}
                  onClick={() => {
                    setView("HISTORY");
                    setStatus("COMPLETED");
                  }}
                  className={tabButtonClass(view === "HISTORY")}
                >
                  Appointment history
                </button>
              </div>

              {showDateFilter ? (
                <label className="min-w-48 text-sm font-bold text-slate-700">
                  History date (optional)
                  <input
                    type="date"
                    max={today}
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                    className="aesthetic-input mt-1.5 py-2.5"
                  />
                </label>
              ) : null}

              <label className="min-w-48 text-sm font-bold text-slate-700">
                Status
                <select
                  value={status}
                  disabled={view === "REQUESTS"}
                  onChange={(event) => setStatus(event.target.value)}
                  className="aesthetic-input mt-1.5 py-2.5 disabled:bg-slate-100 disabled:text-slate-400"
                >
                  {view === "HISTORY" ? null : (
                    <option value="">
                      {view === "REQUESTS" ? "Pending requests" : "Active statuses"}
                    </option>
                  )}
                  {(view === "HISTORY" ? historyStatuses : statuses).map((item) => (
                    <option key={item} value={item}>
                      {item.replaceAll("_", " ")}
                    </option>
                  ))}
                </select>
              </label>
            </>
          }
          meta={
            <span>
              {summary.total} {countLabel.toLowerCase()}
            </span>
          }
        />
      ) : (
        <div className={headerClassName}>
          <p className="text-xs font-black uppercase tracking-[0.2em] text-brand-300">
            {headerEyebrow}
          </p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-white">
            {headerTitle}
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300 sm:text-base">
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
        <div className="mt-6 flex flex-wrap gap-2 rounded-xl border border-brand-100 bg-white p-2 shadow-sm shadow-brand-950/5">
          <button
            type="button"
            onClick={() => {
              setView("REQUESTS");
              setStatus("");
            }}
            className={`rounded-lg px-4 py-2 text-sm font-black transition ${
              view === "REQUESTS"
                ? "bg-brand-700 text-white shadow-sm shadow-brand-700/20"
                : "text-slate-600 hover:bg-brand-50 hover:text-brand-800"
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
            className={`rounded-lg px-4 py-2 text-sm font-black transition ${
              view === "TODAY"
                ? "bg-brand-700 text-white shadow-sm shadow-brand-700/20"
                : "text-slate-600 hover:bg-brand-50 hover:text-brand-800"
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
            className={`rounded-lg px-4 py-2 text-sm font-black transition ${
              view === "HISTORY"
                ? "bg-brand-700 text-white shadow-sm shadow-brand-700/20"
                : "text-slate-600 hover:bg-brand-50 hover:text-brand-800"
            }`}
          >
            Appointment history
          </button>
        </div>
      ) : (
        <div className="mt-6 flex flex-wrap gap-2 rounded-xl border border-brand-100 bg-white p-2 shadow-sm shadow-brand-950/5">
          <button
            type="button"
            onClick={() => {
              setView("TODAY");
              setDate(today);
            }}
            className={`rounded-lg px-4 py-2 text-sm font-black transition ${
              view === "TODAY"
                ? "bg-brand-700 text-white shadow-sm shadow-brand-700/20"
                : "text-slate-600 hover:bg-brand-50 hover:text-brand-800"
            }`}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setView("FILTERS")}
            className={`rounded-lg px-4 py-2 text-sm font-black transition ${
              view === "FILTERS"
                ? "bg-brand-700 text-white shadow-sm shadow-brand-700/20"
                : "text-slate-600 hover:bg-brand-50 hover:text-brand-800"
            }`}
          >
            Other date
          </button>
          <button
            type="button"
            onClick={() => setView("HISTORY")}
            className={`rounded-lg px-4 py-2 text-sm font-black transition ${
              view === "HISTORY"
                ? "bg-brand-700 text-white shadow-sm shadow-brand-700/20"
                : "text-slate-600 hover:bg-brand-50 hover:text-brand-800"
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
        <div className="rounded-xl border border-brand-100 bg-gradient-to-br from-brand-50 to-white p-5 shadow-sm shadow-brand-950/5">
          <p className="text-xs font-black uppercase tracking-wide text-brand-700">
            {view === "HISTORY"
              ? status === "COMPLETED"
                ? "Completed consultations"
                : "History records"
              : view === "TODAY"
                ? "Today's appointments"
                : "Matching appointments"}
          </p>
          <p className="mt-1 text-3xl font-black text-brand-900">
            {summary.total}
          </p>
        </div>
        {(showSecretaryViews && view === "HISTORY") ||
        (!showSecretaryViews && view === "FILTERS") ? (
          <label className="rounded-xl border border-slate-200 bg-white p-4 text-sm font-bold text-slate-700 shadow-sm shadow-slate-950/5">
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
        <label className="rounded-xl border border-slate-200 bg-white p-4 text-sm font-bold text-slate-700 shadow-sm shadow-slate-950/5">
          Status
          <select
            value={status}
            disabled={view === "REQUESTS"}
            onChange={(event) => setStatus(event.target.value)}
            className="aesthetic-input mt-2 py-2.5 disabled:bg-slate-100 disabled:text-slate-400"
          >
            {showSecretaryViews && view === "HISTORY" ? null : (
              <option value="">
                {view === "REQUESTS"
                  ? "Pending requests"
                  : view === "HISTORY"
                    ? "All history statuses"
                    : "Active statuses"}
              </option>
            )}
            {(showSecretaryViews && view === "HISTORY"
              ? historyStatuses
              : statuses
            ).map((item) => (
              <option key={item} value={item}>
                {item.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
      </div>
      )}

      <div className="mt-6 grid gap-4">
        {appointments.length === 0 ? (
          <div className="patient-empty-state">
            No appointments match these filters.
          </div>
        ) : (
          appointments.map((appointment) => {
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
            const isWaitingForTurn =
              !showSecretaryViews &&
              ["WAITING", "CALLED"].includes(appointment.queue?.status);

            return (
              <article
                key={appointment.id}
                className="rounded-xl border border-brand-100 bg-gradient-to-br from-white to-brand-50/35 p-5 shadow-sm shadow-brand-950/5 transition hover:-translate-y-0.5 hover:border-brand-300"
              >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-lg font-bold text-ink-soft">
                    {appointment.patient.name}
                  </p>
                  <p className="text-sm text-slate-500">
                    {appointment.patient.contactNumber} |{" "}
                    {appointment.patient.email}
                  </p>
                  <p className="mt-3 font-medium text-slate-700">
                    {appointment.appointmentDate} |{" "}
                    {appointment.bookingPath === "SCHEDULE"
                      ? "Clinic queue"
                      : `${appointment.startTime} - ${appointment.endTime}`}
                  </p>
                  <p className="mt-1 text-sm text-slate-500">
                    {appointment.source.replaceAll("_", " ")}
                    {appointment.queue
                      ? ` | Queue #${appointment.queue.queueNumber} (${appointment.queue.status})`
                      : ""}
                  </p>
                  {appointment.reasonForVisit ? (
                    <p className="mt-2 text-sm text-slate-600">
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

              {appointment.rejectionReason ? (
                <p className="mt-3 text-sm font-semibold text-danger-700">
                  Rejection: {appointment.rejectionReason}
                </p>
              ) : null}

              {canRecordDiagnosis ? (
                diagnosisId === appointment.id ? (
                  <div className="mt-4 rounded-xl border border-success-100 bg-success-50/80 p-4">
                    <p className="text-sm font-black text-success-900">
                      Record diagnosis
                    </p>
                    <p className="mt-1 text-sm leading-6 text-success-700">
                      Save the doctor&apos;s diagnosis for this OPD visit.
                    </p>
                    <label className="block text-sm font-medium text-slate-700">
                      Diagnosis
                      <textarea
                        rows="3"
                        maxLength="1000"
                        required
                        value={diagnosis}
                        onChange={(event) => setDiagnosis(event.target.value)}
                        className="aesthetic-input mt-2"
                        placeholder="Enter the doctor's diagnosis after checking the patient."
                      />
                    </label>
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
                <p className="mt-4 text-sm font-semibold text-slate-500">
                  Diagnosis entry becomes available when this patient is Now serving.
                </p>
              ) : showSecretaryViews && appointment.status === "PENDING" ? (
                rejectId === appointment.id ? (
                  <div className="mt-4 rounded-xl border border-danger-100 bg-danger-50/80 p-4">
                    <p className="text-sm font-black text-danger-900">
                      Reject this appointment request
                    </p>
                    <p className="mt-1 text-sm leading-6 text-danger-700">
                      The patient will be notified and the time slot will become available again.
                    </p>
                    <label className="block text-sm font-medium text-slate-700">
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
                      <label className="block text-sm font-medium text-slate-700">
                        Suggested date (optional)
                        <input
                          type="date"
                          min={today}
                          value={suggestedDate}
                          onChange={(event) => setSuggestedDate(event.target.value)}
                          className="aesthetic-input mt-2"
                        />
                      </label>
                      <label className="block text-sm font-medium text-slate-700">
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
                          `Suggested next booking ${[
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
                        className="rounded-xl bg-danger-600 px-4 py-2 text-sm font-black text-white shadow-sm shadow-danger-700/20 transition hover:bg-danger-700"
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
                      className="rounded-xl bg-success-600 px-4 py-2 text-sm font-black text-white shadow-sm shadow-success-700/20 transition hover:bg-success-700"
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
                      className="rounded-xl border border-danger-200 bg-white px-4 py-2 text-sm font-black text-danger-700 transition hover:border-danger-300 hover:bg-danger-50"
                    >
                      Reject
                    </button>
                  </div>
                )
              ) : cancellable.includes(appointment.status) ? (
                cancelId === appointment.id ? (
                  <div className="mt-4 rounded-xl border border-danger-100 bg-danger-50/80 p-4">
                    <p className="text-sm font-black text-danger-900">
                      Cancel this appointment
                    </p>
                    <p className="mt-1 text-sm leading-6 text-danger-700">
                      This cancels only this patient&apos;s appointment and
                      sends them a notification.
                    </p>
                    <label className="block text-sm font-medium text-slate-700">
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
                        className="rounded-xl bg-danger-600 px-4 py-2 text-sm font-black text-white shadow-sm shadow-danger-700/20 transition hover:bg-danger-700"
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
                          className="rounded-xl border border-pending-300 bg-pending-50 px-4 py-2 text-sm font-black text-pending-900"
                        >
                          Register walk-in
                        </Link>
                      </div>
                    ) : null}
                    {showSecretaryViews &&
                    !appointment.queue &&
                    appointment.status === "CONFIRMED" &&
                    checkInWindow.phase === "OTHER_DATE" ? (
                      <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-600">
                        Check-in is available on the appointment date.
                      </p>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setCancelId(appointment.id)}
                      className="rounded-xl border border-danger-200 bg-white px-4 py-2 text-sm font-black text-danger-700 transition hover:border-danger-300 hover:bg-danger-50"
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
      </div>
    </section>
  );
}
