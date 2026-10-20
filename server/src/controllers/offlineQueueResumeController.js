import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { offlineQueueResumeQuerySchema } from "../common/validators/offlineQueueResumeSchemas.js";
import { createOfflineQueueResumeService } from "../services/offlineQueueResumeService.js";

export function createOfflineQueueResumeControllers({ database = prisma, clock,
  service = createOfflineQueueResumeService({ database, clock }) } = {}) {
  return {
    proposal: async (req, res) => {
      const actionId = z.uuid().parse(req.params.actionId);
      const { deviceId } = offlineQueueResumeQuerySchema.parse(req.query);
      res.json(await service.proposal(req.auth, { deviceId, actionId }));
    },
    confirm: async (req, res) => res.json(await service.confirm(req.auth, req.body)),
  };
}
