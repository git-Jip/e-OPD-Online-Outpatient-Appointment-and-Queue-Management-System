import { useEffect, useMemo, useState } from "react";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { ConfirmDialog } from "../../components/common/ConfirmDialog.jsx";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { getApiError } from "../../services/api.js";
import {
  cancelDoctorAppointmentsByDate,
  createDoctorSchedule,
  deleteDoctorSchedule,
  getDoctorModuleProfile,
  getDoctorSchedules,
  updateDoctorSchedule,
} from "../../services/doctorModuleService.js";
import { getLocalDateText } from "../../utils/date.js";

const days = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
];

const today = getLocalDateText();
const emptySchedule = {
  dayOfWeek: "MONDAY",
  startTime: "08:00",
  endTime: "12:00",
  patientBookingOpensAt: "06:00",
  bookingMethod: "SCHEDULE",
  slotDurationMinutes: 30,
  maxPatients: 1,
  effectiveFrom: today,
  effectiveUntil: "",
  isActive: true,
};
const emptyCancellation = {
  appointmentDate: today,
};

/* What a doctor accepts on a given day. There is no doctor-wide mode beside
 * this: the window is the only place booking capability is configured. */
const scheduleBookingMethods = [
  {
    value: "SCHEDULE",
    label: "By schedule",
    hint: "Patients join this day's clinic list.",
  },
  {
    value: "APPOINTMENT",
    label: "By appointment",
    hint: "Patients request a time inside these hours for review.",
  },
  {
    value: "BOTH",
    label: "Both",
    hint: "Clinic list and appointment requests on this day.",
  },
];

const weekDayOrder = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
];

function formatDay(day) {
  return day.charAt(0) + day.slice(1).toLowerCase();
}

function parseDateText(value) {
  const [year, month, day] = String(value).split("-").map(Number);
  return new Date(year, month - 1, day);
}

function dateTextFromDate(date) {
  return getLocalDateText(date);
}

function laterDateText(first, second) {
  return parseDateText(first) > parseDateText(second) ? first : second;
}

function nextDateForSchedule(schedule) {
  const targetDay = days.indexOf(schedule.dayOfWeek) + 1;
  const baseDateText = laterDateText(today, schedule.effectiveFrom);
  const date = parseDateText(baseDateText);
  const normalizedTarget = targetDay === 7 ? 0 : targetDay;
  const daysUntilTarget = (normalizedTarget - date.getDay() + 7) % 7;
  date.setDate(date.getDate() + daysUntilTarget);
  return dateTextFromDate(date);
}

