const consultationPriceRuleCodes = {
  APPOINTMENT: "OPD_CONSULTATION",
  SCHEDULE: "OPD_SCHEDULE_CONSULTATION",
};

export async function ensureConsultationCharge(
  transaction,
  userId,
  appointmentId,
) {
  const appointment = await transaction.appointment.findUnique({
    where: { id: appointmentId },
    select: {
      id: true,
      doctorId: true,
      bookingPath: true,
      status: true,
      paymentRecord: { select: { id: true } },
      patient: { select: { userId: true } },
    },
  });

  if (
    !appointment ||
    appointment.status !== "COMPLETED" ||
    appointment.paymentRecord
  ) {
    return null;
  }

  const priceRuleCode =
    consultationPriceRuleCodes[appointment.bookingPath] ??
    consultationPriceRuleCodes.APPOINTMENT;
  const priceRule = await transaction.doctorServicePriceRule.findFirst({
    where: {
      doctorId: appointment.doctorId,
      code: priceRuleCode,
      isActive: true,
      removedAt: null,
    },
  });

  if (!priceRule) {
    return null;
  }

  const payment = await transaction.paymentRecord.create({
    data: {
      appointmentId: appointment.id,
      doctorServicePriceRuleId: priceRule.id,
      subtotal: priceRule.amount,
      totalDiscount: 0,
      amountDue: priceRule.amount,
      amountPaid: 0,
      method: "CASH",
      paymentProvider: null,
      externalReference: null,
      paidAt: null,
      recordedById: null,
      isPosted: false,
      status: "UNPAID",
      lineItems: {
        create: {
          label: priceRule.name,
          amount: priceRule.amount,
          sortOrder: 0,
        },
      },
    },
  });

  await transaction.notification.create({
    data: {
      userId: appointment.patient.userId,
      appointmentId: appointment.id,
      type: "APPOINTMENT_UPDATED",
      channel: "IN_APP",
      status: "SENT",
      title: "Consultation billing review",
      message:
        "Your consultation is completed. The secretary is reviewing the final bill before payment.",
      sentAt: new Date(),
    },
  });

  return payment;
}
