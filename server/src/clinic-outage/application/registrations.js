import { z } from "zod";
import { newWalkInPatientSchema } from "../../common/validators/walkInSchemas.js";
import { createWalkInPatient, findWalkInDuplicateCandidates } from "../../services/walkInService.js";
import { principalActive } from "../checkpoints.js";
import { applicationScope, applicationTransaction, decodedReceipt, receiptInclude, finalStates, markWork, dependenciesReady, applicationConflict } from "./context.js";

const draftResult = z.object({ draftId: z.string().uuid(), draftVersion: z.string().regex(/^[1-9]\d*$/), registrationStatus: z.literal("DRAFT_AWAITING_CLOUD") });
export async function registrationGroups(tx, scope, storage) {
  const rows = await tx.lanOperationReceipt.findMany({ where: { scopeId: scope.id, epoch: scope.epoch,
    OR: [{ kind: "LOCAL_REGISTRATION_DRAFT_SAVED" }, { kind: null }] }, orderBy: { sequence: "asc" }, take: 1001, include: receiptInclude });
  if (rows.length > 1000) throw applicationConflict("Registration import exceeds its bounded recovery batch.");
  const groups = new Map();
  for (const row of rows) {
    const item = decodedReceipt(row, storage);
    if (item.operation.kind !== "LOCAL_REGISTRATION_DRAFT_SAVED") continue;
    const result = draftResult.parse(item.operation.payload.result), command = item.operation.payload.command;
    const group = groups.get(result.draftId) ?? [];
    if (command.action !== "SAVE_REGISTRATION_DRAFT" || command.expectedDraftVersion !== String(group.length) || result.draftVersion !== String(group.length + 1) ||
      (group.length ? command.draftId !== result.draftId : Boolean(command.draftId))) throw applicationConflict("Registration revision chain needs review.");
    newWalkInPatientSchema.parse(command.patient);
    if (command.patient.dateOfBirth >= item.operation.payload.clinicDate) throw applicationConflict("Registration birth date conflicts with its capture day.");
    group.push(item); groups.set(result.draftId, group);
  }
  return [...groups.values()];
}
export async function importPatient(tx, group, { reviewerUserId = null, confirmedNewPerson = false } = {}) {
  const last = group.at(-1), row = last.row, body = last.operation.payload;
  const existing = row.mappings.find(mapping => mapping.entityType === "PATIENT");
  if (finalStates.includes(row.work.state)) return { state: row.work.state, patientId: existing?.canonicalId ?? null };
  const patient = await createWalkInPatient(tx, newWalkInPatientSchema.parse(body.command.patient), {
    actorUserId: reviewerUserId ?? body.userId, confirmedNewPerson,
  });
  for (const item of group) {
    const prior = item.row.mappings.find(mapping => mapping.entityType === "PATIENT");
    if (prior && prior.canonicalId !== patient.id) throw applicationConflict("Registration mapping conflicts with an existing patient.");
    if (!prior) await tx.lanApplicationMapping.create({ data: { receiptId: item.row.id, entityType: "PATIENT", canonicalId: patient.id } });
    await markWork(tx, item.row, item === last ? "APPLIED" : "RESOLVED", item === last ? null : "SUPERSEDED_DRAFT_REVISION");
  }
  await tx.auditTrail.create({ data: { actorUserId: reviewerUserId ?? body.userId, action: "LAN_REGISTRATION_APPLIED", entityType: "PATIENT", entityId: patient.id,
    newValues: { scopeId: row.scopeId, epoch: String(row.epoch), receiptId: row.id, operationId: row.operationId, draftId: body.result.draftId,
      originalUserId: body.userId, originalDeviceId: body.deviceId, capturedAt: last.operation.capturedAt, payloadHash: row.payloadHash } } });
  return { state: "APPLIED", patientId: patient.id };
}
export function createRegistrationApplication({ database, storage }) {
  return expected => applicationTransaction(database, async tx => {
    const scope = await applicationScope(tx, expected);
    if (!scope) return { waiting: true };
    const groups = await registrationGroups(tx, scope, storage), results = [];
    for (const group of groups) {
      const last = group.at(-1);
      if (finalStates.includes(last.row.work.state) || last.row.work.state === "REVIEW") continue;
      let denied = false;
      for (const item of group) if (item.row.preparation.revokedAt || !await principalActive(tx, item.row.preparation)) denied = true;
      if (denied) { await markWork(tx, last.row, "REVIEW", "CAPTURE_ACTOR_REQUIRES_REVIEW"); continue; }
      // The author's later correction resolves earlier draft revisions without
      // creating intermediate official patients or losing the original evidence.
      for (const item of group.slice(0, -1)) await markWork(tx, item.row, "RESOLVED", "SUPERSEDED_DRAFT_REVISION");
      if (!await dependenciesReady(tx, group)) { await markWork(tx, last.row, "WAITING", "DEPENDENCY_PENDING"); continue; }
      const candidates = await findWalkInDuplicateCandidates(tx, last.operation.payload.command.patient);
      if (candidates.length) { await markWork(tx, last.row, "REVIEW", "PATIENT_DUPLICATE_REVIEW"); continue; }
      results.push(await importPatient(tx, group));
    }
    return { results };
  });
}
