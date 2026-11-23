import { patientAccountUserId } from "./patientRecordAccessService.js";
import { formatDoctorName } from "../../../shared/doctorName.js";
import { afterOperationCommit } from "../config/operationContext.js";
import { prisma } from "../config/prisma.js";
import { philSmsEnv } from "../config/env.js";
import { orderQueueBoard } from "./queueOrderService.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { runHospitalSystemTask } from "./hospitalRecoveryState.js";

const activeQueueStatuses = ["WAITING", "CALLED", "SERVING"];
const dispatchIntervalMs = 5_000;
const dispatchBatchSize = 25;
let activeDispatch = null;

function cleanMessageText(value, maximumLength) {
  const cleaned = String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length <= maximumLength) return cleaned;
  return `${cleaned.slice(0, maximumLength - 3).trimEnd()}...`;
}

function failureText(error) {
  return cleanMessageText(
    error instanceof Error ? error.message : "Unknown SMS delivery failure.",
    500,
  );
}

function providerMessageId(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const value =
    data.uid ?? data.id ?? data.message_id ?? data.messageId ?? null;
  return value == null ? null : cleanMessageText(value, 255);
}

function rawRecipient(value) {
  return cleanMessageText(value, 255) || null;
}

function isAscii(value) {
  return [...value].every((character) => character.codePointAt(0) <= 127);
}

export function normalizePhilippineMobileNumber(value) {
  const compact = String(value ?? "")
    .trim()
    .replace(/[\s()-]/g, "");
  const digits = compact.startsWith("+") ? compact.slice(1) : compact;

  let normalized;
  if (/^09\d{9}$/.test(digits)) {
    normalized = `63${digits.slice(1)}`;
  } else if (/^9\d{9}$/.test(digits)) {
    normalized = `63${digits}`;
  } else if (/^639\d{9}$/.test(digits)) {
    normalized = digits;
  }

  if (!normalized) {
    throw new Error(
      "The patient contact number is not a valid Philippine mobile number.",
    );
  }

  return normalized;
}

async function enqueueSmsNotification(transaction, input) {
  let recipient = rawRecipient(input.recipient);
  let status = "PENDING";
  let failureReason = null;

  try {
    recipient = normalizePhilippineMobileNumber(input.recipient);
  } catch (error) {
    status = "FAILED";
    failureReason = failureText(error);
  }

  return transaction.notification.createMany({
    data: [
      {
        userId: input.userId,
        appointmentId: input.appointmentId ?? null,
        queueEntryId: input.queueEntryId ?? null,
        type: input.type,
        channel: "SMS",
        status,
        title: input.title,
        message: input.message,
        recipient,
        deduplicationKey: input.deduplicationKey,
        failureReason,
      },
    ],
    skipDuplicates: true,
  });
}

async function findThirdInLineCandidate(transaction, queueSessionId) {
  if (!queueSessionId) return null;

  const session = await transaction.queueSession.findUnique({
    where: { id: queueSessionId },
    include: { doctor: true },
  });
  if (!session || session.status !== "OPEN") return null;

  const activeQueues = await transaction.queue.findMany({
    where: {
      queueSessionId,
      status: { in: activeQueueStatuses },
    },
    include: {
      patient: {
        select: { userId: true, contactNumber: true },
      },
      priorityRequest: {
        select: { status: true },
      },
      appointment: {
        select: { startTime: true, source: true, bookingPath: true },
      },
    },
  });

  // Third place must be counted on the same order the secretary board shows.
  const queue = orderQueueBoard(activeQueues, session)[2];
  if (!queue || queue.status !== "WAITING") return null;
  return { queue, session };
}

export async function isQueueThirdInLine(
  transaction,
  queueSessionId,
  queueId,
) {
  const candidate = await findThirdInLineCandidate(
    transaction,
    queueSessionId,
  );
  return candidate?.queue.id === queueId;
}

