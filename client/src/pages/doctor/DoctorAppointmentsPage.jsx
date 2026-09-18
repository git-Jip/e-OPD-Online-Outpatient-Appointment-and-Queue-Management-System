import { useCallback, useEffect, useState } from "react";
import { getApiError } from "../../services/api.js";
import {
  assignSecretaryAppointmentQueue,
  cancelDoctorAppointment,
  getDoctorAppointments,
  reviewDoctorAppointment,
  saveDoctorAppointmentDiagnosis,
} from "../../services/doctorModuleService.js";
import { getLocalDateText } from "../../utils/date.js";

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
const today = getLocalDateText();
const defaultDoctorView = "TODAY";

function isNowServing(appointment) {
  return (
    appointment?.status === "IN_CONSULTATION" &&
    appointment.queue?.status === "SERVING"
  );
}

function statusTone(status) {
  const tones = {
    PENDING: "border-amber-200 bg-amber-50 text-amber-800",
    REJECTED: "border-red-200 bg-red-50 text-red-700",
    CONFIRMED: "border-blue-200 bg-blue-50 text-blue-800",
    CHECKED_IN: "border-cyan-200 bg-cyan-50 text-cyan-800",
    IN_QUEUE: "border-cyan-200 bg-cyan-50 text-cyan-800",
    IN_CONSULTATION: "border-indigo-200 bg-indigo-50 text-indigo-800",
    COMPLETED: "border-emerald-200 bg-emerald-50 text-emerald-800",
    CANCELLED: "border-slate-200 bg-slate-100 text-slate-600",
    NO_SHOW: "border-slate-200 bg-slate-100 text-slate-600",
    EXPIRED: "border-slate-200 bg-slate-100 text-slate-600",
  };

  return tones[status] ?? "border-slate-200 bg-slate-50 text-slate-700";
}

