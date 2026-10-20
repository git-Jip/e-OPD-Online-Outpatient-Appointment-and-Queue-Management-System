import { getBusinessDateText } from "../common/utils/date.js";
import { authorizeOfflinePersonnel, offlineFailure } from "./offlinePersonnelService.js";
import { buildDayWindows } from "./doctorService.js";

const days = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
export async function offlinePreparationOptions(database, auth, now = new Date()) {
  return database.$transaction(async (tx) => {
    const context = await authorizeOfflinePersonnel(tx, auth, now);
    const clinicDate = getBusinessDateText(now);
    if (!context.doctorId) return { role: context.role, clinicDate, doctorId: null, queueSessionId: null, windows: [] };
    const date = new Date(`${clinicDate}T00:00:00Z`);
    const schedules = await tx.doctorSchedule.findMany({ where: { doctorId: context.doctorId, dayOfWeek: days[date.getUTCDay()],
      isActive: true, effectiveFrom: { lte: date }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: date } }] }, take: 101 });
    const exceptions = await tx.scheduleException.findMany({ where: { doctorId: context.doctorId, exceptionDate: date }, take: 101 });
    if (schedules.length > 100 || exceptions.length > 100) offlineFailure("OFFLINE_SNAPSHOT_TOO_LARGE", "Too many clinic windows to prepare offline.", 413);
    const windows = (buildDayWindows(schedules, exceptions, date) ?? []).map((w) => ({
      id: w.scheduleId ?? exceptions.find((e) => e.type === "AVAILABLE_OVERRIDE" && e.startTime === w.startTime && e.endTime === w.endTime)?.id,
      startTime: w.startTime, endTime: w.endTime,
    })).filter((w) => w.id && new Date(`${clinicDate}T${w.endTime}:00+08:00`) > now);
    const queue = await tx.queueSession.findUnique({ where: { doctorId_queueDate: { doctorId: context.doctorId, queueDate: date } }, select: { id: true, status: true } });
    return { role: context.role, doctorId: context.doctorId, clinicDate,
      queueSessionId: queue?.status === "OPEN" ? queue.id : null, windows };
  });
}
