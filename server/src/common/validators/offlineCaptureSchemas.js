import { z } from "zod";
import { offlineRegistrationPayloadSchema } from "./offlineRegistrationSchemas.js";

const uuid = z.uuid();
const instant = z.iso.datetime({ precision: 3 });
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const centavos = z.number().int().min(0).max(100_000_000);
const text = (min, max) => z.string().max(max).refine((value) => value.trim().length >= min);
export const offlineReasonCode = z.string().regex(/^[A-Z][A-Z0-9_]{0,79}$/);

export const offlineBillSnapshotSchema = z.object({
  rateRuleId: uuid.nullable(), rateUpdatedAt: instant.nullable(), rateAmountCentavos: centavos,
  lineItems: z.array(z.object({ label: text(2, 150), amountCentavos: centavos.positive() }).strict()).max(20),
  subtotalCentavos: centavos, discountCentavos: centavos, amountDueCentavos: centavos.positive(),
}).strict().superRefine((value, ctx) => {
  if (value.rateAmountCentavos + value.lineItems.reduce((sum, item) => sum + item.amountCentavos, 0) !== value.subtotalCentavos
      || value.subtotalCentavos - value.discountCentavos !== value.amountDueCentavos
      || Boolean(value.rateRuleId) !== Boolean(value.rateUpdatedAt)) {
    ctx.addIssue({ code: "custom", message: "The captured bill amounts or rate version are inconsistent." });
  }
});

const historySchema = z.object({
  localConsultationId: uuid, revision: z.number().int().min(1).max(100_000),
  baseRevision: z.number().int().nonnegative(), baseHistoryHash: hash.nullable(), claimId: uuid,
  doctorId: uuid, clinicDate: z.iso.date(), patientId: uuid,
  appointmentId: uuid.nullable(), queueEntryId: uuid.nullable(),
  baseAppointmentUpdatedAt: instant.nullable(), baseQueueUpdatedAt: instant.nullable(),
  provisionalLabel: text(1, 50).nullable(),
  events: z.array(z.object({
    sequence: z.number().int().positive(),
    type: z.enum(["REGISTERED", "CALLED", "SERVING", "SKIPPED", "FINISHED"]), occurredAt: instant,
  }).strict()).min(1).max(128),
}).strict().superRefine((value, ctx) => {
  if (value.baseRevision !== value.revision - 1 || Boolean(value.baseHistoryHash) !== (value.baseRevision > 0)
      || value.events.some((event, index) => event.sequence !== index + 1
        || (index > 0 && event.occurredAt < value.events[index - 1].occurredAt))) {
    ctx.addIssue({ code: "custom", message: "The history revision or ordered event sequence is inconsistent." });
  }
});

const billSchema = z.object({
  doctorId: uuid, historyActionId: uuid.nullable(), appointmentId: uuid.nullable(), snapshot: offlineBillSnapshotSchema,
}).strict().refine((value) => Boolean(value.historyActionId || value.appointmentId) && Boolean(value.snapshot.rateRuleId), {
  message: "A new bill needs a visit reference and a prepared doctor rate.",
});

const cashSchema = z.object({
  doctorId: uuid, billActionId: uuid.nullable(), existingPaymentId: uuid.nullable(),
  billRevision: z.number().int().nonnegative().nullable(), snapshot: offlineBillSnapshotSchema,
  amountCollectedCentavos: centavos.positive(), method: z.literal("CASH"),
  collectedAt: instant, paperReceiptReference: text(1, 150),
}).strict().refine((value) => Boolean(value.billActionId) !== Boolean(value.existingPaymentId)
  && Boolean(value.existingPaymentId) === (value.billRevision !== null)
  && value.amountCollectedCentavos >= value.snapshot.amountDueCentavos
  && (Boolean(value.existingPaymentId) || Boolean(value.snapshot.rateRuleId)), {
  message: "Cash needs an exact bill reference, version and full positive collection.",
});

export const offlineCapturePayloadSchemas = Object.freeze({
  "patient.registration": offlineRegistrationPayloadSchema,
  "queue.history": historySchema,
  "diagnosis.draft": z.object({
    doctorId: uuid, appointmentId: uuid, baseAppointmentUpdatedAt: instant,
    baseDiagnosisHash: hash, diagnosis: text(3, 1000),
  }).strict(),
  "bill.draft": billSchema,
  "cash.capture": cashSchema,
});

export const offlineReceiptIdentitySchema = z.object({ userId: uuid, deviceId: uuid, actionId: uuid }).strict();
export const offlineCaptureEnvelopeSchema = offlineReceiptIdentitySchema.extend({
  grantId: uuid, kind: z.enum(Object.keys(offlineCapturePayloadSchemas)), formatVersion: z.literal(1),
  capturedAt: instant, payload: z.unknown(),
}).strict();
export const offlineCanonicalResultSchema = z.object({
  patientId: uuid.optional(), appointmentId: uuid.optional(), queueEntryId: uuid.optional(), paymentId: uuid.optional(),
}).strict();

export const offlineSignedGrantSchema = z.object({ v: z.literal(1), alg: z.literal("ES256"),
  kid: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), payload: z.string().max(350000).regex(/^[A-Za-z0-9_-]+$/),
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/) }).strict();
export const offlineSignedCaptureSchema = offlineCaptureEnvelopeSchema.omit({ userId: true }).extend({
  grant: offlineSignedGrantSchema, signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
}).strict();
