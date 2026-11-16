import { newHospitalBackupId } from "./hospitalBackupService.js";
import {
  discardOlderHospitalSpool,
  localHospitalBackupBytes,
  prepareHospitalSnapshot,
  pruneLocalHospitalSnapshot,
  publishLocalHospitalSnapshot,
} from "./hospitalBackupStorage.js";
import {
  backupOverdueMs,
  backupRetryDelaysMs,
  expiredIncompleteBackup,
  hospitalBackupSlot,
  keptHospitalBackupIds,
} from "./hospitalBackupPolicy.js";

const maintenanceRetryMs = 5 * 60 * 1000;
const targets = [
  { label: "local drive", verified: "localVerifiedAt", pruned: "localPrunedAt", failure: "localFailure" },
  { label: "Backblaze B2", verified: "offsiteVerifiedAt", pruned: "offsitePrunedAt", failure: "offsiteFailure" },
];

function failureCode(error, fallback) {
  return /^B2_[A-Z_]{1,50}$/.test(error?.code ?? "") ? error.code : fallback;
}

function update(runs, run, data) {
  return runs.update({ where: { scheduledAt: run.scheduledAt }, data });
}

async function attemptBackup(runs, run, { config, b2, clock, assertLease, automaticRetry = true }) {
  await assertLease();
  const startedAt = clock();
  const delay = automaticRetry ? backupRetryDelaysMs[run.attemptCount] : null;
  run = await update(runs, run, {
    attemptCount: { increment: 1 },
    lastAttemptAt: startedAt,
    retryAt: delay ? new Date(startedAt.getTime() + delay) : null,
  });

  let snapshot;
  try {
    snapshot = await prepareHospitalSnapshot(config.spool, config.key, run.snapshotId, { create: !run.capturedAt });
  } catch {
    await assertLease();
    return update(runs, run, { captureFailure: "SNAPSHOT_CAPTURE" });
  }
  await assertLease();
  run = await update(runs, run, {
    capturedAt: new Date(snapshot.catalog.createdAt),
    snapshotBytes: snapshot.files.reduce((total, file) => total + BigInt(file.size), 0n),
    captureFailure: null,
  });
  try {
    await discardOlderHospitalSpool(config.spool, run.snapshotId);
  } catch {
    run = await update(runs, run, { maintenanceFailure: "SPOOL_CLEANUP" });
  }

  const publish = [
    () => publishLocalHospitalSnapshot(config.localDirectory, snapshot),
    () => b2.publish(snapshot),
  ];
  for (const [index, target] of targets.entries()) {
    if (run[target.verified]) continue;
    await assertLease();
    let result;
    try {
      await publish[index]();
      const verifiedAt = clock();
      result = { [target.verified]: verifiedAt, [target.failure]: null };
      if (run[targets[1 - index].verified]) {
        result.completedAt = verifiedAt;
        result.retryAt = null;
      }
    } catch (error) {
      result = { [target.failure]: failureCode(error, index === 0 ? "LOCAL_COPY" : "OFFSITE_COPY") };
    }
    await assertLease();
    run = await update(runs, run, result);
  }
  return run;
}

async function pruneDestination(runs, records, target, remove, current, { clock, assertLease }) {
  const now = clock();
  const present = records.filter(run => run[target.verified] && !run[target.pruned] && run.capturedAt);
  const kept = keptHospitalBackupIds(present, now);
  kept.add(current.snapshotId);
  for (const run of records) {
    if (run[target.pruned] || kept.has(run.snapshotId)) continue;
    const incomplete = !run[target.verified];
    if (!incomplete && !run.capturedAt) continue;
    if (incomplete && !expiredIncompleteBackup(run, now)) continue;
    await assertLease();
    if (await remove(run.snapshotId, now, { incomplete, assertLease })) {
      await assertLease();
      await update(runs, run, { [target.pruned]: clock() });
    }
  }
}

async function measureStorage(run, { config, b2 }) {
  const [local, offsite] = await Promise.allSettled([
    run.localVerifiedAt ? localHospitalBackupBytes(config.localDirectory) : undefined,
    run.offsiteVerifiedAt ? b2.storedBytes() : undefined,
  ]);
  const data = {};
  const failures = [];
  if (local.status === "rejected") failures.push("LOCAL_USAGE");
  else if (local.value !== undefined) data.localStoredBytes = local.value;
  if (offsite.status === "rejected") failures.push(failureCode(offsite.reason, "OFFSITE_USAGE"));
  else if (offsite.value !== undefined) data.offsiteStoredBytes = offsite.value;
  return { data, failures };
}