export async function enqueueThirdInLineSms(transaction, queueSessionId) {
  const candidate = await findThirdInLineCandidate(
    transaction,
    queueSessionId,
  );
  if (!candidate) return 0;
  const { queue, session } = candidate;

  const doctor = formatDoctorName(session.doctor);
  const room = session.doctor.roomNumber
    ? ` near room ${session.doctor.roomNumber}`
    : " near the clinic";
  const message = cleanMessageText(
    queue.appointment?.bookingPath === "APPOINTMENT"
      ? `e-OPD: Your appointment with ${doctor} is approaching. Please be ready${room}.`
      : `e-OPD: Queue #${queue.queueNumber}, you are now 3rd in line for ${doctor}. Please be ready${room}.`,
    320,
  );

  const result = await enqueueSmsNotification(transaction, {
    userId: await patientAccountUserId(queue.patient, transaction),
    appointmentId: queue.appointmentId,
    queueEntryId: queue.id,
    type: "QUEUE_UPDATE",
    title: "Your turn is near",
    message,
    recipient: queue.patient.contactNumber,
    deduplicationKey: `sms:queue-near:${queue.id}`,
  });
  return result.count;
}

export async function enqueueQueueTurnSms(transaction, queue, doctor) {
  const destination = doctor.roomNumber ? `room ${doctor.roomNumber}` : "the clinic";
  const doctorName = formatDoctorName(doctor);
  const isAppointment = queue.appointment?.bookingPath === "APPOINTMENT";
  const message = cleanMessageText(isAppointment
    ? `e-OPD: ${doctorName} is ready for your appointment. Please proceed to ${destination}.`
    : `e-OPD: Queue #${queue.queueNumber}, it is your turn for ${doctorName}. Please proceed to ${destination}.`, 320);
  const result = await enqueueSmsNotification(transaction, {
    userId: await patientAccountUserId(queue.patient, transaction),
    appointmentId: queue.appointmentId,
    queueEntryId: queue.id,
    type: "QUEUE_UPDATE",
    title: isAppointment ? "Doctor ready" : "It is your turn",
    message,
    recipient: queue.patient.contactNumber,
    deduplicationKey: `sms:queue-turn:${queue.id}`,
  });
  return result.count;
}

async function enqueueCurrentThirdInLine(queueSessionId) {
  return prisma.$transaction((transaction) => enqueueThirdInLineSms(transaction, queueSessionId));
}

export async function enqueueAutomaticThirdInLineSms({
  client = prisma,
  now = new Date(),
  enqueue = enqueueCurrentThirdInLine,
} = {}) {
  const sessions = await client.queueSession.findMany({
    where: { status: "OPEN", queueDate: new Date(`${getBusinessDateText(now)}T00:00:00.000Z`) },
    select: { id: true },
  });
  let enqueued = 0;
  for (const session of sessions) {
    try {
      enqueued += await enqueue(session.id);
    } catch (error) {
      // One unavailable clinic must not block another clinic's outbox.
      console.error("Unable to prepare a third-in-line SMS notification.", error);
    }
  }
  return enqueued;
}

export async function enqueueDoctorCancellationSms(
  transaction,
  { appointment, appointmentWhen, cancellationReason },
) {
  const reason = cleanMessageText(cancellationReason, 160);
  const message = cleanMessageText(
    `e-OPD: Your appointment on ${appointmentWhen} was cancelled by your doctor. Reason: ${reason} Please use e-OPD or contact the clinic to reschedule.`,
    320,
  );

  const result = await enqueueSmsNotification(transaction, {
    userId: await patientAccountUserId(appointment.patient, transaction),
    appointmentId: appointment.id,
    queueEntryId: appointment.queue?.id ?? null,
    type: "DOCTOR_CANCELLATION",
    title: "Appointment cancelled by doctor",
    message,
    recipient: appointment.patient.contactNumber,
    deduplicationKey: `sms:doctor-cancellation:${appointment.id}`,
  });
  return result.count;
}

export async function sendPhilSms({
  recipient,
  message,
  fetchImpl = globalThis.fetch,
  config = philSmsEnv,
}) {
  if (!config.isConfigured || !config.apiToken || !config.senderId) {
    throw new Error("PhilSMS is not configured.");
  }

  const normalizedRecipient = normalizePhilippineMobileNumber(recipient);
  const response = await fetchImpl(`${config.apiBaseUrl}/sms/send`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiToken}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      recipient: normalizedRecipient,
      sender_id: config.senderId,
      type: isAscii(message) ? "plain" : "unicode",
      message,
    }),
    signal: AbortSignal.timeout(config.requestTimeoutMs),
  });
  const payload = await response.json().catch(() => null);

  if (!response.ok || payload?.status !== "success") {
    throw new Error(
      cleanMessageText(
        payload?.message || `PhilSMS request failed (${response.status}).`,
        500,
      ),
    );
  }

  return {
    data: payload.data,
    providerMessageId: providerMessageId(payload.data),
    recipient: normalizedRecipient,
  };
}

