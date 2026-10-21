import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createQueueFixture } from "./support/lan-queue-fixture.js";
import { financialCommand, billInput } from "./support/lan-billing-fixture.js";
import { syncFixture } from "./support/lan-sync-fixture.js";
import { createGatewayEvidence } from "../../src/clinic-outage/gatewayEvidence.js";
import { createCloudApplication } from "../../src/clinic-outage/application/coordinator.js";
import { createReconciliation } from "../../src/clinic-outage/reconciliation/service.js";
import { createCloudHandover } from "../../src/clinic-outage/handover.js";
import { createLocalHandover } from "../../src/lan/authority/handover.js";
import { checkoutRecoveryBinding } from "../../src/clinic-outage/gatewayRecovery.js";
import { hash, canonical } from "../../src/lan/security/envelopes.js";

async function fixture({ uncertain = false } = {}) {
  let checkoutId, paymentId;
  const eventId = `evt_${randomUUID()}`, sessionId = `cs_${randomUUID()}`, gatewayPaymentId = `pay_${randomUUID()}`;
  const x = await createQueueFixture({ beforePrepare: async ({ cloud, f, arrivalIds, at }) => {
    await cloud.prisma.paymentRecord.deleteMany({ where: { appointmentId: f.ids.appointment } });
    await cloud.prisma.appointment.update({ where: { id: f.ids.appointment }, data: { status: "COMPLETED", diagnosis: "Synthetic completed diagnosis", completedAt: new Date(at - 1000) } });
    await cloud.prisma.queue.update({ where: { id: f.ids.queue }, data: { status: "COMPLETED", completedAt: new Date(at - 1000) } });
    const payment = await cloud.prisma.paymentRecord.create({ data: { appointmentId: arrivalIds[0], subtotal: "100.00", amountDue: "100.00", amountPaid: "0.00", method: "ONLINE", status: "UNPAID", isPosted: true } });
    paymentId = payment.id;
    checkoutId = randomUUID();
    const requestPayload = { data: { attributes: { metadata: { payment_record_id: paymentId, checkout_history_id: checkoutId },
      line_items: [{ amount: 10000, currency: "PHP", quantity: 1 }] } } };
    const checkout = await cloud.prisma.paymentCheckoutSession.create({ data: { id: checkoutId, paymentId, gatewaySessionId: sessionId, gatewayPaymentId,
      requestPayload, idempotencyKey: randomUUID(),
      expectedAmountCentavos: 10000, expectedCurrency: "PHP", billRevision: 1, lifecycle: "PAID_EXCEPTION", paidAmountCentavos: 10000, paidCurrency: "PHP",
      reconciliationStatus: "PENDING", reconciliationReason: uncertain ? "CHECKOUT_OUTCOME_UNCERTAIN" : "PAID_DURING_CHECKOUT_CHANGE" } });
    checkoutId = checkout.id;
  } });
  let s = await x.snapshot(), row = s.billing.visits.find(v => v.visitId === x.f.ids.appointment);
  await x.command("secretary", financialCommand(s, row, "SAVE_BILL", billInput(row)));
  s = await x.snapshot(); row = s.billing.visits.find(v => v.visitId === row.visitId);
  await x.command("secretary", financialCommand(s, row, "RECORD_CASH", { method: "CASH", amountPaid: row.snapshot.amountDue, receiptSeries: "SYNTHETIC LATE PROVIDER", receiptNumber: "21" }));
  const f = syncFixture(x), storage = { ...f.storage, keys: new Map([...f.storage.keys, ...x.queueOptions.storage.keys]) };
  const gateway = createGatewayEvidence({ database: x.cloud.prisma, storage });
  const checkout = await x.cloud.prisma.paymentCheckoutSession.findUniqueOrThrow({ where: { id: checkoutId } });
  const recovery = checkoutRecoveryBinding("/checkout_sessions", { method: "POST", body: JSON.stringify(checkout.requestPayload),
    headers: { "Idempotency-Key": checkout.idempotencyKey } }, x.actors.secretary.userId);
  const sourceId = randomUUID(), admission = { scopeIds: [x.expected.scopeId], intentIds: [randomUUID()], payloadHash: hash("Synthetic prior admitted attempt") };
  const oldRequest = await gateway.stage({ sourceKind: "OUTBOUND_REQUEST", sourceId, paymentId, scopeIds: [x.expected.scopeId],
    eventpayload: { path: "/checkout_sessions", method: "POST", body: checkout.requestPayload, admission, recovery, attemptId: sourceId } });
  const oldResult = await gateway.stage({ sourceKind: "OUTBOUND_RESULT", sourceId, paymentId, scopeIds: [x.expected.scopeId],
    eventpayload: { requestId: oldRequest.id, requestHash: oldRequest.contentHash, admission, recovery, outcome: "UNCERTAIN" } });
  for (const row of [oldRequest, oldResult]) await gateway.markReview(row.id);
  x.cloudOnline(true); await x.tick(); await f.service.submit(f.request(await f.rows()));
  const evidence = await createGatewayEvidence({ database: x.cloud.prisma, storage }).stage({ sourceKind: "WEBHOOK", sourceId: eventId, paymentId, scopeIds: [x.expected.scopeId],
    eventpayload: { event: { eventId, eventType: "checkout_session.payment.paid", checkoutSessionId: sessionId,
      payment: { id: gatewayPaymentId }, paymentAttributes: { status: "paid", amount: 10000, currency: "PHP" } } } });
  return { x, storage, evidence, checkoutId, paymentId, oldOutbound: [oldRequest, oldResult],
    actor: { userId: x.actors.secretary.userId, clerkSessionId: x.actors.secretary.clerkSessionId },
    review: createReconciliation({ database: x.cloud.prisma, storage, now: () => x.at }), apply: createCloudApplication({ database: x.cloud.prisma, storage }) };
}

