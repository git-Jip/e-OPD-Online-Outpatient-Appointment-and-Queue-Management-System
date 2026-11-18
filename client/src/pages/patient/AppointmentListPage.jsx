import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Pager } from "../../components/common/Pager.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { PriorityRequestSummary } from "../../components/appointments/PriorityRequestSummary.jsx";
import { AppointmentVisitGuidance, AppointmentVisitStatus } from "../../components/appointments/AppointmentVisitState.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { usePatientFeedback } from "../../contexts/PatientFeedbackContext.js";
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
const visitTabs = [
  { label: "Appointments", value: "APPOINTMENT" },
  { label: "Clinic queue", value: "SCHEDULE" },
  { label: "History", value: "HISTORY" },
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

function newestAppointmentFirst(left, right) {
  return String(right.createdAt ?? "").localeCompare(String(left.createdAt ?? "")) ||
    String(right.id).localeCompare(String(left.id));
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

function VisitQueueNumber({ number }) {
  return (
    <div role="group" aria-label={`Queue number ${number}`} className="min-w-16 shrink-0 rounded-lg border border-hairline bg-canvas-soft px-2 py-2 text-center">
      <span className="block text-[11px] font-medium leading-4 text-ink-soft">Queue no.</span>
      <span className="mt-1 block text-2xl font-semibold leading-none tracking-tight text-ink tabular-nums">{number}</span>
    </div>
  );
}

function ActiveVisitCard({ appointment, cancellingId, cancelId, onCancel, onKeep, onConfirm }) {
  const isClinicQueue = appointment.bookingPath === "SCHEDULE";
  const canCancel = cancellableStatuses.includes(appointment.status) && !["CALLED", "SERVING"].includes(appointment.queue?.status);
  const isCancelling = cancellingId === appointment.id;
  const isToday = appointment.appointmentDate === getHospitalDateText();

  return (
    <article className="min-w-0 overflow-hidden rounded-2xl border border-hairline bg-white">
      <div className={isClinicQueue ? "p-4 sm:px-5" : "p-4 sm:p-6"}>
        <div className={`flex flex-wrap items-center justify-between gap-2 ${isClinicQueue ? "mb-3" : "mb-5"}`}>
          <p className={`flex items-center gap-2 font-medium text-ink-soft ${isClinicQueue ? "text-xs" : "text-sm"}`}>
            <LineIcon name={isClinicQueue ? "queue" : "calendar"} className="h-4 w-4 shrink-0" />
            {isClinicQueue ? isToday ? "Today's clinic queue" : "Clinic queue visit" : isToday ? "Today's appointment" : "Upcoming appointment"}
          </p>
          {isClinicQueue ? <StatusBadge kind="appointment" status={appointment.status} /> : <AppointmentVisitStatus appointment={appointment} />}
        </div>

        <div className={`flex items-start ${isClinicQueue ? "gap-3" : "gap-5"}`}>
          {isClinicQueue && appointment.queue
            ? <VisitQueueNumber number={appointment.queue.queueNumber} />
            : <VisitDate value={appointment.appointmentDate} />}
          <div className="min-w-0 flex-1">
            <h2 className={`break-words font-semibold leading-snug tracking-tight text-ink ${isClinicQueue ? "text-base sm:text-lg" : "text-lg sm:text-xl"}`}>
              {appointment.doctor.name}
            </h2>
            <p className={`break-words text-ink-soft ${isClinicQueue ? "mt-0.5 text-xs leading-5" : "mt-1 text-sm"}`}>
              {appointment.doctor.specialization}
              {appointment.doctor.roomNumber ? <span> · Room {appointment.doctor.roomNumber}</span> : null}
            </p>
            <p className={isClinicQueue ? "mt-1 text-xs leading-5 text-ink-soft" : "mt-3 text-sm font-semibold leading-6 text-ink"}>
              {formatAppointmentDate(appointment.appointmentDate)} · {isClinicQueue ? bookingPathLabel(appointment) : appointmentTimeLabel(appointment)}
            </p>
            {!isClinicQueue ? <span className="mt-2 inline-flex rounded-md bg-canvas-soft px-2 py-1 text-xs font-medium text-ink-soft">
              {bookingPathLabel(appointment)}
            </span> : null}
          </div>
        </div>

        {appointment.reasonForVisit ? (
          <div className={`grid min-w-0 gap-1 border-t border-hairline sm:grid-cols-[6.25rem_minmax(0,1fr)] sm:gap-3 ${isClinicQueue ? "mt-3 pt-2" : "mt-5 pt-4"}`}>
            <p className="text-xs font-medium leading-6 text-ink-soft">Reason for visit</p>
            <p className="break-words text-sm leading-6 text-ink">{appointment.reasonForVisit}</p>
          </div>
        ) : null}
        <div className="min-w-0 break-words">
          {!isClinicQueue ? <PriorityRequestSummary priority={appointment.priority} /> : null}
          {appointment.diagnosis ? <p className="mt-3 rounded-lg bg-success-50 px-3 py-2 text-sm leading-6 text-success-800">Diagnosis: {appointment.diagnosis}</p> : null}
          {appointment.rejectionReason ? <p className="mt-3 text-sm text-danger-700">Rejection: {appointment.rejectionReason}</p> : null}
          {appointment.cancellationReason ? <p className="mt-3 text-sm text-danger-700">Cancellation: {appointment.cancellationReason}</p> : null}
        </div>
        {isClinicQueue && (appointment.priority || (canCancel && cancelId !== appointment.id)) ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            {appointment.priority ? (
              <div className="min-w-0 max-w-full break-words [&>div]:mt-0">
                <PriorityRequestSummary priority={appointment.priority} />
              </div>
            ) : null}
            {canCancel && cancelId !== appointment.id ? <button type="button" onClick={onCancel} className="ml-auto min-h-11 shrink-0 rounded-lg px-3 py-2 text-sm font-medium text-danger-700 transition hover:bg-danger-50">
              Leave queue
            </button> : null}
          </div>
        ) : null}
      </div>

      {!isClinicQueue ? (
        <div className="flex flex-col items-start gap-x-6 gap-y-4 border-t border-hairline bg-canvas-soft/50 px-4 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-6">
          <div className="flex w-full min-w-0 items-start gap-3 sm:w-auto sm:max-w-xl sm:flex-[1_1_19rem]">
            <LineIcon name="clipboard" className="mt-0.5 h-5 w-5 shrink-0 text-ink-soft" />
            <AppointmentVisitGuidance appointment={appointment} />
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            {canCancel && cancelId !== appointment.id ? (
              <button type="button" onClick={onCancel} className="min-h-11 rounded-xl px-3 py-2 text-sm font-medium text-danger-700 transition hover:bg-danger-50">
                Cancel appointment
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

function PastAppointmentRow({ appointment, feedback }) {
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
        {feedback?.information?.eligibleVisits?.some(visit => visit.id === appointment.id) ?
          <button type="button" className="mt-2 text-sm font-semibold text-brand-800 underline" onClick={() => feedback.openFeedback({ id: appointment.id })}>Leave feedback</button> : null}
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
  const feedback = usePatientFeedback();
  const location = useLocation();
  const [appointments, setAppointments] = useState([]);
  const [activeTab, setActiveTab] = useState(
    location.state?.bookingPath === "SCHEDULE" ? "SCHEDULE" : "APPOINTMENT",
  );
  const [cancelId, setCancelId] = useState("");
  const [cancellingId, setCancellingId] = useState("");
  const [message, setMessage] = useState(location.state?.message ?? "");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);

  const visibleAppointments = useMemo(
    () => appointments
      .filter((appointment) => (
        activeTab === "HISTORY"
          ? !activeStatuses.includes(appointment.status)
          : activeStatuses.includes(appointment.status) &&
            (activeTab === "SCHEDULE"
              ? appointment.bookingPath === "SCHEDULE"
              : appointment.bookingPath !== "SCHEDULE")
      ))
      .sort(newestAppointmentFirst),
    [appointments, activeTab],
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

  const previewCount = 5;
  const historyPageCount = Math.max(1, Math.ceil(visibleAppointments.length / previewCount));
  const currentHistoryPage = Math.min(historyPage, historyPageCount);
  const historyStart = (currentHistoryPage - 1) * previewCount;
  let listedAppointments = visibleAppointments;
  if (activeTab === "HISTORY") {
    listedAppointments = visibleAppointments.slice(historyStart, historyStart + previewCount);
  } else if (!showAll) {
    listedAppointments = visibleAppointments.slice(0, previewCount);
  }
  const hasMoreAppointments = visibleAppointments.length > previewCount;
  const showPastList =
    !loading && activeTab === "HISTORY" && visibleAppointments.length > 0;
  const emptyTitle = activeTab === "HISTORY"
    ? "No visit history yet"
    : activeTab === "SCHEDULE" ? "No active clinic visits" : "No active appointments";
  const emptyDescription = activeTab === "HISTORY"
    ? "Your previous visits and their details will appear here."
    : activeTab === "SCHEDULE"
      ? "Join a doctor's clinic queue to see your visit here."
      : "Book an appointment with a doctor to see it here.";

  return (
    <section aria-labelledby="page-title" className="min-w-0">
      <PageHeader
        icon="calendar"
        eyebrow="Patient appointments"
        title="My visits"
        description="Keep track of your appointments and clinic visits."
        actions={(
          <Link to="/patient/doctors" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-700">
            <LineIcon name="plus" className="h-4 w-4" />
            Find a doctor
          </Link>
        )}
      />

      {message ? <div role="status" className="status-success">{message}</div> : null}
      {error ? <div role="alert" className="status-error">{error}</div> : null}

      {feedback?.information?.submitted ? null : (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-white p-4 text-sm">
          <div>
            <p className="font-semibold text-ink">Share your e-OPD booking experience after a completed, fully settled visit.</p>
          </div>
          <Link to="/feedback" className="font-semibold text-brand-800 underline">Read patient feedback</Link>
        </div>
      )}

      <div className="mt-5">
        <div role="group" aria-label="Visit views" className="inline-flex max-w-full flex-wrap gap-1 rounded-xl border border-hairline bg-canvas-soft p-1">
          {visitTabs.map((tab) => {
            const selected = activeTab === tab.value;

            return (
              <button
                key={tab.value}
                type="button"
                aria-pressed={selected}
                data-view-tab
                onClick={() => {
                  setActiveTab(tab.value);
                  setCancelId("");
                  setShowAll(false);
                  setHistoryPage(1);
                }}
                className={`inline-flex min-h-11 items-center justify-center rounded-lg px-2.5 py-2.5 text-xs font-semibold transition sm:px-4 sm:text-sm ${
                  selected
                    ? "bg-brand-800 text-white shadow-sm"
                    : "text-ink-soft hover:text-ink"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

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
            <LineIcon name={activeTab === "HISTORY" ? "archive" : "calendar"} />
            </span>
            <p className="font-semibold text-ink">
              {emptyTitle}
            </p>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-ink-soft">
              {emptyDescription}
            </p>
            {activeTab === "HISTORY" ? null : (
              <Link to="/patient/doctors" className="primary-action mt-5">Find a doctor</Link>
            )}
          </div>
        ) : (
          listedAppointments.map((appointment) => {
          if (activeTab === "HISTORY") {
              return (
                <PastAppointmentRow
                  key={appointment.id}
                  appointment={appointment}
                  feedback={feedback}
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

        {showPastList && historyPageCount > 1 ? (
          <Pager
            page={currentHistoryPage}
            pageCount={historyPageCount}
            hasPrevious={currentHistoryPage > 1}
            hasNext={currentHistoryPage < historyPageCount}
            onPrevious={() => setHistoryPage(currentHistoryPage - 1)}
            onNext={() => setHistoryPage(currentHistoryPage + 1)}
            itemName="visit history"
            className="bg-canvas-soft/60 px-5 py-3"
          />
        ) : null}
        {!loading && activeTab !== "HISTORY" && hasMoreAppointments ? (
          <div className="text-center">
            <button
              type="button"
              onClick={() => setShowAll((current) => !current)}
              className="quiet-action min-h-11"
            >
              {showAll
                ? `Show only the latest ${previewCount}`
                : `See all ${visibleAppointments.length} visits`}
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