export async function failStaleProcessingSms({
  client = prisma,
  requestTimeoutMs = philSmsEnv.requestTimeoutMs,
  now = new Date(),
} = {}) {
  const staleAfterMs = Math.max(requestTimeoutMs * 2, 60_000);
  const staleBefore = new Date(now.getTime() - staleAfterMs);
  return client.notification.updateMany({
    where: {
      channel: "SMS",
      status: "PROCESSING",
      OR: [
        { lastAttemptAt: null },
        { lastAttemptAt: { lt: staleBefore } },
      ],
    },
    data: {
      status: "FAILED",
      failureReason:
        "Delivery outcome could not be confirmed after an interrupted attempt. The SMS was not retried to avoid a duplicate.",
    },
  });
}

export async function dispatchPendingSms({
  client = prisma,
  fetchImpl = globalThis.fetch,
  config = philSmsEnv,
  limit = dispatchBatchSize,
  notificationIds,
} = {}) {
  await failStaleProcessingSms({
    client,
    requestTimeoutMs: config.requestTimeoutMs,
  });
  if (!config.isConfigured) {
    return { claimed: 0, sent: 0, failed: 0, disabled: true };
  }

  const pending = await client.notification.findMany({
    where: {
      channel: "SMS",
      status: "PENDING",
      id: notificationIds ? { in: notificationIds } : undefined,
    },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  const result = { claimed: 0, sent: 0, failed: 0, disabled: false };

  for (const notification of pending) {
    const claimed = await client.notification.updateMany({
      where: { id: notification.id, status: "PENDING" },
      data: {
        status: "PROCESSING",
        attemptCount: { increment: 1 },
        lastAttemptAt: new Date(),
        failureReason: null,
      },
    });
    if (claimed.count === 0) continue;
    result.claimed += 1;

    try {
      const delivery = await sendPhilSms({
        recipient: notification.recipient,
        message: notification.message,
        fetchImpl,
        config,
      });
      await client.notification.update({
        where: { id: notification.id },
        data: {
          status: "SENT",
          recipient: delivery.recipient,
          providerMessageId: delivery.providerMessageId,
          sentAt: new Date(),
          failureReason: null,
        },
      });
      result.sent += 1;
    } catch (error) {
      await client.notification.update({
        where: { id: notification.id },
        data: {
          status: "FAILED",
          failureReason: failureText(error),
        },
      });
      result.failed += 1;
    }
  }

  return result;
}

export function triggerSmsDispatch() {
  if (afterOperationCommit(() => triggerSmsDispatch())) return Promise.resolve();
  if (!philSmsEnv.isConfigured) return Promise.resolve();
  if (!activeDispatch) {
    // Queue mutations already trigger this worker after commit. The five-second
    // scan also catches priority changes, restarts, and queues without an open UI.
    activeDispatch = runHospitalSystemTask(() => enqueueAutomaticThirdInLineSms()
      .catch((error) => {
        console.error("Unable to check automatic queue SMS notifications.", error);
      })
      .then(() => dispatchPendingSms())
      .then((result) => {
        if (result.failed > 0) {
          console.error(
            `${result.failed} SMS notification(s) failed. Review the Notification delivery records for details.`,
          );
        }
        return result;
      })
      .catch((error) => {
        console.error("Unable to dispatch pending SMS notifications.", error);
      }))
      .finally(() => {
        activeDispatch = null;
      });
  }
  return activeDispatch;
}

export function startSmsDispatcher() {
  if (!philSmsEnv.isConfigured) {
    console.warn(
      "PhilSMS delivery is disabled. Configure PHILSMS_API_TOKEN and PHILSMS_SENDER_ID to send SMS notifications.",
    );
    return () => {};
  }

  void triggerSmsDispatch();
  const timer = setInterval(() => void triggerSmsDispatch(), dispatchIntervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
