import { getBusinessDateText } from "../common/utils/date.js";
import { prisma } from "../config/prisma.js";
import { protectClinicService } from "../clinic-outage/writerContext.js";

const expirableAppointmentStatuses = [
  "PENDING",
  "CONFIRMED",
  "CHECKED_IN",
  "IN_QUEUE",
  "IN_CONSULTATION",
];
const activeQueueStatuses = ["WAITING", "CALLED", "SERVING"];

function toDatabaseDate(dateString) {
  return new Date(`${dateString}T00:00:00.000Z`);
}

export async function expirePastAppointments(scope = {}) {
  const today = toDatabaseDate(getBusinessDateText());
  const staleAppointments = await prisma.appointment.findMany({
    where: {
      appointmentDate: { lt: today },
      status: { in: expirableAppointmentStatuses },
      ...(scope.patientId ? { patientId: scope.patientId } : {}),
      ...(scope.doctorId ? { doctorId: scope.doctorId } : {}),
      ...(scope.appointmentId ? { id: scope.appointmentId } : {}),
    },
    select: {
      id: true,
      doctorId: true,
      appointmentDate: true,
      patient: { select: { userId: true } },
      queue: {
        select: {
          id: true,
          status: true,
          queueNumber: true,
          queueSessionId: true,
        },
      },
    },
  });

  if (staleAppointments.length === 0) {
    return 0;
  }

  const expiredAt = new Date();
  const applyExpiry = async (transaction, appointments) => {
    let expiredCount = 0;

    for (const appointment of appointments) {
      const updated = await transaction.appointment.updateMany({
        where: {
          id: appointment.id,
          status: { in: expirableAppointmentStatuses },
        },
        data: { status: "EXPIRED" },
      });

      if (updated.count === 0) {
        continue;
      }

      expiredCount += 1;
      if (
        appointment.queue &&
        activeQueueStatuses.includes(appointment.queue.status)
      ) {
        const skippedQueue = await transaction.queue.updateMany({
          where: {
            id: appointment.queue.id,
            status: { in: activeQueueStatuses },
          },
          data: {
            status: "SKIPPED",
            skippedAt: expiredAt,
          },
        });
        if (skippedQueue.count > 0) {
          await transaction.queueSession.updateMany({
            where: {
              id: appointment.queue.queueSessionId,
              currentlyServingNumber: appointment.queue.queueNumber,
            },
            data: { currentlyServingNumber: null },
          });
        }
      }

      await transaction.notification.create({
        data: {
          userId: appointment.patient.userId,
          appointmentId: appointment.id,
          type: "APPOINTMENT_UPDATED",
          channel: "IN_APP",
          status: "SENT",
          title: "Appointment expired",
          message: `Your appointment for ${appointment.appointmentDate.toISOString().slice(0, 10)} expired because its scheduled date has passed.`,
          sentAt: expiredAt,
        },
      });
    }

    return expiredCount;
  };
  const [schema] = await prisma.$queryRaw`SELECT to_regclass('public."LanScopeFence"') IS NOT NULL AS installed`;
  const fences = schema.installed ? await prisma.lanScopeFence.findMany({ select: { scope: { select: { doctorId: true, clinicDate: true } } } }) : [];
  const key = appointment => `${appointment.doctorId}:${appointment.appointmentDate.toISOString().slice(0, 10)}`;
  const protectedKeys = new Set(fences.map(({ scope }) => `${scope.doctorId}:${scope.clinicDate.toISOString().slice(0, 10)}`));
  const unprotected = staleAppointments.filter(row => !protectedKeys.has(key(row)));
  let protectedRows = staleAppointments.filter(row => protectedKeys.has(key(row)));
  const paused = error => error.code === "CLINIC_SCOPE_PAUSED" || String(error.message).includes("CLINIC_SCOPE_PAUSED");
  let expiredCount = 0, skippedCount = 0;
  if (unprotected.length) {
    try { expiredCount += await prisma.$transaction(tx => applyExpiry(tx, unprotected)); }
    catch (error) {
      if (!paused(error)) throw error;
      // A fence may activate after partitioning. The rejected batch rolled back;
      // retry each candidate through current admission so other clinics continue.
      protectedRows = staleAppointments;
    }
  }
  for (const appointment of protectedRows) {
    const expireOne = protectClinicService(async (_appointmentId) => prisma.$transaction(tx => applyExpiry(tx, [appointment])), "appointment:0");
    try { expiredCount += await expireOne(appointment.id); }
    catch (error) { if (!paused(error)) throw error; skippedCount++; }
  }
  if (skippedCount) console.warn(JSON.stringify({ event: "CLINIC_JOB_SKIPPED", job: "appointment-expiry", reason: "CLINIC_SCOPE_PAUSED", count: skippedCount }));
  return expiredCount;
}
