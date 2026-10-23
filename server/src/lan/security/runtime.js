import { createLocalAccess } from "./access.js";
import { createAccessClock } from "./clock.js";
import { readSigner, readVerificationKeys, readStorageKeys } from "./keyFiles.js";
import { createSnapshotStore } from "../preparation/store.js";
import { createPreparationRouter } from "../preparation/routes.js";
import { createLocalCheckpointFeed } from "../preparation/feed.js";
import { createPreparationRefresh } from "../preparation/refresh.js";
import { randomUUID } from "node:crypto";
import { createLocalAuthorityLifecycle } from "../authority/lifecycle.js";
import { createLocalTakeover } from "../authority/takeover.js";
import { createLocalInvalidation } from "../authority/invalidation.js";
import { createOutageSupervisor } from "../connection/supervisor.js";
import { createCloudExchange } from "../connection/exchange.js";
import { WRITER_COVERAGE_HASH } from "../../clinic-outage/writerCoverage.js";
import { createLocalQueue } from "../queue/service.js";
import { createQueueRouter } from "../queue/routes.js";
import { attachQueueRealtime } from "../queue/realtime.js";
import { createSyncSender } from "../sync/sender.js";
import { createLocalHandover } from "../authority/handover.js";

export async function createLocalSecurity(database, config) {
  const signer = await readSigner(config.signerPath), cloudKeys = await readVerificationKeys(config.cloudKeysPath);
  const storage = await readStorageKeys(config.storageKeysPath), clock = createAccessClock();
  const identity = { id: config.serverId, signer, origin: config.origin };
  const store = createSnapshotStore({ identity, cloudKeys, storage, clock, clinicalEnabled: Boolean(config.controller && config.queue) });
  const exchange = path => async input => {
      const response = await fetch(`${config.cloudOrigin}/api/clinic-outage/v1/${path}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
        redirect: "error", signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) throw new Error("Online preparation refused.");
      const chunks = []; let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > 52494336) throw new Error("Preparation exceeds configured bound.");
        chunks.push(chunk);
      }
      return JSON.parse(Buffer.concat(chunks));
    };
  const access = createLocalAccess({ database: database.prisma, identity, cloudKeys, clock,
    exchange: exchange("handoffs/redeem"),
    importSnapshot: (tx, snapshot, cap) => store.importInitial(tx, snapshot, cap),
  });
  const feed = createLocalCheckpointFeed({ database: database.prisma, identity, cloudKeys, clock, store });
  const refresh = createPreparationRefresh({ access, feed, identity, clock, exchange: exchange("checkpoints/read") });
  let supervisor, sender, lifecycle, queue, queueService, closeRealtime, handover;
  if (config.controller) {
    const options = { database: database.prisma, identity, cloudKeys, clock, store, bootId: randomUUID(), coverageHash: WRITER_COVERAGE_HASH,
      isAlive: () => database.isAlive() };
    lifecycle = createLocalAuthorityLifecycle(options); await lifecycle.initialize();
    const takeover = createLocalTakeover(options);
    if (config.queue) {
      await database.prisma.$queryRaw`SELECT s.revision, v."encryptedDetails", v."diagnosisVersion", e.version, c."payloadHash",
        d."encryptedContent", f."diagnosisHash", r.version, h."encryptedPatient", b.version, n."encryptedSnapshot", p."receiptSeriesKey"
        FROM "LocalQueueState" s LEFT JOIN "LocalClinicVisit" v ON false
        LEFT JOIN "LocalQueueEntry" e ON false LEFT JOIN "LocalQueueCommand" c ON false
        LEFT JOIN "LocalDiagnosisRevision" d ON false LEFT JOIN "LocalVisitCompletion" f ON false
        LEFT JOIN "LocalRegistrationDraft" r ON false LEFT JOIN "LocalRegistrationDraftRevision" h ON false
        LEFT JOIN "LocalBill" b ON false LEFT JOIN "LocalBillRevision" n ON false LEFT JOIN "LocalCashCapture" p ON false LIMIT 0`;
      queueService = createLocalQueue({ ...options, access, takeover, storage });
      queue = createQueueRouter({ origin: config.origin, queue: queueService });
      sender = createSyncSender({ ...options, storage, exchange: createCloudExchange(config.cloudOrigin, fetch, { sync: true }) });
      sender.start();
    }
    const controlExchange = createCloudExchange(config.cloudOrigin);
    if (config.queue) handover = createLocalHandover({ ...options, exchange: controlExchange });
    supervisor = createOutageSupervisor({ ...options, lifecycle, takeover, invalidate: createLocalInvalidation(options), feed, handover,
      exchange: controlExchange });
    supervisor.start();
  }
  const timer = setInterval(() => { try { clock.now(); } catch { /* Remains locked until a fresh online anchor. */ } }, 1000);
  timer.unref();
  return { access, queue, preparation: createPreparationRouter({ access, store, refresh, lifecycle, handover, origin: config.origin }), cloudKeys, storage, clock,
    attachRealtime(server) { if (queueService) closeRealtime = attachQueueRealtime(server, { access, queue: queueService, origin: config.origin, isAlive: () => database.isAlive() }); },
    async close() { closeRealtime?.(); supervisor?.close(); clearInterval(timer); clock.invalidate(); await sender?.close(); } };
}
