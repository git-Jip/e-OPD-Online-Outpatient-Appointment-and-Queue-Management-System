import { AppError } from "../common/utils/AppError.js";
import { accessiblePatientIds } from "./patientRecordAccessService.js";

// Call after locking the patient, inside the booking's serializable transaction.
// Verified previous records share the account's daily limit, across all doctors.
export async function assertPatientDailyVisitAvailable(
  database,
  { patientId, userId, appointmentDate, bookingPath },
) {
  const patientIds = [...new Set([
    patientId,
    ...await accessiblePatientIds(userId, database),
  ])];
  const existingVisit = await database.appointment.findFirst({
    where: {
      patientId: { in: patientIds },
      appointmentDate,
      status: { notIn: ["CANCELLED", "REJECTED"] },
      ...(bookingPath === "APPOINTMENT" ? {
        OR: [
          { bookingPath: { not: "APPOINTMENT" } },
          { status: { not: "COMPLETED" } },
        ],
      } : {}),
    },
    select: { id: true },
  });
  if (existingVisit) {
    throw new AppError(
      "You already have a visit on this date. You can book another day.",
      409,
      {
        code: "PATIENT_DAILY_VISIT_LIMIT",
        appointmentDate: appointmentDate.toISOString().slice(0, 10),
      },
    );
  }
}
