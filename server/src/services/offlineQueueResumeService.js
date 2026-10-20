import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText, getBusinessTimeText } from "../common/utils/date.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";
import { offlineQueueResumeConfirmationSchema } from "../common/validators/offlineQueueResumeSchemas.js";
import { revalidateOfflineApplicationAuthority } from "../security/offlineCaptureAuthority.js";
import { authorizeOfflinePersonnel, offlineFailure } from "./offlinePersonnelService.js";
import { compareOfflineLiveResume } from "./offlineLiveResumeService.js";
import { validateOfflineHistoryChain } from "./offlineHistoryValidation.js";
import { evaluateOfflineClinicalHistory } from "./offlineHistoryFinalizationService.js";
import { applyOfflineCapture, readOfflineStagedPayload } from "./offlineCaptureApplicationService.js";
import { transitionOfflineActionReceipt } from "./offlineActionReceiptService.js";
import { assignQueueEntry } from "./queueService.js";
import { wakeRelatedOfflineCaptures, reevaluateOfflineCaptures } from "./offlineReevaluationService.js";
import { evaluateOfflineDiagnosisDraft, selectCheckedDiagnosisForHistory } from "./offlineDiagnosisService.js";
import { evaluateOfflineBillDraft, evaluateOfflineCashCapture } from "./offlineCashApplicationService.js";

const fail = (code) => { throw new AppError("The live queue changed. Refresh and review this handoff again.", 409, { code }); };
const identity = (r) => ({ userId: r.ownerUserId, deviceId: r.deviceId, actionId: r.actionId });
const iso = (value) => value?.toISOString() ?? null;
const versionOf = (session, appointment, queue) => ({ sessionUpdatedAt: iso(session.updatedAt),
  appointmentUpdatedAt: iso(appointment?.updatedAt), queueUpdatedAt: iso(queue?.updatedAt),
  currentlyServingNumber: session.currentlyServingNumber, lastIssuedNumber: session.lastIssuedNumber });
const sameVersion = (left, right) => Object.keys(left).every((key) => left[key] === right[key]);

async function context(tx, auth, deviceId, actionId, now) {
  const person = await authorizeOfflinePersonnel(tx, auth, now);
  if (person.role !== "DOCTOR_SECRETARY") offlineFailure("OFFLINE_LIVE_SECRETARY_REQUIRED", "Only the original secretary can confirm a live handoff.");
  const receipt = await tx.offlineActionReceipt.findFirst({ where: { ownerUserId: person.userId, deviceId,
    actionId, kind: "queue.history", grant: { roleCode: "DOCTOR_SECRETARY", doctorId: person.doctorId } },
  include: { consultationHistory: { include: { claim: true } }, grant: true } });
  if (!receipt?.consultationHistory || !receipt.consultationHistory.claim) {
    offlineFailure("OFFLINE_LIVE_NOT_FOUND", "This handoff is unavailable for your account.", 404);
  }
  const history = receipt.consultationHistory;
  if (history.claim.grantId !== receipt.grantId || history.claim.ownerUserId !== person.userId
      || history.claim.queueSessionId !== receipt.grant.queueSessionId || history.doctorId !== person.doctorId) {
    fail("OFFLINE_LIVE_CLAIM_CHANGED");
  }
  return { person, receipt, history };
}

async function versionContext(tx, history) {
  const session = await tx.queueSession.findUnique({ where: { id: history.claim.queueSessionId } });
  const appointment = history.appointmentId ? await tx.appointment.findUnique({ where: { id: history.appointmentId } }) : null;
  const queue = history.queueEntryId ? await tx.queue.findUnique({ where: { id: history.queueEntryId } }) : null;
  if (!session || session.status !== "OPEN" || session.doctorId !== history.doctorId
      || session.queueDate.getTime() !== history.clinicDate.getTime()) fail("OFFLINE_LIVE_SESSION_CHANGED");
  return { session, appointment, queue, version: versionOf(session, appointment, queue) };
}

async function chainFor(tx, history, initialStatus) {
  const rows = await tx.offlineConsultationHistory.findMany({ where: { localConsultationId: history.localConsultationId },
    include: { receipt: true }, orderBy: [{ revision: "asc" }, { receiptId: "asc" }], take: 129 });
  if (rows.length > 128 || rows.at(-1)?.receiptId !== history.receiptId) return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_HISTORY_NEWER_REVISION_PENDING" };
  return { ...validateOfflineHistoryChain(rows, rows.at(-1), initialStatus), rows };
}

