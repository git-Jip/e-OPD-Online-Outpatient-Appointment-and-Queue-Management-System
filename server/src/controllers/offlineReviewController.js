import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { offlineReviewDetailQuerySchema, offlineReviewResolutionSchema } from "../common/validators/offlineReviewSchemas.js";
import { createOfflineReviewService } from "../services/offlineReviewService.js";
import { resolveOfflineRegistration } from "../services/offlineRegistrationService.js";
import { resolveOfflineDomainReview } from "../services/offlineDomainReviewService.js";

export function createOfflineReviewControllers({ database = prisma, clock, service = createOfflineReviewService({ database, clock }) } = {}) {
  return {
    list: async (req, res) => res.json(await service.list(req.auth, req.query)),
    detail: async (req, res) => {
      const actionId = z.uuid().parse(req.params.actionId);
      const { deviceId } = offlineReviewDetailQuerySchema.parse(req.query);
      res.json(await service.detail(req.auth, { deviceId, actionId }));
    },
    resolve: async (req, res) => {
      const actionId = z.uuid().parse(req.params.actionId);
      const input = offlineReviewResolutionSchema.parse(req.body);
      if (["EXISTING_PATIENT", "DIFFERENT_PERSON"].includes(input.decision.type)) {
        const resolution = input.decision.type === "EXISTING_PATIENT"
          ? { decision: "EXISTING_PATIENT", existingPatientId: input.decision.existingPatientId }
          : { decision: "DIFFERENT_PERSON" };
        res.json(await resolveOfflineRegistration(database, req.auth, { deviceId: input.deviceId,
          actionId, resolutionId: input.resolutionId,
          expectedReceiptUpdatedAt: input.expectedReceiptUpdatedAt, resolution }, { clock }));
      } else {
        res.json(await resolveOfflineDomainReview(database, req.auth, { ...input, actionId }, { clock }));
      }
    },
  };
}
