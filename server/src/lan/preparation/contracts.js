import { z } from "zod";

const id = z.string().uuid(), text = z.string(), time = text.datetime(), optionalTime = time.nullable();
const decimal = text.regex(/^-?\d+(?:\.\d{1,2})?$/), optionalId = id.nullable(), date = text.regex(/^\d{4}-\d{2}-\d{2}$/);
export const selectFields = schema => Object.fromEntries(Object.keys(schema.shape).map(key => [key, true]));
export const patientSchema = z.object({ id, firstName: text, middleName: text.nullable(), lastName: text, suffix: text.nullable(),
  contactNumber: text, gender: text.nullable(), dateOfBirth: time, hospitalPatientNumber: text.nullable(), priorityCategory: text.nullable(), updatedAt: time }).strict();
export const appointmentSchema = z.object({ id, patientId: id, doctorId: id, scheduleId: optionalId, appointmentDate: time,
  startTime: text, endTime: text, reasonForVisit: text.nullable(), diagnosis: text.nullable(), source: text, bookingPath: text,
  status: z.enum(["CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION", "COMPLETED"]), confirmedAt: optionalTime,
  checkedInAt: optionalTime, completedAt: optionalTime, updatedAt: time }).strict();
export const queueSchema = z.object({ id, queueSessionId: id, appointmentId: optionalId, patientId: id, queueNumber: z.number().int(),
  status: text, checkedInAt: optionalTime, calledAt: optionalTime, serviceStartedAt: optionalTime, completedAt: optionalTime, skippedAt: optionalTime, updatedAt: time }).strict();
export const queueSessionSchema = z.object({ id, doctorId: id, queueDate: time, status: text, lastIssuedNumber: z.number().int(),
  currentlyServingNumber: z.number().int().nullable(), openedAt: time, closedAt: optionalTime, updatedAt: time }).strict();
export const scheduleSchema = z.object({ id, doctorId: id, dayOfWeek: text, startTime: text, endTime: text, patientBookingOpensAt: text,
  bookingMethod: text, slotDurationMinutes: z.number().int(), maxPatients: z.number().int(), effectiveFrom: time,
  effectiveUntil: optionalTime, isActive: z.boolean(), updatedAt: time }).strict();
export const exceptionSchema = z.object({ id, doctorId: id, exceptionDate: time, type: text, startTime: text.nullable(), endTime: text.nullable(), createdAt: time }).strict();
export const rateSchema = z.object({ id, doctorId: id, code: text, category: text.nullable(), name: text, amount: decimal, updatedAt: time }).strict();
export const discountSchema = z.object({ id, code: text, name: text, valueType: text, value: decimal, requiresVerification: z.boolean(),
  effectiveFrom: optionalTime, effectiveUntil: optionalTime, updatedAt: time }).strict();
export const prioritySchema = z.object({ id, patientId: id, appointmentId: optionalId, queueEntryId: optionalId, category: text,
  status: text, requestedAt: time, verifiedAt: optionalTime }).strict();
const checkoutSchema = z.object({ id, billRevision: z.number().int().nullable(), lifecycle: text, reconciliationStatus: text.nullable(),
  expectedAmountCentavos: z.number().int().nullable(), expectedCurrency: text.nullable(), paidAmountCentavos: z.number().int().nullable(),
  paidCurrency: text.nullable(), paidAt: optionalTime, createdAt: time, updatedAt: time }).strict();
export const billSchema = z.object({ id, appointmentId: optionalId, doctorServicePriceRuleId: optionalId, servicePriceRuleId: optionalId,
  subtotal: decimal, totalDiscount: decimal, amountDue: decimal, amountPaid: decimal, method: text, status: text, isPosted: z.boolean(),
  billRevision: z.number().int(), paidAt: optionalTime, verifiedAt: optionalTime, updatedAt: time,
  lineItems: z.array(z.object({ id, label: text, amount: decimal, sortOrder: z.number().int() }).strict()).max(100),
  discounts: z.array(z.object({ discountRuleId: id, priorityRequestId: optionalId, amount: decimal, approvedAt: time }).strict()).max(100),
  checkoutSessions: z.array(checkoutSchema).max(100), gatewayUncertain: z.boolean(), cashEligible: z.boolean() }).strict();
export const projectionSchema = z.object({ snapshotVersion: z.literal(1), doctorName: text.max(300).optional(), selectedPatientIds: z.array(id).max(1000),
  patients: z.array(patientSchema).max(1000), appointments: z.array(appointmentSchema).max(500), queues: z.array(queueSchema).max(500),
  queueSession: queueSessionSchema.nullable(), schedules: z.array(scheduleSchema).max(100), exceptions: z.array(exceptionSchema).max(100),
  rates: z.array(rateSchema).max(100), discounts: z.array(discountSchema).max(100), priorities: z.array(prioritySchema).max(1000),
  bills: z.array(billSchema).max(500), exclusions: z.array(z.object({ entity: z.enum(["PATIENT", "APPOINTMENT"]), id, reason: text }).strict()).max(2000),
  blockers: z.array(text).max(20), omittedActiveQueue: z.number().int().nonnegative() }).strict();
export const manifestSchema = z.object({ kind: z.literal("PREPARED_SNAPSHOT"), issuer: z.literal("eopd-cloud"), audience: text,
  protocolVersion: z.literal(1), snapshotVersion: z.literal(1), keyId: text, serverId: id, scopeId: id, doctorId: id, clinicDate: date,
  epoch: text.regex(/^[1-9]\d*$/), checkpoint: text.regex(/^\d+$/), grantId: id, userId: id, deviceId: id, roleCode: text, permission: text,
  selectedPatientIds: z.array(id).max(1000), dataHash: text.regex(/^[a-f0-9]{64}$/), issuedAt: z.number().int(), expiresAt: z.number().int() }).strict();
export const MAX_BYTES = 50 * 1024 * 1024;
