import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { autoCloseEndedQueueSessions } from "./queueSessionClosureService.js";
import { orderQueueBoard } from "./queueOrderService.js";

// This projection is intentionally separate from the staff queue DTO. The
// waiting-room window must never receive patient, appointment, or priority data.
export async function getSecretaryQueueDisplay(userId) {
  const secretary = await prisma.doctorSecretary.findUnique({
    where: { userId },
    select: {
      isActive: true,
      assignedDoctor: { select: { id: true, specialization: true, roomNumber: true } },
    },
  });
  if (!secretary?.isActive || !secretary.assignedDoctor) {
    throw new AppError("Doctor profile not found for this account.", 404);
  }

  const doctor = secretary.assignedDoctor;
  const now = new Date();
  const queueDate = getBusinessDateText(now);
  await autoCloseEndedQueueSessions({ doctorId: doctor.id, now });
  const session = await prisma.queueSession.findUnique({
    where: { doctorId_queueDate: { doctorId: doctor.id, queueDate: new Date(`${queueDate}T00:00:00Z`) } },
    select: {
      status: true,
      scheduleQueueOrder: true,
      queues: {
        select: {
          id: true, queueNumber: true, status: true,
          appointment: { select: { bookingPath: true, startTime: true } },
        },
      },
    },
  });
  const display = {
    queueDate,
    specialization: doctor.specialization,
    roomNumber: doctor.roomNumber ?? null,
    status: session?.status ?? "IDLE",
    current: null,
    consultationInProgress: false,
    nextQueueNumbers: [],
  };
  if (session?.status !== "OPEN") return display;

  // Resolve the combined order before removing booked appointments, which do
  // not have public queue numbers. Never sort the displayed numbers themselves.
  const ordered = orderQueueBoard(session.queues, session);
  const current = ordered.find((entry) => ["SERVING", "CALLED"].includes(entry.status));
  if (current?.lane === "SCHEDULE") {
    display.current = { queueNumber: current.queueNumber, status: current.status };
  } else if (current) {
    display.consultationInProgress = true;
  }
  display.nextQueueNumbers = ordered
    .filter((entry) => entry.status === "WAITING" && entry.lane === "SCHEDULE")
    .slice(0, 3)
    .map((entry) => entry.queueNumber);
  return display;
}
