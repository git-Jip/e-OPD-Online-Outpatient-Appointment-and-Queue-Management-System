import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { PriorityRequestSummary } from "../../components/appointments/PriorityRequestSummary.jsx";
import { AppointmentVisitGuidance, AppointmentVisitStatus } from "../../components/appointments/AppointmentVisitState.jsx";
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
const cancellableStatuses = ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE"];
const appointmentTabs = [
  { label: "Active", value: "ACTIVE" },
  { label: "Past", value: "PAST" },
];

function appointmentTimeLabel(appointment) {
  if (appointment.bookingPath === "SCHEDULE") return "Clinic queue";

  const formatTime = (value) => {
    if (!value) return "";
    const [hours, minutes] = value.split(":");
    return `${Number(hours) % 12 || 12}:${minutes} ${Number(hours) < 12 ? "AM" : "PM"}`;
  };
  const start = formatTime(appointment.startTime);
  const end = formatTime(appointment.endTime);
  return start && end ? `${start} – ${end}` : start || "Time not recorded";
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

function VisitDate({ value }) {
  const date = new Date(`${value}T00:00:00`);

  return (
    <time dateTime={value} aria-label={formatAppointmentDate(value)} className="hidden w-20 shrink-0 overflow-hidden rounded-xl border border-hairline bg-canvas-soft text-center sm:block">
      <span className="block border-b border-hairline px-2 py-1.5 text-xs font-semibold uppercase tracking-wider text-ink-soft">
        {date.toLocaleDateString("en-PH", { month: "short" })}
      </span>
      <span className="block pt-2 text-3xl font-semibold leading-none tracking-tight text-ink">{date.getDate()}</span>
      <span className="block pb-2.5 pt-1.5 text-xs text-ink-soft">
        {date.toLocaleDateString("en-PH", { weekday: "short" })}
      </span>
    </time>
  );
}

function ActiveVisitCard({ appointment, cancellingId, cancelId, onCancel, onKeep, onConfirm }) {
  const isClinicQueue = appointment.bookingPath === "SCHEDULE";
  const canCancel = cancellableStatuses.includes(appointment.status) && !["CALLED", "SERVING"].includes(appointment.queue?.status);
  const isCancelling = cancellingId === appointment.id;
  const isToday = appointment.appointmentDate === getHospitalDateText();

  return (
    <article className="min-w-0 overflow-hidden rounded-2xl border border-hairline bg-white">
      <div className="p-4 sm:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-sm font-semibold text-ink-soft">
            <LineIcon name={isClinicQueue ? "queue" : "calendar"} className="h-4 w-4 shrink-0" />
            {isClinicQueue ? isToday ? "Today's clinic queue" : "Clinic queue visit" : isToday ? "Today's appointment" : "Upcoming appointment"}
          </p>
          {isClinicQueue ? <StatusBadge kind="appointment" size="md" status={appointment.status} /> : <AppointmentVisitStatus appointment={appointment} />}
        </div>

        <div className="flex items-start gap-5">
          <VisitDate value={appointment.appointmentDate} />
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-lg font-semibold leading-snug tracking-tight text-ink sm:text-xl">
              {appointment.doctor.name}
            </h2>
            <p className="mt-1 break-words text-sm text-ink-soft">
              {appointment.doctor.specialization}
              {appointment.doctor.roomNumber ? <span> · Room {appointment.doctor.roomNumber}</span> : null}
            </p>
            <p className="mt-3 text-sm font-semibold leading-6 text-ink">
              {formatAppointmentDate(appointment.appointmentDate)} · {appointmentTimeLabel(appointment)}
            </p>
            <span className="mt-2 inline-flex rounded-md bg-canvas-soft px-2 py-1 text-xs font-medium text-ink-soft">
              {bookingPathLabel(appointment)}
            </span>
          </div>
        </div>

        {appointment.reasonForVisit ? (
          <div className="mt-5 grid min-w-0 gap-1 border-t border-hairline pt-4 sm:grid-cols-[6.25rem_minmax(0,1fr)] sm:gap-3">
            <p className="text-xs font-medium leading-6 text-ink-soft">Reason for visit</p>
            <p className="break-words text-sm leading-6 text-ink">{appointment.reasonForVisit}</p>
          </div>
        ) : null}
        <div className="min-w-0 break-words">
          <PriorityRequestSummary priority={appointment.priority} />
          {appointment.diagnosis ? <p className="mt-3 rounded-lg bg-success-50 px-3 py-2 text-sm leading-6 text-success-800">Diagnosis: {appointment.diagnosis}</p> : null}
          {appointment.rejectionReason ? <p className="mt-3 text-sm text-danger-700">Rejection: {appointment.rejectionReason}</p> : null}
          {appointment.cancellationReason ? <p className="mt-3 text-sm text-danger-700">Cancellation: {appointment.cancellationReason}</p> : null}
        </div>
      </div>

      {appointment.queue || !isClinicQueue || canCancel ? (
        <div className="flex flex-col items-start gap-x-6 gap-y-4 border-t border-hairline bg-canvas-soft/50 px-4 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-6">
          {isClinicQueue && appointment.queue ? (
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-12 min-w-12 shrink-0 items-center justify-center rounded-xl border border-hairline bg-white px-2 text-2xl font-semibold tabular-nums text-ink">
                {appointment.queue.queueNumber}
              </span>
              <div>
                <p className="text-sm font-semibold text-ink">Queue number</p>
                <p className="mt-0.5 text-xs leading-5 text-ink-soft">Follow your turn on the dashboard.</p>
              </div>
            </div>
          ) : !isClinicQueue ? (
            <div className="flex w-full min-w-0 items-start gap-3 sm:w-auto sm:max-w-xl sm:flex-[1_1_19rem]">
              <LineIcon name="clipboard" className="mt-0.5 h-5 w-5 shrink-0 text-ink-soft" />
              <AppointmentVisitGuidance appointment={appointment} />
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            {isClinicQueue && appointment.queue ? (
              <Link to="/patient/dashboard" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-hairline bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:bg-canvas-muted">
                Open live queue <span aria-hidden="true">→</span>
              </Link>
            ) : null}
            {canCancel && cancelId !== appointment.id ? (
              <button type="button" onClick={onCancel} className="min-h-11 rounded-xl px-3 py-2 text-sm font-medium text-danger-700 transition hover:bg-danger-50">
                {isClinicQueue ? "Leave queue" : "Cancel appointment"}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {canCancel && cancelId === appointment.id ? (
        <div className="border-t border-danger-200 bg-danger-50/60 p-4 sm:px-6">
          <p className="text-sm font-semibold text-ink">{isClinicQueue ? "Leave this clinic queue?" : "Cancel this appointment?"}</p>
          {isClinicQueue ? <p className="mt-1 text-sm leading-6 text-ink-soft">This cancels your clinic visit and removes your queue number.</p> : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={onKeep} disabled={isCancelling} className="quiet-action min-h-11 disabled:opacity-50">
              {isClinicQueue ? "Stay in queue" : "Keep appointment"}
            </button>
            <button type="button" onClick={onConfirm} disabled={isCancelling} className="min-h-11 rounded-full bg-danger-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-danger-700 disabled:opacity-50">
              {isCancelling ? "Cancelling..." : isClinicQueue ? "Leave queue" : "Confirm cancellation"}
            </button>
          </div>
        </div>
      ) : null}
    </article>
  );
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
    <article className="grid min-w-0 gap-3 px-4 py-5 transition hover:bg-canvas-soft/80 md:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1.5fr)_8rem] md:items-center md:gap-5 md:px-6">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">
          {formatAppointmentDate(appointment.appointmentDate)}
        </p>
        <p className="mt-1 text-xs font-semibold text-ink-soft">
          {bookingPathLabel(appointment)} · {appointmentTimeLabel(appointment)}
        </p>
      </div>
      <div className="min-w-0 break-words">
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
      <div className="min-w-0 break-words">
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
    <section aria-labelledby="patient-visits-title" className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-5 rounded-2xl border border-hairline bg-white p-5 sm:p-7">
        <div className="min-w-0">
          <h1 id="patient-visits-title" className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            My visits
          </h1>
          <p className="mt-2 text-sm leading-6 text-ink-soft">
            Keep track of your appointments and clinic visits.
          </p>
        </div>
        <Link to="/patient/doctors" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-700">
          <LineIcon name="plus" className="h-4 w-4" />
          Find a doctor
        </Link>
      </div>

      {message ? <div role="status" className="status-success">{message}</div> : null}
      {error ? <div role="alert" className="status-error">{error}</div> : null}

      <div role="group" aria-label="Visit views" className="mt-5 flex gap-6 border-b border-hairline">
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
              aria-pressed={selected}
              aria-label={`${tab.label} (${count})`}
              onClick={() => {
                setActiveTab(tab.value);
                setCancelId("");
                setShowAll(false);
              }}
              className={`-mb-px inline-flex min-h-12 items-center gap-2.5 border-b-2 px-1 py-3 text-sm font-semibold transition ${
                selected
                  ? "border-brand-700 text-brand-800"
                  : "border-transparent text-ink-soft hover:border-hairline hover:text-ink"
              }`}
            >
              {tab.label}
              <span aria-hidden="true" className={`rounded-md px-2 py-0.5 text-xs tabular-nums ${selected ? "bg-brand-100 text-brand-900" : "bg-canvas-soft text-ink-soft"}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div
        className={
          showPastList
            ? "mt-5 divide-y divide-hairline overflow-hidden rounded-2xl border border-hairline bg-white"
            : "mt-5 grid gap-4"
        }
      >
        {showPastList ? (
          <div className="hidden grid-cols-[9rem_minmax(0,1fr)_minmax(0,1.5fr)_8rem] gap-5 bg-canvas-soft/80 px-6 py-3 text-xs font-medium text-ink-soft md:grid">
            <span>Date</span>
            <span>Doctor</span>
            <span>Visit details</span>
            <span className="text-right">Status</span>
          </div>
        ) : null}
        {loading ? (
          <div role="status" className="rounded-2xl border border-hairline bg-white px-5 py-14 text-center text-sm text-ink-soft">Loading your visits...</div>
        ) : visibleAppointments.length === 0 ? (
          <div className="rounded-2xl border border-hairline bg-white px-5 py-12 text-center">
            <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-canvas-soft text-ink-soft">
              <LineIcon name={activeTab === "ACTIVE" ? "calendar" : "archive"} />
            </span>
            <p className="font-semibold text-ink">
              {activeTab === "ACTIVE"
                ? "No active visits"
                : "No past visits"}
            </p>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-ink-soft">
              {activeTab === "ACTIVE"
                ? "Find a doctor to book an appointment or join a clinic queue."
                : "Your previous visits and their details will appear here."}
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

            return (
              <ActiveVisitCard
                key={appointment.id}
                appointment={appointment}
                cancelId={cancelId}
                cancellingId={cancellingId}
                onCancel={() => setCancelId(appointment.id)}
                onKeep={() => setCancelId("")}
                onConfirm={() => handleCancellation(appointment)}
              />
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
              className="quiet-action min-h-11"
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
