import { projectionSchema, selectFields, patientSchema, appointmentSchema, queueSchema, queueSessionSchema,
  scheduleSchema, exceptionSchema, rateSchema, discountSchema, prioritySchema, billSchema } from "../lan/preparation/contracts.js";

const plain = value => JSON.parse(JSON.stringify(value));
const ACTIVE_QUEUE = ["WAITING", "CALLED", "SERVING", "SKIPPED"];
const eligibleVisit = ["CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION", "COMPLETED"];
const fields = schema => selectFields(schema);
async function bounded(model, args, limit) {
  const rows = await model.findMany({ ...args, take: limit + 1 });
  if (rows.length > limit) throw new Error("Selected preparation exceeds a record bound.");
  return rows;
}

export async function selectedProjection(tx, { scope, actor, selectedPatientIds }) {
  const selected = [...new Set(selectedPatientIds)].sort();
  if (!selected.length || selected.length !== selectedPatientIds.length || selected.length > 1000) throw new Error("Explicit unique patient selection required.");
  const day = scope.clinicDate, doctorId = scope.doctorId, exclusions = [], blockers = [];
  const doctor = await tx.doctor.findUniqueOrThrow({ where: { id: doctorId }, select: { firstName: true, lastName: true } });
  const archived = await tx.archive.findMany({ where: { entityType: "PATIENT", restoredAt: null, entityId: { in: selected } }, select: { entityId: true } });
  const rows = await tx.patient.findMany({ where: { id: { in: selected }, user: { status: "ACTIVE", deletedAt: null },
    ...(actor.roleCode === "DOCTOR" ? { appointments: { some: { doctorId, OR: [{ appointmentDate: day }, { status: "COMPLETED" }] } } } : {}) },
  select: fields(patientSchema) });
  const patients = rows.filter(row => !archived.some(archive => archive.entityId === row.id)).sort((a, b) => a.id.localeCompare(b.id));
  const ids = patients.map(row => row.id);
  for (const id of selected.filter(id => !ids.includes(id))) exclusions.push({ entity: "PATIENT", id, reason: "UNAVAILABLE_OR_UNAUTHORIZED" });
  const allVisits = await bounded(tx.appointment, { where: { doctorId, appointmentDate: day, patientId: { in: ids } },
    select: fields(appointmentSchema), orderBy: { id: "asc" } }, 500);
  const appointments = allVisits.filter(row => eligibleVisit.includes(row.status));
  for (const visit of allVisits.filter(row => !eligibleVisit.includes(row.status))) exclusions.push({ entity: "APPOINTMENT", id: visit.id, reason: "VISIT_NOT_ELIGIBLE" });
  const queueSession = await tx.queueSession.findUnique({ where: { doctorId_queueDate: { doctorId, queueDate: day } }, select: fields(queueSessionSchema) });
  const queues = queueSession ? await bounded(tx.queue, { where: { queueSessionId: queueSession.id, patientId: { in: ids },
    appointmentId: { in: appointments.map(row => row.id) } },
    select: fields(queueSchema), orderBy: { queueNumber: "asc" } }, 500) : [];
  const omittedActiveQueue = queueSession ? await tx.queue.count({ where: { queueSessionId: queueSession.id,
    status: { in: ACTIVE_QUEUE }, OR: [{ patientId: { notIn: ids } }, { appointmentId: null }, { appointmentId: { notIn: appointments.map(row => row.id) } }] } }) : 0;
  if (omittedActiveQueue) blockers.push("ACTIVE_QUEUE_NOT_FULLY_PREPARED");
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(day).toUpperCase();
  const schedules = await bounded(tx.doctorSchedule, { where: { doctorId, isActive: true, dayOfWeek: weekday,
    effectiveFrom: { lte: day }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: day } }] },
    select: fields(scheduleSchema), orderBy: { id: "asc" } }, 100);
  const exceptions = await bounded(tx.scheduleException, { where: { doctorId, exceptionDate: day }, select: fields(exceptionSchema), orderBy: { id: "asc" } }, 100);
  const rates = await bounded(tx.doctorServicePriceRule, { where: { doctorId, isActive: true, removedAt: null,
    OR: [{ category: "APPOINTMENT" }, { category: null, code: { in: ["OPD_CONSULTATION", "OPD_SCHEDULE_CONSULTATION"] } }] },
    select: fields(rateSchema), orderBy: { id: "asc" } }, 100);
  if (!rates.length) blockers.push("DOCTOR_CONSULTATION_RATE_REQUIRED");
  if (!schedules.length) blockers.push("CURRENT_SCHEDULE_REQUIRED");
  const discounts = await bounded(tx.discountRule, { where: { isActive: true, AND: [
    { OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: day } }] }, { OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: day } }] }] },
    select: fields(discountSchema), orderBy: { id: "asc" } }, 100);
  const priorities = await bounded(tx.priorityRequest, { where: { patientId: { in: ids }, OR: [
    { appointmentId: { in: appointments.map(row => row.id) } }, { queueEntryId: { in: queues.map(row => row.id) } }] }, select: fields(prioritySchema), orderBy: { id: "asc" } }, 1000);
  // Raw provider references derive conservative eligibility and never leave this function.
  const billSelect = fields(billSchema);
  for (const key of ["gatewayUncertain", "cashEligible"]) delete billSelect[key];
  billSelect.lineItems = { take: 101, orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: fields(billSchema.shape.lineItems.element) };
  billSelect.discounts = { take: 101, orderBy: { discountRuleId: "asc" }, select: fields(billSchema.shape.discounts.element) };
  billSelect.checkoutSessions = { take: 101, orderBy: { id: "asc" }, select: fields(billSchema.shape.checkoutSessions.element) };
  Object.assign(billSelect, { gatewayOperationToken: true, paymongoCheckoutSessionId: true, paymongoStatus: true,
    paymongoQrGeneratedAt: true, paymongoPaymentIntentId: true, paymongoPaymentId: true, paymongoWebhookEventId: true,
    paymongoQrPaymentMethodId: true, paymongoCheckoutCreatedAt: true, gatewayOperationKind: true, gatewayOperationStartedAt: true,
    paymongoCheckoutUrl: true, paymongoQrExpiresAt: true, paymentProvider: true });
  const rawBills = await bounded(tx.paymentRecord, { where: { appointmentId: { in: appointments.map(row => row.id) } }, select: billSelect, orderBy: { id: "asc" } }, 500);
  const [evidenceSchema] = await tx.$queryRaw`SELECT to_regclass('public."LanGatewayEvidence"') IS NOT NULL AS installed`;
  const pendingGatewayEvidence = evidenceSchema.installed && (await tx.$queryRaw`SELECT EXISTS(SELECT 1 FROM "LanGatewayEvidence" e
    JOIN "LanGatewayApplication" a ON a."evidenceId"=e.id WHERE a.state<>'APPLIED'
    AND (jsonb_array_length(e."scopeIds")=0 OR e."scopeIds" ? ${scope.id})) AS pending`)[0].pending;
  const bills = rawBills.map(raw => {
    const { gatewayOperationToken, paymongoCheckoutSessionId, paymongoStatus, paymongoQrGeneratedAt, paymongoPaymentIntentId,
      paymongoPaymentId, paymongoWebhookEventId, paymongoQrPaymentMethodId, paymongoCheckoutCreatedAt,
      paymongoCheckoutUrl, paymongoQrExpiresAt, gatewayOperationKind, gatewayOperationStartedAt, paymentProvider, ...bill } = raw;
    const terminal = ["expired", "cancelled", "failed"].includes(String(paymongoStatus ?? "").toLowerCase());
    const uncertainHistory = bill.checkoutSessions.some(row => !["EXPIRED", "FAILED"].includes(row.lifecycle) ||
      row.reconciliationStatus && row.reconciliationStatus !== "REVIEWED" || row.paidAt || row.paidAmountCentavos != null || row.paidCurrency);
    const providerMarker = Boolean(paymongoStatus || paymongoCheckoutSessionId || paymongoPaymentIntentId || paymongoQrGeneratedAt ||
      paymongoQrPaymentMethodId || paymongoCheckoutCreatedAt || paymongoCheckoutUrl || paymongoQrExpiresAt || paymentProvider);
    const gatewayUncertain = Boolean(pendingGatewayEvidence || gatewayOperationToken || gatewayOperationKind || gatewayOperationStartedAt ||
      paymongoPaymentId || paymongoWebhookEventId || providerMarker && !terminal || uncertainHistory);
    const complete = appointments.find(row => row.id === bill.appointmentId)?.status === "COMPLETED";
    const cashEligible = Boolean(complete && !gatewayUncertain && bill.method === "CASH" && bill.status === "UNPAID" && bill.isPosted &&
      bill.amountDue.greaterThan(0) && bill.amountPaid.isZero() && bill.doctorServicePriceRuleId && !bill.servicePriceRuleId);
    return { ...bill, gatewayUncertain, cashEligible };
  });
  return projectionSchema.parse(plain({ snapshotVersion: 1, doctorName: `${doctor.firstName} ${doctor.lastName}`, selectedPatientIds: ids, patients, appointments, queues, queueSession,
    schedules, exceptions, rates, discounts, priorities, bills, exclusions, blockers, omittedActiveQueue }));
}
