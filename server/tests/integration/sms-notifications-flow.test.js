import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
import {
  addDoctorUnavailability,
  cancelDoctorAppointment,
  cancelDoctorAppointmentsByDate,
  notifySecretaryQueueEntry,
  updateSecretaryQueueEntryStatus,
} from "../../src/services/doctorModuleService.js";
import { listUserNotifications } from "../../src/services/notificationService.js";
import { assignQueueEntry } from "../../src/services/queueService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import {
  dispatchPendingSms,
  enqueueAutomaticThirdInLineSms,
} from "../../src/services/smsService.js";

const stamp = Date.now().toString().slice(-8);
const passwordHash = await hash("SmsFlow123!", 4);
const today = new Date(`${getBusinessDateText()}T00:00:00.000Z`);
const tomorrow = new Date(today);
tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
const createdUserIds = [];
let doctorUserId;
let doctorId;
let queueSessionId;

try {
  await ensureSystemRoles();
  const [doctorRole, patientRole] = await Promise.all([
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } }),
  ]);

  const doctorUser = await prisma.user.create({
    data: {
      email: `sms-doctor-${stamp}@eopd.test`,
      passwordHash,
      roleId: doctorRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctor: {
        create: {
          firstName: "Sms",
          lastName: "Doctor",
          contactNumber: `095${stamp}`,
          licenseNumber: `SMS-DOC-${stamp}`,
          specialization: "General Medicine",
          roomNumber: "OPD-3",
        },
      },
    },
    include: { doctor: true },
  });
  doctorUserId = doctorUser.id;
  doctorId = doctorUser.doctor.id;
  createdUserIds.push(doctorUser.id);

  const patients = [];
  for (let index = 1; index <= 4; index += 1) {
    const patientUser = await prisma.user.create({
      data: {
        email: `sms-patient-${index}-${stamp}@eopd.test`,
        passwordHash,
        roleId: patientRole.id,
        termsAcceptedAt: new Date(),
        termsVersion: "1.0",
        patient: {
          create: {
            firstName: `Patient${index}`,
            lastName: "Sms",
            contactNumber: `09${index}${stamp}`,
            addressLine: "Balayan, Batangas",
            dateOfBirth: new Date("1990-01-01T00:00:00.000Z"),
          },
        },
      },
      include: { patient: true },
    });
    createdUserIds.push(patientUser.id);
    patients.push(patientUser);
  }

  const appointments = [];
  for (let index = 0; index < 3; index += 1) {
    appointments.push(
      await prisma.appointment.create({
        data: {
          patientId: patients[index].patient.id,
          doctorId,
          appointmentDate: today,
          startTime: `${String(8 + index).padStart(2, "0")}:00`,
          endTime: `${String(8 + index).padStart(2, "0")}:30`,
          source: "WALK_IN",
          bookingPath: "SCHEDULE",
          status: "CHECKED_IN",
          bookedById: doctorUserId,
          checkedInAt: new Date(),
        },
      }),
    );
  }

  const queues = await prisma.$transaction(async (transaction) => {
    const assigned = [];
    for (const appointment of appointments) {
      assigned.push(
        await assignQueueEntry(
          transaction,
          doctorUserId,
          appointment,
          null,
        ),
      );
    }
    return assigned;
  });
  queueSessionId = queues[0].queueSessionId;

  await enqueueAutomaticThirdInLineSms();
  assert.equal(
    await prisma.notification.count({
      where: { deduplicationKey: `sms:queue-near:${queues[2].id}` },
    }),
    1,
    "The automatic worker must create one SMS for the patient in third place.",
  );
  const inbox = await listUserNotifications(patients[2].id, false);
  assert.equal(
    inbox.notifications.every((notification) => notification.channel === "IN_APP"),
    true,
  );

  await assert.rejects(
    notifySecretaryQueueEntry(doctorUserId, queues[0].id, "NEAR"),
    /Only the waiting patient currently third in line/,
  );
  const nearSms = await prisma.notification.findUniqueOrThrow({
    where: { deduplicationKey: `sms:queue-near:${queues[2].id}` },
  });
  assert.equal(nearSms.channel, "SMS");
  assert.equal(nearSms.status, "PENDING");
  assert.equal(nearSms.recipient, `6393${stamp}`);
  assert.match(nearSms.message, /now 3rd in line/);
  assert.match(nearSms.message, /Queue #3/);
  const nearInAppCount = await prisma.notification.count({
    where: {
      queueEntryId: queues[2].id,
      channel: "IN_APP",
      title: "Your turn is near",
    },
  });
  await assert.rejects(
    notifySecretaryQueueEntry(doctorUserId, queues[2].id, "NEAR"),
    /already requested/,
  );
  assert.equal(
    await prisma.notification.count({
      where: {
        queueEntryId: queues[2].id,
        channel: "IN_APP",
        title: "Your turn is near",
      },
    }),
    nearInAppCount,
  );

  let providerRequest;
  const delivery = await dispatchPendingSms({
    notificationIds: [nearSms.id],
    config: {
      isConfigured: true,
      apiToken: "integration-token",
      senderId: "EOPD",
      apiBaseUrl: "https://app.philsms.com/api/v3",
      requestTimeoutMs: 1_000,
    },
    fetchImpl: async (url, options) => {
      providerRequest = { url, options };
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: "success", data: { uid: "near-uid" } }),
      };
    },
  });
  assert.equal(delivery.sent, 1);
  assert.equal(
    JSON.parse(providerRequest.options.body).recipient,
    `6393${stamp}`,
  );
  const fourthAppointment = await prisma.appointment.create({
    data: {
      patientId: patients[3].patient.id,
      doctorId,
      appointmentDate: today,
      startTime: "11:00",
      endTime: "11:30",
      source: "WALK_IN",
      bookingPath: "SCHEDULE",
      status: "CHECKED_IN",
      bookedById: doctorUserId,
      checkedInAt: new Date(),
    },
  });
  const fourthQueue = await prisma.$transaction((transaction) =>
    assignQueueEntry(transaction, doctorUserId, fourthAppointment, null),
  );
  await updateSecretaryQueueEntryStatus(doctorUserId, queues[0].id, "SKIPPED");
  await enqueueAutomaticThirdInLineSms();
  assert.equal(
    await prisma.notification.count({
      where: { deduplicationKey: `sms:queue-near:${fourthQueue.id}` },
    }),
    1,
    "Moving into third place must create one SMS automatically.",
  );
  await assert.rejects(
    notifySecretaryQueueEntry(doctorUserId, queues[2].id, "NEAR"),
    /Only the waiting patient currently third in line/,
  );

  const cancellableAppointment = await prisma.appointment.create({
    data: {
      patientId: patients[3].patient.id,
      doctorId,
      appointmentDate: tomorrow,
      startTime: "13:00",
      endTime: "13:30",
      source: "ONLINE",
      status: "CONFIRMED",
      bookedById: patients[3].id,
      confirmedAt: new Date(),
    },
  });
  await cancelDoctorAppointment(
    doctorUserId,
    cancellableAppointment.id,
    "Doctor conference.",
  );
  const cancellationSms = await prisma.notification.findUniqueOrThrow({
    where: {
      deduplicationKey: `sms:doctor-cancellation:${cancellableAppointment.id}`,
    },
  });
  assert.equal(cancellationSms.channel, "SMS");
  assert.equal(cancellationSms.status, "PENDING");
  assert.match(cancellationSms.message, /cancelled by your doctor/);

  const clinicDate = new Date(tomorrow);
  clinicDate.setUTCDate(clinicDate.getUTCDate() + 1);
  const clinicDateText = clinicDate.toISOString().slice(0, 10);
  const clinicDateAppointment = await prisma.appointment.create({
    data: {
      patientId: patients[0].patient.id,
      doctorId,
      appointmentDate: clinicDate,
      startTime: "14:00",
      endTime: "14:30",
      source: "ONLINE",
      status: "CONFIRMED",
      bookedById: patients[0].id,
      confirmedAt: new Date(),
    },
  });
  await cancelDoctorAppointmentsByDate(doctorUserId, {
    appointmentDate: clinicDateText,
    reason: "Clinic meeting.",
  });
  assert.ok(
    await prisma.notification.findUnique({
      where: {
        deduplicationKey: `sms:doctor-cancellation:${clinicDateAppointment.id}`,
      },
    }),
  );

  const unavailableDate = new Date(clinicDate);
  unavailableDate.setUTCDate(unavailableDate.getUTCDate() + 1);
  const unavailableDateText = unavailableDate.toISOString().slice(0, 10);
  const unavailableAppointment = await prisma.appointment.create({
    data: {
      patientId: patients[1].patient.id,
      doctorId,
      appointmentDate: unavailableDate,
      startTime: "15:00",
      endTime: "15:30",
      source: "ONLINE",
      status: "CONFIRMED",
      bookedById: patients[1].id,
      confirmedAt: new Date(),
    },
  });
  await addDoctorUnavailability(doctorUserId, {
    exceptionDate: unavailableDateText,
    startTime: "14:30",
    endTime: "16:00",
    reason: "Doctor unavailable.",
  });
  assert.ok(
    await prisma.notification.findUnique({
      where: {
        deduplicationKey: `sms:doctor-cancellation:${unavailableAppointment.id}`,
      },
    }),
  );

  console.log(
    "Automatic third-in-line and doctor-cancellation SMS notifications retain one event each.",
  );
} finally {
  if (createdUserIds.length > 0) {
    await prisma.notification.deleteMany({
      where: { userId: { in: createdUserIds } },
    });
  }
  if (queueSessionId) {
    await prisma.priorityRequest.deleteMany({
      where: { queue: { queueSessionId } },
    });
    await prisma.queue.deleteMany({ where: { queueSessionId } });
    await prisma.queueSession.deleteMany({ where: { id: queueSessionId } });
  }
  if (doctorId) {
    await prisma.appointment.deleteMany({ where: { doctorId } });
    await prisma.scheduleException.deleteMany({ where: { doctorId } });
  }
  if (createdUserIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }
  await prisma.$disconnect();
}
