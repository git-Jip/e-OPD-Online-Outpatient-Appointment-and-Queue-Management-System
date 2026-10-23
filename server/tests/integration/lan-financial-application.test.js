import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createBillingFixture, financialCommand, billInput } from "./support/lan-billing-fixture.js";
import { createQueueFixture } from "./support/lan-queue-fixture.js";
import { syncFixture } from "./support/lan-sync-fixture.js";
import { createFinancialApplication } from "../../src/clinic-outage/application/finance.js";
import { createCloudApplication } from "../../src/clinic-outage/application/coordinator.js";
import { createGatewayEvidence } from "../../src/clinic-outage/gatewayEvidence.js";
import { createCloudSync } from "../../src/clinic-outage/sync.js";
import { hash, canonical } from "../../src/lan/security/envelopes.js";
import { setTimeout as delay } from "node:timers/promises";

async function bill(x, visitId, fields = {}) {
  const snapshot = await x.snapshot(), row = snapshot.billing.visits.find(row => !visitId || row.visitId === visitId);
  return x.command("secretary", financialCommand(snapshot, row, "SAVE_BILL", { ...billInput(row), ...fields }));
}
async function cash(x, visitId, receiptNumber = "000101") {
  const snapshot = await x.snapshot(), row = snapshot.billing.visits.find(row => !visitId || row.visitId === visitId);
  return x.command("secretary", financialCommand(snapshot, row, "RECORD_CASH", { method: "CASH", amountPaid: row.snapshot.amountDue, receiptSeries: "SYNTHETIC BOOK", receiptNumber }));
}
async function prepareUpload(x, mutate = () => {}) {
  const f = syncFixture(x), operations = await f.rows(); mutate(operations);
  const storage = { ...f.storage, keys: new Map([...f.storage.keys, ...x.queueOptions.storage.keys]) };
  x.cloudOnline(true); await x.tick();
  for (let i = 0; i < operations.length; i += 10) await f.service.submit(f.request(operations.slice(i, i + 10)));
  return { ...f, operations, storage, apply: createFinancialApplication({ database: x.cloud.prisma, storage }) };
}
const states = x => x.cloud.prisma.lanApplicationWork.findMany({ orderBy: { receipt: { sequence: "asc" } } });

test("bill revisions and full cash retry to one canonical bill, exact lines, one receipt and original attribution", async () => {
  const x = await createBillingFixture();
  try {
    await bill(x, null, { lineItems: [{ label: "Synthetic service", amount: "25.25" }], totalDiscount: "5.00" });
    await bill(x, null, { lineItems: [{ label: "Revised synthetic service", amount: "40.25" }], totalDiscount: "10.00" });
    const captured = await cash(x), f = await prepareUpload(x);
    await Promise.all([f.apply(x.expected), f.apply(x.expected)]);
    const work = await states(x); assert.ok(work.every(w => w.state === "APPLIED"), JSON.stringify(work.map(w => [w.state, w.lastErrorCode])));
    const payment = await x.cloud.prisma.paymentRecord.findFirstOrThrow({ include: { lineItems: { orderBy: { sortOrder: "asc" } } } });
    assert.equal(await x.cloud.prisma.paymentRecord.count(), 1); assert.equal(payment.status, "VERIFIED"); assert.equal(String(payment.amountDue), "130.4"); assert.equal(String(payment.amountPaid), "130.4");
    assert.equal(payment.recordedById, x.actors.secretary.userId); assert.equal(payment.verifiedById, x.actors.secretary.userId); assert.equal(+payment.paidAt, x.at);
    assert.equal(payment.lineItems.length, 2); assert.equal(payment.lineItems[1].label, "Revised synthetic service");
    const receipt = await x.cloud.prisma.lanCashSettlement.findFirstOrThrow(); assert.equal(receipt.id, captured.result.cashId);
    assert.equal(receipt.receiptNumber, "000101"); assert.equal(receipt.receiptNumberKey, "101"); assert.equal(receipt.amountCents, 13040n);
    await f.service.submit(f.request(f.operations)); await f.apply(x.expected);
    assert.equal(await x.cloud.prisma.lanCashSettlement.count(), 1); assert.equal(await x.cloud.prisma.auditTrail.count({ where: { action: "LAN_CASH_APPLIED" } }), 1);
    await assert.rejects(x.cloud.prisma.lanCashSettlement.deleteMany(), /immutable/);
  } finally { await x.close(); }
});

