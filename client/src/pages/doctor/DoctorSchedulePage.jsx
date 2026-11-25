import { useEffect, useRef, useState } from "react";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { ConfirmDialog } from "../../components/common/ConfirmDialog.jsx";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { ScheduleEditorDialog } from "../../components/schedules/ScheduleEditorDialog.jsx";
import { AppointmentDatePicker } from "../../components/appointments/AppointmentDatePicker.jsx";
import { CancellationReasonField } from "../../components/appointments/CancellationReasonField.jsx";
import { getApiError } from "../../services/api.js";
import {
  cancelDoctorAppointmentsByDate, createDoctorSchedulesBatch, deleteDoctorSchedule,
  getDoctorSchedules, getDoctorUnavailability, removeDoctorUnavailability, updateDoctorSchedule,
} from "../../services/doctorModuleService.js";
import { getHospitalDateText } from "../../utils/appointmentCheckInWindow.js";
import { formatLongDate } from "../../utils/date.js";
import { clinicDays, clinicMethodLabel, formatClinicDay, formatClinicTime } from "../../utils/weeklySchedule.js";

function nextClinicDate(schedule) {
  const base = [getHospitalDateText(), schedule.effectiveFrom].sort().at(-1);
  const date = new Date(`${base}T12:00:00.000Z`);
  const weekday = (clinicDays.indexOf(schedule.dayOfWeek) + 1) % 7;
  date.setUTCDate(date.getUTCDate() + (weekday - date.getUTCDay() + 7) % 7);
  return date.toISOString().slice(0, 10);
}

function scheduleAvailability(schedule, today) {
  if (!schedule.isActive) return "Inactive";
  if (schedule.effectiveUntil && schedule.effectiveUntil < today) return "Ended";
  if (schedule.effectiveFrom > today) return "Upcoming";
  return "Open";
}

