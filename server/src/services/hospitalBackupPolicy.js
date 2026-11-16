import { getBusinessDateText } from "../common/utils/date.js";

export const backupIntervalMs = 30 * 60 * 1000;
export const backupOverdueMs = 60 * 60 * 1000;
export const backupRetryDelaysMs = [5 * 60 * 1000, 10 * 60 * 1000];
const dayMs = 24 * 60 * 60 * 1000;

export function hospitalBackupSlot(now) {
  return new Date(Math.floor(now.getTime() / backupIntervalMs) * backupIntervalMs);
}

function monthNumber(dateText) {
  const [year, month] = dateText.split("-").map(Number);
  return year * 12 + month - 1;
}

export function keptHospitalBackupIds(copies, now) {
  const ordered = [...copies].sort((a, b) => b.capturedAt - a.capturedAt);
  const keep = new Set(ordered.length ? [ordered[0].snapshotId] : []);
  const days = new Set();
  const months = new Set();
  const currentMonth = monthNumber(getBusinessDateText(now));
  for (const copy of ordered) {
    const age = now - copy.capturedAt;
    const day = getBusinessDateText(copy.capturedAt);
    const month = monthNumber(day);
    const daily = age < 30 * dayMs && !days.has(day);
    const monthly = month >= currentMonth - 3 && month < currentMonth && !months.has(month);
    if (age < 7 * dayMs || daily || monthly) keep.add(copy.snapshotId);
    days.add(day);
    months.add(month);
  }
  return keep;
}

export function expiredIncompleteBackup(run, now) {
  return now - run.scheduledAt >= 7 * dayMs;
}
