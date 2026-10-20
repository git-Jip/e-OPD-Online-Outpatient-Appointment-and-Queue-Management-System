import { prisma } from "../config/prisma.js";
import { offlineHistoryQuerySchema } from "../common/validators/offlineDiagnosisSchemas.js";
import { createOfflineDiagnosisService, evaluateOfflineDiagnosisDraft } from "../services/offlineDiagnosisService.js";
import { evaluateOfflineClinicalHistory } from "../services/offlineHistoryFinalizationService.js";
import { evaluateOfflineBillDraft, evaluateOfflineCashCapture } from "../services/offlineCashApplicationService.js";

export function createOfflineDiagnosisControllers(options = {}) {
  const service = createOfflineDiagnosisService({ database: prisma,
    adapters: { "queue.history": evaluateOfflineClinicalHistory,
      "diagnosis.draft": evaluateOfflineDiagnosisDraft,
      "bill.draft": evaluateOfflineBillDraft, "cash.capture": evaluateOfflineCashCapture }, ...options });
  return {
    list: async (req, res) => {
      offlineHistoryQuerySchema.parse(req.query);
      res.json({ histories: await service.list(req.auth) });
    },
    create: async (req, res) => res.status(201).json(await service.create(req.auth, req.params.historyId, req.body)),
  };
}
