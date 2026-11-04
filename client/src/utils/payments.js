/* A payment needs secretary or staff review when the patient has submitted an
 * online reference that nobody has verified yet, or when a charge exists but
 * has never been posted.
 *
 * Shared so the dashboard tile and the payments worklist cannot drift: a tile
 * that disagrees with the page it links to is worse than no tile.
 */
export function isPaymentForReview(payment) {
  return (
    payment.status === "PENDING_VERIFICATION" ||
    (payment.status === "UNPAID" && !payment.isPosted)
  );
}

export function isPaymentEligibleForBilling(payment) {
  return !payment.appointment || payment.appointment.status === "COMPLETED";
}

// An unpriced completed visit is a billing task, not a zero-value saved bill.
// Keep its temporary row local; posting still uses the appointment billing API.
export function withUnbilledConsultations(payments = [], appointments = []) {
  const eligiblePayments = payments.filter(isPaymentEligibleForBilling);
  const billed = new Set(eligiblePayments.map((payment) => payment.appointment?.id));
  return [
    ...appointments.filter((appointment) => appointment.status === "COMPLETED" && !billed.has(appointment.id)).map((appointment) => ({
      id: `unbilled:${appointment.id}`,
      appointment,
      needsBilling: true,
      subtotal: null,
      totalDiscount: 0,
      amountDue: null,
      amountPaid: 0,
      method: "CASH",
      status: "UNPAID",
      isPosted: false,
      lineItems: [],
    })),
    ...eligiblePayments,
  ];
}
export function applyUnbilledConsultationRates(payments, priceRules) {
  return payments.map((payment) => {
    if (!payment.needsBilling || !payment.appointment) return payment;

    const code = payment.appointment.bookingPath === "SCHEDULE"
      ? "OPD_SCHEDULE_CONSULTATION"
      : "OPD_CONSULTATION";
    const rule = priceRules.find((priceRule) => priceRule.code === code);
    if (!rule) return payment;

    return {
      ...payment,
      subtotal: rule.amount,
      amountDue: rule.amount,
      servicePriceRule: rule,
      needsBilling: false,
    };
  });
}
