import { offlineKeys } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { createOfflineCaptureService } from "../services/offlineCaptureService.js";
import { applyOfflineRegistration } from "../services/offlineRegistrationService.js";
import { evaluateOfflineDiagnosisDraft } from "../services/offlineDiagnosisService.js";
import { evaluateOfflineClinicalHistory } from "../services/offlineHistoryFinalizationService.js";
import { evaluateOfflineBillDraft, evaluateOfflineCashCapture } from "../services/offlineCashApplicationService.js";

export function createOfflineCaptureControllers(options = {}) {
  const service = createOfflineCaptureService({ database: prisma, keys: offlineKeys, ...options,
    adapters: { "patient.registration": applyOfflineRegistration, "queue.history": evaluateOfflineClinicalHistory,
      "diagnosis.draft": evaluateOfflineDiagnosisDraft, "bill.draft": evaluateOfflineBillDraft,
      "cash.capture": evaluateOfflineCashCapture, ...options.adapters } });
  return {
    receive: async (req, res) => res.json(await service.receive(req.auth, req.body)),
    status: async (req, res) => res.json(await service.status(req.auth, { deviceId: req.query.deviceId, actionId: req.params.actionId })),
  };
}
