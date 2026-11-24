import { useEffect, useId, useRef, useState } from "react";
import { getDoctorMonthlyAvailability } from "../../services/patientService.js";
import { getApiError } from "../../services/api.js";
import { formatLongDate, getHospitalDateText } from "../../utils/date.js";

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function AppointmentDatePicker({ doctorId, value, minDate = "", onChange, disabled, bookedDates, isDateSelectable, dateLabel, dateHint }) {
  const isBookedDateFilter = bookedDates !== undefined;
  const usesLocalDates = isBookedDateFilter || Boolean(isDateSelectable);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => (value || minDate || getHospitalDateText()).slice(0, 7));
  const [snapshot, setSnapshot] = useState({ key: "", dates: [], error: "" });
  const [revision, setRevision] = useState(0);
  const wrapperRef = useRef(null);
  const triggerRef = useRef(null);
  const dialogRef = useRef(null);
  const dialogId = useId();
  const requestKey = `${doctorId}:${month}:${revision}`;
  const loading = !usesLocalDates && snapshot.key !== requestKey;
  const bookedDateHint = dateHint ?? (isBookedDateFilter && [...bookedDates].some((date) => date.startsWith(month))
    ? "Only dates with booked appointments can be selected."
    : "No booked appointments this month.");
  const [year, monthNumber] = month.split("-").map(Number);
  const firstWeekday = new Date(year, monthNumber - 1, 1).getDay();
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  const selectableDates = bookedDates ?? (isDateSelectable
    ? new Set(Array.from({ length: daysInMonth }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`)
      .filter(date => date >= minDate && isDateSelectable(date)))
    : new Set(snapshot.key === requestKey ? snapshot.dates : []));

  useEffect(() => {
    if (usesLocalDates || !open || disabled || !doctorId) return undefined;
    let active = true;
    getDoctorMonthlyAvailability(doctorId, month)
      .then((result) => {
        if (active) setSnapshot({ key: requestKey, error: "", dates: (result.days ?? [])
          .filter((day) => day.date >= minDate && day.appointmentTimes?.length > 0)
          .map((day) => day.date) });
      })
      .catch((error) => {
        if (active) setSnapshot({ key: requestKey, dates: [], error: getApiError(error) });
      });
    return () => { active = false; };
  }, [usesLocalDates, open, disabled, doctorId, month, requestKey, minDate]);

  useEffect(() => {
    if (!open) return undefined;
    dialogRef.current?.focus();
    function closeOutside(event) {
      if (!wrapperRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  function changeMonth(offset) {
    const next = new Date(year, monthNumber - 1 + offset, 1);
    setMonth(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`);
  }

  return (
    <div ref={wrapperRef} className={`relative ${isBookedDateFilter ? "mt-1.5" : "mt-2"}`}>
      <button
        ref={triggerRef} type="button" disabled={disabled} aria-label={dateLabel ?? (isBookedDateFilter ? "Appointment date" : "Visit date")}
        data-value={value}
        aria-haspopup="dialog" aria-expanded={open && !disabled} aria-controls={open && !disabled ? dialogId : undefined}
        className={`aesthetic-input flex items-center justify-between gap-2 text-left disabled:opacity-60 ${isBookedDateFilter ? "py-2 text-sm font-medium" : ""}`}
        onClick={() => {
          setMonth((value || minDate || getHospitalDateText()).slice(0, 7));
          if (!usesLocalDates) setRevision((current) => current + 1);
          setOpen((current) => !current);
        }}
      >
        <span className="truncate">{disabled && !usesLocalDates ? "Select a doctor first" : value ? formatLongDate(value) : dateLabel ? `Select ${dateLabel.toLowerCase()}` : "Select appointment date"}</span>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-4 w-4 shrink-0"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 11h18" /></svg>
      </button>
      {!isBookedDateFilter ? <input type="hidden" name="appointmentDate" value={value} /> : null}
      {open && !disabled ? (
        <div
          ref={dialogRef} id={dialogId} role="dialog" aria-label={dateLabel ? `Choose ${dateLabel.toLowerCase()}` : "Choose appointment date"} tabIndex={-1}
          className={`absolute top-full z-40 mt-2 w-80 max-w-[calc(100vw-3rem)] rounded-xl border border-hairline bg-white p-4 shadow-lg focus:outline-none ${isBookedDateFilter ? "left-0 sm:left-auto sm:right-0" : "right-0"}`}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault(); event.stopPropagation(); setOpen(false); triggerRef.current?.focus();
            }
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <button type="button" aria-label="Previous month" disabled={!isBookedDateFilter && month <= minDate.slice(0, 7)} onClick={() => changeMonth(-1)} className="quiet-action grid h-8 w-8 place-items-center disabled:opacity-30">‹</button>
            <p aria-live="polite" className="text-sm font-semibold text-ink">{new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric" }).format(new Date(year, monthNumber - 1, 1))}</p>
            <button type="button" aria-label="Next month" onClick={() => changeMonth(1)} className="quiet-action grid h-8 w-8 place-items-center">›</button>
          </div>
          <div className="mt-3 grid grid-cols-7 gap-1 text-center" aria-busy={loading}>
            {weekdays.map((day) => <span key={day} className="py-1 text-xs text-ink-soft">{day}</span>)}
            {Array.from({ length: firstWeekday }, (_, index) => <span key={`blank-${index}`} />)}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const date = `${month}-${String(index + 1).padStart(2, "0")}`;
              const available = date >= minDate && selectableDates.has(date);
              const selected = available && value === date;
              return <button
                key={date} type="button" data-date={date} aria-label={formatLongDate(date)} aria-pressed={selected}
                disabled={!available} className={`h-9 rounded-lg text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${selected ? "bg-brand-800 text-white" : available ? "text-ink hover:bg-canvas-soft" : "cursor-not-allowed text-neutral-300"}`}
                onClick={() => {
                  if (!available) return;
                  onChange({ target: { name: "appointmentDate", value: date } });
                  setOpen(false); triggerRef.current?.focus();
                }}
              >{index + 1}</button>;
            })}
          </div>
          <div className="mt-3 border-t border-hairline pt-3 text-xs leading-5 text-ink-soft" role="status">
            {isDateSelectable ? selectableDates.size ? dateHint : "No clinic dates available this month." : isBookedDateFilter ? bookedDateHint : loading ? "Checking appointment dates..." : snapshot.error ? (
              <><p className="text-danger-700">{snapshot.error}</p><button type="button" className="mt-1 font-medium text-brand-800 underline" onClick={() => setRevision((current) => current + 1)}>Try again</button></>
            ) : selectableDates.size ? "Only dates with available appointment times can be selected." : "No appointment openings this month. Check the next month."}
          </div>
        </div>
      ) : null}
    </div>
  );
}
