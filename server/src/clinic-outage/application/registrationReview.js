import { z } from "zod";
import { canonical, hash } from "../../lan/security/envelopes.js";
import { findWalkInDuplicateCandidates } from "../../services/walkInService.js";
import { applicationTransaction, applicationScope, applicationConflict, dependenciesReady, markWork } from "./context.js";
import { registrationGroups, importPatient } from "./registrations.js";

export const registrationDecision = z.object({ decisionId: z.string().uuid(), evidenceHash: z.string().regex(/^[a-f0-9]{64}$/),
  candidatesHash: z.string().regex(/^[a-f0-9]{64}$/), decision: z.enum(["CREATE_DISTINCT_PATIENT", "CLOSE_WITHOUT_IMPORT"]),
  reason: z.string().trim().min(5).max(500), confirmed: z.literal(true) }).strict();
async function permittedReviewer(tx, actor, now) {
  const user = await tx.user.findUnique({ where: { id: actor.userId }, include: { role: { include: { permissions: { include: { permission: true } } } }, opdStaff: true, mfaFactor: true } });
  const session = await tx.userMfaSession.findUnique({ where: { userId_clerkSessionId: { userId: actor.userId, clerkSessionId: actor.clerkSessionId } } });
  if (!user || user.status !== "ACTIVE" || user.deletedAt || user.role.code !== "OPD_STAFF" || !user.role.isActive || !user.opdStaff?.isActive ||
    !user.role.permissions.some(row => row.permission.code === "OPD_OPERATIONS_ACCESS") || !user.mfaFactor?.confirmedAt || !session || session.revokedAt ||
    session.factorVersion !== user.mfaFactor.version || +session.expiresAt <= now() || !session.stepUpAt || +session.stepUpAt > now() || now() - +session.stepUpAt >= 600000) {
    throw applicationConflict("Current OPD permission and personnel verification are required.", 403);
  }
}
const candidateFacts = candidates => candidates.map(row => ({ patientId: row.id, name: [row.firstName, row.middleName, row.lastName, row.suffix].filter(Boolean).join(" "),
  dateOfBirth: row.dateOfBirth.toISOString().slice(0, 10), contactNumberSuffix: row.contactNumber.slice(-4) })).sort((a, b) => a.patientId.localeCompare(b.patientId));
export function createRegistrationReview({ database, storage, now = Date.now }) {
  const run = (actor, receiptId, input) => applicationTransaction(database, async tx => {
    await permittedReviewer(tx, actor, now);
    const receipt = await tx.lanOperationReceipt.findUniqueOrThrow({ where: { id: z.string().uuid().parse(receiptId) } });
    const scope = await applicationScope(tx, { scopeId: receipt.scopeId, epoch: String(receipt.epoch) });
    if (!scope) throw applicationConflict("Complete sealed evidence and reconciliation ownership are required.");
    const group = (await registrationGroups(tx, scope, storage)).find(items => items.at(-1).row.id === receipt.id);
    if (!group) throw applicationConflict("Review the latest registration draft revision.");
    const last = group.at(-1), candidates = candidateFacts(await findWalkInDuplicateCandidates(tx, last.operation.payload.command.patient));
    if (!input) return { receiptId, evidenceHash: receipt.payloadHash, patient: last.operation.payload.command.patient, candidates,
      candidatesHash: hash(canonical(candidates)), state: last.row.work.state, reasonCode: last.row.work.lastErrorCode };
    const decision = registrationDecision.parse(input), evidenceHash = hash(canonical({ receiptId, ...decision }));
    const prior = await tx.lanReviewOutcome.findUnique({ where: { id: decision.decisionId } });
    if (prior) {
      if (prior.receiptId !== receiptId || prior.actorUserId !== actor.userId || prior.evidenceHash !== evidenceHash) throw applicationConflict("Review identity changed.");
      return { state: last.row.work.state, patientId: last.row.mappings.find(row => row.entityType === "PATIENT")?.canonicalId ?? null };
    }
    if (last.row.work.state !== "REVIEW" || decision.evidenceHash !== receipt.payloadHash || decision.candidatesHash !== hash(canonical(candidates)) || !await dependenciesReady(tx, group)) {
      throw applicationConflict("Review evidence or dependencies changed. Reload before deciding.");
    }
    let result;
    if (decision.decision === "CREATE_DISTINCT_PATIENT") result = await importPatient(tx, group, { reviewerUserId: actor.userId, confirmedNewPerson: true });
    else {
      for (const item of group) await markWork(tx, item.row, "RESOLVED", "REGISTRATION_NOT_IMPORTED");
      result = { state: "RESOLVED", patientId: null };
    }
    await tx.lanReviewOutcome.create({ data: { id: decision.decisionId, receiptId, actorUserId: actor.userId, decisionCode: decision.decision, evidenceHash } });
    await tx.auditTrail.create({ data: { actorUserId: actor.userId, action: "LAN_REGISTRATION_REVIEWED", entityType: "LAN_RECEIPT", entityId: receiptId,
      newValues: { decisionId: decision.decisionId, decision: decision.decision, reason: decision.reason, originalPayloadHash: receipt.payloadHash, evidenceHash } } });
    return result;
  });
  return { detail: (actor, receiptId) => run(actor, receiptId), decide: run };
}
