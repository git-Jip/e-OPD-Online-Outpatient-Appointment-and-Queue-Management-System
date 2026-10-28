import { useEffect, useRef, useState } from "react";
import { FormDialog } from "../common/FormDialog.jsx";
import { SearchableSelect } from "../common/SearchableSelect.jsx";
import { ScheduleReplacementReview } from "./ScheduleReplacementReview.jsx";
import { getApiError } from "../../services/api.js";
import { getHospitalDateText } from "../../utils/appointmentCheckInWindow.js";
import { formatLongDate } from "../../utils/date.js";
import {
  clinicDays, clinicMethodLabel, findClinicConflict, formatClinicDay, formatClinicTime,
} from "../../utils/weeklySchedule.js";

const methods = [
  { value: "APPOINTMENT", label: "By appointment", detail: "Patients book an available time with immediate confirmation." },
  { value: "SCHEDULE", label: "By schedule", detail: "Patients join the same-day clinic queue." },
];

function timeInMinutes(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function ScheduleEditorDialog({ schedule, initialDay, schedules, onClose, onSave }) {
  const today = getHospitalDateText();
  const [selectedDays, setSelectedDays] = useState(schedule ? [schedule.dayOfWeek] : initialDay ? [initialDay] : clinicDays.slice(0, 5));
  const [sessions, setSessions] = useState([{ startTime: schedule?.startTime || "08:00", endTime: schedule?.endTime || "12:00" }]);
  const [method, setMethod] = useState(schedule ? (methods.some((item) => item.value === schedule.bookingMethod) ? schedule.bookingMethod : "") : "SCHEDULE");
  const [registrationOpens, setRegistrationOpens] = useState(schedule?.patientBookingOpensAt || "06:00");
  const [duration, setDuration] = useState(schedule?.slotDurationMinutes || 30);
  const [effectiveFrom, setEffectiveFrom] = useState(schedule?.effectiveFrom || today);
  const [effectiveUntil, setEffectiveUntil] = useState(schedule?.effectiveUntil || "");
  const [isActive, setIsActive] = useState(schedule?.isActive ?? true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [replacement, setReplacement] = useState(null);
  const replacementHeadingRef = useRef(null);
  const wasReviewingRef = useRef(false);
  const errorRef = useRef(null);
  const [errorFocusRequest, setErrorFocusRequest] = useState(0);

  useEffect(() => {
    if (errorFocusRequest) errorRef.current?.focus();
  }, [errorFocusRequest]);

  useEffect(() => {
    if (replacement) replacementHeadingRef.current?.focus();
    else if (wasReviewingRef.current) document.getElementById("schedule-save")?.focus();
    wasReviewingRef.current = Boolean(replacement);
  }, [replacement]);

  const orderedDays = clinicDays.filter((day) => selectedDays.includes(day));
  const drafts = orderedDays.flatMap((dayOfWeek) => sessions.map((session) => ({
    dayOfWeek, ...session, bookingMethod: method,
    patientBookingOpensAt: registrationOpens, slotDurationMinutes: Number(duration),
    maxPatients: schedule?.maxPatients ?? 1, effectiveFrom, effectiveUntil, isActive,
  })));
  let validation = "";
  if (!orderedDays.length) validation = "Select at least one clinic day.";
  else if (!method) validation = "Choose By appointment or By schedule for this clinic.";
  else if (sessions.some((session) => !session.startTime || !session.endTime || session.endTime <= session.startTime)) validation = "Each end time must be later than its start time.";
  else if (sessions.length > 1 && sessions[0].startTime < sessions[1].endTime && sessions[0].endTime > sessions[1].startTime) validation = "Clinic sessions cannot overlap. Leave a gap or use one session.";
  else if (method === "APPOINTMENT" && sessions.some((session) => timeInMinutes(session.endTime) - timeInMinutes(session.startTime) < Number(duration))) validation = "Each clinic session must allow at least one full appointment.";
  else if (!effectiveFrom || (effectiveUntil && effectiveUntil < effectiveFrom)) validation = "The ending date must be on or after the starting date.";
  const conflict = schedule && !validation ? findClinicConflict(drafts, schedules, schedule.id) : "";
  const formError = saveError || (submitted ? validation : "") || conflict;

  function focusError() {
    setErrorFocusRequest((request) => request + 1);
  }

  function toggleDay(day) {
    setSelectedDays((current) => current.includes(day) ? current.filter((value) => value !== day) : [...current, day]);
    setSaveError("");
  }

  function updateSession(index, field, value) {
    setSessions((current) => current.map((session, position) => position === index ? { ...session, [field]: value } : session));
    setSaveError("");
  }

  async function saveDrafts(requestDrafts, replacementToken) {
    setSaveError("");
    setSaving(true);
    try {
      await onSave(requestDrafts, schedule?.id, { replacementToken });
    } catch (error) {
      const details = error?.response?.data?.details;
      if (!schedule && details?.code === "SCHEDULE_REPLACEMENT_REQUIRED" &&
          typeof details.replacementToken === "string" && Array.isArray(details.schedules)) {
        setReplacement({ ...details, drafts: requestDrafts, changed: Boolean(replacementToken) || details.changed });
      } else {
        setSaveError(getApiError(error));
        focusError();
      }
    } finally {
      setSaving(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    setSubmitted(true);
    setSaveError("");
    if (validation || conflict) {
      focusError();
      return;
    }
    saveDrafts(drafts);
  }

  function keepEditing() {
    if (saving) return;
    setReplacement(null);
    setSaveError("");
  }

  const chipClass = (selected) => `rounded-lg border px-3 py-2.5 text-sm font-semibold transition ${selected ? "border-brand-700 bg-brand-800 text-white" : "border-hairline bg-white text-ink-soft hover:border-brand-300 hover:text-brand-800"}`;

  return (
    <FormDialog
      open onClose={() => { if (!saving) { if (replacement) keepEditing(); else onClose(); } }}
      title={replacement ? "Replace existing clinic hours?" : schedule ? "Edit schedule" : "Add schedule"}
      description={replacement ? "Review the current and new hours before saving." : schedule ? "Update this day's clinic hours. Existing patient bookings are kept." : "Choose the days and clinic hours, then save them together."}
      maxWidthClassName="max-w-4xl" scrollBody
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-ink-soft">{replacement ? "Your new hours are saved only after confirmation." : schedule ? "One weekly session" : `${orderedDays.length} ${orderedDays.length === 1 ? "day" : "days"} · ${sessions.length} ${sessions.length === 1 ? "session" : "sessions"} per day`}</p>
          <div className="flex gap-2">
            {replacement ? <>
              <button type="button" onClick={keepEditing} disabled={saving} className="quiet-action px-4 py-2.5 text-sm disabled:opacity-60">Keep editing</button>
              <button type="button" onClick={() => saveDrafts(replacement.drafts, replacement.replacementToken)} disabled={saving} className="primary-action px-5 py-2.5 text-sm disabled:opacity-60">{saving ? "Saving..." : "Replace and save"}</button>
            </> : <>
              <button type="button" onClick={onClose} disabled={saving} className="quiet-action px-4 py-2.5 text-sm disabled:opacity-60">Cancel</button>
              <button id="schedule-save" form="schedule-editor-form" disabled={saving} className="primary-action px-5 py-2.5 text-sm disabled:opacity-60">{saving ? "Saving..." : schedule ? "Save changes" : "Save schedule"}</button>
            </>}
          </div>
        </div>
      }
    >
      {replacement ? <>
        {saveError ? <p ref={errorRef} tabIndex={-1} role="alert" className="mb-4 rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm leading-6 text-danger-800">{saveError}</p> : null}
        <ScheduleReplacementReview preview={replacement} headingRef={replacementHeadingRef} />
      </> : <form id="schedule-editor-form" onSubmit={submit} onChangeCapture={() => setSaveError("")}>
        {formError ? <p ref={errorRef} tabIndex={-1} role="alert" className="mb-4 rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm leading-6 text-danger-800">{formError}</p> : null}
        <fieldset disabled={saving} aria-label="Schedule settings" className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_15rem]">
          <div className="min-w-0 space-y-6">
            <fieldset aria-labelledby="clinic-days-label">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p id="clinic-days-label" className="text-sm font-semibold text-ink">Clinic days</p>
                {!schedule ? <div className="flex gap-3 text-xs font-semibold text-brand-800">
                  <button type="button" onClick={() => { setSelectedDays(clinicDays.slice(0, 5)); setSaveError(""); }} className="rounded px-1 py-1 hover:underline">Weekdays</button>
                  <button type="button" onClick={() => { setSelectedDays([...clinicDays]); setSaveError(""); }} className="rounded px-1 py-1 hover:underline">Full week</button>
                </div> : null}
              </div>
              <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-7">
                {clinicDays.map((day) => <button key={day} type="button" aria-label={formatClinicDay(day)} aria-pressed={selectedDays.includes(day)} onClick={() => schedule ? setSelectedDays([day]) : toggleDay(day)} className={`${chipClass(selectedDays.includes(day))} px-1`}>{formatClinicDay(day).slice(0, 3)}</button>)}
              </div>
              <p className="mt-2 text-xs text-ink-soft">{schedule ? "Choose the weekday for this session." : "The same hours apply to each selected day. You can edit days individually later."}</p>
            </fieldset>

            <fieldset>
              <legend className="text-sm font-semibold text-ink">Consultation type</legend>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {methods.map((item) => <button key={item.value} type="button" aria-pressed={method === item.value} onClick={() => { setMethod(item.value); setSaveError(""); }} className={`rounded-xl border p-3 text-left transition ${method === item.value ? "border-brand-700 bg-brand-50 ring-1 ring-brand-700" : "border-hairline hover:border-brand-300"}`}>
                  <span className="flex items-center justify-between gap-2 text-sm font-semibold text-ink">{item.label}<span aria-hidden="true" className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border text-[10px] ${method === item.value ? "border-brand-700 bg-brand-800 text-white" : "border-hairline"}`}>{method === item.value ? "✓" : ""}</span></span>
                  <span className="mt-1 block text-xs leading-5 text-ink-soft">{item.detail}</span>
                </button>)}
              </div>
              {!method ? <p className="mt-2 text-xs text-pending-800">Choose a consultation type before saving this existing schedule.</p> : null}
            </fieldset>

            <fieldset>
              <legend className="text-sm font-semibold text-ink">Clinic hours</legend>
              <div className="mt-3 space-y-3">
                {sessions.map((session, index) => <fieldset key={index} aria-label={`Session ${index + 1}`} className="rounded-xl border border-hairline bg-canvas-soft/50 p-3">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="text-xs font-semibold text-ink-soft">Session {index + 1}</span>
                    {index > 0 ? <button type="button" aria-label="Remove second session" onClick={() => setSessions((current) => current.slice(0, 1))} className="text-xs font-semibold text-danger-700 hover:underline">Remove</button> : null}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="text-xs font-medium text-ink">Start time<input required type="time" value={session.startTime} onChange={(event) => updateSession(index, "startTime", event.target.value)} className="aesthetic-input mt-1.5 py-2.5" /></label>
                    <label className="text-xs font-medium text-ink">End time<input required type="time" value={session.endTime} onChange={(event) => updateSession(index, "endTime", event.target.value)} className="aesthetic-input mt-1.5 py-2.5" /></label>
                  </div>
                </fieldset>)}
              </div>
              {!schedule && sessions.length < 2 ? <button type="button" onClick={() => setSessions((current) => [...current, { startTime: "13:00", endTime: "17:00" }])} className="mt-3 text-sm font-semibold text-brand-800 hover:underline">+ Add another session</button> : null}
            </fieldset>

            {method === "APPOINTMENT" ? <label className="block text-sm font-semibold text-ink">Appointment duration
              <SearchableSelect value={duration} onChange={(event) => setDuration(event.target.value)} className="aesthetic-input mt-2 py-2.5">
                {[10, 15, 20, 30, 45, 60, 90, 120, 180, ...(schedule?.slotDurationMinutes && ![10, 15, 20, 30, 45, 60, 90, 120, 180].includes(schedule.slotDurationMinutes) ? [schedule.slotDurationMinutes] : [])].map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
              </SearchableSelect>
            </label> : method === "SCHEDULE" ? <label className="block text-sm font-semibold text-ink">Registration opens
              <input required type="time" value={registrationOpens} onChange={(event) => setRegistrationOpens(event.target.value)} className="aesthetic-input mt-2 py-2.5" />
              <span className="mt-1.5 block text-xs font-normal text-ink-soft">Patients can join the queue from this time on the clinic day.</span>
            </label> : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium text-ink">Effective from<input required type="date" min={schedule ? undefined : today} value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} className="aesthetic-input mt-1.5 py-2.5" /></label>
              <label className="text-sm font-medium text-ink">Effective until (optional)<input type="date" min={effectiveFrom || today} value={effectiveUntil} onChange={(event) => setEffectiveUntil(event.target.value)} className="aesthetic-input mt-1.5 py-2.5" /></label>
            </div>
            <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} className="h-4 w-4 accent-brand-700" />Open for online booking</label>
          </div>

          <aside className="min-w-0 self-start rounded-xl border border-hairline bg-canvas-soft p-4 lg:sticky lg:top-0" aria-label="Schedule preview">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Schedule preview</p>
            <h3 className="mt-3 text-base font-semibold text-ink">{method ? clinicMethodLabel(method) : "Select consultation type"}</h3>
            <p className="mt-2 text-sm leading-6 text-ink-soft">{orderedDays.length === 7 ? "Monday–Sunday" : orderedDays.length === 5 && clinicDays.slice(0, 5).every((day) => orderedDays.includes(day)) ? "Monday–Friday" : orderedDays.map((day) => formatClinicDay(day).slice(0, 3)).join(", ") || "No days selected"}</p>
            <div className="mt-3 space-y-1.5 border-t border-hairline pt-3 text-sm font-semibold text-ink">{sessions.map((session, index) => <p key={index}>{formatClinicTime(session.startTime)}–{formatClinicTime(session.endTime)}</p>)}</div>
            {method === "APPOINTMENT" ? <p className="mt-2 text-xs text-ink-soft">{duration}-minute appointments · confirmed when booked</p> : method === "SCHEDULE" ? <p className="mt-2 text-xs text-ink-soft">Queue registration from {formatClinicTime(registrationOpens)}</p> : null}
            <p className="mt-4 border-t border-hairline pt-3 text-xs leading-5 text-ink-soft">Repeats weekly from {formatLongDate(effectiveFrom)}{effectiveUntil ? ` through ${formatLongDate(effectiveUntil)}` : " onward"}.</p>
            {!isActive ? <p className="mt-2 text-xs font-semibold text-ink-soft">Online booking is turned off.</p> : null}
          </aside>
        </fieldset>
      </form>}
    </FormDialog>
  );
}