async function activeProposal(tx, receipt, history) {
  const comparison = await compareOfflineLiveResume(tx, receipt.id, receipt.ownerUserId);
  if (comparison.state !== "PROPOSAL") return comparison;
  const { session, appointment, queue } = await versionContext(tx, history);
  const chain = await chainFor(tx, history, queue?.status ?? "NEW");
  if (chain.state !== "READY") return { state: chain.state, reasonCode: chain.reasonCode };
  if (history.events.some((event) => getBusinessDateText(new Date(event.occurredAt)) !== history.clinicDate.toISOString().slice(0, 10))) {
    return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_LIVE_EVENT_DAY_CONFLICT" };
  }
  if (!receipt.grant.scope?.patientIds?.includes(history.patientId)
      || (history.appointmentId && !receipt.grant.scope?.appointmentIds?.includes(history.appointmentId))
      || (history.queueEntryId && !receipt.grant.scope?.queueEntryIds?.includes(history.queueEntryId))) {
    return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_LIVE_SCOPE_CHANGED" };
  }
  const patient = await tx.patient.findUnique({ where: { id: history.patientId }, include: { user: { include: { role: true } } } });
  const archive = await tx.archive.findFirst({ where: { entityType: "PATIENT", entityId: history.patientId, restoredAt: null }, select: { id: true } });
  if (!patient || patient.user.status !== "ACTIVE" || patient.user.deletedAt || patient.user.role.code !== "PATIENT"
      || !patient.user.role.isActive || archive) return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_LIVE_PATIENT_CHANGED" };
  if (!appointment) {
    const competing = await tx.appointment.findFirst({ where: { patientId: history.patientId, doctorId: history.doctorId,
      appointmentDate: history.clinicDate }, select: { id: true } });
    const activeQueue = await tx.queue.findFirst({ where: { queueSessionId: session.id, patientId: history.patientId,
      status: { in: ["WAITING", "CALLED", "SERVING", "SKIPPED"] } }, select: { id: true } });
    if (competing || activeQueue || !history.provisionalLabel) return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_LIVE_VISIT_AMBIGUOUS" };
  }
  if (Boolean(history.appointmentId) !== Boolean(appointment) || Boolean(history.queueEntryId) !== Boolean(queue)) {
    return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_LIVE_BASE_CHANGED" };
  }
  return { ...comparison, type: "ACTIVE_HANDOFF", version: versionOf(session, appointment, queue),
    canonicalStatus: queue?.status ?? null, officialQueueNumber: queue?.queueNumber ?? null,
    consequence: queue ? "Existing live queue state and number stay unchanged."
      : "A new official queue number will be assigned in WAITING state; local call/serve events are not replayed." };
}

async function finishedProposal(tx, receipt, history) {
  if (history.events.at(-1)?.type !== "FINISHED" || !history.queueEntryId || !history.appointmentId
      || !["NEEDS_REVIEW", "WAITING_DEPENDENCY"].includes(receipt.state)) {
    return { state: "UNAVAILABLE", reasonCode: "OFFLINE_FINISHED_SAME_POINTER_REQUIRED" };
  }
  await revalidateOfflineApplicationAuthority(tx, receipt);
  const live = await versionContext(tx, history);
  if (!live.queue || !live.appointment || live.queue.status !== "SERVING"
      || live.session.currentlyServingNumber !== live.queue.queueNumber) {
    return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_LIVE_SERVING_POINTER_CONFLICT" };
  }
  const payload = await readOfflineStagedPayload(tx, receipt);
  const decision = await evaluateOfflineClinicalHistory(tx, receipt, payload, { allowSamePointer: true });
  if (decision.state !== "APPLIED") return { state: decision.state, reasonCode: decision.reasonCode };
  const diagnosis = await selectCheckedDiagnosisForHistory(tx, { ...history, receipt }, { allowSamePointerReview: true });
  if (diagnosis.state !== "READY") return { state: diagnosis.state, reasonCode: diagnosis.reasonCode };
  return { state: "PROPOSAL", type: "FINISHED_SAME_POINTER", historyReceiptId: receipt.id,
    patientId: history.patientId, appointmentId: history.appointmentId, queueEntryId: history.queueEntryId,
    localStatus: "FINISHED", canonicalStatus: live.queue.status, officialQueueNumber: live.queue.queueNumber,
    currentDiagnosis: live.appointment.diagnosis ?? null, proposedDiagnosis: diagnosis.diagnosis,
    version: live.version, consequence: "Complete this exact visit and clear only its unchanged serving pointer." };
}

async function proposalFor(tx, receipt, history) {
  if (history.claim.releasedAt || history.claim.reconciledAt) {
    return { state: "UNAVAILABLE", reasonCode: "OFFLINE_LIVE_CLAIM_CHANGED" };
  }
  return history.events.at(-1)?.type === "FINISHED"
    ? finishedProposal(tx, receipt, history) : activeProposal(tx, receipt, history);
}

