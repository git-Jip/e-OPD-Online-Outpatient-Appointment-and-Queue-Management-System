import { getBusinessDateText } from "../common/utils/date.js";
import { buildDayWindows } from "./doctorService.js";
import { calculateOfflineAccessWindow } from "../security/offlineClinicPolicy.js";
import { offlineFailure } from "./offlinePersonnelService.js";
import { offlineDigest, signOfflineGrant } from "../security/offlineGrantCrypto.js";
import { OFFLINE_AUDIENCE, OFFLINE_ISSUER } from "../../../shared/offlineProtocol.js";

const days = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

export async function resolveOfflineGrantWindow(tx, context, input, now, { allowMissingSecretaryQueue = false } = {}) {
  if (context.role === "OPD_STAFF") {
    if (input.queueSessionId || input.clinicWindowId || input.patientIds.length) offlineFailure("OFFLINE_SCOPE_INVALID", "Patient registration drafts do not require a clinic roster.", 400);
    return calculateOfflineAccessWindow({ role: context.role, preparedAt: now });
  }
  const clinicDate = getBusinessDateText(now);
  const date = new Date(`${clinicDate}T00:00:00Z`);
  if (!input.clinicWindowId || (context.role === "DOCTOR_SECRETARY" && !input.queueSessionId && !allowMissingSecretaryQueue)) {
    offlineFailure("OFFLINE_CLINIC_WINDOW_REQUIRED", "Select an existing clinic window and the secretary's clinic queue.", 400);
  }
  if (input.queueSessionId) {
    const queue = await tx.queueSession.findUnique({ where: { id: input.queueSessionId } });
    if (!queue || queue.doctorId !== context.doctorId || queue.queueDate.getTime() !== date.getTime()
        || (context.role === "DOCTOR_SECRETARY" ? queue.status !== "OPEN" : queue.status === "CLOSED")) {
      offlineFailure("OFFLINE_QUEUE_UNAVAILABLE", "This clinic queue is unavailable for your assignment.", 409);
    }
  }
  const schedules = await tx.doctorSchedule.findMany({ where: { doctorId: context.doctorId, isActive: true,
    dayOfWeek: days[date.getUTCDay()], effectiveFrom: { lte: date }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: date } }] } });
  const exceptions = await tx.scheduleException.findMany({ where: { doctorId: context.doctorId, exceptionDate: date } });
  const windows = buildDayWindows(schedules, exceptions, date) ?? [];
  const override = exceptions.find((e) => e.id === input.clinicWindowId && e.type === "AVAILABLE_OVERRIDE");
  const window = windows.find((w) => w.scheduleId === input.clinicWindowId
    || (override && w.scheduleId === null && w.startTime === override.startTime && w.endTime === override.endTime));
  if (!window) offlineFailure("OFFLINE_CLINIC_WINDOW_UNAVAILABLE", "The selected clinic window is unavailable.", 409);
  // Split around unavailable intervals. An afternoon opening cannot extend a
  // morning grant, and a scheduled break cannot silently become offline time.
  let segments = [[window.startTime, window.endTime]];
  for (const block of exceptions.filter((e) => e.type === "UNAVAILABLE")) {
    if (!block.startTime || !block.endTime) { segments = []; break; }
    segments = segments.flatMap(([start, end]) => block.endTime <= start || block.startTime >= end ? [[start, end]]
      : [...(start < block.startTime ? [[start, block.startTime]] : []), ...(end > block.endTime ? [[block.endTime, end]] : [])]);
  }
  const segment = segments.sort((a, b) => a[0].localeCompare(b[0])).find(([, end]) => new Date(`${clinicDate}T${end}:00+08:00`) > now);
  if (!segment || (now >= new Date(`${clinicDate}T${window.startTime}:00+08:00`)
      && now < new Date(`${clinicDate}T${segment[0]}:00+08:00`))) {
    offlineFailure("OFFLINE_CLINIC_DAY_ENDED", "The selected clinic window is ended or currently unavailable.", 409);
  }
  return calculateOfflineAccessWindow({ role: context.role, preparedAt: now, clinicEndsAt: new Date(`${clinicDate}T${segment[1]}:00+08:00`) });
}

export function offlineGrantPayload(grant, device, claimId) {
  return { v: 1, iss: OFFLINE_ISSUER, aud: OFFLINE_AUDIENCE,
    grantId: grant.id, preparationId: grant.preparationId, deviceId: device.id, installationId: device.installationId,
    ownerUserId: grant.ownerUserId, vaultId: grant.vaultId, keyThumbprint: offlineDigest(device.publicKey),
    role: grant.roleCode, actions: grant.allowedActionKinds, doctorId: grant.doctorId, queueSessionId: grant.queueSessionId,
    claimId, clinicDate: grant.clinicDate.toISOString().slice(0, 10), issuedAt: grant.issuedAt.toISOString(),
    expiresAt: grant.expiresAt.toISOString(), scope: grant.scope, manifestHash: grant.manifestHash, signingKeyId: grant.signingKeyId,
  };
}
export function createSignedOfflineGrant(grant, device, claimId, keys) {
  return signOfflineGrant(offlineGrantPayload(grant, device, claimId), keys);
}