async function maintainBackups(runs, run, { config, b2, clock, assertLease }) {
  const failures = [];
  const records = await runs.findMany({
    where: { OR: [{ localPrunedAt: null }, { offsitePrunedAt: null }] },
  });
  const options = { clock, assertLease };
  try {
    await pruneDestination(runs, records, targets[0],
      (id, _now, settings) => pruneLocalHospitalSnapshot(config.localDirectory, id, settings), run, options);
  } catch {
    failures.push("LOCAL_RETENTION");
  }
  try {
    await pruneDestination(runs, records, targets[1], (id, now, settings) => {
      if (!config.b2.retention) {
        const error = new Error("Backblaze retention credentials are missing.");
        error.code = "B2_RETENTION_CONFIG";
        throw error;
      }
      return b2.prune(id, now, settings);
    }, run, options);
  } catch (error) {
    failures.push(failureCode(error, "OFFSITE_RETENTION"));
  }

  await assertLease();
  try {
    await discardOlderHospitalSpool(config.spool, run.snapshotId, { includeCurrent: true });
  } catch {
    failures.push("SPOOL_CLEANUP");
  }
  const usage = await measureStorage(run, { config, b2 });
  failures.push(...usage.failures);
  await assertLease();
  return update(runs, run, {
    maintenanceAt: clock(),
    maintenanceFailure: failures.length ? failures.join(",").slice(0, 80) : null,
    ...usage.data,
  });
}

export async function runHospitalBackupCycle({ database, config, b2, clock, assertLease }) {
  const runs = database.hospitalBackupRun;
  const now = clock();
  const scheduledAt = hospitalBackupSlot(now);
  const options = { config, b2, clock, assertLease };
  let run = await runs.findUnique({ where: { scheduledAt } });
  if (!run) {
    await assertLease();
    run = await runs.create({ data: { scheduledAt, snapshotId: newHospitalBackupId(now) } });
  }
  if (!run.completedAt && run.attemptCount <= backupRetryDelaysMs.length &&
      (!run.retryAt || run.retryAt <= now)) {
    return executeHospitalBackupRun({ ...options, database, run });
  }
  if (run.completedAt && (!run.maintenanceAt ||
      (run.maintenanceFailure && now - run.maintenanceAt >= maintenanceRetryMs))) {
    run = await maintainBackups(runs, run, options);
  }
  return run;
}

export async function executeHospitalBackupRun({ database, run, ...options }) {
  const runs = database.hospitalBackupRun;
  if (!run.completedAt) run = await attemptBackup(runs, run, options);
  if (run.completedAt) return maintainBackups(runs, run, options);
  if (run.localVerifiedAt || run.offsiteVerifiedAt) {
    const usage = await measureStorage(run, options);
    await options.assertLease();
    run = await update(runs, run, {
      ...usage.data,
      ...(usage.failures.length ? { maintenanceFailure: usage.failures.join(",").slice(0, 80) } : {}),
    });
  }
  return run;
}

export async function notifyHospitalBackupHealth(database, now, notify) {
  const runs = database.hospitalBackupRun;
  const latest = await runs.findFirst({ orderBy: { scheduledAt: "desc" } });
  if (!latest) return;
  const first = await runs.findFirst({ orderBy: { scheduledAt: "asc" }, select: { scheduledAt: true } });
  for (const target of targets) {
    const available = await runs.findFirst({
      where: { [target.verified]: { not: null }, [target.pruned]: null, capturedAt: { not: null } },
      orderBy: { capturedAt: "desc" },
      select: { capturedAt: true },
    });
    const baseline = available?.capturedAt ?? first?.scheduledAt ?? latest.scheduledAt;
    if (now - baseline >= backupOverdueMs) {
      await notify({
        title: "Hospital backup overdue",
        message: "The " + target.label + " has gone an hour without a current verified hospital backup.",
        key: "hospital-backup-overdue:" + target.verified + ":" + baseline.toISOString(),
      });
    }
  }

  const failures = [
    ["captureFailure", "The hospital snapshot could not be created."],
    ["localFailure", "The hospital backup could not be verified on the local drive."],
    ["offsiteFailure", "The hospital backup could not be verified in Backblaze B2."],
    ["maintenanceFailure", "Hospital backup retention or storage monitoring needs attention."],
  ];
  for (const [field, message] of failures) {
    if (!latest[field]) continue;
    await notify({
      title: "Hospital backup needs attention",
      message,
      key: "hospital-backup-failure:" + field + ":" + latest.scheduledAt.toISOString(),
    });
  }
}
