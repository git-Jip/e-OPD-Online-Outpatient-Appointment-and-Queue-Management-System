import { doctorAppointmentDiagnosisSchema } from "../../common/validators/doctorModuleSchemas.js";
import { assertLocalQueueAction, assertLocalQueueTransition } from "../../../../shared/localQueuePolicy.js";
import { decryptStorage, encryptStorage, hash } from "../security/envelopes.js";
import { queueConflict, rowKey, scopeWhere, stateKey } from "../queue/contracts.js";

export async function readDiagnosis(tx, scope, visit, data, storage, loadedRevision) {
  const version = String(visit.diagnosisVersion);
  if (visit.diagnosisVersion === 0n) {
    const prepared = data.appointments.find(row => row.id === visit.canonicalAppointmentId);
    return { diagnosis: prepared?.diagnosis ?? "", diagnosisVersion: version, diagnosisSource: "PREPARED",
      diagnosisSavedAt: prepared?.updatedAt ?? null, diagnosisAuthorUserId: null, diagnosisRevisionId: null };
  }
  const row = loadedRevision ?? await tx.localDiagnosisRevision.findUnique({ where: {
    visitId_scopeId_epoch_version: { visitId: visit.id, ...scopeWhere(scope), version: visit.diagnosisVersion },
  } });
  if (!row || row.visitId !== visit.id || row.scopeId !== scope.id || row.epoch !== scope.epoch || row.version !== visit.diagnosisVersion) {
    throw queueConflict("The saved diagnosis needs review.");
  }
  const content = decryptStorage(row.encryptedContent, storage.keys.get(row.keyId), `LOCAL_DIAGNOSIS:${row.id}`);
  const { diagnosis } = doctorAppointmentDiagnosisSchema.strict().parse(JSON.parse(content));
  return { diagnosis, diagnosisVersion: version, diagnosisSource: "LOCAL", diagnosisSavedAt: row.recordedAt.toISOString(),
    diagnosisAuthorUserId: row.authorUserId, diagnosisRevisionId: row.id };
}

export async function applyClinicalCommand(tx, current, state, data, command, now, storage) {
  if (!["SAVE_DIAGNOSIS", "COMPLETE_VISIT"].includes(command.action)) throw queueConflict("Unsupported clinical action.");
  assertLocalQueueAction(current.cap, command.action === "SAVE_DIAGNOSIS" ? "diagnosis" : "completion");
  const scope = current.scope;
  const entry = command.action === "SAVE_DIAGNOSIS"
    ? await tx.localQueueEntry.findUnique({ where: { visitId_scopeId_epoch: { visitId: command.visitId, ...scopeWhere(scope) } }, include: { visit: true } })
    : await tx.localQueueEntry.findUnique({ where: rowKey(scope, command.entryId), include: { visit: true } });
  if (!entry || !data.selectedPatientIds.includes(entry.patientId) || current.cap.doctorId !== scope.doctorId ||
      entry.status !== "SERVING" || entry.visit.status !== "IN_CONSULTATION" ||
      entry.version !== BigInt(command.expectedEntryVersion) || entry.visit.diagnosisVersion !== BigInt(command.expectedDiagnosisVersion)) {
    throw queueConflict("The serving visit or diagnosis changed. Review the saved record before trying again.");
  }
  const visit = entry.visit;
  if (command.action === "SAVE_DIAGNOSIS") {
    const version = visit.diagnosisVersion + 1n, keyId = storage.activeKeyId;
    await tx.localDiagnosisRevision.create({ data: { id: command.operationId, ...scopeWhere(scope), visitId: visit.id,
      version, authorUserId: current.grant.userId, deviceId: current.grant.deviceId, recordedAt: now, keyId,
      encryptedContent: encryptStorage({ diagnosis: command.diagnosis }, storage.keys.get(keyId), `LOCAL_DIAGNOSIS:${command.operationId}`) } });
    await tx.localClinicVisit.update({ where: rowKey(scope, visit.id), data: { diagnosisVersion: version } });
    return { visitId: visit.id, diagnosisVersion: String(version), diagnosisRevisionId: command.operationId };
  }
  const diagnosis = await readDiagnosis(tx, scope, visit, data, storage);
  if (!diagnosis.diagnosis.trim()) throw queueConflict("The doctor must save a diagnosis before completion.");
  assertLocalQueueTransition({ from: entry.status, to: "COMPLETED", sessionStatus: state.status, diagnosisCommitted: true });
  await tx.localVisitCompletion.create({ data: { operationId: command.operationId, ...scopeWhere(scope), visitId: visit.id,
    diagnosisRevisionId: diagnosis.diagnosisRevisionId,
    preparedDiagnosisCheckpoint: diagnosis.diagnosisRevisionId ? null : scope.checkpoint,
    diagnosisHash: hash(diagnosis.diagnosis), completedByUserId: current.grant.userId, completedAt: now } });
  await tx.localQueueEntry.update({ where: rowKey(scope, entry.id), data: { status: "COMPLETED", completedAt: now, version: { increment: 1 } } });
  await tx.localClinicVisit.update({ where: rowKey(scope, visit.id), data: { status: "COMPLETED" } });
  await tx.localQueueState.update({ where: stateKey(scope), data: { currentlyServingNumber: null } });
  // Eligibility is this immutable diagnosis-linked completion, not a bill or a payment.
  return { visitId: visit.id, entryId: entry.id, status: "COMPLETED", billingEligible: true,
    diagnosisRevisionId: diagnosis.diagnosisRevisionId, diagnosisVersion: diagnosis.diagnosisVersion,
    diagnosisHash: hash(diagnosis.diagnosis), preparedDiagnosisCheckpoint: diagnosis.diagnosisRevisionId ? null : String(scope.checkpoint) };
}
