import { z } from "zod";
import { getBusinessDateText } from "../common/utils/date.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";
import { resolveOfflineGrantWindow } from "./offlineGrantService.js";
import { authorizeOfflinePersonnel, offlineFailure } from "./offlinePersonnelService.js";

const requestSchema = z.object({ clinicWindowId: z.uuid() }).strict();

export async function ensurePreparationQueueSession(database, auth, body, now = new Date()) {
  const { clinicWindowId } = requestSchema.parse(body);
  return runSerializableTransaction(database, async (tx) => {
    const context = await authorizeOfflinePersonnel(tx, auth, now);
    if (context.role !== "DOCTOR_SECRETARY") {
      offlineFailure("OFFLINE_ROLE_NOT_ALLOWED", "Only the assigned secretary can prepare a clinic queue.");
    }
    // Preparation may precede the first patient, but it still needs today's
    // real clinic window and cannot cover a cancelled or unavailable interval.
    await resolveOfflineGrantWindow(tx, context, { clinicWindowId, queueSessionId: null }, now,
      { allowMissingSecretaryQueue: true });
    const clinicDate = getBusinessDateText(now);
    const queueDate = new Date(`${clinicDate}T00:00:00Z`);
    const session = await tx.queueSession.upsert({
      where: { doctorId_queueDate: { doctorId: context.doctorId, queueDate } },
      update: {},
      create: { doctorId: context.doctorId, queueDate, openedById: context.userId },
    });
    // Upsert must never reopen a manually paused or previously closed queue.
    if (session.status !== "OPEN") {
      offlineFailure("OFFLINE_QUEUE_UNAVAILABLE", "This clinic queue is not open for offline preparation.", 409);
    }
    return { queueSessionId: session.id };
  });
}