function endTime(start) {
  const [hour, minute] = start.split(":").map(Number);
  const end = Math.min(hour * 60 + minute + 30, 1439);
  return `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
}

async function applyActiveHandoff(tx, receipt, history, proposal) {
  if (history.appointmentId) return { patientId: history.patientId,
    appointmentId: history.appointmentId, queueEntryId: history.queueEntryId };
  const firstAt = new Date(history.events[0].occurredAt);
  const startTime = getBusinessTimeText(firstAt);
  if (startTime === "23:59") fail("OFFLINE_LIVE_TIME_CONFLICT");
  const appointment = await tx.appointment.create({ data: { patientId: history.patientId,
    doctorId: history.doctorId, appointmentDate: history.clinicDate, startTime, endTime: endTime(startTime),
    source: "WALK_IN", bookingPath: "SCHEDULE", status: "CHECKED_IN", bookedById: receipt.ownerUserId,
    checkedInAt: firstAt } });
  const queue = await assignQueueEntry(tx, receipt.ownerUserId, appointment, null);
  if (queue.queueSessionId !== history.claim.queueSessionId || queue.queueNumber <= proposal.version.lastIssuedNumber) {
    fail("OFFLINE_LIVE_NUMBER_CONFLICT");
  }
  return { patientId: history.patientId, appointmentId: appointment.id, queueEntryId: queue.id };
}

async function resolvePredecessors(tx, decision, rows, terminal, now) {
  for (const row of rows.slice(0, -1)) {
    if (["APPLIED", "RESOLVED"].includes(row.receipt.state)) continue;
    await transitionOfflineActionReceipt(tx, { ...identity(row.receipt), actorUserId: row.receipt.ownerUserId,
      state: "RESOLVED", resolutionCode: decision === "CONFIRM_ACTIVE_HANDOFF"
        ? "SUPERSEDED_BY_LIVE_HANDOFF" : "SUPERSEDED_BY_APPLIED_HISTORY",
      ...(terminal.state === "APPLIED" ? { resolvedByReceiptId: terminal.id } : {}), now }, async () => ({
      patientId: terminal.canonicalPatientId, appointmentId: terminal.canonicalAppointmentId,
      queueEntryId: terminal.canonicalQueueEntryId,
    }));
  }
}

async function reopenSamePointerDependents(tx, receipt, now) {
  const scoped = { ownerUserId: receipt.ownerUserId, deviceId: receipt.deviceId, grantId: receipt.grantId };
  const bills = await tx.offlineActionReceipt.findMany({ where: { ...scoped, kind: "bill.draft",
    state: "NEEDS_REVIEW", reasonCode: "OFFLINE_BILL_HISTORY_REVIEW",
    billDraft: { historyActionId: receipt.actionId } }, take: 101 });
  if (bills.length > 100) fail("OFFLINE_LIVE_DEPENDENCY_LIMIT");
  for (const bill of bills) {
    await transitionOfflineActionReceipt(tx, { ...identity(bill), actorUserId: receipt.ownerUserId,
      state: "WAITING_DEPENDENCY", reasonCode: "OFFLINE_BILL_HISTORY_PENDING", now });
    const cash = await tx.offlineActionReceipt.findMany({ where: { ...scoped, kind: "cash.capture",
      state: "NEEDS_REVIEW", reasonCode: "OFFLINE_CASH_BILL_REVIEW",
      cashCapture: { billActionId: bill.actionId } }, take: 101 });
    if (cash.length > 100) fail("OFFLINE_LIVE_DEPENDENCY_LIMIT");
    for (const item of cash) await transitionOfflineActionReceipt(tx, { ...identity(item),
      actorUserId: receipt.ownerUserId, state: "WAITING_DEPENDENCY",
      reasonCode: "OFFLINE_CASH_BILL_PENDING", now });
  }
}

export function createOfflineQueueResumeService({ database, clock = () => new Date() }) {
  return {
    async proposal(auth, { deviceId, actionId }) {
      return database.$transaction(async (tx) => {
        const { receipt, history } = await context(tx, auth, deviceId, actionId, clock());
        const proposal = await proposalFor(tx, receipt, history);
        return { actionId, deviceId, ...proposal };
      });
    },
    async confirm(auth, rawInput) {
      const input = offlineQueueResumeConfirmationSchema.parse(rawInput);
      const result = await runSerializableTransaction(database, async (tx) => {
        const now = clock();
        const { person, receipt, history } = await context(tx, auth, input.deviceId, input.actionId, now);
        await tx.$queryRaw`SELECT "id" FROM "QueueSession" WHERE "id"=${history.claim.queueSessionId}::uuid FOR UPDATE`;
        await tx.$queryRaw`SELECT "id" FROM "OfflineActionReceipt" WHERE "id"=${receipt.id}::uuid FOR UPDATE`;
        const terminal = await tx.offlineActionReceipt.findUniqueOrThrow({ where: { id: receipt.id } });
        if (["RESOLVED", "APPLIED"].includes(terminal.state)) {
          const audit = await tx.auditTrail.findFirst({ where: { action: "OFFLINE_QUEUE_RESUME_CONFIRMED",
            entityType: "OFFLINE_ACTION", entityId: receipt.id }, orderBy: { createdAt: "desc" } });
          if (audit?.newValues?.resumeId !== input.resumeId || audit.newValues.decision !== input.decision
              || !audit.newValues.expected || !sameVersion(audit.newValues.expected, input.expected)) {
            fail("OFFLINE_LIVE_ALREADY_DECIDED");
          }
          return { state: terminal.state, actionId: input.actionId, resumeId: input.resumeId,
            appointmentId: terminal.canonicalAppointmentId, queueEntryId: terminal.canonicalQueueEntryId,
            officialQueueNumber: audit.newValues.officialQueueNumber, replay: true,
            wakeReceiptId: input.decision === "CONFIRM_FINISHED_SAME_POINTER" ? terminal.id : null };
        }
        const proposal = await proposalFor(tx, receipt, history);
        if (proposal.state !== "PROPOSAL" || !sameVersion(proposal.version, input.expected)
            || (input.decision === "CONFIRM_ACTIVE_HANDOFF" ? proposal.type !== "ACTIVE_HANDOFF"
              : proposal.type !== "FINISHED_SAME_POINTER")) fail("OFFLINE_LIVE_PROPOSAL_STALE");
        const chain = await chainFor(tx, history, proposal.canonicalStatus ?? "NEW");
        if (chain.state !== "READY") fail(chain.reasonCode);
        let updated;
        if (input.decision === "CONFIRM_ACTIVE_HANDOFF") {
          updated = await transitionOfflineActionReceipt(tx, { ...identity(receipt), actorUserId: person.userId,
            state: "RESOLVED", resolutionCode: "OFFLINE_ACTIVE_HANDOFF_CONFIRMED", now },
          (transaction) => applyActiveHandoff(transaction, receipt, history, proposal));
        } else {
          const payload = await readOfflineStagedPayload(tx, receipt);
          const decision = await evaluateOfflineClinicalHistory(tx, receipt, payload, { allowSamePointer: true });
          if (decision.state !== "APPLIED") fail("OFFLINE_LIVE_PROPOSAL_STALE");
          updated = await applyOfflineCapture(tx, identity(receipt), decision.effect, { now });
          await reopenSamePointerDependents(tx, receipt, now);
          await wakeRelatedOfflineCaptures(tx, updated.id, updated, payload, now);
        }
        await resolvePredecessors(tx, input.decision, chain.rows, updated, now);
        const queue = await tx.queue.findUniqueOrThrow({ where: { id: updated.canonicalQueueEntryId } });
        await tx.auditTrail.create({ data: { actorUserId: person.userId, action: "OFFLINE_QUEUE_RESUME_CONFIRMED",
          entityType: "OFFLINE_ACTION", entityId: receipt.id,
          newValues: { resumeId: input.resumeId, decision: input.decision, appointmentId: updated.canonicalAppointmentId,
            queueEntryId: queue.id, officialQueueNumber: queue.queueNumber, expected: input.expected } } });
        return { state: updated.state, actionId: input.actionId, resumeId: input.resumeId,
          appointmentId: updated.canonicalAppointmentId, queueEntryId: queue.id,
          officialQueueNumber: queue.queueNumber, replay: false, wakeReceiptId: input.decision === "CONFIRM_FINISHED_SAME_POINTER" ? updated.id : null };
      }, { retryCodes: ["P2034", "P2002"], retryDelayMs: 10, transactionOptions: { timeout: 15000 } });
      let dependentWorkPending = false;
      if (result.wakeReceiptId) {
        try {
          const progress = await reevaluateOfflineCaptures(database, result.wakeReceiptId, { adapters: {
            "queue.history": evaluateOfflineClinicalHistory, "diagnosis.draft": evaluateOfflineDiagnosisDraft,
            "bill.draft": evaluateOfflineBillDraft, "cash.capture": evaluateOfflineCashCapture,
          } });
          dependentWorkPending = progress.remainingWork;
        } catch { dependentWorkPending = true; }
      }
      const { wakeReceiptId: _wakeReceiptId, ...response } = result;
      return { ...response, dependentWorkPending };
    },
  };
}
