import { createHash } from "node:crypto";
import { maxPatientMailboxSelection } from "../../../shared/patientMailbox.js";
import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { lockUserForUpdate, runSerializableTransaction } from "../common/utils/transaction.js";
import { accessiblePatientIds } from "./patientRecordAccessService.js";

export const patientMailboxArchiveType = "PATIENT_MAILBOX_DOCUMENT";
const mailboxId = (userId, requestId) => `${userId}:${requestId}`;
function documentVersion(request) {
  return createHash("sha256").update(JSON.stringify([
    request.documentStoragePath, request.documentUploadedAt?.toISOString() ?? null,
    request.releasedAt?.toISOString() ?? null, request.certificateRevision ?? 0,
  ])).digest("hex");
}
function isMailboxDocument(request) {
  return request.status === "RELEASED" && request.deliveryMethod === "ONLINE" &&
    Boolean(request.documentStoragePath && request.documentFileName);
}

// A removal belongs to one account and one released document version. A new
// release remains visible, and connecting a record never copies another user's
// mailbox preferences. The hospital request and its PDF are never deleted.
export async function filterPatientMailboxDocuments(userId, requests, database = prisma) {
  const delivered = requests.filter(isMailboxDocument);
  if (!delivered.length) return requests;
  const removed = await database.archive.findMany({
    where: { entityType: patientMailboxArchiveType, archivedById: userId, restoredAt: null,
      entityId: { in: delivered.map(request => mailboxId(userId, request.id)) } },
    select: { entityId: true, snapshot: true },
  });
  const versions = new Map(removed.map(row => [row.entityId, row.snapshot?.documentVersion]));
  return requests.filter(request => !isMailboxDocument(request) ||
    versions.get(mailboxId(userId, request.id)) !== documentVersion(request));
}

export async function deletePatientMailboxDocuments(context, requestIds, database = prisma) {
  const ids = [...new Set(requestIds)];
  if (!ids.length || ids.length > maxPatientMailboxSelection) {
    throw new AppError(`Select between 1 and ${maxPatientMailboxSelection} documents.`, 400);
  }
  const userId = context.actorUserId;
  return runSerializableTransaction(database, async transaction => {
    await lockUserForUpdate(transaction, userId);
    const patientIds = await accessiblePatientIds(userId, transaction);
    const requests = await transaction.medicalRequest.findMany({
      where: { id: { in: ids }, patientId: { in: patientIds } },
      select: { id: true, status: true, deliveryMethod: true, documentFileName: true,
        documentStoragePath: true, documentUploadedAt: true, releasedAt: true, certificateRevision: true },
    });
    if (requests.length !== ids.length) {
      throw new AppError("One or more mailbox documents were not found.", 404);
    }
    if (requests.some(request => !isMailboxDocument(request))) {
      throw new AppError("Only released online documents can be deleted from the mailbox.", 409);
    }
    const previous = await transaction.archive.findMany({
      where: { entityType: patientMailboxArchiveType, archivedById: userId,
        entityId: { in: ids.map(id => mailboxId(userId, id)) } },
      select: { entityId: true, snapshot: true, restoredAt: true },
    });
    const previousById = new Map(previous.map(row => [row.entityId, row]));
    const changed = requests.filter(request => {
      const entry = previousById.get(mailboxId(userId, request.id));
      return !entry || entry.restoredAt || entry.snapshot?.documentVersion !== documentVersion(request);
    });
    const now = new Date();
    const dataFor = request => ({
      entityType: patientMailboxArchiveType, entityId: mailboxId(userId, request.id),
      archivedById: userId, archivedAt: now, restoredById: null, restoredAt: null,
      reason: "Removed from patient mailbox.",
      snapshot: { requestId: request.id, documentVersion: documentVersion(request) },
    });
    const created = changed.filter(request => !previousById.has(mailboxId(userId, request.id)));
    if (created.length) await transaction.archive.createMany({ data: created.map(dataFor) });
    for (const request of changed.filter(request => previousById.has(mailboxId(userId, request.id)))) {
      await transaction.archive.update({
        where: { entityType_entityId: { entityType: patientMailboxArchiveType, entityId: mailboxId(userId, request.id) } },
        data: dataFor(request),
      });
    }
    if (changed.length) await transaction.auditTrail.createMany({
      data: changed.map(request => ({ actorUserId: userId, action: "PATIENT_MAILBOX_DOCUMENT_DELETED",
        entityType: "MEDICAL_REQUEST", entityId: request.id,
        newValues: { removedFromMailbox: true },
        ipAddress: context.ipAddress ?? null, userAgent: context.userAgent ?? null })),
    });
    return { deletedCount: changed.length, deletedIds: ids };
  }, { retryCodes: ["P2034", "P2002"] });
}
