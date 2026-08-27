import { AppError } from "../common/utils/AppError.js";
import { prisma } from "../config/prisma.js";
import { getPatientForUser } from "./patientService.js";

function fullName(person) {
  return [
    person.firstName,
    person.middleName,
    person.lastName,
    person.suffix,
  ]
    .filter(Boolean)
    .join(" ");
}

function dateText(date) {
  return date.toISOString().slice(0, 10);
}

function serializePatientPayment(payment) {
  return {
    id: payment.id,
    servicePriceRule: payment.servicePriceRule
      ? {
          id: payment.servicePriceRule.id,
          code: payment.servicePriceRule.code,
          name: payment.servicePriceRule.name,
        }
      : null,
    subtotal: Number(payment.subtotal),
    totalDiscount: Number(payment.totalDiscount),
    amountDue: Number(payment.amountDue),
    amountPaid: Number(payment.amountPaid),
    method: payment.method,
    status: payment.status,
    paymentProvider: payment.paymentProvider ?? "",
    externalReference: payment.externalReference ?? "",
    paidAt: payment.paidAt?.toISOString() ?? null,
    verifiedAt: payment.verifiedAt?.toISOString() ?? null,
    rejectionReason: payment.rejectionReason ?? "",
    appointment: payment.appointment
      ? {
          id: payment.appointment.id,
          appointmentDate: dateText(payment.appointment.appointmentDate),
          startTime: payment.appointment.startTime,
          endTime: payment.appointment.endTime,
          bookingPath: payment.appointment.bookingPath,
          status: payment.appointment.status,
          doctor: {
            id: payment.appointment.doctor.id,
            name: fullName(payment.appointment.doctor),
            specialization: payment.appointment.doctor.specialization,
            roomNumber: payment.appointment.doctor.roomNumber,
          },
        }
      : null,
    medicalRequest: payment.medicalRequest
      ? {
          id: payment.medicalRequest.id,
          requestType: payment.medicalRequest.requestType,
          status: payment.medicalRequest.status,
          preferredDate:
            payment.medicalRequest.preferredDate?.toISOString().slice(0, 10) ??
            "",
          doctor: payment.medicalRequest.appointment?.doctor
            ? {
                id: payment.medicalRequest.appointment.doctor.id,
                name: fullName(payment.medicalRequest.appointment.doctor),
                specialization:
                  payment.medicalRequest.appointment.doctor.specialization,
                roomNumber:
                  payment.medicalRequest.appointment.doctor.roomNumber,
              }
            : null,
        }
      : null,
  };
}

const patientPaymentInclude = {
  appointment: {
    include: {
      doctor: true,
    },
  },
  medicalRequest: {
    include: {
      patient: { include: { user: true } },
      appointment: { include: { doctor: true } },
    },
  },
  servicePriceRule: true,
};

export async function listPatientPayments(userId) {
  const patient = await getPatientForUser(userId);
  const payments = await prisma.paymentRecord.findMany({
    where: {
      OR: [
        { appointment: { patientId: patient.id } },
        { medicalRequest: { patientId: patient.id } },
      ],
    },
    include: patientPaymentInclude,
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return payments.map(serializePatientPayment);
}

export async function submitPatientPayment(userId, paymentId, input) {
  const patient = await getPatientForUser(userId);
  const payment = await prisma.paymentRecord.findFirst({
    where: {
      id: paymentId,
      OR: [
        { appointment: { patientId: patient.id } },
        { medicalRequest: { patientId: patient.id } },
      ],
    },
    include: patientPaymentInclude,
  });

  if (!payment) {
    throw new AppError("Payment record not found.", 404);
  }

  if (payment.status === "VERIFIED") {
    throw new AppError("This payment has already been verified.", 409);
  }

  if (payment.status === "PENDING_VERIFICATION") {
    throw new AppError("This payment is already pending verification.", 409);
  }

  if (input.amountPaid < Number(payment.amountDue)) {
    throw new AppError("The full amount due must be paid.", 409);
  }

  try {
    await prisma.$transaction(async (transaction) => {
      await transaction.paymentRecord.update({
        where: { id: paymentId },
        data: {
          amountPaid: input.amountPaid,
          method: input.method,
          status: "PENDING_VERIFICATION",
          paymentProvider: input.paymentProvider,
          externalReference: input.externalReference || null,
          paidAt: new Date(),
          verifiedById: null,
          verifiedAt: null,
          rejectionReason: null,
        },
      });

      await transaction.notification.create({
        data: {
          userId,
          appointmentId: payment.appointmentId,
          medicalRequestId: payment.medicalRequestId,
          type: payment.medicalRequestId ? "GENERAL" : "APPOINTMENT_UPDATED",
          channel: "IN_APP",
          status: "SENT",
          title: "Payment submitted",
          message: payment.medicalRequestId
            ? "Your medical request payment was submitted and is pending OPD staff verification."
            : "Your consultation payment was submitted and is pending secretary verification.",
          sentAt: new Date(),
        },
      });
    });
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError(
        "That external payment reference is already recorded.",
        409,
      );
    }

    throw error;
  }

  const updated = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: paymentId },
    include: patientPaymentInclude,
  });
  return serializePatientPayment(updated);
}