export function DoctorSchedulePage({
  headerEyebrow = "Doctor workspace",
  headerTitle = "Schedule management",
  headerDescription = "Set recurring clinic hours and manage changes to a clinic date.",
} = {}) {
  const today = getHospitalDateText();
  const [schedules, setSchedules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState(null);
  const [managedSchedule, setManagedSchedule] = useState(null);
  const [schedulePendingDelete, setSchedulePendingDelete] = useState(null);
  const [cancellationSchedule, setCancellationSchedule] = useState(null);
  const [cancellationDate, setCancellationDate] = useState("");
  const [cancellationReason, setCancellationReason] = useState("");
  const [cancellationExceptions, setCancellationExceptions] = useState(null);
  const [cancellationDatesRevision, setCancellationDatesRevision] = useState(0);
  const [loadingCancellationDates, setLoadingCancellationDates] = useState(false);
  const [cancellationDatesError, setCancellationDatesError] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const cancellingRef = useRef(false);
  const [reopeningDate, setReopeningDate] = useState(null);
  const [reopening, setReopening] = useState(false);
  const reopeningRef = useRef(false);

  async function loadData() {
    try {
      setSchedules(await getDoctorSchedules());
      setHasLoaded(true);
      setError("");
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, []);
  useRealtimeRefresh(() => {
    void loadData();
    setCancellationDatesRevision(current => current + 1);
  });

  useEffect(() => {
    let active = true;
    setLoadingCancellationDates(true);
    setCancellationDatesError("");
    getDoctorUnavailability()
      .then(exceptions => { if (active) setCancellationExceptions(exceptions); })
      .catch(requestError => { if (active) setCancellationDatesError(getApiError(requestError)); })
      .finally(() => { if (active) setLoadingCancellationDates(false); });
    return () => { active = false; };
  }, [cancellationSchedule, cancellationDatesRevision]);

  const cancelledDates = new Set((cancellationExceptions ?? [])
    .filter(exception => !exception.startTime && !exception.endTime)
    .map(exception => exception.exceptionDate));

  function isCancellationDateSelectable(date) {
    if (!cancellationSchedule || !cancellationExceptions || date < getHospitalDateText() ||
        date < cancellationSchedule.effectiveFrom || cancelledDates.has(date) ||
        (cancellationSchedule.effectiveUntil && date > cancellationSchedule.effectiveUntil)) return false;
    const weekday = (clinicDays.indexOf(cancellationSchedule.dayOfWeek) + 1) % 7;
    return new Date(`${date}T12:00:00.000Z`).getUTCDay() === weekday;
  }

  const selectedCancellationDate = isCancellationDateSelectable(cancellationDate) ? cancellationDate : "";
  const closedClinicDates = (cancellationExceptions ?? [])
    .filter(exception => !exception.startTime && !exception.endTime && exception.exceptionDate >= today)
    .sort((left, right) => left.exceptionDate.localeCompare(right.exceptionDate));
  const todayWeekday = clinicDays[(new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7];

  async function reopenClinicDate() {
    if (!reopeningDate || reopeningRef.current) return;
    reopeningRef.current = true;
    setReopening(true);
    setActionError("");
    try {
      await removeDoctorUnavailability(reopeningDate.id);
      setReopeningDate(null);
      setMessage("Clinic date reopened. Previously cancelled visits remain cancelled.");
      setCancellationDatesRevision(current => current + 1);
      await loadData();
    } catch (requestError) {
      setActionError(getApiError(requestError));
    } finally {
      reopeningRef.current = false;
      setReopening(false);
    }
  }

  function openEditor(schedule = null) {
    setManagedSchedule(null);
    setEditingSchedule(schedule);
    setEditorOpen(true);
  }

  async function saveSchedules(drafts, scheduleId, options = {}) {
    if (scheduleId) {
      await updateDoctorSchedule(scheduleId, drafts[0]);
      setMessage("Clinic schedule updated.");
    } else {
      await createDoctorSchedulesBatch(drafts, options);
      const dayCount = new Set(drafts.map((draft) => draft.dayOfWeek)).size;
      setMessage(`Clinic hours saved for ${dayCount} ${dayCount === 1 ? "day" : "days"}.`);
    }
    setEditorOpen(false);
    setEditingSchedule(null);
    await loadData();
  }

  async function confirmDeleteSchedule() {
    if (!schedulePendingDelete) return;
    setActionError("");
    setDeleting(true);
    try {
      await deleteDoctorSchedule(schedulePendingDelete.id);
      setMessage("Schedule removed. Existing patient bookings are kept.");
      setSchedulePendingDelete(null);
      await loadData();
    } catch (requestError) {
      setActionError(getApiError(requestError));
    } finally {
      setDeleting(false);
    }
  }

  function openCancellation(schedule) {
    setManagedSchedule(null);
    setActionError("");
    setCancellationExceptions(null);
    setCancellationDatesError("");
    setCancellationSchedule(schedule);
    setCancellationDate(nextClinicDate(schedule));
    setCancellationReason("");
  }

  async function cancelClinicDate(event) {
    event.preventDefault();
    if (cancellingRef.current || !cancellationSchedule) return;
    if (loadingCancellationDates || cancellationDatesError || !isCancellationDateSelectable(cancellationDate)) {
      setActionError("Select an available clinic date.");
      return;
    }
    const reason = cancellationReason.trim();
    if (!reason) {
      setActionError("Enter a cancellation reason.");
      return;
    }
    cancellingRef.current = true;
    setActionError("");
    setCancelling(true);
    try {
      const result = await cancelDoctorAppointmentsByDate({
        appointmentDate: cancellationDate,
        scheduleId: cancellationSchedule.id,
        reason,
      });
      setMessage(result.message);
      setCancellationSchedule(null);
      await loadData();
    } catch (requestError) {
      setActionError(getApiError(requestError));
    } finally {
      cancellingRef.current = false;
      setCancelling(false);
    }
  }

  return (
    <section>
      <PageHeader icon="calendar" eyebrow={headerEyebrow} title={headerTitle} description={headerDescription} />
      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div className="mt-6 rounded-2xl border border-hairline bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline px-5 py-5 sm:px-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Recurring availability</p>
            <h2 className="mt-1 text-xl font-semibold text-ink">Weekly clinic planner</h2>
            <p className="mt-1 text-sm text-ink-soft">Set clinic hours for several days at once. Days without open hours are closed to online booking.</p>
          </div>
          <button type="button" onClick={() => openEditor()} className="primary-action inline-flex items-center gap-2 px-5 py-2.5 text-sm"><span aria-hidden="true" className="text-lg leading-none">+</span>Add schedule</button>
        </div>

        {loading ? <p role="status" className="px-6 py-8 text-sm text-ink-soft">Loading clinic hours...</p> : !hasLoaded ? (
          <div role="alert" className="px-6 py-8 text-center">
            <p className="text-sm text-ink-soft">Clinic hours could not be loaded. Try again to see the weekly schedule.</p>
            <button type="button" onClick={() => { setLoading(true); loadData(); }} className="quiet-action mt-4 px-4 py-2 text-sm">Try again</button>
          </div>
        ) : (
          <div className="divide-y divide-hairline">
            {clinicDays.map((day) => {
              const entries = schedules.filter((schedule) => schedule.dayOfWeek === day).sort((left, right) => left.startTime.localeCompare(right.startTime) || left.effectiveFrom.localeCompare(right.effectiveFrom));
              const hasOpenHours = entries.some((schedule) => ["Open", "Upcoming"].includes(scheduleAvailability(schedule, today)));
              return <section key={day} aria-label={`${formatClinicDay(day)} schedules`} className="grid gap-3 px-5 py-4 sm:px-6 md:grid-cols-[7rem_minmax(0,1fr)] md:gap-5">
                <div className="flex items-center justify-between gap-3 md:block md:pt-1">
                  <h3 className="text-sm font-semibold text-ink">{formatClinicDay(day)}</h3>
                  <p className="text-xs text-ink-soft md:mt-1">{hasOpenHours ? "Clinic day" : "Closed"}</p>
                </div>
                {entries.length === 0 ? <p className="self-center px-2 text-sm text-ink-soft">No clinic hours</p> : <div className="min-w-0 divide-y divide-hairline">
                  {entries.map((schedule) => {
                    const recurringAvailability = scheduleAvailability(schedule, today);
                    const availability = day === todayWeekday && recurringAvailability === "Open"
                      ? loadingCancellationDates || !cancellationExceptions ? "Checking today"
                        : cancellationDatesError ? "Unable to check today"
                          : cancelledDates.has(today) ? "Cancelled today" : recurringAvailability
                      : recurringAvailability;
                    return (
                      <div key={schedule.id} className="py-1 first:pt-0 last:pb-0">
                        <button
                          type="button"
                          onClick={() => { setActionError(""); setManagedSchedule(schedule); }}
                          className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-2 py-2 text-left transition hover:bg-canvas-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600"
                        >
                          <span className="grid min-w-0 gap-2 sm:grid-cols-2 sm:gap-3">
                            <span className="min-w-0">
                              <span className="sr-only">{`Manage ${formatClinicDay(day)} `}</span>
                              <span className="block text-sm font-semibold text-ink">{formatClinicTime(schedule.startTime)}–{formatClinicTime(schedule.endTime)}</span>
                              <span className="mt-1 block text-xs leading-5 text-ink-soft">From {formatLongDate(schedule.effectiveFrom)}{schedule.effectiveUntil ? ` to ${formatLongDate(schedule.effectiveUntil)}` : " · repeats weekly"}</span>
                            </span>
                            <span className="min-w-0">
                              <span className="block text-sm font-medium text-ink">{clinicMethodLabel(schedule.bookingMethod)}</span>
                              <span className="mt-1 block text-xs text-ink-soft">{schedule.bookingMethod === "APPOINTMENT" ? `${schedule.slotDurationMinutes}-minute appointments` : schedule.bookingMethod === "SCHEDULE" ? `Registration opens ${formatClinicTime(schedule.patientBookingOpensAt || "06:00")}` : "Select a type when editing"}</span>
                            </span>
                          </span>
                          <span className="flex items-center gap-2 text-ink-soft sm:gap-4">
                            <span className="inline-flex items-center gap-1 text-xs"><span aria-hidden="true">{availability === "Open" ? "✓" : availability === "Upcoming" ? "◷" : "—"}</span>{availability}</span>
                            <LineIcon name="chevronRight" className="h-4 w-4 shrink-0" />
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>}
              </section>;
            })}
          </div>
        )}
      </div>

      <section aria-labelledby="closed-clinic-dates-heading" className="mt-6 rounded-2xl border border-hairline bg-white p-5 sm:p-6">
        <h2 id="closed-clinic-dates-heading" className="text-lg font-semibold text-ink">Closed clinic dates</h2>
        <p className="mt-1 text-sm leading-6 text-ink-soft">Date cancellations override weekly hours. Reopen a date to accept new registrations using the current schedule.</p>
        {loadingCancellationDates ? <p role="status" className="mt-4 text-sm text-ink-soft">Checking clinic dates...</p>
          : cancellationDatesError ? <div className="mt-4 space-y-2"><p role="alert" className="text-sm text-danger-700">{cancellationDatesError}</p><button type="button" onClick={() => setCancellationDatesRevision(current => current + 1)} className="quiet-action text-sm">Retry clinic dates</button></div>
            : closedClinicDates.length ? <ul className="mt-4 divide-y divide-hairline">{closedClinicDates.map(exception => (
              <li key={exception.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="min-w-0"><p className="text-sm font-semibold text-ink">{formatLongDate(exception.exceptionDate)}{exception.exceptionDate === today ? " · Today" : ""}</p><p className="mt-1 break-words text-sm text-ink-soft">{exception.reason || "Clinic date cancelled."}</p></div>
                <button type="button" onClick={() => { setActionError(""); setReopeningDate(exception); }} className="quiet-action text-sm">Reopen clinic date<span className="sr-only"> {formatLongDate(exception.exceptionDate)}</span></button>
              </li>
            ))}</ul> : <p className="mt-4 text-sm text-ink-soft">No upcoming clinic dates are cancelled.</p>}
      </section>

      {editorOpen ? <ScheduleEditorDialog schedule={editingSchedule} schedules={schedules} onClose={() => setEditorOpen(false)} onSave={saveSchedules} /> : null}

      <FormDialog open={Boolean(managedSchedule)} onClose={() => setManagedSchedule(null)} title="Manage schedule" description={managedSchedule ? `${formatClinicDay(managedSchedule.dayOfWeek)} · ${formatClinicTime(managedSchedule.startTime)}–${formatClinicTime(managedSchedule.endTime)} · ${clinicMethodLabel(managedSchedule.bookingMethod)}` : ""}>
        {managedSchedule ? <div className="space-y-3">
          <button type="button" onClick={() => openEditor(managedSchedule)} className="w-full rounded-xl border border-hairline p-4 text-left hover:bg-canvas-soft"><span className="block text-sm font-semibold text-ink">Edit schedule</span><span className="mt-1 block text-xs text-ink-soft">Change the weekday, hours, consultation type, or effective dates.</span></button>
          <button type="button" onClick={() => openCancellation(managedSchedule)} className="w-full rounded-xl border border-hairline p-4 text-left hover:bg-canvas-soft"><span className="block text-sm font-semibold text-ink">Cancel a clinic date</span><span className="mt-1 block text-xs text-ink-soft">Close both booking types and notify affected patients for one date.</span></button>
          <button type="button" onClick={() => { setSchedulePendingDelete(managedSchedule); setManagedSchedule(null); setActionError(""); }} className="w-full rounded-xl border border-danger-200 p-4 text-left hover:bg-danger-50"><span className="block text-sm font-semibold text-danger-700">Remove schedule</span><span className="mt-1 block text-xs text-ink-soft">Stop new bookings for these recurring hours.</span></button>
        </div> : null}
      </FormDialog>

      <FormDialog open={Boolean(cancellationSchedule)} onClose={() => { if (!cancellingRef.current) setCancellationSchedule(null); }} title="Cancel a clinic date" description="Close the selected clinic date for both By schedule and By appointment. Remaining patients will be notified. Consultations already in progress can finish.">
        <form onSubmit={cancelClinicDate} className="space-y-4">
          <div className="text-sm font-medium text-ink">
            <span>Clinic date</span>
            <AppointmentDatePicker
              dateLabel="Clinic date"
              value={selectedCancellationDate}
              minDate={cancellationSchedule ? [today, cancellationSchedule.effectiveFrom].sort().at(-1) : today}
              isDateSelectable={isCancellationDateSelectable}
              dateHint={cancellationSchedule ? `Only available ${formatClinicDay(cancellationSchedule.dayOfWeek)} clinic dates can be selected.` : ""}
              onChange={event => { setCancellationDate(event.target.value); setActionError(""); }}
              disabled={cancelling || loadingCancellationDates || Boolean(cancellationDatesError)}
            />
          </div>
          {loadingCancellationDates ? <p role="status" className="text-sm text-ink-soft">Checking clinic dates...</p> : null}
          {cancellationDatesError ? <div className="space-y-2">
            <p role="alert" className="text-sm text-danger-700">{cancellationDatesError}</p>
            <button type="button" onClick={() => setCancellationDatesRevision(current => current + 1)} className="quiet-action px-3 py-2 text-sm">Retry</button>
          </div> : null}
          <CancellationReasonField value={cancellationReason} onChange={setCancellationReason} disabled={cancelling} />
          {actionError ? <p role="alert" className="text-sm text-danger-700">{actionError}</p> : null}
          <div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={cancelling} onClick={() => setCancellationSchedule(null)} className="quiet-action px-4 py-2.5 text-sm">Keep clinic date</button><button disabled={cancelling || loadingCancellationDates || Boolean(cancellationDatesError) || !selectedCancellationDate || !cancellationReason.trim()} className="rounded-xl bg-danger-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{cancelling ? "Cancelling..." : "Cancel clinic date"}</button></div>
        </form>
      </FormDialog>

      <ConfirmDialog open={Boolean(schedulePendingDelete)} onCancel={() => { if (!deleting) setSchedulePendingDelete(null); }} onConfirm={confirmDeleteSchedule} busy={deleting} error={actionError} tone="danger" title="Remove this recurring schedule?" description={schedulePendingDelete ? `New bookings for ${formatClinicDay(schedulePendingDelete.dayOfWeek)} ${formatClinicTime(schedulePendingDelete.startTime)}–${formatClinicTime(schedulePendingDelete.endTime)} will stop. Existing patient bookings are kept.` : ""} confirmLabel="Remove schedule" cancelLabel="Keep schedule" />
      <ConfirmDialog open={Boolean(reopeningDate)} onCancel={() => { if (!reopeningRef.current) setReopeningDate(null); }} onConfirm={reopenClinicDate} busy={reopening} error={actionError} title="Reopen clinic date?" description={reopeningDate ? `${formatLongDate(reopeningDate.exceptionDate)} will accept new registrations within the current clinic hours. Previously cancelled visits remain cancelled. Any other unavailable periods still apply.` : ""} confirmLabel="Reopen clinic date" cancelLabel="Keep date closed" />
    </section>
  );
}
