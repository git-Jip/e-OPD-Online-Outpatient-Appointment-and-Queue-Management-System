import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { accessFixture } from "./support/lan-access-fixtures.js";
import { configureClinicWriter } from "../../src/clinic-outage/writerContext.js";
import { createCloudWriterRuntime } from "../../src/clinic-outage/writerRuntime.js";
import { createGatewayEvidence } from "../../src/clinic-outage/gatewayEvidence.js";
import { signedControl, bindIntent } from "../../src/clinic-outage/authorityProtocol.js";

test("unchanged QR reads retain no false mutation blocker; cancellation stays durable and outage reads are fenced", async () => {
  const db = await createCloudTestDatabase(), originalFetch = globalThis.fetch;
  const names = ["DATABASE_URL", "NODE_ENV", "JWT_SECRET", "PAYMONGO_SECRET_KEY", "PAYMONGO_PUBLIC_KEY"];
  const previous = Object.fromEntries(names.map(key => [key, process.env[key]]));
  let applicationDatabase, timer, busy = false, acknowledgementError, calls = 0;
  try {
    const f = await accessFixture(db), scope = await db.prisma.lanClinicScope.findUniqueOrThrow({ where: { id: f.scopeId } });
    await db.prisma.appointment.update({ where: { id: f.ids.appointment }, data: { appointmentDate: scope.clinicDate } });
    await db.prisma.paymentRecord.update({ where: { id: f.ids.payment }, data: { isPosted: true, status: "UNPAID", method: "ONLINE",
      paymongoPaymentIntentId: "pi_synthetic_poll", paymongoQrGeneratedAt: new Date(), paymongoQrExpiresAt: new Date(Date.now() + 1800000), paymongoStatus: "awaiting_next_action" } });
    for (const migration of ["20261021180000_lan_domain_fences", "20261021190000_lan_gateway_evidence"])
      await db.client.query(await readFile(new URL(`../../prisma/migrations/${migration}/migration.sql`, import.meta.url), "utf8"));
    await db.prisma.lanClinicScope.update({ where: { id: f.scopeId }, data: { state: "CLOUD" } });
    await db.prisma.lanScopeFence.create({ data: { scopeId: f.scopeId, serverId: f.serverId, epoch: 1n } });
    Object.assign(process.env, { DATABASE_URL: db.url, NODE_ENV: "test", JWT_SECRET: "synthetic-qr-poll-test-secret-minimum32",
      PAYMONGO_SECRET_KEY: "sk_test_synthetic_poll", PAYMONGO_PUBLIC_KEY: "pk_test_synthetic_poll" });
    const { syncPayMongoPaymentQr, generatePayMongoPaymentQr, cancelPayMongoPaymentQr } = await import("../../src/services/paymentService.js");
    applicationDatabase = (await import("../../src/config/prisma.js")).rawPrisma;
    const storage = { activeKeyId: "synthetic", keys: new Map([["synthetic", randomBytes(32)]]) };
    const evidence = createGatewayEvidence({ database: db.prisma, storage });
    const runtime = { ...createCloudWriterRuntime({ database: db.prisma, signer: f.signer, waitMs: 4000,
      buildSnapshot: async () => { throw new Error("No prepared grants in synthetic QR poll fixture."); } }), evidence };
    configureClinicWriter({ database: db.prisma, runtime: async () => runtime });
    timer = setInterval(async () => {
      if (busy) return; busy = true;
      try { for (const row of await db.prisma.lanWriteIntent.findMany({ where: { state: "RESERVED" } })) {
        const message = await runtime.authority.intentMessage(row.id);
        await runtime.authority.acknowledge(row.id, signedControl({ ...bindIntent(message.payload), kind: "BLOCKED_ACK",
          issuer: f.serverId, audience: "eopd-cloud" }, f.appliance, Date.now()));
      } } catch (error) { acknowledgementError = error; }
      finally { busy = false; }
    }, 10);
    globalThis.fetch = async (url, options) => {
      calls++; assert.match(url, /\/payment_intents\/pi_synthetic_poll(?:\/cancel)?$/);
      if (options.method === "POST") {
        assert.ok(url.endsWith("/cancel"));
        assert.equal(await db.prisma.lanGatewayApplication.count({ where: { state: "REVIEW" } }), 1);
      } else assert.equal(await db.prisma.lanGatewayEvidence.count(), 0);
      return Response.json({ data: { id: "pi_synthetic_poll", attributes: { status: options.method === "POST" ? "cancelled" : "awaiting_next_action",
        next_action: { code: { image_url: "data:image/png;base64,c3ludGhldGlj" } } } } });
    };
    const before = await db.prisma.paymentRecord.findUniqueOrThrow({ where: { id: f.ids.payment } });
    await syncPayMongoPaymentQr(f.ids.payment); await syncPayMongoPaymentQr(f.ids.payment);
    assert.equal((await generatePayMongoPaymentQr(f.ids.user, f.ids.payment)).reused, true);
    assert.deepEqual(await db.prisma.paymentRecord.findUniqueOrThrow({ where: { id: f.ids.payment } }), before);
    assert.equal(await db.prisma.lanGatewayEvidence.count(), 0);
    assert.equal(await evidence.pendingForScopes(db.prisma, [f.scopeId]), false);
    assert.deepEqual(await cancelPayMongoPaymentQr(f.ids.user, f.ids.payment, "Synthetic cancellation"), { cancelled: true });
    const retained = await db.prisma.lanGatewayEvidence.findMany({ include: { application: true } });
    assert.equal(retained.length, 2); assert.ok(retained.every(row => row.application.state === "APPLIED"));
    assert.equal(await evidence.pendingForScopes(db.prisma, [f.scopeId]), false);
    const cancelled = await db.prisma.paymentRecord.findUniqueOrThrow({ where: { id: f.ids.payment } });
    assert.equal(cancelled.paymongoStatus, "cancelled"); assert.equal(cancelled.amountPaid.toString(), "0");
    assert.equal(calls, 5);
    await db.prisma.lanClinicScope.update({ where: { id: f.scopeId }, data: { state: "LOCAL" } });
    await assert.rejects(syncPayMongoPaymentQr(f.ids.payment), { code: "CLINIC_SCOPE_PAUSED" }); assert.equal(calls, 5);
    assert.equal(acknowledgementError, undefined);
  } finally {
    clearInterval(timer); while (busy) await new Promise(resolve => setTimeout(resolve, 10));
    configureClinicWriter(undefined); await applicationDatabase?.$disconnect(); globalThis.fetch = originalFetch;
    for (const key of names) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; }
    await db.close();
  }
});
