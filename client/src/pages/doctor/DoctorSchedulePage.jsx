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

export function DoctorSchedulePage() {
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
      <h1 className="text-3xl font-bold text-slate-900">
        Schedule management
      </h1>
      <p className="mt-2 text-slate-600">
        Set weekly clinic hours and record dates when you are unavailable.
      </p>

      {message ? (
        <div className="mt-5 rounded-xl bg-emerald-50 p-3 text-emerald-700">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="mt-5 rounded-xl bg-red-50 p-3 text-red-700">
          {error}
        </div>
      ) : null}

      <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_1.35fr]">
        <form
          onSubmit={saveSchedule}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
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
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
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
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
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
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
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
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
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
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Effective until (optional)
              <input
                type="date"
                name="effectiveUntil"
                value={scheduleForm.effectiveUntil}
                onChange={updateScheduleField}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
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
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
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
              className="rounded-xl bg-cyan-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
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
                className="rounded-xl border border-slate-300 px-4 py-2"
              >
                Cancel editing
              </button>
            ) : null}
          </div>
        </form>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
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
                  className="rounded-xl border border-slate-200 p-4"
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
          className="rounded-2xl border border-amber-200 bg-amber-50 p-5"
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
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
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
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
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
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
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
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"
              />
            </label>
          </div>
          <button
            disabled={saving}
            className="mt-4 rounded-xl bg-amber-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
          >
            Save unavailable period
          </button>
        </form>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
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
