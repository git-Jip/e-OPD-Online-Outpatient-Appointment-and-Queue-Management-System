import { formatLongDate } from "../../utils/date.js";
import { getHospitalDateText } from "../../utils/appointmentCheckInWindow.js";
import { formatClinicDay, formatClinicTime } from "../../utils/weeklySchedule.js";

function effectiveDateLabel(session, today) {
  if (session.effectiveFrom > today) {
    return `From ${formatLongDate(session.effectiveFrom)}${session.effectiveUntil ? ` through ${formatLongDate(session.effectiveUntil)}` : ""}`;
  }
  return session.effectiveUntil ? `Until ${formatLongDate(session.effectiveUntil)}` : "";
}

function ConsultationHours({ method, groups }) {
  const isQueue = method === "SCHEDULE";
  const label = isQueue ? "By schedule" : "By appointment";
  const headingId = isQueue ? "doctor-schedule-hours" : "doctor-appointment-hours";
  const today = getHospitalDateText();

  return (
    <section aria-labelledby={headingId} className="overflow-hidden rounded-xl border border-hairline">
      <div className="border-b border-hairline bg-canvas-soft/60 px-4 py-4">
        <h3 id={headingId} className="text-base font-semibold text-ink">{label}</h3>
        <p className="mt-1 text-sm leading-6 text-ink-soft">
          {isQueue
            ? "Join the queue on the clinic day. Queue order follows registration and priority rules."
            : "Choose an available time within these hours. Your appointment is booked immediately."}
        </p>
      </div>
      {groups?.length ? (
        <div className="divide-y divide-hairline px-4">
          {groups.map((group) => (
            <div key={group.dayOfWeek} className="grid gap-2 py-4 sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:gap-4">
              <p className="text-sm font-semibold text-ink">{formatClinicDay(group.dayOfWeek)}</p>
              <div className="space-y-3">
                {(group.sessions?.length ? group.sessions : [group]).map((session, index) => {
                  const openingTime = session.bookingOpensAt || group.bookingOpensAt;
                  const dateLabel = effectiveDateLabel(session, today);
                  return (
                    <div key={index}>
                      <p className="text-sm font-semibold text-ink">
                        {session.startTime && session.endTime
                          ? `${formatClinicTime(session.startTime)}–${formatClinicTime(session.endTime)}`
                          : "Clinic hours not published"}
                      </p>
                      {isQueue && openingTime ? (
                        <p className="mt-1 text-xs text-ink-soft">Registration opens at {formatClinicTime(openingTime) === "12:00 AM" ? "midnight" : formatClinicTime(openingTime)}</p>
                      ) : !isQueue && session.slotDurationMinutes ? (
                        <p className="mt-1 text-xs text-ink-soft">{session.slotDurationMinutes}-minute visits</p>
                      ) : null}
                      {dateLabel ? <p className="mt-1 text-xs text-ink-soft">{dateLabel}</p> : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="px-4 py-4 text-sm text-ink-soft">
          {isQueue ? "No by-schedule clinic days are published." : "No appointment days are published."}
        </p>
      )}
    </section>
  );
}

export function DoctorConsultationSchedule({ doctor }) {
  const methods = doctor.methods ?? [];
  return (
    <div>
      <h2 className="text-xl font-semibold text-ink">Consultation days and hours</h2>
      <div className="mt-4 space-y-4">
        {methods.includes("SCHEDULE") ? <ConsultationHours method="SCHEDULE" groups={doctor.clinicSchedule} /> : null}
        {methods.includes("APPOINTMENT") ? <ConsultationHours method="APPOINTMENT" groups={doctor.appointmentSchedule} /> : null}
        {!methods.length ? <p className="text-sm text-ink-soft">No clinic hours are currently published.</p> : null}
      </div>
    </div>
  );
}
