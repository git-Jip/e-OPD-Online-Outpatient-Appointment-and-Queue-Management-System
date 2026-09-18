import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { getApiError } from "../../services/api.js";
import {
  cancelAppointment,
  getAppointments,
} from "../../services/patientService.js";

const activeStatuses = [
  "PENDING",
  "CONFIRMED",
  "CHECKED_IN",
  "IN_QUEUE",
  "IN_CONSULTATION",
];
const cancellableStatuses = ["PENDING", "CONFIRMED", "IN_QUEUE"];
const appointmentTabs = [
  { label: "Active", value: "ACTIVE" },
  { label: "Past", value: "PAST" },
];

function appointmentStatusTone(status) {
  const tones = {
    IN_CONSULTATION: "border-violet-200 bg-violet-50 text-violet-800",
    IN_QUEUE: "border-cyan-200 bg-cyan-50 text-cyan-800",
    CHECKED_IN: "border-cyan-200 bg-cyan-50 text-cyan-800",
    CONFIRMED: "border-blue-200 bg-blue-50 text-blue-800",
    PENDING: "border-amber-200 bg-amber-50 text-amber-800",
    REJECTED: "border-red-200 bg-red-50 text-red-700",
    COMPLETED: "border-emerald-200 bg-emerald-50 text-emerald-800",
    CANCELLED: "border-red-200 bg-red-50 text-red-700",
    NO_SHOW: "border-slate-200 bg-slate-100 text-slate-600",
    EXPIRED: "border-slate-200 bg-slate-100 text-slate-600",
  };

  return tones[status] ?? "border-slate-200 bg-slate-50 text-slate-700";
}

function formatStatus(status) {
  return status.replaceAll("_", " ");
}

function appointmentTimeLabel(appointment) {
  return appointment.bookingPath === "SCHEDULE"
    ? "Clinic queue"
    : `${appointment.startTime}-${appointment.endTime}`;
}

function activeAppointmentTime(appointment) {
  return new Date(
    `${appointment.appointmentDate}T${appointment.startTime || "00:00"}:00`,
  ).getTime();
}

function pastAppointmentTime(appointment) {
  return new Date(
    appointment.completedAt ??
      appointment.cancelledAt ??
      appointment.reviewedAt ??
      appointment.updatedAt ??
      appointment.createdAt,
  ).getTime();
}