test("prepared historical bills accept direct cash without recalculating the original charge at today's rate", async () => {
  const x = await createBillingFixture({ source: "historical" });
  try {
    await cash(x); const f = await prepareUpload(x); await f.apply(x.expected);
    const payment = await x.cloud.prisma.paymentRecord.findFirstOrThrow({ include: { lineItems: true } });
    assert.equal((await states(x))[0].state, "APPLIED"); assert.equal(String(payment.amountPaid), "90.1");
    assert.equal(payment.lineItems[0].label, "Historical doctor charge"); assert.equal(await x.cloud.prisma.lanCashSettlement.count(), 1);
  } finally { await x.close(); }
});

test("provider evidence racing local cash retains both trails and never credits two canonical payments", async () => {
  const x = await createBillingFixture({ source: "posted" });
  try {
    await cash(x); const f = await prepareUpload(x), payment = await x.cloud.prisma.paymentRecord.findFirstOrThrow();
    const gateway = createGatewayEvidence({ database: x.cloud.prisma, storage: f.storage });
    const eventpayload = { event: { eventId: "synthetic_late_paid", type: "checkout_session.payment.paid", amount: 9999, currency: "USD", billRevision: 1 } };
    const [, staged] = await Promise.all([f.apply(x.expected), gateway.stage({ sourceKind: "WEBHOOK", sourceId: "synthetic_late_paid", eventpayload, paymentId: payment.id, scopeIds: [x.expected.scopeId] })]);
    await f.apply(x.expected);
    assert.deepEqual(await gateway.load(staged.id), eventpayload); assert.equal((await x.cloud.prisma.lanGatewayApplication.findUniqueOrThrow({ where: { evidenceId: staged.id } })).state, "REVIEW");
    const official = await x.cloud.prisma.paymentRecord.findUniqueOrThrow({ where: { id: payment.id } });
    assert.ok(["UNPAID", "VERIFIED"].includes(official.status)); assert.equal(await x.cloud.prisma.paymentRecord.count(), 1);
    assert.equal(await x.cloud.prisma.lanCashSettlement.count(), official.status === "VERIFIED" ? 1 : 0);
    assert.ok(["REVIEW", "APPLIED"].includes((await states(x))[0].state));
    assert.equal(f.operations[0].payload.financial.cash.amount, "100.15"); assert.equal(await x.cloud.prisma.lanOperationReceipt.count(), 1);
  } finally { await x.close(); }
});

test("canonical paper references reject an appliance's duplicate observation without dropping its cash evidence", async () => {
  const x = await createBillingFixture({ source: "posted", visits: 2 });
  try {
    const visits = (await x.snapshot()).billing.visits;
    await cash(x, visits[0].visitId, "101"); await cash(x, visits[1].visitId, "102");
    const f = await prepareUpload(x, operations => {
      // Simulate a second appliance observing the same hospital receipt number.
      operations[1].payload.command.receiptNumber = "000101"; operations[1].payload.financial.cash.receiptNumber = "000101";
      operations[1].payloadHash = hash(canonical(operations[1].payload));
    });
    await f.apply(x.expected);
    const work = await states(x); assert.equal(work[0].state, "APPLIED"); assert.equal(work[1].state, "REVIEW"); assert.equal(work[1].lastErrorCode, "DUPLICATE_PAPER_RECEIPT");
    assert.equal(await x.cloud.prisma.lanCashSettlement.count(), 1); assert.equal(await x.cloud.prisma.paymentRecord.count({ where: { status: "VERIFIED" } }), 1);
    assert.equal(await x.cloud.prisma.lanOperationReceipt.count(), 2);
  } finally { await x.close(); }
});