export function DoctorAppointmentsPage({
  headerEyebrow = "Doctor workspace",
  headerTitle = "Appointment monitoring",
  headerDescription = "Review your patient list, queue status, and appointment state.",
  headerClassName = "module-hero-card",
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
      const appointment = await reviewDoctorAppointment(appointmentId, {
        status: nextStatus,
        rejectionReason: nextStatus === "REJECTED" ? rejectionNote : "",
      });
      setMessage(
        nextStatus === "CONFIRMED"
          ? appointment.queue
            ? `Appointment approved. Queue #${appointment.queue.queueNumber} was assigned and the patient was notified.`
            : appointment.appointmentDate === today
              ? "Appointment approved and the patient was notified."
              : "Appointment approved. The queue can be assigned on the appointment date."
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
        `Queue #${appointment.queue.queueNumber} was assigned and the patient was notified.`,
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

  return (
    <section>
      <div className={headerClassName}>
        <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-300">
          {headerEyebrow}
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-white">
          {headerTitle}
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300 sm:text-base">
          {headerDescription}
        </p>
      </div>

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

      {showSecretaryViews ? (
        <div className="mt-6 flex flex-wrap gap-2 rounded-xl border border-cyan-100 bg-white p-2 shadow-sm shadow-cyan-950/5">
          <button
            type="button"
            onClick={() => {
              setView("REQUESTS");
              setStatus("");
            }}
            className={`rounded-lg px-4 py-2 text-sm font-black transition ${
              view === "REQUESTS"
                ? "bg-cyan-700 text-white shadow-sm shadow-cyan-700/20"
                : "text-slate-600 hover:bg-cyan-50 hover:text-cyan-800"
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
                ? "bg-cyan-700 text-white shadow-sm shadow-cyan-700/20"
                : "text-slate-600 hover:bg-cyan-50 hover:text-cyan-800"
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
                ? "bg-cyan-700 text-white shadow-sm shadow-cyan-700/20"
                : "text-slate-600 hover:bg-cyan-50 hover:text-cyan-800"
            }`}
          >
            Appointment history
          </button>
        </div>
      ) : (
        <div className="mt-6 flex flex-wrap gap-2 rounded-xl border border-cyan-100 bg-white p-2 shadow-sm shadow-cyan-950/5">
          <button
            type="button"
            onClick={() => {
              setView("TODAY");
              setDate(today);
            }}
            className={`rounded-lg px-4 py-2 text-sm font-black transition ${
              view === "TODAY"
                ? "bg-cyan-700 text-white shadow-sm shadow-cyan-700/20"
                : "text-slate-600 hover:bg-cyan-50 hover:text-cyan-800"
            }`}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setView("FILTERS")}
            className={`rounded-lg px-4 py-2 text-sm font-black transition ${
              view === "FILTERS"
                ? "bg-cyan-700 text-white shadow-sm shadow-cyan-700/20"
                : "text-slate-600 hover:bg-cyan-50 hover:text-cyan-800"
            }`}
          >
            Other date
          </button>
          <button
            type="button"
            onClick={() => setView("HISTORY")}
            className={`rounded-lg px-4 py-2 text-sm font-black transition ${
              view === "HISTORY"
                ? "bg-cyan-700 text-white shadow-sm shadow-cyan-700/20"
                : "text-slate-600 hover:bg-cyan-50 hover:text-cyan-800"
            }`}
          >
            History
          </button>
        </div>
      )}

      <div
        className={`mt-6 grid gap-4 ${
          (showSecretaryViews && view === "HISTORY") ||
          (!showSecretaryViews && view === "FILTERS")
            ? "sm:grid-cols-3"
            : "sm:grid-cols-2"
        }`}
      >
        <div className="rounded-xl border border-cyan-100 bg-gradient-to-br from-cyan-50 to-white p-5 shadow-sm shadow-cyan-950/5">
          <p className="text-xs font-black uppercase tracking-wide text-cyan-700">
            {view === "HISTORY"
              ? status === "COMPLETED"
                ? "Completed consultations"
                : "History records"
              : view === "TODAY"
                ? "Today's appointments"
                : "Matching appointments"}
          </p>
          <p className="mt-1 text-3xl font-black text-cyan-900">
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

      <div className="mt-6 grid gap-4">
        {appointments.length === 0 ? (
          <div className="patient-empty-state">
            No appointments match these filters.
          </div>
        ) : (
          appointments.map((appointment) => {
            const canAssignQueue =
              showSecretaryViews &&
              !appointment.queue &&
              queueAssignableStatuses.includes(appointment.status) &&
              appointment.appointmentDate === today;
            const canRecordDiagnosis =
              !showSecretaryViews && isNowServing(appointment);
            const isWaitingForTurn =
              !showSecretaryViews &&
              ["WAITING", "CALLED"].includes(appointment.queue?.status);

            return (
              <article
                key={appointment.id}
                className="rounded-xl border border-cyan-100 bg-gradient-to-br from-white to-cyan-50/35 p-5 shadow-sm shadow-cyan-950/5 transition hover:-translate-y-0.5 hover:border-cyan-300"
              >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-lg font-bold text-slate-900">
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
                    <p className="mt-2 rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
                      Diagnosis: {appointment.diagnosis}
                    </p>
                  ) : null}
                  {appointment.cancellationReason ? (
                    <p className="mt-2 text-sm text-red-600">
                      Cancellation: {appointment.cancellationReason}
                    </p>
                  ) : null}
                </div>
                <span className={`rounded-full border px-3 py-1 text-sm font-semibold ${statusTone(appointment.status)}`}>
                  {appointment.status.replaceAll("_", " ")}
                </span>
              </div>

              {appointment.rejectionReason ? (
                <p className="mt-3 text-sm font-semibold text-red-700">
                  Rejection: {appointment.rejectionReason}
                </p>
              ) : null}

              {canRecordDiagnosis ? (
                diagnosisId === appointment.id ? (
                  <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50/80 p-4">
                    <p className="text-sm font-black text-emerald-900">
                      Record diagnosis
                    </p>
                    <p className="mt-1 text-sm leading-6 text-emerald-700">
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
                  <div className="mt-4 rounded-xl border border-red-100 bg-red-50/80 p-4">
                    <p className="text-sm font-black text-red-900">
                      Reject this appointment request
                    </p>
                    <p className="mt-1 text-sm leading-6 text-red-700">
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
                      <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">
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
                        className="rounded-xl bg-red-600 px-4 py-2 text-sm font-black text-white shadow-sm shadow-red-700/20 transition hover:bg-red-700"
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
                      className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-black text-white shadow-sm shadow-emerald-700/20 transition hover:bg-emerald-700"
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
                      className="rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-black text-red-700 transition hover:border-red-300 hover:bg-red-50"
                    >
                      Reject
                    </button>
                  </div>
                )
              ) : cancellable.includes(appointment.status) ? (
                cancelId === appointment.id ? (
                  <div className="mt-4 rounded-xl border border-red-100 bg-red-50/80 p-4">
                    <p className="text-sm font-black text-red-900">
                      Cancel this appointment
                    </p>
                    <p className="mt-1 text-sm leading-6 text-red-700">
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
                        className="rounded-xl bg-red-600 px-4 py-2 text-sm font-black text-white shadow-sm shadow-red-700/20 transition hover:bg-red-700"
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
                          ? "Assigning..."
                          : "Assign queue"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setCancelId(appointment.id)}
                      className="rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-black text-red-700 transition hover:border-red-300 hover:bg-red-50"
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
