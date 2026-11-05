import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/config/prisma.js";
import { env } from "../../src/config/env.js";
import { recordPaymentSchema } from "../../src/common/validators/operationsSchemas.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { ensureConsultationCharge } from "../../src/services/consultationBillingService.js";
import { recordSecretaryMedicalRequestPayment, recordSecretaryPayment } from "../../src/services/staffOperationsService.js";
import { listPatientPayments } from "../../src/services/paymentService.js";
import { withForcedAuditFailure } from "./support/posted-bill-audit-failure.js";

// This test only runs in the owned database made by the disposable runner.
const database = new URL(env.DATABASE_URL);
assert.equal(env.NODE_ENV, "test");
assert.ok(["localhost", "127.0.0.1"].includes(database.hostname));
assert.match(database.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
assert.equal(Boolean(env.PHILSMS_API_TOKEN), false);

const stamp = randomUUID().slice(0, 8);
const input = (overrides = {}) => recordPaymentSchema.parse({
  subtotal: 900, totalDiscount: 100, amountPaid: 0, method: "CASH",
  lineItems: [], ...overrides,
});
const payment = (appointmentId) => prisma.paymentRecord.findUniqueOrThrow({
  where: { appointmentId }, include: { lineItems: { orderBy: { sortOrder: "asc" } } },
});

async function concurrentDirectPayments(record) {
  const originalTransaction = prisma.$transaction;
  let transactionIndex = 0;
  let secondRead;
  const secondHasRead = new Promise((resolve) => { secondRead = resolve; });
  let firstFinished;
  const firstHasFinished = new Promise((resolve) => { firstFinished = resolve; });
  prisma.$transaction = function (callback, options) {
    const index = transactionIndex++;
    const pending = originalTransaction(async (transaction) => {
      const observed = new Proxy(transaction, { get(target, property) {
        if (property !== "paymentRecord") return Reflect.get(target, property);
        return new Proxy(target.paymentRecord, { get(model, method) {
          if (index === 0 && method === "upsert") return async (args) => {
            // Capture the competing empty read before creation when no owner
            // lock exists. A locked competitor proceeds after the first commit.
            let timer;
            try {
              await Promise.race([secondHasRead, new Promise((resolve) => { timer = setTimeout(resolve, 500); })]);
            } finally { clearTimeout(timer); }
            return model.upsert(args);
          };
          if (index === 1 && method === "findUnique") return async (args) => {
            const result = await model.findUnique(args);
            secondRead();
            await firstHasFinished;
            return result;
          };
          return Reflect.get(model, method);
        } });
      } });
      return callback(observed);
    }, options);
    return index === 0 ? pending.finally(firstFinished) : pending;
  };
  try {
    return await Promise.allSettled([record(), record()]);
  } finally {
    prisma.$transaction = originalTransaction;
  }
}

async function assertConcurrentBillPreserved(foreignKey, ownerId, record) {
  const originalTransaction = prisma.$transaction;
  let prepared;
  prisma.$transaction = async function (callback, options) {
    prepared = await prisma.paymentRecord.create({ data: {
      [foreignKey]: ownerId, subtotal: 750, totalDiscount: 50, amountDue: 700,
      amountPaid: 0, method: "CASH", status: "UNPAID", isPosted: true,
      lineItems: { create: [{ label: "Prepared base", amount: 650, sortOrder: 0 }, { label: "Added service", amount: 100, sortOrder: 1 }] },
    } });
    return originalTransaction(callback, options);
  };
  try {
    await assert.rejects(record(), (error) => error.statusCode === 409);
  } finally {
    prisma.$transaction = originalTransaction;
  }
  const saved = await prisma.paymentRecord.findUniqueOrThrow({ where: { id: prepared.id }, include: { lineItems: true } });
  assert.equal(saved.status, "UNPAID");
  assert.equal(Number(saved.amountDue), 700);
  assert.equal(Number(saved.totalDiscount), 50);
  assert.equal(saved.lineItems.length, 2);
}

async function assertGatewaySettlementCanFinish({ bill, ownerTable, foreignKey, ownerId, patientUserId, record }) {
  const originalTransaction = prisma.$transaction;
  let paymentLocked;
  const paymentHasLock = new Promise((resolve) => { paymentLocked = resolve; });
  let ownerLocked;
  const ownerHasLock = new Promise((resolve) => { ownerLocked = resolve; });
  const gateway = originalTransaction(async (transaction) => {
    await transaction.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${bill.id}::uuid FOR UPDATE`;
    paymentLocked();
    await ownerHasLock;
    // A gateway holder of Payment must still be able to insert the owner FK
    // while the secretary holds the owner mutex and waits for that Payment.
    await transaction.notification.create({ data: {
      userId: patientUserId, [foreignKey]: ownerId, type: "APPOINTMENT_UPDATED", channel: "IN_APP", status: "SENT",
      title: "Gateway settlement fixture", message: "Gateway confirmed receipt.", sentAt: new Date(),
    } });
    await transaction.paymentRecord.update({ where: { id: bill.id }, data: {
      status: "VERIFIED", amountPaid: bill.amountDue, verifiedAt: new Date(), paidAt: new Date(),
    } });
  }, { timeout: 10000 });
  await paymentHasLock;
  prisma.$transaction = function (callback, options) {
    return originalTransaction(async (transaction) => {
      const observed = new Proxy(transaction, { get(target, property) {
        if (property !== "$queryRaw") return Reflect.get(target, property);
        return async (...args) => {
          const result = await target.$queryRaw(...args);
          if (args[0].join(" ").includes(`FROM "${ownerTable}"`)) ownerLocked();
          return result;
        };
      } });
      return callback(observed);
    }, options);
  };
  try {
    const [gatewayResult, secretaryResult] = await Promise.allSettled([gateway, record()]);
    assert.equal(gatewayResult.status, "fulfilled", gatewayResult.reason?.message);
    assert.equal(secretaryResult.status, "rejected");
    assert.equal(secretaryResult.reason.statusCode, 409);
  } finally {
    prisma.$transaction = originalTransaction;
  }
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({ where: { id: bill.id } })).status, "VERIFIED");
}

try {
  await ensureSystemRoles();
  const roles = Object.fromEntries((await prisma.role.findMany()).map((role) => [role.code, role.id]));
  const account = (kind) => ({ email: `save-charges-${kind}-${stamp}@eopd.test`, roleId: roles[kind], termsAcceptedAt: new Date(), termsVersion: "1.0" });
  const doctor = await prisma.user.create({ data: {
    ...account("DOCTOR"), doctor: { create: {
      firstName: "Charges", lastName: "Doctor", contactNumber: "09170000001",
      licenseNumber: `CHARGES-${stamp}`, specialization: "INTERNAL MEDICINE",
    } },
  }, include: { doctor: true } });
  const otherDoctor = await prisma.user.create({ data: {
    ...account("DOCTOR"), email: `save-charges-other-${stamp}@eopd.test`, doctor: { create: {
      firstName: "Other", lastName: "Doctor", contactNumber: "09170000002",
      licenseNumber: `CHARGES-OTHER-${stamp}`, specialization: "INTERNAL MEDICINE",
    } },
  }, include: { doctor: true } });
  const secretary = await prisma.user.create({ data: {
    ...account("DOCTOR_SECRETARY"), doctorSecretary: { create: {
      firstName: "Charges", lastName: "Secretary", contactNumber: "09170000003",
      employeeNumber: `CHARGES-${stamp}`, assignedDoctorId: doctor.doctor.id,
    } },
  } });
  const patient = await prisma.user.create({ data: {
    ...account("PATIENT"), patient: { create: {
      firstName: "Charges", lastName: "Patient", contactNumber: "09170000004",
      addressLine: "Fixture address", dateOfBirth: new Date("1990-01-01"),
    } },
  }, include: { patient: true } });
  const rule = (code, name, amount, doctorId = doctor.doctor.id) => prisma.doctorServicePriceRule.create({ data: {
    doctorId, code, name, amount, createdById: doctor.id, updatedById: doctor.id,
  } });
  const base = await rule("OPD_CONSULTATION", "Consultation", 500);
  const service = await rule("WOUND_DRESSING", "Wound dressing", 200);
  const foreignService = await rule("OTHER_SERVICE", "Other doctor's service", 999, otherDoctor.doctor.id);
  const inactiveService = await rule("INACTIVE_SERVICE", "Inactive service", 300);
  await prisma.doctorServicePriceRule.update({ where: { id: inactiveService.id }, data: { isActive: false } });
  const createVisit = async (index, prepareCharges = true) => {
    const visit = await prisma.appointment.create({ data: {
      patientId: patient.patient.id, doctorId: doctor.doctor.id, bookedById: patient.id,
      appointmentDate: new Date(`2098-04-${String(index + 10).padStart(2, "0")}T00:00:00Z`),
      startTime: "09:00", endTime: "09:30", source: "ONLINE", bookingPath: "APPOINTMENT",
      status: "COMPLETED", diagnosis: "Fixture consultation", completedAt: new Date(),
    } });
    if (prepareCharges) await prisma.$transaction((transaction) => ensureConsultationCharge(transaction, doctor.id, visit.id));
    return visit;
  };
  const first = await createVisit(0);
  const noExtras = await createVisit(1);
  const guarded = await createVisit(2);
  const discounted = await createVisit(3);
  const cashDraft = await createVisit(4);
  assert.equal((await payment(first.id)).isPosted, false);
  assert.deepEqual(await listPatientPayments(patient.id), [], "Prepared consultation charges are private until Save charges.");
  await prisma.$transaction((transaction) => ensureConsultationCharge(transaction, doctor.id, first.id));
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: first.id } }), 1);

  const prepared = input({
    servicePriceRuleId: base.id,
    // Deliberately false client price and subtotal; the server owns price math.
    subtotal: 99999,
    lineItems: [{ label: "Tampered label", amount: 1, quantity: 2, servicePriceRuleId: service.id }],
  });
  const saved = await recordSecretaryPayment(secretary.id, first.id, prepared);
  assert.equal(saved.isPosted, true);
  assert.equal(saved.subtotal, 900);
  assert.equal(saved.totalDiscount, 100);
  assert.equal(saved.amountDue, 800);
  assert.equal(saved.amountPaid, 0);
  assert.equal(saved.status, "UNPAID");
  const extra = saved.lineItems.find((item) => item.sortOrder > 0);
  assert.equal(extra.label, "Wound dressing");
  assert.equal(extra.quantity, 2);
  assert.equal(extra.unitAmount, 200);
  assert.equal(extra.amount, 400);
  const persisted = await payment(first.id);
  assert.equal(persisted.lineItems[1].quantity, 2);
  assert.equal(Number(persisted.lineItems[1].amount), 400);
  assert.equal(await prisma.notification.count({ where: { appointmentId: first.id, title: "Your bill is ready" } }), 1);
  const visible = (await listPatientPayments(patient.id)).find((item) => item.id === saved.id);
  assert.equal(visible.amountDue, 800);
  assert.equal(visible.lineItems[1].quantity, 2);
  assert.equal(visible.lineItems[1].unitAmount, 200);

  // Reopening an existing bill must retain saved unit-price snapshots.
  await prisma.doctorServicePriceRule.update({ where: { id: service.id }, data: { amount: 350 } });
  await prisma.doctorServicePriceRule.update({ where: { id: base.id }, data: { amount: 550 } });
  const resaved = await recordSecretaryPayment(secretary.id, first.id, input({
    servicePriceRuleId: base.id,
    lineItems: [{ label: extra.label, amount: extra.unitAmount, quantity: extra.quantity }],
  }));
  assert.equal(resaved.subtotal, 900);
  assert.equal(resaved.amountDue, 800);
  assert.equal(resaved.lineItems[1].unitAmount, 200);
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: first.id } }), 1);
  assert.equal(await prisma.notification.count({ where: { appointmentId: first.id, title: "Your bill was updated" } }), 1);

  const simple = await recordSecretaryPayment(secretary.id, noExtras.id, input({
    servicePriceRuleId: base.id, subtotal: 500, totalDiscount: 0,
  }));
  assert.equal(simple.amountDue, 500, "The prepared base consultation snapshot remains unchanged.");
  assert.equal(simple.lineItems.length, 1);
  assert.equal(simple.lineItems[0].quantity, 1);

  for (const quantity of [0, -1, 1.5, 1000]) {
    assert.equal(recordPaymentSchema.safeParse({ subtotal: 500, amountPaid: 0, method: "CASH", lineItems: [{ label: "Invalid quantity", amount: 200, quantity }] }).success, false);
  }
  assert.equal(input({ lineItems: [{ label: "Legacy item", amount: 100 }] }).lineItems[0].quantity, 1);
  for (const unavailable of [foreignService, inactiveService]) {
    await assert.rejects(recordSecretaryPayment(secretary.id, guarded.id, input({
      servicePriceRuleId: base.id, totalDiscount: 0,
      lineItems: [{ label: "Unavailable", amount: 1, quantity: 1, servicePriceRuleId: unavailable.id }],
    })), (error) => error.statusCode === 400);
  }
  await assert.rejects(recordSecretaryPayment(secretary.id, guarded.id, input({
    servicePriceRuleId: base.id, subtotal: 99999, totalDiscount: 901,
    lineItems: [{ label: "Dressing", amount: 200, quantity: 2 }],
  })), (error) => error.statusCode === 400);
  assert.equal((await payment(guarded.id)).isPosted, false);
  assert.equal(await prisma.notification.count({ where: { appointmentId: guarded.id, title: "Your bill is ready" } }), 0);

  // The same item quantity calculation also works for legacy manual charges.
  const manual = await recordSecretaryPayment(secretary.id, guarded.id, input({
    subtotal: 550, totalDiscount: 0, lineItems: [{ label: "Manual adjustment", amount: 25, quantity: 2 }],
  }));
  assert.equal(manual.amountDue, 550);
  assert.equal(manual.lineItems[1].amount, 50);
  assert.equal(manual.lineItems[1].quantity, 2);
  await prisma.paymentRecord.update({ where: { id: saved.id }, data: { status: "VERIFIED", amountPaid: 800, verifiedAt: new Date() } });
  await assert.rejects(recordSecretaryPayment(secretary.id, first.id, prepared), (error) => error.statusCode === 409);
  assert.equal(Number((await payment(first.id)).amountDue), 800);
  await prisma.paymentRecord.update({ where: { id: saved.id }, data: { status: "REFUNDED" } });
  await assert.rejects(recordSecretaryPayment(secretary.id, first.id, prepared), (error) => error.statusCode === 409);
  assert.equal(Number((await payment(first.id)).amountDue), 800);
  await prisma.paymentRecord.update({ where: { id: simple.id }, data: { status: "PENDING_VERIFICATION" } });
  await assert.rejects(recordSecretaryPayment(secretary.id, noExtras.id, input({ servicePriceRuleId: base.id, subtotal: 500, totalDiscount: 0 })), (error) => error.statusCode === 409);
  const fullDiscount = await recordSecretaryPayment(secretary.id, discounted.id, input({ servicePriceRuleId: base.id, subtotal: 500, totalDiscount: 500 }));
  assert.equal(fullDiscount.amountDue, 0);
  assert.equal(fullDiscount.status, "VERIFIED");
  assert.equal(fullDiscount.method, "FULL_DISCOUNT");

  // Payment received can post and settle a default draft without a prior Save charges.
  const cashInput = (amount, servicePriceRuleId = base.id) => input({
    servicePriceRuleId, subtotal: amount, totalDiscount: 0, amountPaid: amount,
    method: "CASH", paymentProvider: "", externalReference: "", lineItems: [],
  });
  const beforeDirect = await payment(cashDraft.id);
  await withForcedAuditFailure(prisma, "PAYMENT_RECORDED", async () => {
    await assert.rejects(recordSecretaryPayment(secretary.id, cashDraft.id, cashInput(500)), /Forced PAYMENT_RECORDED audit failure/);
  });
  assert.equal((await payment(cashDraft.id)).isPosted, false);
  assert.equal((await payment(cashDraft.id)).status, "UNPAID");
  const paidDraft = await recordSecretaryPayment(secretary.id, cashDraft.id, cashInput(500));
  assert.equal(paidDraft.id, beforeDirect.id);
  assert.equal(paidDraft.amountDue, 500, "Direct payment retains the draft fee even after its price rule changes.");
  const assertCashSettled = async (settled, amount) => {
    assert.equal(settled.isPosted, true);
    assert.equal(settled.status, "VERIFIED");
    assert.equal(settled.method, "CASH");
    assert.equal(settled.amountDue, amount);
    assert.equal(settled.amountPaid, amount);
    assert.equal(settled.lineItems.length, 1);
    assert.equal(settled.lineItems[0].amount, amount);
    const row = await prisma.paymentRecord.findUniqueOrThrow({ where: { id: settled.id } });
    assert.equal(row.recordedById, secretary.id);
    assert.equal(row.verifiedById, secretary.id);
    assert.ok(row.paidAt && row.verifiedAt);
    assert.equal(await prisma.auditTrail.count({ where: { entityId: settled.id, action: "PAYMENT_RECORDED" } }), 1);
  };
  await assertCashSettled(paidDraft, 500);
  await assert.rejects(recordSecretaryPayment(secretary.id, cashDraft.id, cashInput(500)), (error) => error.statusCode === 409);
  assert.equal(await prisma.notification.count({ where: { appointmentId: cashDraft.id, title: "Onsite payment verified" } }), 1);

  const cashUnbilled = await createVisit(5, false);
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: cashUnbilled.id } }), 0);
  await assert.rejects(recordSecretaryPayment(secretary.id, cashUnbilled.id, input({
    servicePriceRuleId: base.id, subtotal: 1, totalDiscount: 0, amountPaid: 500,
  })), (error) => error.statusCode === 409);
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: cashUnbilled.id } }), 0);
  await prisma.doctorServicePriceRule.update({ where: { id: base.id }, data: { amount: 500 } });
  await assert.rejects(recordSecretaryPayment(secretary.id, cashUnbilled.id, cashInput(550)), (error) => error.statusCode === 409);
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: cashUnbilled.id } }), 0);
  await prisma.doctorServicePriceRule.update({ where: { id: base.id }, data: { amount: 550 } });
  const directResults = await concurrentDirectPayments(() => recordSecretaryPayment(secretary.id, cashUnbilled.id, cashInput(550)));
  assert.equal(directResults.filter((result) => result.status === "fulfilled").length, 1, "Concurrent direct payments must settle a newly created bill only once.");
  assert.ok(directResults.some((result) => result.status === "rejected" && result.reason.statusCode === 409));
  await assertCashSettled(directResults.find((result) => result.status === "fulfilled").value, 550);
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: cashUnbilled.id } }), 1);
  assert.equal(await prisma.notification.count({ where: { appointmentId: cashUnbilled.id, title: "Onsite payment verified" } }), 1);

  const documentFee = await rule("MEDICAL_CERTIFICATE", "Medical certificate", 600);
  const document = await prisma.medicalRequest.create({ data: {
    doctorId: doctor.doctor.id, patientId: patient.patient.id, requestType: "MEDICAL_CERTIFICATE", purpose: "Cash receipt fixture",
    paymentRecord: { create: { doctorServicePriceRuleId: documentFee.id, subtotal: 600, amountDue: 600, amountPaid: 0,
      method: "CASH", status: "UNPAID", isPosted: false, lineItems: { create: { label: documentFee.name, amount: 600, sortOrder: 0 } } } },
  } });
  await prisma.doctorServicePriceRule.update({ where: { id: documentFee.id }, data: { amount: 650 } });
  const paidDocument = await recordSecretaryMedicalRequestPayment(secretary.id, document.id, cashInput(600, documentFee.id));
  await assertCashSettled(paidDocument, 600);
  await assert.rejects(recordSecretaryMedicalRequestPayment(secretary.id, document.id, cashInput(600, documentFee.id)), (error) => error.statusCode === 409);
  assert.equal(await prisma.notification.count({ where: { medicalRequestId: document.id, title: "Medical request onsite payment verified" } }), 1);

  const unbilledDocument = await prisma.medicalRequest.create({ data: {
    doctorId: doctor.doctor.id, patientId: patient.patient.id, requestType: "MEDICAL_CERTIFICATE", purpose: "Unbilled cash receipt fixture",
  } });
  await prisma.doctorServicePriceRule.update({ where: { id: documentFee.id }, data: { amount: 600 } });
  await assert.rejects(recordSecretaryMedicalRequestPayment(secretary.id, unbilledDocument.id, cashInput(650, documentFee.id)), (error) => error.statusCode === 409);
  assert.equal(await prisma.paymentRecord.count({ where: { medicalRequestId: unbilledDocument.id } }), 0);
  await prisma.doctorServicePriceRule.update({ where: { id: documentFee.id }, data: { amount: 650 } });
  const documentResults = await concurrentDirectPayments(() => recordSecretaryMedicalRequestPayment(secretary.id, unbilledDocument.id, cashInput(650, documentFee.id)));
  assert.equal(documentResults.filter((result) => result.status === "fulfilled").length, 1, "Concurrent direct medical-request payments must settle a newly created bill only once.");
  assert.ok(documentResults.some((result) => result.status === "rejected" && result.reason.statusCode === 409));
  await assertCashSettled(documentResults.find((result) => result.status === "fulfilled").value, 650);
  assert.equal(await prisma.paymentRecord.count({ where: { medicalRequestId: unbilledDocument.id } }), 1);
  assert.equal(await prisma.notification.count({ where: { medicalRequestId: unbilledDocument.id, title: "Medical request onsite payment verified" } }), 1);

  const preparedMeanwhile = await createVisit(6, false);
  await assertConcurrentBillPreserved("appointmentId", preparedMeanwhile.id,
    () => recordSecretaryPayment(secretary.id, preparedMeanwhile.id, cashInput(550)));
  const documentPreparedMeanwhile = await prisma.medicalRequest.create({ data: {
    doctorId: doctor.doctor.id, patientId: patient.patient.id, requestType: "MEDICAL_CERTIFICATE", purpose: "Concurrent charge preparation fixture",
  } });
  await assertConcurrentBillPreserved("medicalRequestId", documentPreparedMeanwhile.id,
    () => recordSecretaryMedicalRequestPayment(secretary.id, documentPreparedMeanwhile.id, cashInput(650, documentFee.id)));

  const gatewayVisit = await createVisit(7);
  await assertGatewaySettlementCanFinish({
    bill: await payment(gatewayVisit.id), ownerTable: "Appointment", foreignKey: "appointmentId", ownerId: gatewayVisit.id, patientUserId: patient.id,
    record: () => recordSecretaryPayment(secretary.id, gatewayVisit.id, cashInput(550)),
  });
  const gatewayDocument = await prisma.medicalRequest.create({ data: {
    doctorId: doctor.doctor.id, patientId: patient.patient.id, requestType: "MEDICAL_CERTIFICATE", purpose: "Gateway concurrency fixture",
    paymentRecord: { create: { subtotal: 650, amountDue: 650, amountPaid: 0, method: "CASH", status: "UNPAID", isPosted: true } },
  }, include: { paymentRecord: true } });
  await assertGatewaySettlementCanFinish({
    bill: gatewayDocument.paymentRecord, ownerTable: "MedicalRequest", foreignKey: "medicalRequestId", ownerId: gatewayDocument.id, patientUserId: patient.id,
    record: () => recordSecretaryMedicalRequestPayment(secretary.id, gatewayDocument.id, cashInput(650, documentFee.id)),
  });

  const foreignVisit = await prisma.appointment.create({ data: {
    patientId: patient.patient.id, doctorId: otherDoctor.doctor.id, bookedById: patient.id,
    appointmentDate: new Date("2098-04-20T00:00:00Z"), startTime: "09:00", endTime: "09:30",
    source: "ONLINE", bookingPath: "APPOINTMENT", status: "COMPLETED",
  } });
  const foreignDocument = await prisma.medicalRequest.create({ data: {
    doctorId: otherDoctor.doctor.id, patientId: patient.patient.id, requestType: "MEDICAL_CERTIFICATE", purpose: "Out of scope receipt fixture",
  } });
  await assert.rejects(recordSecretaryPayment(secretary.id, foreignVisit.id, cashInput(550)), (error) => error.statusCode === 404);
  await assert.rejects(recordSecretaryMedicalRequestPayment(secretary.id, foreignDocument.id, cashInput(650, documentFee.id)), (error) => error.statusCode === 404);
  console.log("Save charges and direct default-fee payment: posting, server prices, saved snapshots, atomic rollback, doctor scope, concurrent settlement and payment locks passed.");
} finally {
  await prisma.$disconnect();
}