test("bill/cash application waits for clinical completion and then applies automatically after the clinical importer", async () => {
  const x = await createQueueFixture({ beforePrepare: async ({ cloud, f }) => cloud.prisma.paymentRecord.deleteMany({ where: { appointmentId: f.ids.appointment } }) });
  try {
    let entry = (await x.snapshot()).entries[0];
    const command = async (action, fields, actor = "secretary") => x.command(actor, { action, operationId: randomUUID(), expectedRevision: (await x.snapshot(actor)).revision, ...fields });
    for (const status of ["CALLED", "SERVING"]) await command("QUEUE_STATUS", { entryId: entry.id, status });
    entry = (await x.snapshot()).entries[0];
    await command("SAVE_DIAGNOSIS", { visitId: entry.appointmentId, expectedEntryVersion: entry.version, expectedDiagnosisVersion: entry.diagnosisVersion, diagnosis: "Synthetic cash prerequisite" }, "doctor");
    entry = (await x.snapshot()).entries[0];
    await command("COMPLETE_VISIT", { entryId: entry.id, expectedEntryVersion: entry.version, expectedDiagnosisVersion: entry.diagnosisVersion });
    await bill(x, entry.appointmentId); await cash(x, entry.appointmentId);
    const f = await prepareUpload(x); await f.apply(x.expected);
    assert.equal(await x.cloud.prisma.paymentRecord.count(), 0); assert.ok((await states(x)).slice(-2).every(w => w.state === "WAITING"));
    const automatic = createCloudSync({ database: x.cloud.prisma, storage: f.storage, signer: x.f.signer, now: () => x.at,
      onStored: createCloudApplication({ database: x.cloud.prisma, storage: f.storage }) });
    await automatic.submit(f.request(f.operations));
    const deadline = Date.now() + 20000;
    while (!await x.cloud.prisma.lanCashSettlement.count()) { assert.ok(Date.now() < deadline, "Automatic cloud application did not finish."); await delay(25); }
    assert.ok((await states(x)).every(w => w.state === "APPLIED"), JSON.stringify((await states(x)).map(w => [w.state, w.lastErrorCode])));
    assert.equal(await x.cloud.prisma.lanCashSettlement.count(), 1);
  } finally { await x.close(); }
});

test("cash, payment verification and receipt mapping roll back together if receipt storage fails", async () => {
  const x = await createBillingFixture({ source: "posted" });
  try {
    await cash(x); const f = await prepareUpload(x), before = await x.cloud.prisma.paymentRecord.findFirstOrThrow();
    let reached = false;
    const database = x.cloud.prisma.$extends({ query: { lanCashSettlement: { async create({ args, query }) { reached = true; await query(args); throw new Error("Synthetic receipt storage failure"); } } } });
    await assert.rejects(createFinancialApplication({ database, storage: f.storage })(x.expected), /Synthetic receipt storage failure/); assert.equal(reached, true);
    const after = await x.cloud.prisma.paymentRecord.findFirstOrThrow();
    assert.equal(after.status, "UNPAID"); assert.equal(String(after.amountPaid), "0"); assert.equal(after.billRevision, before.billRevision);
    assert.equal(await x.cloud.prisma.lanCashSettlement.count(), 0); assert.equal(await x.cloud.prisma.lanReconciliationWrite.count(), 0);
    assert.equal((await states(x))[0].state, "RECEIVED"); await f.apply(x.expected); assert.equal(await x.cloud.prisma.lanCashSettlement.count(), 1);
  } finally { await x.close(); }
});

