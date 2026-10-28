import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { PriorityRequestSummary } from "../../components/appointments/PriorityRequestSummary.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import { getHospitalDateText } from "../../utils/appointmentCheckInWindow.js";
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

function appointmentTimeLabel(appointment) {
  return appointment.bookingPath === "SCHEDULE"
    ? "Clinic queue"
    : `${appointment.startTime}-${appointment.endTime}`;
}

function bookingPathLabel(appointment) {
  return appointment.bookingPath === "SCHEDULE" ? "By schedule" : "By appointment";
}

function appointmentVisitTime(appointment) {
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
    <article className="grid gap-3 px-4 py-4 transition hover:bg-canvas-soft/80 md:grid-cols-[9rem_minmax(0,0.85fr)_minmax(0,2fr)_auto] md:items-center md:gap-5 md:px-5">
      <div>
        <p className="text-sm font-semibold text-ink">
          {formatAppointmentDate(appointment.appointmentDate)}
        </p>
        <p className="mt-1 text-xs font-semibold text-ink-soft">
          {bookingPathLabel(appointment)} · {appointmentTimeLabel(appointment)}
        </p>
      </div>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft md:hidden">
          Doctor
        </p>
        <p className="mt-1 text-sm font-semibold text-ink">
          {appointment.doctor.name}
        </p>
        <p className="mt-0.5 text-xs text-ink-soft">
          {appointment.doctor.specialization}
        </p>
      </div>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft md:hidden">
          Visit details
        </p>
        <p className="mt-1 text-sm font-semibold leading-5 text-ink md:mt-0">
          {appointment.reasonForVisit || "Not recorded"}
        </p>
        <p className="mt-1 text-xs leading-5 text-ink-soft">
          <span className="font-semibold text-ink-soft">{resultLabel}:</span>{" "}
          {result}
        </p>
      </div>
      <StatusBadge
        className="md:justify-self-end"
        kind="appointment"
        status={appointment.status}
      />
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
  const [showAll, setShowAll] = useState(false);

  const activeAppointments = useMemo(
    () =>
      appointments
        .filter((appointment) => activeStatuses.includes(appointment.status))
        .sort((left, right) => {
          const scheduledDifference =
            appointmentVisitTime(left) - appointmentVisitTime(right);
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
        .sort((left, right) => {
          const visitDifference =
            appointmentVisitTime(right) - appointmentVisitTime(left);
          if (visitDifference !== 0) {
            return visitDifference;
          }
          return pastAppointmentTime(right) - pastAppointmentTime(left);
        }),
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

  useRealtimeRefresh(loadAppointments);

  async function handleCancellation(appointment) {
    setCancellingId(appointment.id);
    setError("");
    setMessage("");

    try {
      await cancelAppointment(appointment.id);
      setMessage(
        appointment.bookingPath === "SCHEDULE"
          ? "Clinic queue visit cancelled."
          : "Appointment cancelled successfully.",
      );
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
  /* Start with the next active visits or the most recent past visits. */
  const previewCount = 5;
  const listedAppointments = showAll
    ? visibleAppointments
    : visibleAppointments.slice(0, previewCount);
  const hasMoreAppointments = visibleAppointments.length > previewCount;
  const showPastList =
    !loading && activeTab === "PAST" && visibleAppointments.length > 0;

  return (
    <section>
      <div className="patient-hero-card flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="text-sm font-semibold text-accent-700">
            Patient visits
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">
            My visits
          </h1>
          <p className="mt-2 text-ink-soft">
            Track appointments and clinic queue visits, cancel eligible visits, and review your history.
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
                setShowAll(false);
              }}
              className={`rounded-xl border px-4 py-2 text-sm font-semibold transition ${
                selected
                  ? "border-brand-600 bg-accent-cta text-white"
                  : "border-hairline bg-white text-ink-soft hover:border-accent-400 hover:text-accent-700"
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
            ? "mt-6 divide-y divide-hairline overflow-hidden rounded-xl border border-hairline bg-white"
            : "mt-6 grid gap-4"
        }
      >
        {showPastList ? (
          <div className="hidden grid-cols-[9rem_minmax(0,0.85fr)_minmax(0,2fr)_auto] gap-5 border-b border-hairline bg-canvas-soft/80 px-5 py-2.5 text-xs font-medium text-ink-soft md:grid">
            <span>Date</span>
            <span>Doctor</span>
            <span>Visit details</span>
            <span className="text-right">Status</span>
          </div>
        ) : null}
        {loading ? (
          <div className="patient-empty-state">Loading visits...</div>
        ) : visibleAppointments.length === 0 ? (
          <div className="patient-empty-state">
            <p className="font-semibold text-ink-soft">
              {activeTab === "ACTIVE"
                ? "No active visits"
                : "No past visits"}
            </p>
            <p className="mt-2 text-sm text-ink-soft">
              {activeTab === "ACTIVE"
                ? "Find a doctor to book an appointment or join a clinic queue."
                : "Completed, cancelled, rejected, expired, and no-show records will appear here."}
            </p>
          </div>
        ) : (
          listedAppointments.map((appointment) => {
            if (activeTab === "PAST") {
              return (
                <PastAppointmentRow
                  key={appointment.id}
                  appointment={appointment}
                />
              );
            }

            const isClinicQueue = appointment.bookingPath === "SCHEDULE";
            const canCancel =
              cancellableStatuses.includes(appointment.status);
            const isCancelling = cancellingId === appointment.id;

            return (
              <article
                key={appointment.id}
                className="patient-card overflow-hidden bg-white"
              >
                <span className="mb-5 block h-1 w-24 rounded-full bg-accent-cta" />
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-accent-700">
                      {isClinicQueue
                        ? appointment.appointmentDate === getHospitalDateText()
                          ? "Today's clinic queue"
                          : "Clinic queue visit"
                        : "Upcoming appointment"}
                    </p>
                    <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      {bookingPathLabel(appointment)}
                    </p>
                    <p className="text-lg font-semibold text-ink">
                      {appointment.doctor.name}
                    </p>
                    <p className="text-sm text-ink-soft">
                      {appointment.doctor.specialization}
                    </p>
                    <p className="mt-3 font-semibold text-ink">
                      {formatAppointmentDate(appointment.appointmentDate)} · {appointmentTimeLabel(appointment)}
                    </p>
                    <PriorityRequestSummary priority={appointment.priority} />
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
                    {appointment.rejectionReason ? (
                      <p className="mt-2 text-sm font-semibold text-danger-700">
                        Rejection: {appointment.rejectionReason}
                      </p>
                    ) : null}
                    {appointment.cancellationReason ? (
                      <p className="mt-2 text-sm font-semibold text-danger-700">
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

                {appointment.queue ? (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3">
                    <div className="inline-flex items-center gap-3">
                      <span className="text-xs font-semibold uppercase tracking-wide text-brand-800">
                        Queue number
                      </span>
                      <span className="text-2xl font-semibold text-ink">
                        {appointment.queue.queueNumber}
                      </span>
                    </div>
                    {activeTab === "ACTIVE" ? (
                      <Link to="/patient/dashboard" className="quiet-action">
                        Open live queue
                      </Link>
                    ) : null}
                  </div>
                ) : null}

                {!appointment.queue &&
                appointment.bookingPath === "APPOINTMENT" &&
                appointment.status === "CONFIRMED" ? (
                  <p className="mt-4 rounded-xl border border-info-200 bg-info-50 px-4 py-3 text-sm font-semibold leading-6 text-info-800">
                    Your appointment is confirmed. Check in at the OPD from 30 minutes before until 15 minutes after your scheduled time to receive a queue number.
                  </p>
                ) : null}

                {canCancel ? (
                  cancelId === appointment.id ? (
                    <div className="mt-4 rounded-xl border border-danger-100 bg-danger-50/60 p-4">
                      <p className="text-sm font-semibold text-ink">
                        {isClinicQueue ? "Leave this clinic queue?" : "Cancel this appointment?"}
                      </p>
                      {isClinicQueue ? (
                        <p className="mt-1 text-sm text-ink-soft">
                          This cancels your clinic visit and removes your queue number.
                        </p>
                      ) : null}
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleCancellation(appointment)}
                          disabled={isCancelling}
                          className="rounded-xl bg-danger-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                        >
                          {isCancelling ? "Cancelling..." : isClinicQueue ? "Leave queue" : "Confirm cancellation"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCancelId("")}
                          disabled={isCancelling}
                          className="quiet-action"
                        >
                          {isClinicQueue ? "Stay in queue" : "Keep appointment"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setCancelId(appointment.id)}
                      className="mt-4 text-sm font-semibold text-danger-600 hover:underline"
                    >
                      {isClinicQueue ? "Leave queue" : "Cancel appointment"}
                    </button>
                  )
                ) : null}
              </article>
            );
          })
        )}

        {!loading && hasMoreAppointments ? (
          <div
            className={
              showPastList
                ? "bg-canvas-soft/60 px-5 py-3 text-center"
                : "text-center"
            }
          >
            <button
              type="button"
              onClick={() => setShowAll((current) => !current)}
              className="rounded-xl border border-hairline bg-white px-4 py-2 text-sm font-semibold text-ink-soft transition hover:border-accent-400 hover:text-accent-700"
            >
              {showAll
                ? `Show only the ${activeTab === "ACTIVE" ? "next" : "latest"} ${previewCount}`
                : `See all ${visibleAppointments.length} ${
                    activeTab === "ACTIVE" ? "visits" : "records"
                  }`}
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
