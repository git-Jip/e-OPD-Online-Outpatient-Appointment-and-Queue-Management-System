import { prisma } from "../config/prisma.js";
import { formatDoctorName } from "../../../shared/doctorName.js";
import { publishDataChanged } from "../realtime.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { operationNow } from "../config/operationContext.js";

const batchSize = 200;

function displayName(person) {
  return [person?.firstName, person?.lastName].filter(Boolean).join(" ") || "A patient";
}

async function forEachRecent(model, where, select, handle, timeField = "createdAt") {
  let cursor;
  do {
    const rows = await model.findMany({
      where,
      select,
      orderBy: [{ [timeField]: "asc" }, { id: "asc" }],
      take: batchSize,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    for (const row of rows) await handle(row);
    cursor = rows.length === batchSize ? rows.at(-1).id : null;
  } while (cursor);
}

async function notifyRecipients(database, recipients, { key, title, message, appointmentId, queueEntryId, medicalRequestId }, { publish = true } = {}) {
  if (!recipients.length) return 0;
  const sentAt = new Date();
  const result = await database.notification.createMany({
    data: recipients.map((userId) => ({
      userId,
      appointmentId: appointmentId ?? null,
      queueEntryId: queueEntryId ?? null,
      medicalRequestId: medicalRequestId ?? null,
      type: "GENERAL", channel: "IN_APP", status: "SENT",
      title, message, sentAt,
      deduplicationKey: `staff:${key}:${userId}`,
    })),
    skipDuplicates: true,
  });
  if (result.count && publish) publishDataChanged();
  return result.count;
}

async function notifyPendingPriorityRequests(database, now, { requestId, userId, publish = false } = {}) {
  const secretaries = await database.doctorSecretary.findMany({
    where: {
      userId,
      isActive: true,
      user: { status: "ACTIVE", deletedAt: null, role: { code: "DOCTOR_SECRETARY", isActive: true } },
    },
    select: { userId: true, assignedDoctorId: true },
  });
  const doctorIds = [...new Set(secretaries.map((secretary) => secretary.assignedDoctorId).filter(Boolean))];
  if (!doctorIds.length) return 0;

  const today = new Date(`${getBusinessDateText(now)}T00:00:00.000Z`);
  let created = 0;
  await forEachRecent(database.priorityRequest, {
    id: requestId,
    status: "PENDING",
    OR: [
      {
        queueEntryId: null,
        appointment: {
          doctorId: { in: doctorIds }, appointmentDate: { gte: today },
          bookingPath: "APPOINTMENT", status: { in: ["CONFIRMED", "CHECKED_IN"] },
        },
      },
      {
        queue: {
          status: { in: ["WAITING", "CALLED"] },
          queueSession: { doctorId: { in: doctorIds }, queueDate: today },
        },
        OR: [{ appointmentId: null }, {
          appointment: { status: { in: ["CONFIRMED", "CHECKED_IN", "IN_QUEUE"] } },
        }],
      },
    ],
  }, {
    id: true, category: true,
    patient: { select: { firstName: true, lastName: true } },
    appointment: { select: { id: true, doctorId: true, appointmentDate: true } },
    queue: { select: { id: true, queueSession: { select: { doctorId: true, queueDate: true } } } },
  }, async (request) => {
    const doctorId = request.appointment?.doctorId ?? request.queue.queueSession.doctorId;
    const visitDate = request.appointment?.appointmentDate ?? request.queue.queueSession.queueDate;
    const category = {
      SENIOR_CITIZEN: "senior citizen",
      PERSON_WITH_DISABILITY: "person with disability",
      PREGNANT: "pregnancy",
    }[request.category];
    created += await notifyRecipients(database,
      secretaries.filter((secretary) => secretary.assignedDoctorId === doctorId).map((secretary) => secretary.userId), {
        key: `priority-request:${request.id}`,
        title: "New priority request",
        message: `${displayName(request.patient)} requested ${category} priority for ${visitDate.toISOString().slice(0, 10)}. Open Priority to review the claim on the visit date.`,
        appointmentId: request.appointment?.id,
        queueEntryId: request.queue?.id,
      }, { publish });
  }, "requestedAt");
  return created;
}

export function notifyPriorityRequestSubmitted(database, requestId) {
  return notifyPendingPriorityRequests(database, operationNow(), { requestId });
}

export function recoverSecretaryPriorityNotifications(database, userId) {
  return notifyPendingPriorityRequests(database, operationNow(), { userId });
}

export async function notifyMedicalRequestSubmitted(database, request, { publish = false } = {}) {
  if (!request.appointment || request.isDoctorCreated) return 0;
  if (request.certificateKind === "PROOF_OF_VISIT" ||
    (request.requiresPaymentFirst && request.paymentRecord?.status !== "VERIFIED")) return 0;
  const doctorId = request.appointment.doctorId;
  const [doctor, secretaries] = await Promise.all([
    database.doctor.findFirst({
      where: {
        id: doctorId,
        user: { status: "ACTIVE", deletedAt: null, role: { code: "DOCTOR", isActive: true } },
      },
      select: { userId: true },
    }),
    database.doctorSecretary.findMany({
      where: {
        assignedDoctorId: doctorId,
        isActive: true,
        user: { status: "ACTIVE", deletedAt: null, role: { code: "DOCTOR_SECRETARY", isActive: true } },
      },
      select: { userId: true },
    }),
  ]);
  const recipients = [...new Set([doctor?.userId, ...secretaries.map((secretary) => secretary.userId)].filter(Boolean))];
  return notifyRecipients(database, recipients, {
    key: `medical-request:${request.id}`,
    title: "New medical request",
    message: "A patient submitted a medical document request. Open Medical Requests to prepare the document.",
    appointmentId: request.appointment.id,
    medicalRequestId: request.id,
  }, { publish });
}

export async function notifyMedicalRequestPaymentVerified(database, request, { publish = false } = {}) {
  const payment = request.paymentRecord;
  const doctorId = request.doctorId ?? request.appointment?.doctorId;
  if (!doctorId || payment?.medicalRequestId !== request.id || payment.status !== "VERIFIED") return 0;
  const secretaries = await database.doctorSecretary.findMany({
    where: {
      assignedDoctorId: doctorId,
      isActive: true,
      user: { status: "ACTIVE", deletedAt: null, role: { code: "DOCTOR_SECRETARY", isActive: true } },
    },
    select: { userId: true },
  });
  const patientName = request.patient ? displayName(request.patient) : request.recipientName || "A patient";
  const fullyDiscounted = payment.method === "FULL_DISCOUNT";
  const confirmation = fullyDiscounted
    ? `The medical request bill for ${patientName} was settled by a full discount.`
    : `Payment of PHP ${Number(payment.amountPaid).toFixed(2)} for ${patientName}'s medical request was verified.`;
  return notifyRecipients(database, secretaries.map(({ userId }) => userId), {
    key: `payment-verified:${payment.id}`,
    title: fullyDiscounted ? "Medical request bill settled" : "Patient payment verified",
    message: `${confirmation} Open Certificates & Requests to review the document.`,
    appointmentId: request.appointmentId ?? request.appointment?.id,
    medicalRequestId: request.id,
  }, { publish });
}

export async function notifyRecordClaimSubmitted(database, event, { publish = false } = {}) {
  const staff = await database.oPDStaff.findMany({
    where: {
      isActive: true,
      user: {
        status: "ACTIVE", deletedAt: null,
        role: {
          code: "OPD_STAFF", isActive: true,
          permissions: { some: { permission: { code: "PATIENT_RECORD_CLAIM_REVIEW" } } },
        },
      },
    },
    select: { userId: true },
  });
  return notifyRecipients(database, staff.map(({ userId }) => userId), {
    key: `record-link:${event.id}`,
    title: "Patient record link request",
    message: "A patient requested connection to a previous hospital record. Open Patients > Record Links to verify their physical ID and signed-in account at the counter.",
  }, { publish });
}

export async function checkStaffNotifications(
  database = prisma,
  now = new Date(),
  since = new Date(now.getTime() - 5 * 60 * 1000),
) {
  const [secretaries, opdProfiles] = await Promise.all([
    database.doctorSecretary.findMany({
      where: {
        isActive: true,
        user: { status: "ACTIVE", deletedAt: null, role: { code: "DOCTOR_SECRETARY", isActive: true } },
      },
      select: { userId: true, assignedDoctorId: true },
    }),
    database.oPDStaff.findMany({
      where: {
        isActive: true,
        user: { status: "ACTIVE", deletedAt: null, role: { code: "OPD_STAFF", isActive: true } },
      },
      select: { userId: true },
    }),
  ]);
  const secretaryIdsFor = (doctorId) => secretaries
    .filter((secretary) => secretary.assignedDoctorId === doctorId)
    .map((secretary) => secretary.userId);
  const opdIds = opdProfiles.map((staff) => staff.userId);
  let created = 0;

  await forEachRecent(database.appointment, {
    status: "CANCELLED",
    cancelledAt: { gte: since, lte: now },
    cancelledBy: { role: { code: "PATIENT" } },
  }, {
    id: true, doctorId: true, patient: { select: { firstName: true, lastName: true } },
    appointmentDate: true, createdAt: true,
  }, async (appointment) => {
    created += await notifyRecipients(database, secretaryIdsFor(appointment.doctorId), {
      key: `patient-cancelled:${appointment.id}`,
      title: "Patient cancelled an appointment",
      message: `${displayName(appointment.patient)} cancelled an appointment scheduled for ${appointment.appointmentDate.toISOString().slice(0, 10)}. Review the appointment list.`,
      appointmentId: appointment.id,
    });
  });

  await forEachRecent(database.paymentRecord, {
    status: "VERIFIED",
    OR: [{ amountPaid: { gt: 0 } }, { medicalRequestId: { not: null } }],
    verifiedAt: { gte: since, lte: now },
  }, {
    id: true, createdAt: true, status: true, method: true, amountPaid: true,
    medicalRequestId: true,
    appointment: { select: { id: true, doctorId: true, patient: { select: { firstName: true, lastName: true } } } },
    medicalRequest: { select: {
      id: true, doctorId: true, appointmentId: true, recipientName: true,
      patient: { select: { firstName: true, lastName: true } },
      appointment: { select: { id: true, doctorId: true } },
    } },
  }, async (payment) => {
    if (payment.medicalRequest) {
      created += await notifyMedicalRequestPaymentVerified(database,
        { ...payment.medicalRequest, paymentRecord: payment }, { publish: true });
      return;
    }
    const appointment = payment.appointment;
    if (!appointment) return;
    created += await notifyRecipients(database, secretaryIdsFor(appointment.doctorId), {
      key: `payment-verified:${payment.id}`,
      title: "Patient payment verified",
      message: `Payment for ${displayName(appointment.patient)} was verified. Review the payment record.`,
      appointmentId: appointment.id,
    });
  });

  await forEachRecent(database.notification, {
    type: "DOCTOR_CANCELLATION", channel: "IN_APP",
    appointmentId: { not: null }, createdAt: { gte: since, lte: now },
  }, {
    id: true, createdAt: true,
    appointment: { select: {
      id: true, doctorId: true, appointmentDate: true,
      doctor: { select: { firstName: true, middleName: true, lastName: true, suffix: true } },
    } },
  }, async (source) => {
    if (!source.appointment) return;
    const { appointment } = source;
    const message = `${formatDoctorName(appointment.doctor)} cancelled an appointment scheduled for ${appointment.appointmentDate.toISOString().slice(0, 10)}. Review the appointment list.`;
    created += await notifyRecipients(database, secretaryIdsFor(appointment.doctorId), {
      key: `doctor-cancelled:${source.id}`, title: "Doctor cancelled an appointment",
      message, appointmentId: appointment.id,
    });
    created += await notifyRecipients(database, opdIds, {
      key: `doctor-cancelled:${source.id}`, title: "Doctor cancelled an appointment",
      message, appointmentId: appointment.id,
    });
  });

  await forEachRecent(database.medicalRequest, {
    createdAt: { gte: since, lte: now }, appointmentId: { not: null },
  }, {
    id: true, createdAt: true, isDoctorCreated: true, certificateKind: true, requiresPaymentFirst: true,
    paymentRecord: { select: { status: true } },
    appointment: { select: { id: true, doctorId: true } },
  }, async (request) => {
    if (request.isDoctorCreated) return;
    const doctorCreated = await database.auditTrail.findFirst({
      where: {
        entityType: "MEDICAL_REQUEST", entityId: request.id,
        action: "MEDICAL_CERTIFICATE_CREATED_BY_DOCTOR",
      },
      select: { id: true },
    });
    if (doctorCreated) return;
    created += await notifyMedicalRequestSubmitted(database, request, { publish: true });
  });

  created += await notifyPendingPriorityRequests(database, now, { publish: true });

  await forEachRecent(database.auditTrail, {
    action: "PATIENT_RECORD_CLAIM_SUBMITTED",
    createdAt: { gte: since, lte: now },
  }, { id: true, entityId: true, createdAt: true }, async (event) => {
    created += await notifyRecordClaimSubmitted(database, event, { publish: true });
  });

  return created;
}
