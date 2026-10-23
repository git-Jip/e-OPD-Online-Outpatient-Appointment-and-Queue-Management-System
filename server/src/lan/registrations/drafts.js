import { randomUUID } from "node:crypto";
import { assertLocalQueueAction } from "../../../../shared/localQueuePolicy.js";
import { encryptStorage, decryptStorage } from "../security/envelopes.js";
import { queueConflict, rowKey, scopeWhere } from "../queue/contracts.js";

export async function saveRegistrationDraft(tx, current, command, now, storage) {
  const scope = current.scope;
  assertLocalQueueAction(current.cap, "registration_draft");
  if (command.patient.dateOfBirth >= current.cap.clinicDate) throw queueConflict("Date of birth must be before the prepared clinic day.");
  const draft = command.draftId ? await tx.localRegistrationDraft.findUnique({ where: rowKey(scope, command.draftId) }) : null;
  if (command.draftId && !draft || BigInt(command.expectedDraftVersion) !== (draft?.version ?? 0n)) {
    throw queueConflict("This draft changed. Review the latest saved draft before correcting it.");
  }
  const id = draft?.id ?? randomUUID(), version = (draft?.version ?? 0n) + 1n, keyId = storage.activeKeyId;
  if (draft) await tx.localRegistrationDraft.update({ where: rowKey(scope, id), data: { version, updatedAt: now } });
  else await tx.localRegistrationDraft.create({ data: { id, ...scopeWhere(scope), version, creatorUserId: current.grant.userId, createdAt: now, updatedAt: now } });
  await tx.localRegistrationDraftRevision.create({ data: { id: command.operationId, ...scopeWhere(scope), draftId: id, version,
    authorUserId: current.grant.userId, deviceId: current.grant.deviceId, recordedAt: now, keyId,
    encryptedPatient: encryptStorage(command.patient, storage.keys.get(keyId), `LOCAL_REGISTRATION_DRAFT:${command.operationId}`) } });
  return { draftId: id, draftVersion: String(version), registrationStatus: "DRAFT_AWAITING_CLOUD" };
}

export async function registrationDraftSnapshot(tx, current, storage) {
  // No draft identity, demographic content or revision history reaches clinical roles.
  if (current.cap.roleCode !== "OPD_STAFF") return [];
  assertLocalQueueAction(current.cap, "registration_draft");
  const drafts = await tx.localRegistrationDraft.findMany({ where: scopeWhere(current.scope), orderBy: { createdAt: "asc" },
    include: { revisions: { orderBy: { version: "desc" }, take: 1 } } });
  return drafts.map(draft => {
    const row = draft.revisions[0];
    if (!row || row.version !== draft.version) throw queueConflict("A saved registration draft needs review.");
    return { id: draft.id, version: String(draft.version), creatorUserId: draft.creatorUserId,
      savedByUserId: row.authorUserId, savedAt: row.recordedAt.toISOString(), status: "DRAFT_AWAITING_CLOUD",
      patient: JSON.parse(decryptStorage(row.encryptedPatient, storage.keys.get(row.keyId), `LOCAL_REGISTRATION_DRAFT:${row.id}`)) };
  });
}
