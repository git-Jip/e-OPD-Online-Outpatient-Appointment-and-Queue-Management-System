import { z } from "zod";
import { randomUUID } from "node:crypto";
import { AppError } from "../common/utils/AppError.js";
import { offlineDigest } from "../security/offlineGrantCrypto.js";
import { offlineFailure, authorizeOfflinePersonnel } from "./offlinePersonnelService.js";
import { offlineHistoryDiagnosisSchema, offlineHistoryIdSchema } from "../common/validators/offlineDiagnosisSchemas.js";
import { enqueueOfflineApplication, reevaluateOfflineCaptures, wakeRelatedOfflineCaptures } from "./offlineReevaluationService.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";

const pendingStates = ["RECEIVED", "WAITING_DEPENDENCY", "NEEDS_REVIEW"];
const lastEvent = (history) => Array.isArray(history.events) ? history.events.at(-1) : null;
const clinicDateText = (date) => date.toISOString().slice(0, 10);
const manilaDate = (iso) => new Date(Date.parse(iso) + 28_800_000).toISOString().slice(0, 10);

async function currentDoctorAuthor(tx, userId, doctorId) {
  const user = await tx.user.findUnique({ where: { id: userId }, include: {
    doctor: true, role: { include: { permissions: { include: { permission: true } } } },
  } });
  return Boolean(user && user.status === "ACTIVE" && user.role.code === "DOCTOR" && user.role.isActive
    && user.doctor?.id === doctorId && user.role.permissions.some((row) => row.permission.code === "DOCTOR_MODULE_ACCESS"));
}

function isNewFinishedHistory(history, doctorId) {
  return history?.doctorId === doctorId && history.appointmentId === null && history.queueEntryId === null
    && history.provisionalLabel && lastEvent(history)?.type === "FINISHED"
    && history.receipt?.kind === "queue.history" && history.receipt.grant?.roleCode === "DOCTOR_SECRETARY"
    && history.receipt.grant.doctorId === doctorId && history.claim?.grantId === history.receipt.grantId;
}

async function doctorContext(tx, auth, now) {
  const context = await authorizeOfflinePersonnel(tx, auth, now);
  if (context.role !== "DOCTOR" || !context.doctorId) offlineFailure("OFFLINE_DOCTOR_ONLY", "Only the assigned doctor can document this history.");
  return context;
}

async function exactHistory(tx, historyId, context) {
  const history = await tx.offlineConsultationHistory.findUnique({ where: { receiptId: historyId },
    include: { receipt: { include: { grant: true } }, claim: true, diagnosisNotes: true } });
  if (!isNewFinishedHistory(history, context.doctorId) || !pendingStates.includes(history.receipt.state)) {
    offlineFailure("OFFLINE_HISTORY_NOT_AVAILABLE", "This identified pending history is unavailable to your clinic.", 404);
  }
  const latest = await tx.offlineConsultationHistory.findMany({ where: { localConsultationId: history.localConsultationId },
    orderBy: [{ revision: "desc" }, { receiptId: "desc" }], take: 2 });
  if (latest[0]?.receiptId !== history.receiptId || latest[1]?.revision === history.revision) {
    offlineFailure("OFFLINE_HISTORY_AMBIGUOUS", "The identified history has competing or later revisions requiring review.");
  }
  const patient = await tx.patient.findUnique({ where: { id: history.patientId }, select: { id: true, firstName: true, lastName: true } });
  if (!patient) offlineFailure("OFFLINE_HISTORY_PATIENT_CHANGED", "The identified patient is no longer available for documentation.");
  const archive = await tx.archive.findFirst({ where: { entityType: "PATIENT", entityId: patient.id, restoredAt: null },
    select: { id: true } });
  if (archive) offlineFailure("OFFLINE_HISTORY_PATIENT_CHANGED", "The identified patient is no longer available for documentation.");
  const existingVisit = await tx.appointment.findFirst({ where: { doctorId: context.doctorId, patientId: patient.id,
    appointmentDate: history.clinicDate }, select: { id: true } });
  if (existingVisit) offlineFailure("OFFLINE_HISTORY_VISIT_AMBIGUOUS", "An existing visit could match this offline history; review its identity before documentation.");
  return { history, patient };
}

function candidate(history, patient, ambiguous = false) {
  return { historyId: history.receiptId, patientId: history.patientId,
    patientName: [patient.firstName, patient.lastName].filter(Boolean).join(" "),
    clinicDate: clinicDateText(history.clinicDate), provisionalLabel: history.provisionalLabel,
    finishedAt: lastEvent(history).occurredAt, receiptState: history.receipt.state,
    noteCount: history.diagnosisNotes.length,
    needsAttention: ambiguous || history.diagnosisNotes.length > 1 || history.receipt.state === "NEEDS_REVIEW" };
}