function formatAppointmentDate(value) {
  if (!value) return "Date not recorded";

  return new Date(`${value}T00:00:00`).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function PastAppointmentRow({ appointment }) {
  const resultLabel =
    appointment.status === "COMPLETED"
      ? "Diagnosis"
      : appointment.status === "REJECTED"
        ? "Rejection"
        : appointment.status === "CANCELLED"
          ? "Cancellation"
          : "Result";
  const result =
    appointment.status === "COMPLETED"
      ? appointment.diagnosis || "Not recorded"
      : appointment.status === "REJECTED"
        ? appointment.rejectionReason || "No reason recorded"
        : appointment.status === "CANCELLED"
          ? appointment.cancellationReason || "No reason recorded"
          : "No additional note";

  return (
    <article className="grid gap-3 px-4 py-4 transition hover:bg-slate-50/80 md:grid-cols-[9rem_minmax(0,0.85fr)_minmax(0,2fr)_auto] md:items-center md:gap-5 md:px-5">
      <div>
        <p className="text-sm font-black text-slate-950">
          {formatAppointmentDate(appointment.appointmentDate)}
        </p>
        <p className="mt-1 text-xs font-semibold text-slate-500">
          {appointmentTimeLabel(appointment)}
        </p>
      </div>
      <div>
        <p className="text-xs font-black uppercase tracking-wide text-slate-400 md:hidden">
          Doctor
        </p>
        <p className="mt-1 text-sm font-bold text-slate-800">
          {appointment.doctor.name}
        </p>
        <p className="mt-0.5 text-xs text-slate-500">
          {appointment.doctor.specialization}
        </p>
      </div>
      <div>
        <p className="text-xs font-black uppercase tracking-wide text-slate-400 md:hidden">
          Visit details
        </p>
        <p className="mt-1 text-sm font-semibold leading-5 text-slate-800 md:mt-0">
          {appointment.reasonForVisit || "Not recorded"}
        </p>
        <p className="mt-1 text-xs leading-5 text-slate-500">
          <span className="font-bold text-slate-600">{resultLabel}:</span>{" "}
          {result}
        </p>
      </div>
      <span
        className={`w-fit rounded-full border px-2.5 py-1 text-xs font-bold md:justify-self-end ${appointmentStatusTone(appointment.status)}`}
      >
        {formatStatus(appointment.status)}
      </span>
    </article>
  );
}

export function AppointmentListPage() {
  const location = useLocation();
  const [appointments, setAppointments] = useState([]);
  const [activeTab, setActiveTab] = useState("ACTIVE");
  const [cancelId, setCancelId] = useState("");
  const [cancellingId, setCancellingId] = useState("");
  const [message, setMessage] = useState(location.state?.message ?? "");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const activeAppointments = useMemo(
    () =>
      appointments
        .filter((appointment) => activeStatuses.includes(appointment.status))
        .sort((left, right) => {
          const scheduledDifference =
            activeAppointmentTime(left) - activeAppointmentTime(right);
          if (scheduledDifference !== 0) {
            return scheduledDifference;
          }
          return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
        }),
    [appointments],
  );

  const pastAppointments = useMemo(
    () =>
      appointments
        .filter((appointment) => !activeStatuses.includes(appointment.status))
        .sort((left, right) => pastAppointmentTime(right) - pastAppointmentTime(left)),
    [appointments],
  );

  const loadAppointments = useCallback(async () => {
    setError("");
    try {
      setAppointments(await getAppointments());
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAppointments();
  }, [loadAppointments]);

  async function handleCancellation(appointmentId) {
    setCancellingId(appointmentId);
    setError("");
    setMessage("");

    try {
      await cancelAppointment(appointmentId);
      setMessage("Appointment cancelled successfully.");
      setCancelId("");
      await loadAppointments();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setCancellingId("");
    }
  }

  const visibleAppointments =
    activeTab === "ACTIVE" ? activeAppointments : pastAppointments;
  const showPastList =
    !loading && activeTab === "PAST" && visibleAppointments.length > 0;

  return (
    <section>
      <div className="patient-hero-card flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-300">
            Patient appointments
          </p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-white">
            My appointments
          </h1>
          <p className="mt-2 text-slate-300">
            Track active requests, cancel eligible appointments, and review past records.
          </p>
        </div>
        <Link to="/patient/doctors" className="primary-action">
          Find a doctor
        </Link>
      </div>

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div className="mt-6 flex flex-wrap gap-2">
        {appointmentTabs.map((tab) => {
          const selected = activeTab === tab.value;
          const count =
            tab.value === "ACTIVE"
              ? activeAppointments.length
              : pastAppointments.length;

          return (
            <button
              key={tab.value}
              type="button"
              onClick={() => {
                setActiveTab(tab.value);
                setCancelId("");
              }}
              className={`rounded-xl border px-4 py-2 text-sm font-black transition ${
                selected
                  ? "border-cyan-600 bg-gradient-to-r from-cyan-600 to-blue-700 text-white shadow-sm shadow-blue-700/20"
                  : "border-slate-200 bg-white text-slate-600 hover:border-cyan-300 hover:text-cyan-700"
              }`}
            >
              {tab.label} ({count})
            </button>
          );
        })}
      </div>

      <div
        className={
          showPastList
            ? "mt-6 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm shadow-slate-950/5"
            : "mt-6 grid gap-4"
        }
      >
        {showPastList ? (
          <div className="hidden grid-cols-[9rem_minmax(0,0.85fr)_minmax(0,2fr)_auto] gap-5 border-b border-slate-200 bg-slate-50/80 px-5 py-2.5 text-[0.7rem] font-black uppercase tracking-[0.12em] text-slate-500 md:grid">
            <span>Date</span>
            <span>Doctor</span>
            <span>Visit details</span>
            <span className="text-right">Status</span>
          </div>
        ) : null}
        {loading ? (
          <div className="patient-empty-state">Loading appointments...</div>
        ) : visibleAppointments.length === 0 ? (
          <div className="patient-empty-state">
            <p className="font-black text-slate-900">
              {activeTab === "ACTIVE"
                ? "No active appointments"
                : "No past appointment records"}
            </p>
            <p className="mt-2 text-sm text-slate-600">
              {activeTab === "ACTIVE"
                ? "Book an appointment when you are ready for your next OPD visit."
                : "Completed, cancelled, rejected, expired, and no-show records will appear here."}
            </p>
          </div>
        ) : (
          visibleAppointments.map((appointment) => {
            if (activeTab === "PAST") {
              return (
                <PastAppointmentRow
                  key={appointment.id}
                  appointment={appointment}
                />
              );
            }

            const canCancel =
              cancellableStatuses.includes(appointment.status);
            const isCancelling = cancellingId === appointment.id;

            return (
              <article
                key={appointment.id}
                className="patient-card overflow-hidden bg-gradient-to-br from-white to-blue-50/45"
              >
                <span className="mb-5 block h-1 w-24 rounded-full bg-gradient-to-r from-cyan-500 to-blue-700" />
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
                      {appointment.status === "COMPLETED"
                        ? "Completed visit"
                        : activeTab === "ACTIVE"
                          ? "Upcoming appointment"
                          : "Appointment record"}
                    </p>
                    <p className="text-lg font-black text-slate-950">
                      {appointment.doctor.name}
                    </p>
                    <p className="text-sm text-slate-500">
                      {appointment.doctor.specialization}
                    </p>
                    <p className="mt-3 font-bold text-slate-700">
                      {appointment.appointmentDate} | {appointmentTimeLabel(appointment)}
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
                    {appointment.rejectionReason ? (
                      <p className="mt-2 text-sm font-semibold text-red-700">
                        Rejection: {appointment.rejectionReason}
                      </p>
                    ) : null}
                    {appointment.cancellationReason ? (
                      <p className="mt-2 text-sm font-semibold text-red-700">
                        Cancellation: {appointment.cancellationReason}
                      </p>
                    ) : null}
                  </div>
                  <span
                    className={`rounded-full border px-3 py-1 text-sm font-bold ${appointmentStatusTone(appointment.status)}`}
                  >
                    {formatStatus(appointment.status)}
                  </span>
                </div>

                {appointment.queue ? (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-3 shadow-sm shadow-cyan-900/5">
                    <div className="inline-flex items-center gap-3">
                      <span className="text-xs font-black uppercase tracking-wide text-cyan-800">
                        Queue number
                      </span>
                      <span className="text-2xl font-black text-slate-950">
                        {appointment.queue.queueNumber}
                      </span>
                    </div>
                    {activeTab === "ACTIVE" ? (
                      <Link to="/patient/queue" className="quiet-action">
                        Open live queue
                      </Link>
                    ) : null}
                  </div>
                ) : null}

                {canCancel ? (
                  cancelId === appointment.id ? (
                    <div className="mt-4 rounded-xl border border-red-100 bg-red-50/60 p-4">
                      <p className="text-sm font-semibold text-slate-700">
                        Cancel this appointment?
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleCancellation(appointment.id)}
                          disabled={isCancelling}
                          className="rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
                        >
                          {isCancelling ? "Cancelling..." : "Confirm cancellation"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCancelId("")}
                          disabled={isCancelling}
                          className="quiet-action"
                        >
                          Keep appointment
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setCancelId(appointment.id)}
                      className="mt-4 text-sm font-bold text-red-600 hover:underline"
                    >
                      Cancel appointment
                    </button>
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
