import { OFFLINE_SNAPSHOT_LIMITS as limits, OFFLINE_SNAPSHOT_SECTIONS } from "../../../shared/offlineSnapshotProtocol.js";
import { canonicalJson, offlineDigest } from "../security/offlineGrantCrypto.js";
import { offlineFailure } from "./offlinePersonnelService.js";
import { billSelect, exactMoney, patientProjection, patientSelect, queueProjection, queueSelect, versioned, visitProjection, visitSelect } from "./offlineSnapshotProjection.js";
import { newWalkInPatientSchema } from "../common/validators/walkInSchemas.js";

const days = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const currentStatuses = ["CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"];

function bounded(rows, maximum, section) {
  if (rows.length > maximum) offlineFailure("OFFLINE_SNAPSHOT_TOO_LARGE", `The ${section} section exceeds the offline transfer budget.`, 413);
  return rows;
}

async function patientsForScope(tx, ids) {
  bounded(ids, limits.patients, "patients");
  if (!ids.length) return [];
  const patients = await tx.patient.findMany({ where: { id: { in: ids }, user: { status: "ACTIVE", deletedAt: null,
    role: { code: "PATIENT", isActive: true } } }, select: patientSelect, orderBy: { id: "asc" }, take: limits.patients + 1 });
  const archived = await tx.archive.findFirst({ where: { entityType: "PATIENT", restoredAt: null, entityId: { in: ids } }, select: { id: true } });
  if (patients.length !== ids.length || archived) offlineFailure("OFFLINE_PATIENT_UNAVAILABLE", "A selected or queued patient is inactive or archived. Refresh the clinic selection online.", 409);
  return patients.map(patientProjection);
}

async function automaticSecretaryPatientIds(tx) {
  const patients = await tx.$queryRaw`
    SELECT p."id"
    FROM "PatientProfile" p
    JOIN "User" u ON u."id" = p."userId"
    JOIN "Role" r ON r."id" = u."roleId"
    WHERE u."status" = 'ACTIVE' AND u."deletedAt" IS NULL
      AND r."code" = 'PATIENT' AND r."isActive" = TRUE
      AND NOT EXISTS (
        SELECT 1 FROM "ArchiveRecord" a
        WHERE a."entityType" = 'PATIENT' AND a."entityId" = p."id"::text
          AND a."restoredAt" IS NULL
      )
    ORDER BY p."id" ASC
    LIMIT ${limits.patients + 1}`;
  if (patients.length > limits.patients) {
    offlineFailure("OFFLINE_PATIENT_DIRECTORY_TOO_LARGE",
      "The active patient directory exceeds the offline device limit. Select expected patients online instead.", 413);
  }
  return patients.map((patient) => patient.id);
}

