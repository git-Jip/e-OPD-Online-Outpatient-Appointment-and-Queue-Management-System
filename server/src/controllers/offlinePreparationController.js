import { offlineKeys } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { isOfflineClinicReleaseEnabled } from "../config/offlineClinic.js";
import { createOfflineDeviceService } from "../services/offlineDeviceService.js";
import { createOfflinePreparationService } from "../services/offlinePreparationService.js";
import { createOfflineRecoveryService } from "../services/offlineRecoveryService.js";
import { offlineFailure } from "../services/offlinePersonnelService.js";
import { projectOfflineDataset } from "../services/offlineSnapshotService.js";
import { offlinePreparationOptions } from "../services/offlinePreparationOptionsService.js";
import { ensurePreparationQueueSession } from "../services/offlinePreparationQueueService.js";
import { searchOfflinePatientCandidates } from "../services/offlinePatientSelectionService.js";

export function createOfflineControllers({ database = prisma, keys = offlineKeys, clock,
  releaseEnabled = isOfflineClinicReleaseEnabled, projectDataset = projectOfflineDataset } = {}) {
  function preparationKeysAvailable() {
    return Boolean(keys.signing?.keys[keys.signing.activeKid]?.privateKey
      && keys.recovery?.keys[keys.recovery.activeKid]?.privateKey);
  }
  function requirePreparation() {
    if (!releaseEnabled()) offlineFailure("OFFLINE_PREPARATION_DISABLED", "New offline preparation is disabled.", 503);
    if (!preparationKeysAvailable()) {
      offlineFailure("OFFLINE_KEYS_UNAVAILABLE", "Offline signing and recovery keys are unavailable.", 503);
    }
  }
  const dependencies = { database, keys, clock, requirePreparation };
  const devices = createOfflineDeviceService(dependencies);
  const preparation = createOfflinePreparationService({ ...dependencies, projectDataset });
  const recovery = createOfflineRecoveryService(dependencies);
  return {
    preparationAvailable: () => Boolean(releaseEnabled() && projectDataset && preparationKeysAvailable()),
    publicKeys: (_req, res) => {
      if (!keys.signing || !keys.recovery) offlineFailure("OFFLINE_KEYS_UNAVAILABLE", "Offline public keys are unavailable.", 503);
      res.json({ v: 1, signing: Object.fromEntries(Object.entries(keys.signing.keys).map(([id, key]) => [id, key.jwk])),
        recovery: { kid: keys.recovery.activeKid, publicKey: keys.recovery.keys[keys.recovery.activeKid].jwk } });
    },
    deviceChallenge: async (req, res) => res.json(await devices.challenge(req.auth, req.body)),
    enrollDevice: async (req, res) => res.json(await devices.enroll(req.auth, req.body)),
    deviceStatus: async (req, res) => res.json(await devices.status(req.auth, req.params.deviceId)),
    abandonVault: async (req, res) => res.json(await devices.abandon(req.auth, req.params.vaultId, req.body)),
    drainAccess: async (req, res) => res.json(await devices.status(req.auth, req.params.deviceId, { recovery: true })),
    preparationOptions: async (req, res) => { requirePreparation(); res.json(await offlinePreparationOptions(database, req.auth, clock?.())); },
    patientCandidates: async (req, res) => { requirePreparation();
      res.json({ patients: await searchOfflinePatientCandidates(database, req.auth, req.body, clock?.()) }); },
    ensurePreparationQueueSession: async (req, res) => { requirePreparation();
      res.json(await ensurePreparationQueueSession(database, req.auth, req.body, clock?.())); },
    escrow: async (req, res) => res.json(await recovery.escrow(req.auth, req.body)),
    prepare: async (req, res) => res.json(await preparation.prepare(req.auth, req.body)),
    activate: async (req, res) => res.json(await preparation.activate(req.auth, req.params.preparationId, req.body)),
    recoveryChallenge: async (req, res) => res.json(await recovery.challenge(req.auth, req.params.vaultId, req.body)),
    recover: async (req, res) => res.json(await recovery.recover(req.auth, req.params.vaultId, req.body)),
  };
}