export function DoctorSchedulePage({
  headerEyebrow = "Doctor workspace",
  headerTitle = "Schedule management",
  headerDescription = "Set weekly clinic hours and cancel appointments when needed.",
  headerClassName = "module-hero-card",
  headerVariant = "hero",
} = {}) {
  const [schedules, setSchedules] = useState([]);
  const [, setProfile] = useState(null);
  const [scheduleForm, setScheduleForm] = useState(emptySchedule);
  const [cancellationForm, setCancellationForm] = useState(emptyCancellation);
  const [selectedCancellationSchedule, setSelectedCancellationSchedule] =
    useState(null);
  const [editingId, setEditingId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [schedulePendingDelete, setSchedulePendingDelete] = useState(null);
  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function loadData() {
    try {
      const [scheduleData, profileData] = await Promise.all([
        getDoctorSchedules(),
        getDoctorModuleProfile(),
      ]);
      setSchedules(scheduleData);
      setProfile(profileData);
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  useRealtimeRefresh(loadData);

  /* The week is the unit the doctor thinks in, so the flat list is grouped
   * here rather than left in booking order. A day with no window still renders,
   * so "closed" is visible instead of absent. */
  const weekDays = useMemo(
    () =>
      weekDayOrder.map((dayOfWeek) => ({
        dayOfWeek,
        windows: schedules
          .filter((schedule) => schedule.dayOfWeek === dayOfWeek)
          .sort((left, right) => left.startTime.localeCompare(right.startTime)),
      })),
    [schedules],
  );

  function openAddSchedule(dayOfWeek) {
    setEditingId("");
    setScheduleForm({ ...emptySchedule, dayOfWeek });
    setError("");
    setScheduleDialogOpen(true);
  }

  function closeScheduleDialog() {
    setScheduleDialogOpen(false);
    setEditingId("");
    setScheduleForm(emptySchedule);
  }

  function updateScheduleField(event) {
    const { name, value, type, checked } = event.target;
    setScheduleForm((current) => ({
      ...current,
      [name]: type === "checkbox" ? checked : value,
    }));
  }

  async function saveSchedule(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");

    try {
      if (editingId) {
        await updateDoctorSchedule(editingId, scheduleForm);
        setMessage("Schedule updated successfully.");
      } else {
        await createDoctorSchedule(scheduleForm);
        setMessage("Schedule created successfully.");
      }
      setScheduleDialogOpen(false);
      setEditingId("");
      setScheduleForm(emptySchedule);
      await loadData();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  function editSchedule(schedule) {
    setEditingId(schedule.id);
    setScheduleForm({
      dayOfWeek: schedule.dayOfWeek,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      patientBookingOpensAt: schedule.patientBookingOpensAt || "06:00",
      bookingMethod: schedule.bookingMethod || "SCHEDULE",
      slotDurationMinutes: schedule.slotDurationMinutes,
      maxPatients: schedule.maxPatients,
      effectiveFrom: schedule.effectiveFrom,
      effectiveUntil: schedule.effectiveUntil ?? "",
      isActive: schedule.isActive,
    });
    setError("");
    setScheduleDialogOpen(true);
  }

  async function confirmDeleteSchedule() {
    if (!schedulePendingDelete) {
      return;
    }

    setError("");
    setDeleting(true);

    try {
      await deleteDoctorSchedule(schedulePendingDelete.id);
      setMessage("Schedule deleted. Existing appointments were preserved.");
      await loadData();
      setSchedulePendingDelete(null);
    } catch (requestError) {
      // Deliberately leaves the dialog open so the error stays visible.
      setError(getApiError(requestError));
    } finally {
      setDeleting(false);
    }
  }

  function selectScheduleCancellation(schedule) {
    setSelectedCancellationSchedule(schedule);
    setCancellationForm({
      appointmentDate: nextDateForSchedule(schedule),
      scheduleId: schedule.id,
    });
    setMessage("");
    setError("");
  }

  function clearScheduleCancellation() {
    setSelectedCancellationSchedule(null);
    setCancellationForm(emptyCancellation);
  }

  function updateCancellationField(event) {
    const { name, value } = event.target;
    setCancellationForm((current) => ({ ...current, [name]: value }));
  }

  async function cancelAppointments(event) {
    event.preventDefault();
    if (!selectedCancellationSchedule) {
      setError("Select a weekly schedule to cancel.");
      return;
    }

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const result = await cancelDoctorAppointmentsByDate(cancellationForm);
      setMessage(result.message);
      setCancellationForm(emptyCancellation);
      setSelectedCancellationSchedule(null);
      await loadData();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section>
      {headerVariant === "compact" ? (
        <PageHeader
          title={headerTitle}
          description={headerDescription}
          meta={
            <span>
              {schedules.length} weekly {schedules.length === 1 ? "schedule" : "schedules"}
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

      <div className="mt-6 rounded-xl border border-brand-100 bg-white p-5 shadow-sm shadow-brand-950/5">
        <h2 className="text-lg font-bold text-ink-soft">Weekly schedule</h2>
        <p className="mt-1 text-sm leading-6 text-slate-600">
          Each day holds its own booking windows. A day with no window is closed
          to online booking.
        </p>

        <div className="mt-5 grid gap-3">
          {weekDays.map((day) => (
            <section
              key={day.dayOfWeek}
              className="rounded-xl border border-slate-200 bg-gradient-to-br from-white to-slate-50"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
                <div className="flex items-center gap-3">
                  <h3 className="font-black text-ink-soft">
                    {formatDay(day.dayOfWeek)}
                  </h3>
                  <span className="text-xs font-bold text-slate-500">
                    {day.windows.length === 0
                      ? "Closed"
                      : `${day.windows.length} ${day.windows.length === 1 ? "window" : "windows"}`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => openAddSchedule(day.dayOfWeek)}
                  className="quiet-action px-3 py-2 text-sm"
                >
                  Add window
                </button>
              </div>

              {day.windows.length === 0 ? (
                <p className="px-4 py-4 text-sm font-semibold text-slate-500">
                  No booking window on this day.
                </p>
              ) : (
                <div className="grid gap-3 p-4">
                  {day.windows.map((schedule) => (
                    <article
                      key={schedule.id}
                      className="rounded-xl border border-slate-200 bg-gradient-to-br from-white to-slate-50 p-4"
                    >
                      <div className="flex flex-wrap justify-between gap-3">
                        <div>
                          <p className="text-sm text-slate-600">
                            {schedule.startTime} - {schedule.endTime}
                          </p>
                          <p className="mt-1 text-xs font-black uppercase tracking-wide text-brand-800">
                            {scheduleBookingMethods.find(
                              (method) =>
                                method.value ===
                                (schedule.bookingMethod || "SCHEDULE"),
                            )?.label ?? schedule.bookingMethod}
                          </p>
                          <p className="mt-1 text-xs font-semibold text-pending-700">
                            Patient booking opens at{" "}
                            {schedule.patientBookingOpensAt || "06:00"}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            Effective {schedule.effectiveFrom}
                            {schedule.effectiveUntil
                              ? ` to ${schedule.effectiveUntil}`
                              : " onward"}
                          </p>
                        </div>
                        <span
                          className={`h-fit rounded-full px-3 py-1 text-xs font-semibold ${
                            schedule.isActive
                              ? "bg-success-50 text-success-700"
                              : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {schedule.isActive ? "ACTIVE" : "INACTIVE"}
                        </span>
                      </div>
                      {/* Grouped and labelled so a screen reader no longer reads
                          "Edit, Delete, Cancel" repeatedly with no way to tell the
                          rows apart. */}
                      <div
                        role="group"
                        aria-label={`Actions for ${formatDay(schedule.dayOfWeek)} ${schedule.startTime}`}
                        className="mt-3 flex flex-wrap gap-2"
                      >
                        <button
                          type="button"
                          onClick={() => editSchedule(schedule)}
                          disabled={editingId === schedule.id}
                          className="quiet-action px-3 py-2.5 text-sm disabled:opacity-60"
                        >
                          {editingId === schedule.id ? "Editing" : "Edit"}
                        </button>
                        {schedule.isActive ? (
                          <button
                            type="button"
                            onClick={() => setSchedulePendingDelete(schedule)}
                            className="rounded-xl border border-danger-200 bg-white px-3 py-2.5 text-sm font-black text-danger-700 shadow-sm shadow-danger-900/5 transition hover:border-danger-300 hover:bg-danger-50"
                          >
                            Delete
                          </button>
                        ) : null}
                        {/* A disclosure, not an action -- and renamed because the
                            form above has its own "Cancel editing" button. */}
                        <button
                          type="button"
                          aria-expanded={selectedCancellationSchedule?.id === schedule.id}
                          onClick={() =>
                            selectedCancellationSchedule?.id === schedule.id
                              ? clearScheduleCancellation()
                              : selectScheduleCancellation(schedule)
                          }
                          className="rounded-xl border border-pending-200 bg-white px-3 py-2.5 text-sm font-black text-pending-800 shadow-sm shadow-pending-900/5 transition hover:border-pending-300 hover:bg-pending-50"
                        >
                          Cancel a clinic day
                        </button>
                      </div>
                      {selectedCancellationSchedule?.id === schedule.id ? (
                        <form
                          onSubmit={cancelAppointments}
                          className="mt-4 rounded-xl border border-pending-100 bg-pending-50/80 p-4"
                        >
                          <h3 className="text-sm font-black text-pending-950">
                            Cancel this clinic day
                          </h3>
                          <p className="mt-1 text-sm leading-6 text-pending-800">
                            Choose the clinic date. Scheduled patients for this
                            weekly schedule on that date will be cancelled and
                            notified.
                          </p>
                          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                            <label className="text-sm font-medium text-slate-700">
                              Clinic date
                              <input
                                required
                                type="date"
                                min={laterDateText(today, schedule.effectiveFrom)}
                                max={schedule.effectiveUntil || undefined}
                                name="appointmentDate"
                                value={cancellationForm.appointmentDate}
                                onChange={updateCancellationField}
                                className="aesthetic-input mt-1 py-2.5"
                              />
                            </label>
                            <div className="flex gap-2">
                              <button
                                disabled={saving}
                                className="rounded-xl bg-danger-600 px-4 py-2.5 text-sm font-black text-white shadow-sm shadow-danger-700/20 transition hover:bg-danger-700 disabled:opacity-50"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={clearScheduleCancellation}
                                className="quiet-action px-4 py-2.5 text-sm"
                              >
                                Close
                              </button>
                            </div>
                          </div>
                        </form>
                      ) : null}
                    </article>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      </div>

      <FormDialog
        open={scheduleDialogOpen}
        onClose={closeScheduleDialog}
        title={
          editingId
            ? `Edit ${formatDay(scheduleForm.dayOfWeek)} ${scheduleForm.startTime}-${scheduleForm.endTime}`
            : `Add a ${formatDay(scheduleForm.dayOfWeek)} window`
        }
        description={
          editingId
            ? "Changes apply to future bookings. Existing appointments are kept."
            : "Patients can book this doctor only inside a window you add here."
        }
      >
        <form onSubmit={saveSchedule}>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium text-slate-700">
              Day
              <select
                name="dayOfWeek"
                value={scheduleForm.dayOfWeek}
                onChange={updateScheduleField}
                className="aesthetic-input mt-1 py-2.5"
              >
                {days.map((day) => (
                  <option key={day} value={day}>
                    {formatDay(day)}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Start time
              <input
                required
                type="time"
                name="startTime"
                value={scheduleForm.startTime}
                onChange={updateScheduleField}
                className="aesthetic-input mt-1 py-2.5"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              End time
              <input
                required
                type="time"
                name="endTime"
                value={scheduleForm.endTime}
                onChange={updateScheduleField}
                className="aesthetic-input mt-1 py-2.5"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Patient booking opens
              <input
                required
                type="time"
                name="patientBookingOpensAt"
                value={scheduleForm.patientBookingOpensAt}
                onChange={updateScheduleField}
                className="aesthetic-input mt-1 py-2.5"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Booking method
              <select
                name="bookingMethod"
                value={scheduleForm.bookingMethod}
                onChange={updateScheduleField}
                className="aesthetic-input mt-1 py-2.5"
              >
                {scheduleBookingMethods.map((method) => (
                  <option key={method.value} value={method.value}>
                    {method.label}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-xs font-semibold text-slate-500">
                {
                  scheduleBookingMethods.find(
                    (method) => method.value === scheduleForm.bookingMethod,
                  )?.hint
                }
              </span>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Effective from
              <input
                required
                type="date"
                min={editingId ? undefined : today}
                name="effectiveFrom"
                value={scheduleForm.effectiveFrom}
                onChange={updateScheduleField}
                className="aesthetic-input mt-1 py-2.5"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Effective until (optional)
              <input
                type="date"
                min={laterDateText(today, scheduleForm.effectiveFrom || today)}
                name="effectiveUntil"
                value={scheduleForm.effectiveUntil}
                onChange={updateScheduleField}
                className="aesthetic-input mt-1 py-2.5"
              />
            </label>
            <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                name="isActive"
                checked={scheduleForm.isActive}
                onChange={updateScheduleField}
              />
              Active for online booking
            </label>
          </div>
          <div className="mt-5 flex gap-2">
            <button
              disabled={saving}
              className="primary-action px-4 py-2.5 text-sm disabled:opacity-50"
            >
              {editingId ? "Save changes" : "Add schedule"}
            </button>
            <button
              type="button"
              onClick={closeScheduleDialog}
              className="quiet-action px-4 py-2.5 text-sm"
            >
              Cancel
            </button>
          </div>
        </form>
      </FormDialog>

      <ConfirmDialog
        open={Boolean(schedulePendingDelete)}
        onCancel={() => setSchedulePendingDelete(null)}
        onConfirm={confirmDeleteSchedule}
        busy={deleting}
        tone="danger"
        title="Delete this weekly schedule?"
        description={
          schedulePendingDelete
            ? `Existing appointments are preserved. Patients will no longer be able to book new ${formatDay(
                schedulePendingDelete.dayOfWeek,
              )} ${schedulePendingDelete.startTime}–${schedulePendingDelete.endTime} slots.`
            : ""
        }
        confirmLabel="Delete schedule"
        cancelLabel="Keep schedule"
      />
    </section>
  );
}
