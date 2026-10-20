import { enqueueOfflineAction } from "../actionQueue.js";
import { renewQueueWriter } from "./queueWriter.js";
import { createInitialQueueState, selectLocallyFinishedVisits } from "./localQueue.js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxCentavos = 100_000_000;
const instant = (value) => typeof value === "string" && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString() === value;
const fail = (message) => { throw new Error(message); };

export function parsePesos(value, { positive = false } = {}) {
  const text = String(value ?? "").trim();
  if (!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/.test(text)) fail("Enter a peso amount with no more than two decimal places.");
  const [pesos, fraction = ""] = text.split(".");
  const centavos = Number(pesos) * 100 + Number(fraction.padEnd(2, "0"));
  if (centavos > maxCentavos || (positive && centavos === 0)) fail("Enter a positive amount no greater than PHP 1,000,000.00.");
  return centavos;
}

export const formatCentavos = (value) => new Intl.NumberFormat("en-PH", {
  style: "currency", currency: "PHP", minimumFractionDigits: 2, maximumFractionDigits: 2,
}).format(value / 100);

export function preparedRateForTurn(snapshot, session, turn) {
  const preparedVisit = snapshot?.sections?.visits?.find((visit) => visit.id === turn.appointmentId);
  if (!session.scope?.patientIds?.includes(turn.patientId)
      || (turn.appointmentId && !session.scope?.appointmentIds?.includes(turn.appointmentId))
      || (turn.appointmentId && (!preparedVisit || preparedVisit.patientId !== turn.patientId
      || preparedVisit.doctorId !== session.doctorId))) fail("This visit is outside the prepared doctor clinic.");
  const bookingPath = preparedVisit?.bookingPath ?? "SCHEDULE";
  const code = bookingPath === "SCHEDULE" ? "OPD_SCHEDULE_CONSULTATION"
    : bookingPath === "APPOINTMENT" ? "OPD_CONSULTATION" : null;
  if (!code) fail("This booking path has no prepared consultation rate.");
  const rates = snapshot?.sections?.rates?.filter((rate) => rate.doctorId === session.doctorId
    && rate.code === code && rate.category === "APPOINTMENT" && rate.currency === "PHP") ?? [];
  if (rates.length !== 1 || !uuid.test(rates[0].id) || !instant(rates[0].updatedAt)
      || parsePesos(rates[0].amount, { positive: true }) === 0) fail("A unique prepared doctor rate is required for this consultation.");
  return rates[0];
}

export function buildNewBillSnapshot(rate, { lineItems = [], discount = "0" } = {}) {
  if (!uuid.test(rate?.id ?? "") || !instant(rate?.updatedAt) || !Array.isArray(lineItems)
      || lineItems.length > 20) fail("The prepared rate or additional services are invalid.");
  const rateAmountCentavos = parsePesos(rate.amount, { positive: true });
  const items = lineItems.map((item) => {
    const label = String(item.label ?? "").trim();
    if (label.length < 2 || label.length > 150) fail("Each service needs a label of 2 to 150 characters.");
    return { label, amountCentavos: parsePesos(item.amount, { positive: true }) };
  });
  const subtotalCentavos = rateAmountCentavos + items.reduce((sum, item) => sum + item.amountCentavos, 0);
  if (subtotalCentavos > maxCentavos) fail("The subtotal cannot exceed PHP 1,000,000.00.");
  const discountCentavos = parsePesos(discount);
  if (discountCentavos >= subtotalCentavos) fail("The discount must leave a positive amount due for onsite cash.");
  return { rateRuleId: rate.id, rateUpdatedAt: rate.updatedAt, rateAmountCentavos,
    lineItems: items, subtotalCentavos, discountCentavos, amountDueCentavos: subtotalCentavos - discountCentavos };
}

