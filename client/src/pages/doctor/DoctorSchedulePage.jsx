import { useEffect, useState } from "react";
import { getApiError } from "../../services/api.js";
import {
  addDoctorUnavailability,
  createDoctorSchedule,
  deactivateDoctorSchedule,
  getDoctorSchedules,
  getDoctorUnavailability,
  removeDoctorUnavailability,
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
  slotDurationMinutes: 30,
  maxPatients: 1,
  effectiveFrom: today,
  effectiveUntil: "",
  isActive: true,
};
const emptyUnavailable = {
  exceptionDate: today,
  startTime: "",
  endTime: "",
  reason: "",
};

function formatDay(day) {
  return day.charAt(0) + day.slice(1).toLowerCase();
}

export function DoctorSchedulePage({
  headerEyebrow = "Doctor workspace",
  headerTitle = "Schedule management",
  headerDescription = "Set weekly clinic hours and record dates when you are unavailable.",
  headerClassName = "section-card",
} = {}) {
  const [schedules, setSchedules] = useState([]);
  const [unavailability, setUnavailability] = useState([]);
  const [scheduleForm, setScheduleForm] = useState(emptySchedule);
  const [unavailableForm, setUnavailableForm] = useState(emptyUnavailable);
  const [editingId, setEditingId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function loadData() {
    try {
      const [scheduleData, unavailableData] = await Promise.all([
        getDoctorSchedules(),
        getDoctorUnavailability(),
      ]);
      setSchedules(scheduleData);
      setUnavailability(unavailableData);
    } catch (requestError) {
      setError(getApiError(requestError));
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
      slotDurationMinutes: schedule.slotDurationMinutes,
      maxPatients: schedule.maxPatients,
      effectiveFrom: schedule.effectiveFrom,
      effectiveUntil: schedule.effectiveUntil ?? "",
      isActive: schedule.isActive,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function deactivate(scheduleId) {
    setError("");
    try {
      await deactivateDoctorSchedule(scheduleId);
      setMessage("Schedule deactivated. Existing appointments were preserved.");
      await loadData();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  async function saveUnavailability(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");

    try {
      const result = await addDoctorUnavailability(unavailableForm);
      setMessage(result.message);
      setUnavailableForm(emptyUnavailable);
      await loadData();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function removeUnavailability(exceptionId) {
    setError("");
    try {
      await removeDoctorUnavailability(exceptionId);
      setMessage(
        "Unavailable period removed. Previously cancelled appointments stay cancelled.",
      );
      await loadData();
    } catch (requestError) {
      setError(getApiError(requestError));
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
              Slot length
              <select
                name="slotDurationMinutes"
                value={scheduleForm.slotDurationMinutes}
                onChange={updateScheduleField}
                className="aesthetic-input mt-1 py-2.5"
              >
                {[15, 20, 30, 45, 60].map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes} minutes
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
              Effective from
              <input
                required
                type="date"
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
                name="effectiveUntil"
                value={scheduleForm.effectiveUntil}
                onChange={updateScheduleField}
                className="aesthetic-input mt-1 py-2.5"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Patients per slot
              <input
                required
                min="1"
                max="20"
                type="number"
                name="maxPatients"
                value={scheduleForm.maxPatients}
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
                        {schedule.startTime} - {schedule.endTime} |{" "}
                        {schedule.slotDurationMinutes}-minute slots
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
                        onClick={() => deactivate(schedule.id)}
                        className="text-red-600 hover:underline"
                      >
                        Deactivate
                      </button>
                    ) : null}
                  </div>
                </article>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_1.35fr]">
        <form
          onSubmit={saveUnavailability}
          className="rounded-xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-5 shadow-sm shadow-amber-950/5"
        >
          <h2 className="text-lg font-bold text-slate-900">
            Mark as unavailable
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Leave both times blank to block the full day.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium text-slate-700 sm:col-span-2">
              Date
              <input
                required
                type="date"
                min={today}
                value={unavailableForm.exceptionDate}
                onChange={(event) =>
                  setUnavailableForm((current) => ({
                    ...current,
                    exceptionDate: event.target.value,
                  }))
                }
                className="aesthetic-input mt-1 py-2.5"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Start (optional)
              <input
                type="time"
                value={unavailableForm.startTime}
                onChange={(event) =>
                  setUnavailableForm((current) => ({
                    ...current,
                    startTime: event.target.value,
                  }))
                }
                className="aesthetic-input mt-1 py-2.5"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              End (optional)
              <input
                type="time"
                value={unavailableForm.endTime}
                onChange={(event) =>
                  setUnavailableForm((current) => ({
                    ...current,
                    endTime: event.target.value,
                  }))
                }
                className="aesthetic-input mt-1 py-2.5"
              />
            </label>
            <label className="text-sm font-medium text-slate-700 sm:col-span-2">
              Reason
              <textarea
                rows="2"
                maxLength="500"
                value={unavailableForm.reason}
                onChange={(event) =>
                  setUnavailableForm((current) => ({
                    ...current,
                    reason: event.target.value,
                  }))
                }
                className="aesthetic-input mt-1 py-2.5"
              />
            </label>
          </div>
          <button
            disabled={saving}
            className="mt-4 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-black text-white shadow-sm shadow-amber-700/20 transition hover:bg-amber-700 disabled:opacity-50"
          >
            Save unavailable period
          </button>
        </form>

        <div className="rounded-xl border border-cyan-100 bg-white p-5 shadow-sm shadow-cyan-950/5">
          <h2 className="text-lg font-bold text-slate-900">
            Unavailable periods
          </h2>
          <div className="mt-4 grid gap-3">
            {unavailability.length === 0 ? (
              <p className="rounded-xl bg-slate-50 p-5 text-center text-slate-500">
                No unavailable periods recorded.
              </p>
            ) : (
              unavailability.map((period) => (
                <article
                  key={period.id}
                  className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 p-4"
                >
                  <div>
                    <p className="font-bold text-slate-900">
                      {period.exceptionDate}
                    </p>
                    <p className="text-sm text-slate-600">
                      {period.startTime
                        ? `${period.startTime} - ${period.endTime}`
                        : "Full day"}
                    </p>
                    {period.reason ? (
                      <p className="mt-1 text-sm text-slate-500">
                        {period.reason}
                      </p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeUnavailability(period.id)}
                    className="text-sm font-semibold text-red-600 hover:underline"
                  >
                    Remove
                  </button>
                </article>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
