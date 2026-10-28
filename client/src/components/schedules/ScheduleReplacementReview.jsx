import { formatLongDate } from "../../utils/date.js";
import { clinicDays, clinicMethodLabel, formatClinicDay, formatClinicTime } from "../../utils/weeklySchedule.js";

export function ScheduleReplacementReview({ preview, headingRef }) {
  const days = clinicDays.filter((day) => preview.drafts.some((draft) => draft.dayOfWeek === day));
  const affectedDays = days.filter((day) => preview.schedules.some((schedule) => schedule.dayOfWeek === day));
  const first = preview.drafts[0];

  return (
    <div>
      <h3 ref={headingRef} tabIndex={-1} className="text-base font-semibold text-ink">
        {preview.changed ? "The saved clinic hours have changed. Please review them again." : `You already have clinic hours on ${affectedDays.map(formatClinicDay).join(", ")}.`}
      </h3>
      <p className="mt-2 text-sm leading-6 text-ink-soft">
        Replace the existing hours with your new schedule from {formatLongDate(first.effectiveFrom)}
        {first.effectiveUntil ? ` through ${formatLongDate(first.effectiveUntil)}` : " onward"}?
        {" "}Hours outside this date range are kept.
      </p>

      <div className="mt-5 overflow-hidden rounded-xl border border-hairline">
        <div className="hidden grid-cols-[7rem_minmax(0,1fr)_minmax(0,1fr)] gap-4 border-b border-hairline bg-canvas-soft px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-soft sm:grid">
          <span>Day</span><span>Current hours</span><span>New hours</span>
        </div>
        <div className="divide-y divide-hairline">
          {days.map((day) => {
            const existing = preview.schedules.filter((schedule) => schedule.dayOfWeek === day);
            const incoming = preview.drafts.filter((draft) => draft.dayOfWeek === day);
            return (
              <section key={day} aria-label={`${formatClinicDay(day)} replacement`} className="grid gap-3 px-4 py-4 sm:grid-cols-[7rem_minmax(0,1fr)_minmax(0,1fr)] sm:gap-4">
                <h4 className="text-sm font-semibold text-ink">{formatClinicDay(day)}</h4>
                <div className="space-y-2 text-sm text-ink-soft">
                  <p className="text-xs font-semibold uppercase tracking-wide sm:hidden">Current hours</p>
                  {existing.length ? existing.map((schedule) => (
                    <div key={schedule.id}>
                      <p>{formatClinicTime(schedule.startTime)}–{formatClinicTime(schedule.endTime)}</p>
                      <p className="text-xs">{schedule.bookingMethod === "BOTH" ? "Mixed consultation types" : clinicMethodLabel(schedule.bookingMethod)}{!schedule.isActive ? " · inactive" : ""}</p>
                      <p className="mt-1 text-xs">From {formatLongDate(schedule.effectiveFrom)}{schedule.effectiveUntil ? ` through ${formatLongDate(schedule.effectiveUntil)}` : " onward"}</p>
                    </div>
                  )) : <p>No clinic hours</p>}
                </div>
                <div className="space-y-2 text-sm text-ink">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft sm:hidden">New hours</p>
                  {incoming.map((draft, index) => (
                    <div key={index}>
                      <p className="font-semibold">{formatClinicTime(draft.startTime)}–{formatClinicTime(draft.endTime)}</p>
                      <p className="text-xs text-ink-soft">{clinicMethodLabel(draft.bookingMethod)}{!draft.isActive ? " · inactive" : ""}</p>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>
      <p className="mt-4 rounded-xl border border-info-200 bg-info-50 p-3 text-sm leading-6 text-info-800">
        The new hours apply to future bookings. Existing patient appointments keep their booked dates and times.
      </p>
    </div>
  );
}