export function createOfflineDiagnosisService({ database, clock = () => new Date(), adapters = {} }) {
  return {
    async list(auth) {
      return database.$transaction(async (tx) => {
        const context = await doctorContext(tx, auth, clock());
        const histories = await tx.offlineConsultationHistory.findMany({ where: { doctorId: context.doctorId,
          appointmentId: null, queueEntryId: null, receipt: { is: { state: { in: pendingStates } } } },
        orderBy: [{ clinicDate: "desc" }, { revision: "desc" }], take: 1001,
        include: { receipt: { include: { grant: true } }, claim: true, diagnosisNotes: { select: { id: true } } } });
        if (histories.length > 1000) offlineFailure("OFFLINE_HISTORY_LIST_TOO_LARGE", "The history list needs a narrower review.", 409);
        const latest = new Map();
        for (const history of histories) {
          const previous = latest.get(history.localConsultationId);
          if (!previous || history.revision > previous.revision) latest.set(history.localConsultationId, history);
          else if (history.revision === previous.revision) previous.ambiguous = true;
        }
        const candidates = [...latest.values()].filter((history) => isNewFinishedHistory(history, context.doctorId)
          && pendingStates.includes(history.receipt.state)).slice(0, 50);
        const selected = [];
        for (const history of candidates) {
          const current = await tx.offlineConsultationHistory.findFirst({ where: { localConsultationId: history.localConsultationId },
            orderBy: [{ revision: "desc" }, { receiptId: "desc" }], select: { receiptId: true } });
          if (current?.receiptId === history.receiptId) selected.push(history);
        }
        const patients = await tx.patient.findMany({ where: { id: { in: selected.map((history) => history.patientId) } },
          select: { id: true, firstName: true, lastName: true } });
        const byId = new Map(patients.map((patient) => [patient.id, patient]));
        const archives = selected.length ? await tx.archive.findMany({ where: { entityType: "PATIENT", restoredAt: null,
          entityId: { in: selected.map((history) => history.patientId) } }, select: { entityId: true } }) : [];
        const archived = new Set(archives.map((row) => row.entityId));
        const existing = selected.length ? await tx.appointment.findMany({ where: { doctorId: context.doctorId,
          patientId: { in: selected.map((history) => history.patientId) },
          appointmentDate: { in: [...new Set(selected.map((history) => clinicDateText(history.clinicDate)))].map((date) => new Date(`${date}T00:00:00Z`)) } },
        select: { patientId: true, appointmentDate: true } }) : [];
        const ambiguousVisits = new Set(existing.map((visit) => `${visit.patientId}:${clinicDateText(visit.appointmentDate)}`));
        return selected.filter((history) => byId.has(history.patientId) && !archived.has(history.patientId)).map((history) =>
          candidate(history, byId.get(history.patientId), history.ambiguous
            || ambiguousVisits.has(`${history.patientId}:${clinicDateText(history.clinicDate)}`)));
      });
    },
    async create(auth, rawHistoryId, rawBody) {
      const historyId = offlineHistoryIdSchema.parse(rawHistoryId);
      const input = offlineHistoryDiagnosisSchema.parse(rawBody);
      let saved;
      try {
        saved = await runSerializableTransaction(database, async (tx) => {
          const now = clock();
          const context = await doctorContext(tx, auth, now);
          // Finalization locks this receipt before its canonical effect. Take
          // the same lock before accepting another note, then bump its version
          // so an earlier serializable diagnosis read must retry.
          await tx.$queryRaw`SELECT "id" FROM "OfflineActionReceipt"
            WHERE "id"=${historyId}::uuid FOR UPDATE`;
          const previous = await tx.offlineHistoryDiagnosisNote.findUnique({ where: {
            historyReceiptId_submissionId: { historyReceiptId: historyId, submissionId: input.submissionId } } });
          if (previous) {
            const history = await tx.offlineConsultationHistory.findUnique({ where: { receiptId: historyId }, include: { receipt: true } });
            if (!history || history.doctorId !== context.doctorId || previous.authorUserId !== context.userId
                || previous.doctorId !== context.doctorId || previous.patientId !== history.patientId
                || previous.diagnosis !== input.diagnosis || previous.consultedAt.toISOString() !== input.consultedAt) {
              offlineFailure("OFFLINE_DIAGNOSIS_SUBMISSION_CHANGED", "This submission ID already contains different clinical evidence.");
            }
            return { note: previous, receipt: history.receipt, history };
          }
          const { history } = await exactHistory(tx, historyId, context);
          if (manilaDate(input.consultedAt) !== clinicDateText(history.clinicDate)
              || new Date(input.consultedAt) > now || new Date(input.consultedAt) < history.claim.acquiredAt) {
            offlineFailure("OFFLINE_CONSULTATION_TIME_INVALID", "The consultation time must belong to the identified clinic day and claim.", 400);
          }
          const data = { id: randomUUID(), submissionId: input.submissionId, historyReceiptId: history.receiptId,
            doctorId: context.doctorId, patientId: history.patientId, authorUserId: context.userId,
            baseHistoryPayloadHash: history.receipt.payloadHash, diagnosis: input.diagnosis,
            consultedAt: new Date(input.consultedAt), authoredAt: now };
          const inserted = await tx.offlineHistoryDiagnosisNote.createMany({ data: [data], skipDuplicates: true });
          const note = await tx.offlineHistoryDiagnosisNote.findUniqueOrThrow({ where: {
            historyReceiptId_submissionId: { historyReceiptId: history.receiptId, submissionId: input.submissionId } } });
          if (note.authorUserId !== data.authorUserId || note.doctorId !== data.doctorId || note.patientId !== data.patientId
              || note.baseHistoryPayloadHash !== data.baseHistoryPayloadHash || note.diagnosis !== data.diagnosis
              || note.consultedAt.getTime() !== data.consultedAt.getTime()) {
            offlineFailure("OFFLINE_DIAGNOSIS_SUBMISSION_CHANGED", "This submission ID already contains different clinical evidence.");
          }
          if (inserted.count === 1) {
            await tx.offlineActionReceipt.update({ where: { id: history.receiptId }, data: { updatedAt: now } });
            await tx.auditTrail.create({ data: { actorUserId: context.userId,
              action: "OFFLINE_HISTORY_DIAGNOSIS_AUTHORED", entityType: "OFFLINE_HISTORY_DIAGNOSIS", entityId: note.id,
              newValues: { historyReceiptId: history.receiptId, doctorId: context.doctorId, patientId: history.patientId,
                consultedAt: input.consultedAt, authoredAt: now.toISOString() } } });
          }
          return { note, receipt: history.receipt, history };
        }, { retryDelayMs: 10, transactionOptions: { timeout: 15000 } });
      } catch (error) {
        if (error instanceof AppError || error instanceof z.ZodError) throw error;
        throw new AppError("The doctor's history note could not be saved. Retry using the same submission ID.", 503,
          { code: "OFFLINE_DIAGNOSIS_STORAGE_UNAVAILABLE" });
      }
      let reevaluationPending;
      try {
        await database.$transaction(async (tx) => {
          await enqueueOfflineApplication(tx, saved.receipt.id, saved.receipt, clock());
          await wakeRelatedOfflineCaptures(tx, saved.receipt.id, saved.receipt,
            { localConsultationId: saved.history.localConsultationId }, clock());
        });
        const progress = await reevaluateOfflineCaptures(database, saved.receipt.id, { adapters, now: clock });
        reevaluationPending = progress.remainingWork;
      } catch { reevaluationPending = true; } // The committed clinical note remains durable for retry.
      return { noteId: saved.note.id, historyId: saved.history.receiptId,
        consultedAt: saved.note.consultedAt.toISOString(), authoredAt: saved.note.authoredAt.toISOString(),
        reevaluationPending };
    },
  };
}

