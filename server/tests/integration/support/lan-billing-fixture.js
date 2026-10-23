import { createQueueFixture } from "./lan-queue-fixture.js";
import { randomUUID } from "node:crypto";
import { insert } from "./lan-fixtures.js";

export async function createBillingFixture({ source = null, visits = 1, closed = false } = {}) {
  return createQueueFixture({ beforePrepare: async ({ cloud, f, arrivalIds, at }) => {
    const rate = await cloud.prisma.doctorServicePriceRule.findFirstOrThrow({ where: { doctorId: f.ids.doctor } });
    await cloud.prisma.doctorServicePriceRule.update({ where: { id: rate.id }, data: { amount: "100.15" } });
    // legacyFixture includes a synthetic legacy/global bill. Remove only that
    // synthetic row in this disposable DB so each case owns its financial setup.
    await cloud.prisma.paymentRecord.deleteMany({ where: { appointmentId: f.ids.appointment } });
    let sourceRateId = rate.id;
    if (source === "foreign-rate") {
      const userId = randomUUID(), doctorId = randomUUID(); sourceRateId = randomUUID();
      await insert(cloud.client, "User", { id: userId, roleId: f.ids.role, email: `${userId}@eopd.test`,
        termsAcceptedAt: new Date(at), termsVersion: "test", updatedAt: new Date(at) });
      await insert(cloud.client, "DoctorProfile", { id: doctorId, userId, firstName: "Synthetic", lastName: "OtherDoctor",
        contactNumber: "09179999998", licenseNumber: doctorId, specialization: "Synthetic", updatedAt: new Date(at) });
      await insert(cloud.client, "DoctorServicePriceRule", { id: sourceRateId, doctorId, code: "OPD_SCHEDULE_CONSULTATION", category: "APPOINTMENT",
        name: "Other doctor's consultation", amount: "100.15", createdById: userId, updatedById: userId, updatedAt: new Date(at) });
    }
    const ids = [f.ids.appointment, ...arrivalIds.slice(0, visits - 1)];
    for (const id of ids) {
      await cloud.prisma.appointment.update({ where: { id }, data: { status: "COMPLETED", diagnosis: "Synthetic completed diagnosis", completedAt: new Date(at - 1000) } });
      if (!source) continue;
      const old = source === "historical", base = old ? "90.10" : "100.15";
      await cloud.prisma.paymentRecord.create({ data: { appointmentId: id, doctorServicePriceRuleId: sourceRateId,
        subtotal: base, totalDiscount: 0, amountDue: source === "inconsistent" ? "100.14" : base, amountPaid: source === "paid" ? base : "0",
        method: "CASH", status: source === "paid" ? "VERIFIED" : "UNPAID", isPosted: source !== "draft", billRevision: 4,
        ...(source === "active" ? { paymongoPaymentIntentId: "pi_synthetic", paymongoStatus: "awaiting_payment_method",
          paymongoQrGeneratedAt: new Date(at), paymongoQrExpiresAt: new Date(at + 1800000) } : {}),
        ...(source === "uncertain" ? { gatewayOperationToken: "synthetic", gatewayOperationKind: "CHECKOUT_CREATE", gatewayOperationStartedAt: new Date(at) } : {}),
        ...(source === "paid" ? { paidAt: new Date(at - 500), verifiedAt: new Date(at - 500) } : {}),
        lineItems: { create: { label: old ? "Historical doctor charge" : "Synthetic consultation", amount: base, sortOrder: 0 } } } });
    }
    await cloud.prisma.queue.update({ where: { id: f.ids.queue }, data: { status: "COMPLETED", completedAt: new Date(at - 1000) } });
    await cloud.prisma.queueSession.update({ where: { id: f.ids.session }, data: { status: closed ? "CLOSED" : "OPEN", currentlyServingNumber: null } });
  } });
}
export const financialCommand = (snapshot, row, action, extra = {}) => ({ operationId: randomUUID(), expectedRevision: snapshot.revision,
  visitId: row.visitId, expectedBillVersion: row.version, action, ...extra });
export const billInput = row => ({ rateId: row.snapshot.rateId, rateRevision: row.snapshot.rateRevision, lineItems: [], totalDiscount: "0.00", post: true });
