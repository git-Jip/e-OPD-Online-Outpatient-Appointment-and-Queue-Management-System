import { createCloudPreparationRouter } from "./router.js";
import { createCloudAccess } from "./access.js";
import { createSnapshotProvider } from "./snapshotProvider.js";
import { createCloudCheckpointFeed } from "./checkpoints.js";
import { authenticate, authenticateMfaIdentity, requireReverification } from "../middleware/auth.js";
import { requireActiveClerkSession } from "../security/clerkSessionStatus.js";
import { prisma } from "../config/prisma.js";
import { readSigner, readStorageKeys } from "../lan/security/keyFiles.js";
import { withPreparationBarrier } from "./barrier.js";
import { createScopeActivation } from "./activation.js";
import { env } from "../config/env.js";
import { createCloudControl } from "./control.js";
import { createCloudAuthority } from "./authority.js";
import { createCloudArming } from "./arming.js";
import { qualifyWriterCoverage, WRITER_COVERAGE_HASH } from "./writerCoverage.js";
import { writerBarrier } from "./barrier.js";
import { pausedClinic } from "./authority.js";
import { createCloudSync } from "./sync.js";
import { createCloudSyncRouter } from "./syncRouter.js";
import { createCloudApplication } from "./application/coordinator.js";
import { createRegistrationReview } from "./application/registrationReview.js";
import { createCloudHandover } from "./handover.js";
import { publishDataChanged } from "../realtime.js";
import { createReconciliation } from "./reconciliation/service.js";

export const clinicSyncRouter = createCloudSyncRouter({
  enabled: () => process.env.CLINIC_OUTAGE_PREPARATION === "enabled" && process.env.EOPD_APPLICATION_MFA_RELEASE === "enabled" &&
    process.env.CLINIC_OUTAGE_CONTROLLER === "enabled" && process.env.CLINIC_OUTAGE_WRITERS === "enabled" && process.env.CLINIC_OUTAGE_QUEUE === "foundation",
  serviceFactory: async () => {
    const storage = await readStorageKeys(process.env.CLINIC_OUTAGE_STORAGE_KEYS_PATH);
    return createCloudSync({ database: prisma, signer: await readSigner(process.env.CLINIC_OUTAGE_SIGNER_PATH), storage,
      onStored: createCloudApplication({ database: prisma, storage }) });
  },
});

export const clinicPreparationRouter = createCloudPreparationRouter({
  enabled: () => process.env.CLINIC_OUTAGE_PREPARATION === "enabled" && process.env.EOPD_APPLICATION_MFA_RELEASE === "enabled",
  authenticate: authenticateMfaIdentity,
  reviewAuthenticate: authenticate,
  recentProof: requireReverification,
  serviceFactory: async req => {
    const signer = await readSigner(process.env.CLINIC_OUTAGE_SIGNER_PATH);
    const storage = await readStorageKeys(process.env.CLINIC_OUTAGE_STORAGE_KEYS_PATH);
    const buildSnapshot = createSnapshotProvider({ signer, storage });
    const controllerEnabled = process.env.CLINIC_OUTAGE_CONTROLLER === "enabled" && process.env.CLINIC_OUTAGE_WRITERS === "enabled";
    const globalGuard = async tx => { await writerBarrier(tx); await qualifyWriterCoverage(tx); };
    const authority = {
      prepareTransaction: work => withPreparationBarrier(env.DATABASE_URL, work),
      activateScope: controllerEnabled ? createScopeActivation() : async (tx, scope) => {
        if (await tx.lanScopeFence.findUnique({ where: { scopeId: scope.id } })) throw pausedClinic("Prepared ownership requires the configured controller.");
      },
    };
    return { ...createCloudAccess({ database: prisma, signer, buildSnapshot,
      ...authority, clinicalAccess: controllerEnabled && process.env.CLINIC_OUTAGE_QUEUE === "foundation",
      liveSession: actor => requireActiveClerkSession({ ...actor, localUserId: actor.userId, request: req }) }),
      control: controllerEnabled ? createCloudControl({ database: prisma, signer, coverageHash: WRITER_COVERAGE_HASH,
        authority: createCloudAuthority({ database: prisma, signer, buildSnapshot, globalGuard }),
        arm: createCloudArming({ database: prisma, signer, buildSnapshot, globalGuard, coverageHash: WRITER_COVERAGE_HASH }) }) : null,
      registrationReview: controllerEnabled && process.env.CLINIC_OUTAGE_QUEUE === "foundation" ? createRegistrationReview({ database: prisma, storage }) : null,
      handover: controllerEnabled && process.env.CLINIC_OUTAGE_QUEUE === "foundation" ? createCloudHandover({ database: prisma, signer, storage,
        coverageHash: WRITER_COVERAGE_HASH, qualify: qualifyWriterCoverage, onCommitted: publishDataChanged }) : null,
      reconciliation: controllerEnabled && process.env.CLINIC_OUTAGE_QUEUE === "foundation" ? createReconciliation({ database: prisma, storage,
        onChanged: createCloudApplication({ database: prisma, storage }) }) : null,
      readCheckpoints: createCloudCheckpointFeed({ database: prisma, signer, buildSnapshot }) };
  },
});
