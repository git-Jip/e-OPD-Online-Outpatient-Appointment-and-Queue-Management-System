import { useEffect, useState } from "react";
import { getApiError } from "../../services/api.js";
import {
  cancelDoctorAppointmentsByDate,
  createDoctorSchedule,
  deleteDoctorSchedule,
  getDoctorModuleProfile,
  getDoctorSchedules,
  updateDoctorBookingMode,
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
  slotDurationMinutes: 30,
  maxPatients: 1,
  effectiveFrom: today,
  effectiveUntil: "",
  isActive: true,
};
const emptyCancellation = {
  appointmentDate: today,
};

const bookingModes = [
  {
    value: "BY_SCHEDULE",
    label: "By schedule",
    description: "Patients book only on published clinic days.",
  },
  {
    value: "BY_APPOINTMENT",
    label: "By appointment",
    description: "Patients send a preferred date and time for review.",
  },
  {
    value: "BOTH",
    label: "Both",
    description: "Accept clinic-day bookings and appointment requests.",
  },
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
  headerClassName = "section-card",
} = {}) {
  const [schedules, setSchedules] = useState([]);
  const [profile, setProfile] = useState(null);
  const [scheduleForm, setScheduleForm] = useState(emptySchedule);
  const [cancellationForm, setCancellationForm] = useState(emptyCancellation);
  const [selectedCancellationSchedule, setSelectedCancellationSchedule] =
    useState(null);
  const [editingId, setEditingId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [savingBookingMode, setSavingBookingMode] = useState(false);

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

  const bookingMode =
    profile?.role === "DOCTOR"
      ? profile.bookingMode
      : profile?.assignedDoctor?.bookingMode;
  const canUpdateBookingMode = profile?.role === "DOCTOR";

  async function changeBookingMode(nextBookingMode) {
    if (!canUpdateBookingMode || nextBookingMode === bookingMode) {
      return;
    }

    setSavingBookingMode(true);
    setError("");
    setMessage("");

    try {
      const updatedBookingMode = await updateDoctorBookingMode(nextBookingMode);
      setProfile((current) => ({
        ...current,
        bookingMode: updatedBookingMode,
      }));
      setMessage("Booking method updated successfully.");
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSavingBookingMode(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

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
      slotDurationMinutes: schedule.slotDurationMinutes,
      maxPatients: schedule.maxPatients,
      effectiveFrom: schedule.effectiveFrom,
      effectiveUntil: schedule.effectiveUntil ?? "",
      isActive: schedule.isActive,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function deleteSchedule(scheduleId) {
    setError("");
    try {
      await deleteDoctorSchedule(scheduleId);
      setMessage("Schedule deleted. Existing appointments were preserved.");
      await loadData();
    } catch (requestError) {
      setError(getApiError(requestError));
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
      <div className={headerClassName}>
        <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
          {headerEyebrow}
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">
          {headerTitle}
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600 sm:text-base">
          {headerDescription}
        </p>
      </div>

      <div className="mt-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-950/5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
              Booking method
            </p>
            <h2 className="mt-1 text-lg font-black text-slate-950">
              How patients can request a visit
            </h2>
          </div>
          {!canUpdateBookingMode && profile ? (
            <span className="text-xs font-bold text-slate-500">
              Set by the assigned doctor
            </span>
          ) : null}
        </div>
        <div
          className="mt-4 grid gap-2 md:grid-cols-3"
          role={canUpdateBookingMode ? "radiogroup" : undefined}
          aria-label="Doctor booking method"
        >
          {bookingModes.map((mode) => {
            const selected = bookingMode === mode.value;
            return (
              <button
                key={mode.value}
                type="button"
                role={canUpdateBookingMode ? "radio" : undefined}
                aria-checked={canUpdateBookingMode ? selected : undefined}
                disabled={!canUpdateBookingMode || savingBookingMode || !profile}
                onClick={() => changeBookingMode(mode.value)}
                className={`min-h-24 rounded-lg border px-4 py-3 text-left transition ${
                  selected
                    ? "border-cyan-500 bg-cyan-50 text-cyan-950 shadow-sm"
                    : "border-slate-200 bg-white text-slate-700"
                } disabled:cursor-default disabled:opacity-100`}
              >
                <span className="block text-sm font-black">{mode.label}</span>
                <span className="mt-1 block text-xs font-semibold leading-5 text-slate-500">
                  {mode.description}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {message ? (
        <div className="status-success mt-5">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="status-error mt-5">
          {error}
        </div>
      ) : null}

      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_1.35fr]">
        <form
          onSubmit={saveSchedule}
          className="rounded-xl border border-cyan-100 bg-gradient-to-br from-white to-cyan-50/35 p-5 shadow-sm shadow-cyan-950/5"
        >
          <h2 className="text-lg font-bold text-slate-900">
            {editingId ? "Edit weekly schedule" : "Add weekly schedule"}
          </h2>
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
            {editingId ? (
              <button
                type="button"
                onClick={() => {
                  setEditingId("");
                  setScheduleForm(emptySchedule);
                }}
                className="quiet-action px-4 py-2.5 text-sm"
              >
                Cancel editing
              </button>
            ) : null}
          </div>
        </form>

        <div className="rounded-xl border border-cyan-100 bg-white p-5 shadow-sm shadow-cyan-950/5">
          <h2 className="text-lg font-bold text-slate-900">Weekly schedules</h2>
          <div className="mt-4 grid gap-3">
            {schedules.length === 0 ? (
              <p className="rounded-xl bg-slate-50 p-5 text-center text-slate-500">
                No schedules have been added.
              </p>
            ) : (
              schedules.map((schedule) => (
                <article
                  key={schedule.id}
                  className="rounded-xl border border-slate-200 bg-gradient-to-br from-white to-slate-50 p-4"
                >
                  <div className="flex flex-wrap justify-between gap-3">
                    <div>
                      <p className="font-bold text-slate-900">
                        {formatDay(schedule.dayOfWeek)}
                      </p>
                      <p className="text-sm text-slate-600">
                        {schedule.startTime} - {schedule.endTime}
                      </p>
                      <p className="mt-1 text-xs font-semibold text-amber-700">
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
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {schedule.isActive ? "ACTIVE" : "INACTIVE"}
                    </span>
                  </div>
                  <div className="mt-3 flex gap-3 text-sm font-semibold">
                    <button
                      type="button"
                      onClick={() => editSchedule(schedule)}
                      className="text-cyan-700 hover:underline"
                    >
                      Edit
                    </button>
                    {schedule.isActive ? (
                      <button
                        type="button"
                        onClick={() => deleteSchedule(schedule.id)}
                        className="text-red-600 hover:underline"
                      >
                        Delete
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() =>
                        selectedCancellationSchedule?.id === schedule.id
                          ? clearScheduleCancellation()
                          : selectScheduleCancellation(schedule)
                      }
                      className="text-amber-700 hover:underline"
                    >
                      Cancel
                    </button>
                  </div>
                  {selectedCancellationSchedule?.id === schedule.id ? (
                    <form
                      onSubmit={cancelAppointments}
                      className="mt-4 rounded-xl border border-amber-100 bg-amber-50/80 p-4"
                    >
                      <h3 className="text-sm font-black text-amber-950">
                        Cancel this clinic day
                      </h3>
                      <p className="mt-1 text-sm leading-6 text-amber-800">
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
                            className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-black text-white shadow-sm shadow-red-700/20 transition hover:bg-red-700 disabled:opacity-50"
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
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