async function secretarySections(tx, args, sections, visits) {
  const { context, selection, clinicDate } = args;
  const date = new Date(`${clinicDate}T00:00:00Z`);
  const queueRows = bounded(await tx.queue.findMany({ where: { queueSessionId: selection.queueSessionId }, select: queueSelect,
    orderBy: { id: "asc" }, take: limits.queue + 1 }), limits.queue, "queue");
  const visitIds = new Set(visits.map((v) => v.id));
  if (queueRows.some((q) => q.appointmentId && !visitIds.has(q.appointmentId))) offlineFailure("OFFLINE_ROSTER_INCONSISTENT", "The clinic queue contains a visit outside the prepared daily scope.", 409);
  sections.queue = queueProjection(queueRows);
  const selectedPatientIds = selection.patientIds.length
    ? selection.patientIds : await automaticSecretaryPatientIds(tx);
  const patientIds = [...new Set([...selectedPatientIds, ...visits.map((v) => v.patientId), ...queueRows.map((q) => q.patientId)])].sort();
  if (!patientIds.length) {
    offlineFailure("OFFLINE_PATIENT_SCOPE_REQUIRED", "No active patients are available for this clinic's offline walk-ins.", 409);
  }
  sections.patients = await patientsForScope(tx, patientIds);
  // Only completed consultations can enter the offline bill/cash flow. Keep
  // unrelated pending or terminal visit billing details out of the snapshot.
  const billVisitIds = visits.filter((visit) => visit.status === "COMPLETED").map((visit) => visit.id);
  const bills = billVisitIds.length
    ? bounded(await tx.paymentRecord.findMany({ where: { appointmentId: { in: billVisitIds },
      appointment: { doctorId: context.doctorId } }, select: billSelect, orderBy: { id: "asc" }, take: limits.visits + 1 }), limits.visits, "bills")
    : [];
  const byVisit = new Map(bills.map((b) => [b.appointmentId, b]));
  const pendingCheckoutReviews = bills.length
    ? bounded(await tx.paymentCheckoutSession.findMany({ where: { paymentId: { in: bills.map((bill) => bill.id) }, reconciliationStatus: "PENDING" },
      select: { paymentId: true }, orderBy: [{ paymentId: "asc" }, { id: "asc" }], take: limits.visits + 1 }), limits.visits, "pending checkout reviews")
    : [];
  const paymentsAwaitingCheckoutReview = new Set(pendingCheckoutReviews.map((row) => row.paymentId));
  sections.visits = visits.map((v) => {
    const bill = byVisit.get(v.id);
    return visitProjection(v, context.role, bill, bill ? paymentsAwaitingCheckoutReview.has(bill.id) : false);
  });
  const rates = bounded(await tx.doctorServicePriceRule.findMany({ where: { doctorId: context.doctorId, isActive: true,
    removedAt: null, code: { in: ["OPD_CONSULTATION", "OPD_SCHEDULE_CONSULTATION"] },
    OR: [{ category: "APPOINTMENT" }, { category: null }] }, select: { id: true, doctorId: true, code: true, category: true,
      name: true, amount: true, updatedAt: true }, orderBy: { id: "asc" }, take: limits.rates + 1 }), limits.rates, "rates");
  // Every consultation path supported by the selected window needs its own
  // doctor-owned rate. Never fill a missing rate from the global price table.
  const schedule = await tx.doctorSchedule.findUnique({ where: { id: selection.clinicWindowId }, select: { doctorId: true, bookingMethod: true } });
  const methods = schedule?.doctorId === context.doctorId ? [schedule.bookingMethod] : ["BOTH"];
  const requiredCodes = methods.includes("BOTH") ? ["OPD_CONSULTATION", "OPD_SCHEDULE_CONSULTATION"]
    : methods.includes("SCHEDULE") ? ["OPD_SCHEDULE_CONSULTATION"] : ["OPD_CONSULTATION"];
  if (requiredCodes.some((code) => !rates.some((rate) => rate.code === code && rate.amount.greaterThan(0)))) {
    offlineFailure("OFFLINE_CONSULTATION_RATE_REQUIRED", "Set a positive consultation rate for this doctor's clinic window before preparing offline cash work.", 409);
  }
  sections.rates = rates.map((r) => versioned({ id: r.id, doctorId: r.doctorId, code: r.code, category: r.category ?? "APPOINTMENT",
    name: r.name, amount: exactMoney(r.amount), currency: "PHP", updatedAt: r.updatedAt.toISOString() }));
  const discounts = bounded(await tx.discountRule.findMany({ where: { isActive: true,
    AND: [{ OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: date } }] }, { OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: date } }] }] },
    select: { id: true, code: true, name: true, valueType: true, value: true, requiresVerification: true, updatedAt: true },
    orderBy: { id: "asc" }, take: limits.discounts + 1 }), limits.discounts, "discounts");
  sections.discounts = discounts.map((d) => versioned({ id: d.id, code: d.code, name: d.name, valueType: d.valueType,
    value: exactMoney(d.value), requiresVerification: d.requiresVerification, updatedAt: d.updatedAt.toISOString() }));
  const schedules = bounded(await tx.doctorSchedule.findMany({ where: { doctorId: context.doctorId, isActive: true,
    dayOfWeek: days[date.getUTCDay()], effectiveFrom: { lte: date }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: date } }] },
    select: { id: true, startTime: true, endTime: true, bookingMethod: true, patientBookingOpensAt: true,
      slotDurationMinutes: true, maxPatients: true, updatedAt: true }, orderBy: { id: "asc" }, take: limits.schedules + 1 }), limits.schedules, "schedules");
  const exceptions = bounded(await tx.scheduleException.findMany({ where: { doctorId: context.doctorId, exceptionDate: date },
    select: { id: true, type: true, startTime: true, endTime: true }, orderBy: { id: "asc" }, take: limits.exceptions + 1 }), limits.exceptions, "exceptions");
  sections.schedules = [...schedules.map((s) => versioned({ ...s, kind: "WEEKLY", updatedAt: s.updatedAt.toISOString() })),
    ...exceptions.map((e) => versioned({ ...e, kind: "EXCEPTION" }))];
}