test("changed canonical bills and already-paid bills retain their captured cash observations for review", async () => {
  const x = await createBillingFixture({ source: "posted", visits: 2 });
  try {
    const visits = (await x.snapshot()).billing.visits;
    await cash(x, visits[0].visitId, "201"); await cash(x, visits[1].visitId, "202"); const f = await prepareUpload(x);
    await x.cloud.client.query('ALTER TABLE "Payment" DISABLE TRIGGER "LanFence_row"');
    try {
      await x.cloud.prisma.paymentRecord.update({ where: { appointmentId: visits[0].visitId }, data: { billRevision: { increment: 1 } } });
      await x.cloud.prisma.paymentRecord.update({ where: { appointmentId: visits[1].visitId }, data: { status: "VERIFIED", amountPaid: "100.15", paidAt: new Date(x.at - 500) } });
    } finally { await x.cloud.client.query('ALTER TABLE "Payment" ENABLE TRIGGER "LanFence_row"'); }
    await f.apply(x.expected); assert.ok((await states(x)).every(w => w.state === "REVIEW"));
    assert.equal(await x.cloud.prisma.lanCashSettlement.count(), 0); assert.equal(await x.cloud.prisma.lanOperationReceipt.count(), 2);
    assert.equal(await x.cloud.prisma.paymentRecord.count({ where: { status: "VERIFIED" } }), 1);
    assert.ok(f.operations.every(o => o.payload.financial.cash.amount === "100.15"));
  } finally { await x.close(); }
});

test("a changed rate is reviewed without repricing and prior provider evidence blocks new cash credit", async () => {
  const x = await createBillingFixture({ visits: 2 });
  try {
    const visits = (await x.snapshot()).billing.visits;
    await bill(x, visits[0].visitId); await cash(x, visits[0].visitId);
    await x.cloud.client.query('ALTER TABLE "DoctorServicePriceRule" DISABLE TRIGGER "LanFence_row"');
    try { await x.cloud.prisma.doctorServicePriceRule.updateMany({ data: { amount: "200.00" } }); }
    finally { await x.cloud.client.query('ALTER TABLE "DoctorServicePriceRule" ENABLE TRIGGER "LanFence_row"'); }
    const f = await prepareUpload(x); await f.apply(x.expected);
    assert.equal((await states(x))[0].lastErrorCode, "CAPTURED_RATE_CHANGED"); assert.equal(await x.cloud.prisma.paymentRecord.count(), 0);
    assert.equal(f.operations[1].payload.financial.cash.amount, "100.15");
    const gateway = createGatewayEvidence({ database: x.cloud.prisma, storage: f.storage });
    const e = await gateway.stage({ sourceKind: "WEBHOOK", sourceId: "synthetic_old_qr_paid", scopeIds: [x.expected.scopeId], eventpayload: { amount: 10015, currency: "PHP", billRevision: 0 } });
    assert.equal((await x.cloud.prisma.lanGatewayApplication.findUniqueOrThrow({ where: { evidenceId: e.id } })).state, "REVIEW");
    // A pending cash observation is held even if its failed bill dependency has
    // not yet been adjudicated; the original amount remains immutable.
    await f.apply(x.expected); assert.equal((await states(x))[1].lastErrorCode, "PROVIDER_FINANCIAL_REVIEW");
    assert.equal(await x.cloud.prisma.lanCashSettlement.count(), 0);
  } finally { await x.close(); }
});

test("inconsistent financial calculations are held for review rather than endlessly retried", async () => {
  const x = await createBillingFixture();
  try {
    await bill(x);
    const f = await prepareUpload(x, operations => {
      operations[0].payload.command.totalDiscount = "999.99";
      operations[0].payloadHash = hash(canonical(operations[0].payload));
    });
    await f.apply(x.expected);
    assert.equal((await states(x))[0].state, "REVIEW"); assert.equal((await states(x))[0].lastErrorCode, "CAPTURED_BILL_TOTALS_CONFLICT");
    assert.equal(await x.cloud.prisma.paymentRecord.count(), 0); assert.equal(await x.cloud.prisma.lanOperationReceipt.count(), 1);
  } finally { await x.close(); }
});