test("late new hosted-payment evidence can record a pending checkout review without credit, refund or lost local cash", async () => {
  const f = await fixture(), { x } = f;
  try {
    const beforePayment = await x.cloud.prisma.paymentRecord.findUniqueOrThrow({ where: { id: f.paymentId } });
    const beforeCheckout = await x.cloud.prisma.paymentCheckoutSession.findUniqueOrThrow({ where: { id: f.checkoutId } });
    assert.equal(beforeCheckout.gatewayEventId, null);
    await f.apply(x.expected);
    assert.equal((await f.review.summary(f.actor, x.expected)).ready, false);
    const detail = await f.review.provider(f.actor, x.expected, f.evidence.id);
    assert.equal(detail.reviewedCheckouts.length, 0); assert.equal(detail.pendingCheckouts.length, 1);
    const body = { decisionId: randomUUID(), checkoutId: f.checkoutId, evidenceHash: detail.evidenceHash,
      reviewPending: true, checkoutHash: detail.pendingCheckouts[0].checkoutHash, externalReviewConfirmed: true,
      reason: "Synthetic external financial investigation completed; no in-system funds change", confirmed: true };
    await assert.rejects(x.cloud.prisma.paymentCheckoutSession.update({ where: { id: f.checkoutId }, data: { reconciliationStatus: "REVIEWED" } }), /CLINIC_SCOPE_PAUSED/);
    await assert.rejects(f.review.provider(f.actor, x.expected, f.evidence.id, { ...body, checkoutHash: "a".repeat(64) }), e => e.statusCode === 409);
    await assert.rejects(f.review.provider(f.actor, x.expected, f.evidence.id, { ...body, evidenceHash: "a".repeat(64) }), e => e.statusCode === 409);
    await x.cloud.prisma.userMfaSession.update({ where: { userId_clerkSessionId: f.actor }, data: { stepUpAt: new Date(x.at - 600001) } });
    await assert.rejects(f.review.provider(f.actor, x.expected, f.evidence.id, body), e => e.statusCode === 403);
    await x.cloud.prisma.userMfaSession.update({ where: { userId_clerkSessionId: f.actor }, data: { stepUpAt: new Date(x.at) } });
    const createdAt = new Date(), reason = "Synthetic SQL atomicity proof";
    const patch = { reconciliationStatus: "REVIEWED", reviewNote: reason, reviewedById: f.actor.userId, reviewedAt: createdAt, updatedAt: createdAt };
    const [hashes] = await x.cloud.prisma.$queryRaw`SELECT encode(sha256(convert_to(to_jsonb(c)::text,'UTF8')),'hex') AS before,
      encode(sha256(convert_to(to_jsonb(jsonb_populate_record(NULL::"PaymentCheckoutSession",to_jsonb(c)||${JSON.stringify(patch)}::jsonb))::text,'UTF8')),'hex') AS after
      FROM "PaymentCheckoutSession" c WHERE id=${f.checkoutId}::uuid`;
    for (const changedCheckout of [false, true]) await assert.rejects(x.cloud.prisma.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      await tx.lanProviderResolution.create({ data: { id: randomUUID(), evidenceId: f.evidence.id, checkoutId: f.checkoutId, actorUserId: f.actor.userId,
        reason, createdAt, evidenceHash: "b".repeat(64), beforeHash: hashes.before, afterHash: hashes.after } });
      if (changedCheckout) await tx.paymentCheckoutSession.update({ where: { id: f.checkoutId }, data: patch });
      else await tx.lanGatewayApplication.update({ where: { evidenceId: f.evidence.id }, data: { state: "APPLIED" } });
    }), /must commit/);
    assert.equal(await x.cloud.prisma.lanProviderResolution.count(), 0);
    assert.equal((await x.cloud.prisma.paymentCheckoutSession.findUniqueOrThrow({ where: { id: f.checkoutId } })).reconciliationStatus, "PENDING");
    await f.review.provider(f.actor, x.expected, f.evidence.id, body);
    await f.review.provider(f.actor, x.expected, f.evidence.id, body);
    const outbound = await x.cloud.prisma.lanGatewayEvidence.findMany({ where: { id: { in: f.oldOutbound.map(row => row.id) } }, include: { application: true } });
    assert.ok(outbound.every(row => row.application.state === "APPLIED"));
    const evidenceBytes = rows => rows.map(row => [row.id, row.contentHash, Buffer.from(row.encryptedPayload).toString("hex")]).sort((a, b) => a[0].localeCompare(b[0]));
    assert.equal(canonical(evidenceBytes(outbound)), canonical(evidenceBytes(f.oldOutbound)));
    const checkout = await x.cloud.prisma.paymentCheckoutSession.findUniqueOrThrow({ where: { id: f.checkoutId } });
    const omitReview = value => Object.fromEntries(Object.entries(value).filter(([k]) => !["reconciliationStatus", "reviewNote", "reviewedById", "reviewedAt", "updatedAt"].includes(k)));
    assert.deepEqual(omitReview(checkout), omitReview(beforeCheckout)); assert.equal(checkout.reviewedById, f.actor.userId);
    assert.deepEqual(await x.cloud.prisma.paymentRecord.findUniqueOrThrow({ where: { id: f.paymentId } }), beforePayment);
    // The provider review does not silently retry earlier held cash or bills.
    // Each retained capture receives its own attributable, unchanged retry.
    for (const row of await x.cloud.prisma.lanOperationReceipt.findMany({ orderBy: { sequence: "asc" }, include: { work: true } })) {
      if (row.work.state !== "REVIEW") continue;
      const saved = await f.review.receipt(f.actor, x.expected, row.id);
      await f.review.receipt(f.actor, x.expected, row.id, { decisionId: randomUUID(), evidenceHash: saved.evidenceHash, currentHash: saved.currentHash,
        decision: "RETRY_UNCHANGED_CAPTURE", reason: "Synthetic provider investigation complete; recheck original capture", confirmed: true });
      await f.apply(x.expected);
    }
    await f.apply(x.expected);
    const summary = await f.review.summary(f.actor, x.expected);
    assert.equal(summary.ready, true); assert.equal(summary.totals[0].observed, "100.00"); assert.equal(summary.totals[0].applied, "100.00");
    assert.equal(await x.cloud.prisma.lanCashSettlement.count(), 1);
    assert.equal(await x.cloud.prisma.lanProviderResolution.count(), 1);
    const cloud = createCloudHandover({ database: x.cloud.prisma, signer: x.f.signer, storage: f.storage,
      coverageHash: x.queueOptions.coverageHash, qualify: async () => x.queueOptions.coverageHash, now: () => x.at });
    const local = createLocalHandover({ ...x.queueOptions, wall: () => x.at, exchange: (path, input) => cloud[path.split("/").at(-1)](input) });
    await local.advance(x.expected); assert.equal((await local.status(x.expected)).state, "CLOUD");
  } finally { await x.close(); }
});

test("uncertain checkout evidence has no pending-review shortcut", async () => {
  const f = await fixture({ uncertain: true }), { x } = f;
  try {
    const detail = await f.review.provider(f.actor, x.expected, f.evidence.id);
    assert.equal(detail.pendingCheckouts.length, 0);
    await assert.rejects(f.review.provider(f.actor, x.expected, f.evidence.id, { decisionId: randomUUID(), checkoutId: f.checkoutId,
      evidenceHash: detail.evidenceHash, reviewPending: true, checkoutHash: "a".repeat(64), externalReviewConfirmed: true,
      reason: "Synthetic uncertain provider outcome", confirmed: true }), e => e.statusCode === 409);
    assert.equal(await x.cloud.prisma.lanProviderResolution.count(), 0);
    assert.equal((await f.review.summary(f.actor, x.expected)).ready, false);
  } finally { await x.close(); }
});
