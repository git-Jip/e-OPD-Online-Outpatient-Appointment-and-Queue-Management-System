import { useEffect, useMemo, useState } from "react";
import { getLocalDateText } from "../../utils/date.js";

const weekdayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const defaultTimeSlots = [
  "08:00",
  "09:00",
  "10:00",
  "11:00",
  "12:00",
  "13:00",
  "14:00",
  "15:00",
  "16:00",
  "17:00",
];

function parseDateText(value) {
  const [year, month, day] = String(value).split("-").map(Number);
  return new Date(year, month - 1, day || 1);
}

function monthText(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function formatMonth(date) {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
  }).format(date);
}

function formatSelectedDate(value) {
  if (!value) return "Choose a date and time";

  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(parseDateText(value));
}

function formatTime(value) {
  const [hours, minutes] = value.split(":").map(Number);
  const period = hours >= 12 ? "PM" : "AM";
  const displayHours = hours % 12 || 12;
  return `${displayHours}:${String(minutes).padStart(2, "0")} ${period}`;
}

function ChevronIcon({ direction }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className="h-4 w-4"
    >
      <path
        d={direction === "left" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

export function AppointmentScheduler({
  date,
  time,
  minDate = getLocalDateText(),
  timeSlots = defaultTimeSlots,
  // Times that are listed but cannot be requested, as startTime -> reason
  // ("TAKEN" for a slot another patient holds). Null means "none known".
  unavailableTimes = null,
  // Dates the doctor does not take requests on. Null means "not restricted",
  // which keeps the component usable without availability data.
  selectableDates = null,
  onMonthChange,
  onDateChange,
  onTimeChange,
  onConfirm,
  onReset,
}) {
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const initialDate = parseDateText(date || minDate);
    return new Date(initialDate.getFullYear(), initialDate.getMonth(), 1);
  });

  useEffect(() => {
    onMonthChange?.(monthText(visibleMonth));
  }, [visibleMonth, onMonthChange]);

  useEffect(() => {
    if (!date) return;

    const selectedDate = parseDateText(date);
    setVisibleMonth(
      new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1),
    );
  }, [date]);

  const calendarDays = useMemo(() => {
    const year = visibleMonth.getFullYear();
    const month = visibleMonth.getMonth();
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    return Array.from({ length: 42 }, (_, index) => {
      const dayNumber = index - firstWeekday + 1;
      if (dayNumber < 1 || dayNumber > daysInMonth) return null;

      const calendarDate = new Date(year, month, dayNumber);
      return {
        dayNumber,
        value: getLocalDateText(calendarDate),
      };
    });
  }, [visibleMonth]);

  const currentTime = new Date().toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const today = getLocalDateText();
  const previousMonthDisabled = monthText(visibleMonth) <= minDate.slice(0, 7);
  const selectionComplete = Boolean(date && time);
  const openTimeCount = timeSlots.filter(
    (slot) =>
      !unavailableTimes?.get(slot) && !(date === today && slot <= currentTime),
  ).length;

  function changeMonth(offset) {
    setVisibleMonth(
      (currentMonth) =>
        new Date(
          currentMonth.getFullYear(),
          currentMonth.getMonth() + offset,
          1,
        ),
    );
  }

  function selectDate(nextDate) {
    if (nextDate < minDate) return;
    onDateChange(nextDate);
    onTimeChange("");
  }

  return (
    <section className="mt-5 overflow-hidden rounded-xl border border-hairline bg-white">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline px-5 py-4 sm:px-6">
        <div>
          <p className="text-sm font-semibold text-accent-700">
            Preferred schedule
          </p>
          <h3 className="mt-1 text-lg font-semibold text-ink">
            Choose a date and time
          </h3>
        </div>
        <span className="rounded-full border border-pending-200 bg-pending-50 px-3 py-1 text-xs font-semibold text-pending-800">
          Subject to secretary approval
        </span>
      </header>

      <div className="grid lg:grid-cols-2">
        <div className="border-b border-hairline p-4 sm:p-5 lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => changeMonth(-1)}
              disabled={previousMonthDisabled}
              aria-label="Previous month"
              className="grid h-9 w-9 place-items-center rounded-lg border border-hairline bg-white text-ink-soft transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800 disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ChevronIcon direction="left" />
            </button>
            <p className="text-sm font-semibold text-ink-soft">
              {formatMonth(visibleMonth)}
            </p>
            <button
              type="button"
              onClick={() => changeMonth(1)}
              aria-label="Next month"
              className="grid h-9 w-9 place-items-center rounded-lg border border-hairline bg-white text-ink-soft transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800"
            >
              <ChevronIcon direction="right" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-7 gap-1 text-center">
            {weekdayLabels.map((weekday) => (
              <span
                key={weekday}
                className="py-1 text-[0.7rem] font-semibold uppercase text-ink-soft"
              >
                {weekday}
              </span>
            ))}
            {calendarDays.map((calendarDay, index) => {
              if (!calendarDay) {
                return <span key={`empty-${index}`} className="h-10" />;
              }

              const isClosed =
                selectableDates !== null &&
                !selectableDates.has(calendarDay.value);
              const isPast = calendarDay.value < minDate || isClosed;
              const isSelected = calendarDay.value === date;
              const isToday = calendarDay.value === today;

              return (
                <button
                  key={calendarDay.value}
                  type="button"
                  disabled={isPast}
                  onClick={() => selectDate(calendarDay.value)}
                  aria-label={formatSelectedDate(calendarDay.value)}
                  aria-pressed={isSelected}
                  aria-current={isToday ? "date" : undefined}
                  className={`relative grid h-10 place-items-center rounded-lg text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 ${
                    isSelected
                      ? "bg-accent-cta text-white"
                      : isPast
                        ? "cursor-not-allowed text-neutral-300 line-through"
                        : "text-ink hover:bg-brand-50 hover:text-brand-800"
                  }`}
                >
                  {calendarDay.dayNumber}
                  {isToday && !isSelected ? (
                    <span className="absolute bottom-1 h-1 w-1 rounded-full bg-brand-600" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div>
            <p className="text-sm font-semibold text-ink-soft">Preferred time</p>
            <p className="mt-1 text-xs leading-5 text-ink-soft">
              Choose the time you prefer. The secretary may approve it or offer
              another available time.
            </p>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
            {timeSlots.length === 0 ? (
              <p className="col-span-full rounded-lg border border-hairline bg-canvas-soft px-3 py-4 text-sm font-semibold text-ink-soft">
                {date
                  ? "The doctor does not take appointment requests on this date."
                  : "Select a date to see the available times."}
              </p>
            ) : null}
            {timeSlots.map((slot) => {
              const blockedReason = unavailableTimes?.get(slot) ?? null;
              const isPastTime = date === today && slot <= currentTime;
              const isDisabled = !date || isPastTime || Boolean(blockedReason);
              const isSelected = slot === time;
              const blockedLabel =
                blockedReason === "TAKEN"
                  ? "already booked"
                  : blockedReason === "PAST" || isPastTime
                    ? "passed"
                    : blockedReason
                    ? "not available"
                    : "";
              const visibleStatus =
                blockedReason === "TAKEN"
                  ? "Booked"
                  : blockedReason === "PAST" || isPastTime
                    ? "Passed"
                    : blockedReason
                      ? "Unavailable"
                      : "";

              return (
                <button
                  key={slot}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => onTimeChange(slot)}
                  aria-pressed={isSelected}
                  aria-label={
                    blockedLabel
                      ? `${formatTime(slot)}, ${blockedLabel}`
                      : undefined
                  }
                  title={blockedLabel ? `This time is ${blockedLabel}.` : undefined}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 ${
                    isSelected
                      ? "border-brand-deep-700 bg-accent-cta text-white"
                      : blockedReason
                        ? "cursor-not-allowed border-hairline bg-canvas-soft text-neutral-400"
                        : isDisabled
                          ? "cursor-not-allowed border-hairline bg-canvas-soft text-neutral-300"
                          : "border-hairline bg-white text-ink hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800"
                  }`}
                >
                  <span className={visibleStatus ? "block line-through" : "block"}>
                    {formatTime(slot)}
                  </span>
                  {visibleStatus ? (
                    <span className="block text-[0.65rem] font-medium no-underline">
                      {visibleStatus}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {!date ? (
            <p className="mt-4 rounded-lg bg-canvas-soft px-3 py-2 text-xs font-semibold text-ink-soft">
              Select a date to enable preferred times.
            </p>
          ) : timeSlots.length > 0 && openTimeCount === 0 ? (
            <p className="mt-4 rounded-lg border border-pending-100 bg-pending-50 px-3 py-2 text-xs font-semibold text-pending-800">
              No times are available on this date. Select another date.
            </p>
          ) : null}
        </div>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline bg-canvas-soft px-5 py-4 sm:px-6">
        <button
          type="button"
          onClick={onReset}
          disabled={!date && !time}
          className="rounded-lg px-3 py-2 text-sm font-semibold text-ink-soft transition hover:bg-white hover:text-ink-soft disabled:cursor-not-allowed disabled:opacity-40"
        >
          Reset
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate text-xs font-semibold text-ink-soft">
            {date
              ? `${formatSelectedDate(date)}${time ? ` at ${formatTime(time)}` : ""}`
              : "Choose a date and time"}
          </p>
        </div>
        <button
          type="button"
          onClick={onConfirm}
          disabled={!selectionComplete}
          className="primary-action rounded-lg px-5 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-50"
        >
          Confirm schedule
        </button>
      </footer>
    </section>
  );
}
