import { z } from "zod";
import { MIN_PRIORITY_INTERVAL, MAX_PRIORITY_INTERVAL } from "../../../shared/queueOrder.js";
import { requestAuditContext } from "../services/auditService.js";
import { updateQueuePriorityInterval } from "../services/queuePrioritySettingsService.js";

const interval = z.number().int().min(MIN_PRIORITY_INTERVAL).max(MAX_PRIORITY_INTERVAL);
export const queuePrioritySettingsSchema = z.object({ priorityInterval: interval, expectedPriorityInterval: interval }).strict();

export async function saveQueuePrioritySettings(req, res) {
  const settings = await updateQueuePriorityInterval(requestAuditContext(req), queuePrioritySettingsSchema.parse(req.body));
  res.json({ message: "Priority interval updated.", ...settings });
}
