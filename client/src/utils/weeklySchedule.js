export const clinicDays = [
  "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY",
];

export function formatClinicDay(day) {
  return day.charAt(0) + day.slice(1).toLowerCase();
}

export function formatClinicTime(time) {
  if (!time) return "—";
  const [hour, minute] = time.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

export function clinicMethodLabel(method) {
  return method === "APPOINTMENT" ? "By appointment"
    : method === "SCHEDULE" ? "By schedule" : "Choose consultation type";
}

export function findClinicConflict(drafts, schedules, editingId) {
  for (const draft of drafts) {
    if (!draft.isActive) continue;
    const conflict = schedules.find((schedule) =>
      schedule.id !== editingId && schedule.isActive &&
      schedule.dayOfWeek === draft.dayOfWeek &&
      schedule.startTime < draft.endTime && schedule.endTime > draft.startTime &&
      schedule.effectiveFrom <= (draft.effectiveUntil || "9999-12-31") &&
      (schedule.effectiveUntil || "9999-12-31") >= draft.effectiveFrom,
    );
    if (conflict) {
      return `${formatClinicDay(draft.dayOfWeek)} already has clinic hours from ${formatClinicTime(conflict.startTime)} to ${formatClinicTime(conflict.endTime)} during these dates. Adjust the days, hours, or effective dates.`;
    }
  }
  return "";
}