export function validateBillSnapshot(value) {
  const money = (number) => Number.isInteger(number) && number >= 0 && number <= maxCentavos;
  if (!value || !money(value.rateAmountCentavos) || !Array.isArray(value.lineItems)
      || value.lineItems.length > 20 || !money(value.subtotalCentavos)
      || !money(value.discountCentavos) || !money(value.amountDueCentavos)
      || value.amountDueCentavos <= 0 || Boolean(value.rateRuleId) !== Boolean(value.rateUpdatedAt)
      || (value.rateRuleId !== null && !uuid.test(value.rateRuleId))
      || (value.rateUpdatedAt !== null && !instant(value.rateUpdatedAt))
      || value.lineItems.some((item) => !item || String(item.label ?? "").trim().length < 2
        || String(item.label).length > 150 || !money(item.amountCentavos) || item.amountCentavos === 0)
      || value.rateAmountCentavos + value.lineItems.reduce((sum, item) => sum + item.amountCentavos, 0) !== value.subtotalCentavos
      || value.subtotalCentavos - value.discountCentavos !== value.amountDueCentavos) {
    fail("The saved bill snapshot is inconsistent. Keep it for online review.");
  }
  return value;
}

function preparedBillForTurn(snapshot, turn) {
  const visit = snapshot?.sections?.visits?.find((row) => row.id === turn.appointmentId);
  if (!visit?.bill) return null;
  if (visit.patientId !== turn.patientId || visit.bill.appointmentId !== visit.id) {
    fail("The prepared bill does not match this visit. Keep it for online review.");
  }
  return visit.bill;
}

export function selectOfflineBillingVisits(queueState, snapshot, session, records) {
  if (queueState?.doctorId !== session.doctorId || queueState.claimId !== session.claimId
      || queueState.deviceId !== session.identity?.deviceId || queueState.ownerUserId !== session.identity?.ownerUserId
      || queueState.queueSessionId !== session.queueSessionId || queueState.clinicDate !== session.clinicDate) {
    fail("The local queue does not match this billing authority.");
  }
  const finished = selectLocallyFinishedVisits(queueState);
  const finishedAppointments = new Set(finished.map((turn) => turn.appointmentId));
  const preparedCompleted = snapshot.sections.visits.filter((visit) => visit.bill?.cashEligible
    && visit.doctorId === session.doctorId && !finishedAppointments.has(visit.id)
    && session.scope?.patientIds?.includes(visit.patientId) && session.scope?.appointmentIds?.includes(visit.id))
    .map((visit) => ({ localConsultationId: visit.id, patientId: visit.patientId, appointmentId: visit.id,
      queueEntryId: visit.queueEntryId, provisionalLabel: "Prepared completed visit", finishedAt: null,
      historyActionId: null }));
  return [...finished, ...preparedCompleted].map((turn) => {
    if (!session.scope?.patientIds?.includes(turn.patientId)
        || (turn.appointmentId && !session.scope?.appointmentIds?.includes(turn.appointmentId))) {
      fail("A local billing visit is outside the prepared patient scope.");
    }
    if (turn.finishedAt && !uuid.test(turn.historyActionId ?? "")) fail("A finished visit needs its saved queue history.");
    const preparedBill = preparedBillForTurn(snapshot, turn);
    const bills = records.filter((row) => turn.historyActionId && row.action.kind === "bill.draft"
      && row.action.payload.historyActionId === turn.historyActionId);
    if (bills.length > 1) fail("Multiple local bills exist for one visit. Preserve them for review.");
    const billAction = bills[0]?.action ?? null;
    if (billAction && (billAction.payload.doctorId !== session.doctorId
        || billAction.payload.appointmentId !== turn.appointmentId || preparedBill)) {
      fail("A saved local bill no longer matches its prepared visit. Preserve it for review.");
    }
    const cash = records.filter((row) => row.action.kind === "cash.capture"
      && (row.action.payload.billActionId === billAction?.actionId
        || (preparedBill && row.action.payload.existingPaymentId === preparedBill.id)));
    if (cash.length > 1) fail("Multiple cash captures exist for one bill. Preserve them for review.");
    return { ...turn, preparedBill, billAction, cashRecord: cash[0] ?? null };
  });
}