// The caller owns the serializable transaction and current authorization. This
// function reads only explicit columns; it never invokes a broad live serializer.
export async function projectOfflineDataset(tx, args) {
  const { context, selection, clinicDate, generatedAt, grantId } = args;
  if (!Object.hasOwn(OFFLINE_SNAPSHOT_SECTIONS, context.role)) offlineFailure("OFFLINE_ROLE_NOT_ALLOWED", "Offline data is unavailable for this role.");
  bounded(selection.patientIds, limits.selectedPatients, "selected patients");
  const identity = { preparationId: selection.preparationId, grantId, deviceId: selection.deviceId,
    ownerUserId: context.userId, doctorId: context.doctorId, queueSessionId: selection.queueSessionId, clinicDate, role: context.role };
  const doctor = context.doctorId ? await tx.doctor.findUnique({ where: { id: context.doctorId }, select: {
    id: true, firstName: true, middleName: true, lastName: true, suffix: true, roomNumber: true, isAcceptingAppointments: true, updatedAt: true,
  } }) : null;
  const queue = selection.queueSessionId ? await tx.queueSession.findUnique({ where: { id: selection.queueSessionId },
    select: { id: true, doctorId: true, status: true, lastIssuedNumber: true, currentlyServingNumber: true, updatedAt: true } }) : null;
  if (selection.queueSessionId && (!queue || queue.doctorId !== context.doctorId
      || (context.role === "DOCTOR_SECRETARY" ? queue.status !== "OPEN" : queue.status === "CLOSED"))) {
    offlineFailure("OFFLINE_QUEUE_UNAVAILABLE", "This clinic queue is unavailable.", 409);
  }
  const sections = { clinic: [versioned({ id: context.doctorId ?? "registration", clinicDate, doctorId: context.doctorId,
    hospitalTimeZone: "Asia/Manila", doctor: doctor ? { id: doctor.id,
      name: [doctor.firstName, doctor.middleName, doctor.lastName, doctor.suffix].filter(Boolean).join(" "),
      roomNumber: doctor.roomNumber, isAcceptingAppointments: doctor.isAcceptingAppointments, updatedAt: doctor.updatedAt.toISOString() } : null,
    queueSession: queue ? { ...queue, updatedAt: queue.updatedAt.toISOString() } : null })] };
  if (context.role === "OPD_STAFF") {
    if (selection.patientIds.length || selection.queueSessionId || selection.clinicWindowId) offlineFailure("OFFLINE_SCOPE_INVALID", "Staff registration does not include a patient directory.", 400);
    sections.registration = [versioned({ id: "patient-registration-v1", schemaVersion: 1,
      fields: Object.keys(newWalkInPatientSchema.shape), officialRegistrationRequiresOnlineReview: true,
      createsAppointment: false, createsQueueEntry: false })];
  } else {
    const statuses = context.role === "DOCTOR" ? currentStatuses : [...currentStatuses, "COMPLETED", "NO_SHOW", "CANCELLED", "EXPIRED", "REJECTED"];
    const visits = bounded(await tx.appointment.findMany({ where: { doctorId: context.doctorId,
      appointmentDate: new Date(`${clinicDate}T00:00:00Z`), status: { in: statuses } }, select: visitSelect,
      orderBy: { id: "asc" }, take: limits.visits + 1 }), limits.visits, "visits");
    if (visits.some((v) => v.queue && selection.queueSessionId && v.queue.queueSessionId !== selection.queueSessionId)) offlineFailure("OFFLINE_ROSTER_INCONSISTENT", "A visit belongs to a different clinic queue.", 409);
    if (context.role === "DOCTOR_SECRETARY") await secretarySections(tx, args, sections, visits);
    else {
      const patientIds = [...new Set(visits.map((v) => v.patientId))].sort();
      if (selection.patientIds.some((id) => !patientIds.includes(id))) offlineFailure("OFFLINE_PATIENT_SCOPE_INVALID", "Only patients with eligible visits assigned to this doctor can be prepared.", 403);
      sections.patients = await patientsForScope(tx, patientIds);
      sections.visits = visits.map((v) => visitProjection(v, context.role));
    }
  }
  const descriptors = Object.fromEntries(Object.entries(sections).map(([name, rows]) => [name, { count: rows.length,
    digest: offlineDigest(rows), rows: rows.map(({ id, version }) => ({ id, version })) }]));
  const dataset = { v: 1, manifest: { v: 1, complete: true, identity, generatedAt: generatedAt.toISOString(),
    sections: descriptors, contentHash: offlineDigest(sections) }, sections };
  if (Buffer.byteLength(canonicalJson(dataset), "utf8") > limits.bytes) offlineFailure("OFFLINE_SNAPSHOT_TOO_LARGE", "The complete daily snapshot exceeds the offline storage budget.", 413);
  return { dataset, scope: { datasetVersion: 1, patientIds: sections.patients?.map((r) => r.id) ?? [],
    appointmentIds: sections.visits?.map((r) => r.id) ?? [], queueEntryIds: sections.queue?.map((r) => r.id) ?? [],
    paymentIds: sections.visits?.filter((r) => r.bill).map((r) => r.bill.id) ?? [],
    rateEvidence: Object.fromEntries((sections.rates ?? []).map((r) => [r.id, offlineDigest({ rateRuleId: r.id,
      rateUpdatedAt: r.updatedAt, rateAmountCentavos: Number(r.amount.replace(".", "")) })])),
    billEvidence: Object.fromEntries((sections.visits ?? []).filter((r) => r.bill).map((r) => [r.bill.id, {
      billRevision: r.bill.billRevision, appointmentId: r.id, snapshotHash: offlineDigest(r.bill.captureSnapshot),
    }])),
    rateRuleIds: sections.rates?.map((r) => r.id) ?? [], sourceFingerprint: dataset.manifest.contentHash,
    sectionCounts: Object.fromEntries(Object.entries(sections).map(([name, rows]) => [name, rows.length])) } };
}