// Plan 13 consumes this checked read inside the same canonical application
// transaction. It never guesses a join from patient name or device-local IDs.
export async function selectCheckedDiagnosisForHistory(tx, history, { allowSamePointerReview = false } = {}) {
  const receipt = history.receipt ?? await tx.offlineActionReceipt.findUniqueOrThrow({ where: { id: history.receiptId } });
  if (receipt.state === "NEEDS_REVIEW" && !(allowSamePointerReview
      && receipt.reasonCode === "OFFLINE_LIVE_SERVING_POINTER_CONFLICT")) {
    return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_HISTORY_REVIEW_REQUIRED" };
  }
  const grant = await tx.offlineAccessGrant.findUniqueOrThrow({ where: { id: receipt.grantId } });
  const claim = await tx.offlineQueueClaim.findUnique({ where: { id: history.claimId } });
  if (receipt.kind !== "queue.history" || grant.roleCode !== "DOCTOR_SECRETARY" || grant.doctorId !== history.doctorId
      || claim?.grantId !== grant.id || !grant.scope?.patientIds?.includes(history.patientId)
      || (history.appointmentId && !grant.scope?.appointmentIds?.includes(history.appointmentId))
      || (history.queueEntryId && !grant.scope?.queueEntryIds?.includes(history.queueEntryId))) {
    return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_HISTORY_AUTHORITY_CONFLICT" };
  }
  if (lastEvent(history)?.type !== "FINISHED") return { state: "WAITING_DEPENDENCY", reasonCode: "OFFLINE_LOCAL_FINISH_REQUIRED" };
  if (history.appointmentId === null) {
    const notes = await tx.offlineHistoryDiagnosisNote.findMany({ where: { historyReceiptId: history.receiptId }, take: 2 });
    if (!notes.length) return { state: "WAITING_DEPENDENCY", reasonCode: "OFFLINE_DOCTOR_NOTE_REQUIRED" };
    if (notes.length > 1 || notes[0].doctorId !== history.doctorId || notes[0].patientId !== history.patientId
        || notes[0].baseHistoryPayloadHash !== receipt.payloadHash
        || !await currentDoctorAuthor(tx, notes[0].authorUserId, history.doctorId)) {
      return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_DIAGNOSIS_IDENTITY_CONFLICT" };
    }
    return { state: "READY", diagnosis: notes[0].diagnosis, authorUserId: notes[0].authorUserId,
      consultedAt: notes[0].consultedAt, sourceNoteId: notes[0].id };
  }
  const appointment = await tx.appointment.findUnique({ where: { id: history.appointmentId },
    select: { id: true, patientId: true, doctorId: true, diagnosis: true, updatedAt: true } });
  if (!appointment || appointment.patientId !== history.patientId || appointment.doctorId !== history.doctorId) {
    return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_APPOINTMENT_IDENTITY_CHANGED" };
  }
  const drafts = await tx.offlineDiagnosisDraft.findMany({ where: { appointmentId: appointment.id }, take: 101,
    include: { receipt: { include: { grant: true } } } });
  const eligible = drafts.filter((draft) => draft.doctorId === history.doctorId
    && draft.receipt.grant.roleCode === "DOCTOR" && draft.receipt.grant.doctorId === history.doctorId
    && clinicDateText(draft.receipt.grant.clinicDate) === clinicDateText(history.clinicDate)
    && draft.receipt.grant.scope?.appointmentIds?.includes(appointment.id));
  if (!eligible.length) return { state: "WAITING_DEPENDENCY", reasonCode: "OFFLINE_DIAGNOSIS_DRAFT_REQUIRED" };
  if (drafts.length > 100 || eligible.length > 1 || ["NEEDS_REVIEW", "RESOLVED"].includes(eligible[0].receipt.state)
      || eligible[0].receipt.grant.revokedAt
      || !await currentDoctorAuthor(tx, eligible[0].receipt.ownerUserId, history.doctorId)
      || appointment.updatedAt.getTime() !== eligible[0].baseAppointmentUpdatedAt.getTime()
      || history.baseAppointmentUpdatedAt?.getTime() !== eligible[0].baseAppointmentUpdatedAt.getTime()
      || offlineDigest(appointment.diagnosis ?? null) !== eligible[0].baseDiagnosisHash) {
    return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_DIAGNOSIS_BASE_CONFLICT" };
  }
  return { state: "READY", diagnosis: eligible[0].diagnosis, authorUserId: eligible[0].receipt.ownerUserId,
    consultedAt: eligible[0].receipt.capturedAt, sourceReceiptId: eligible[0].receiptId };
}

export async function evaluateOfflineDiagnosisDraft(tx, receipt, payload) {
  const appointment = await tx.appointment.findUnique({ where: { id: payload.appointmentId },
    select: { id: true, doctorId: true, updatedAt: true, diagnosis: true } });
  if (!appointment || appointment.doctorId !== payload.doctorId || appointment.updatedAt.toISOString() !== payload.baseAppointmentUpdatedAt
      || offlineDigest(appointment.diagnosis ?? null) !== payload.baseDiagnosisHash) {
    return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_DIAGNOSIS_BASE_CONFLICT" };
  }
  const count = await tx.offlineDiagnosisDraft.count({ where: { appointmentId: payload.appointmentId,
    receipt: { grant: { doctorId: payload.doctorId, roleCode: "DOCTOR" } } } });
  if (count > 1) return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_DIAGNOSIS_MULTIPLE_DRAFTS" };
  if (receipt.kind !== "diagnosis.draft") return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_DIAGNOSIS_KIND_MISMATCH" };
  return { state: "WAITING_DEPENDENCY", reasonCode: "OFFLINE_HISTORY_APPLICATION_PENDING" };
}