export function pendingCashTotals(records) {
  const pending = records.filter((row) => row.action.kind === "cash.capture"
    && !["APPLIED", "RESOLVED"].includes(row.acknowledgement?.state));
  return { count: pending.length, amountCentavos: pending.reduce((sum, row) => sum + row.action.payload.amountCollectedCentavos, 0) };
}

function requireFinancialAuthority(session, writer) {
  if (session?.role !== "DOCTOR_SECRETARY" || !session.actionKinds?.includes("bill.draft")
      || !session.actionKinds?.includes("cash.capture") || !uuid.test(session.doctorId ?? "")
      || !writer) fail("This device does not hold the prepared secretary billing authority.");
}

async function currentVisit(session, snapshot, writer, localConsultationId) {
  requireFinancialAuthority(session, writer);
  await session.checkAccess();
  if (!await renewQueueWriter(writer)) fail("The local queue writer lock was lost. Reopen this workspace.");
  const state = await session.readQueueState() ?? createInitialQueueState(snapshot, session);
  const records = await session.syncRecords();
  const visit = selectOfflineBillingVisits(state, snapshot, session, records)
    .find((row) => row.localConsultationId === localConsultationId);
  if (!visit) fail("Only a locally finished prepared visit can be billed.");
  return { visit, records };
}

export async function captureOfflineBill(session, snapshot, writer, localConsultationId, input) {
  const { visit } = await currentVisit(session, snapshot, writer, localConsultationId);
  if (!visit.historyActionId) fail("A new bill needs a locally finished queue turn.");
  if (visit.preparedBill || visit.billAction || visit.cashRecord) fail("This visit already has a bill. Use its saved snapshot.");
  const rate = preparedRateForTurn(snapshot, session, visit);
  const payload = { doctorId: session.doctorId, historyActionId: visit.historyActionId,
    appointmentId: visit.appointmentId, snapshot: buildNewBillSnapshot(rate, input) };
  return enqueueOfflineAction(session, { kind: "bill.draft", payload, capturedAt: await session.checkAccess() });
}

export async function captureOfflineCash(session, snapshot, writer, localConsultationId, input) {
  const { visit } = await currentVisit(session, snapshot, writer, localConsultationId);
  if (visit.cashRecord) fail("Cash was already captured for this bill. Do not collect it twice.");
  if (input.method !== "CASH") fail("Only physical onsite cash can be captured offline.");
  const paperReceiptReference = String(input.paperReceiptReference ?? "").trim();
  if (!paperReceiptReference || paperReceiptReference.length > 150) fail("Enter the paper receipt reference (up to 150 characters).");
  const existing = visit.preparedBill;
  if (existing && !existing.cashEligible) fail("This prepared bill is not eligible for offline cash collection.");
  const bill = visit.billAction;
  if (Boolean(existing) === Boolean(bill)) fail("A single eligible prepared or local bill is required.");
  const billSnapshot = existing?.captureSnapshot ?? bill.payload.snapshot;
  validateBillSnapshot(billSnapshot);
  if (existing && (!uuid.test(existing.id ?? "") || !Number.isInteger(existing.billRevision)
      || existing.billRevision < 0)) fail("The prepared bill reference or revision is invalid.");
  const amountCollectedCentavos = parsePesos(input.amount, { positive: true });
  if (amountCollectedCentavos < billSnapshot.amountDueCentavos) fail("Cash collected must cover the full amount due.");
  const collectedAt = await session.checkAccess();
  const payload = { doctorId: session.doctorId, billActionId: bill?.actionId ?? null,
    existingPaymentId: existing?.id ?? null, billRevision: existing?.billRevision ?? null,
    snapshot: structuredClone(billSnapshot), amountCollectedCentavos, method: "CASH", collectedAt,
    paperReceiptReference };
  return enqueueOfflineAction(session, { kind: "cash.capture", payload, capturedAt: collectedAt });
}
