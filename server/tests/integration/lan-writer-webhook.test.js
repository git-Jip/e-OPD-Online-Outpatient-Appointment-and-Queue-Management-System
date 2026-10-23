import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { readFile, writeFile, mkdtemp, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { accessFixture } from "./support/lan-access-fixtures.js";
import { configureClinicWriter, protectClinicService } from "../../src/clinic-outage/writerContext.js";
import { createCloudWriterRuntime } from "../../src/clinic-outage/writerRuntime.js";
import { createGatewayEvidence } from "../../src/clinic-outage/gatewayEvidence.js";
import { retainedGatewayCall } from "../../src/clinic-outage/gatewayTraffic.js";
import { signedControl, bindIntent } from "../../src/clinic-outage/authorityProtocol.js";

test("actual authenticated webhook durably defers LOCAL mutations and applies CLOUD evidence atomically; outbound uncertainty is retained", async () => {
  const db = await createCloudTestDatabase(), directory = await mkdtemp(join(tmpdir(), "eopd-webhook-test-")), keyPath = join(directory, "synthetic-keys.json");
  const names = ["DATABASE_URL", "NODE_ENV", "JWT_SECRET", "PAYMONGO_SECRET_KEY", "PAYMONGO_PUBLIC_KEY", "PAYMONGO_WEBHOOK_SECRET", "CLINIC_OUTAGE_STORAGE_KEYS_PATH"];
  const previous = Object.fromEntries(names.map(key => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("External network is disabled in this synthetic test."); };
  let applicationDatabase, timer, busy = false, ackError;
  try {
    const f = await accessFixture(db), storage = { activeKeyId: "synthetic", keys: new Map([["synthetic", randomBytes(32)]]) };
    await writeFile(keyPath, JSON.stringify({ activeKeyId: storage.activeKeyId, keys: { synthetic: storage.keys.get("synthetic").toString("base64") } }));
    const scope = await db.prisma.lanClinicScope.update({ where: { id: f.scopeId }, data: { state: "LOCAL" } });
    await db.prisma.appointment.update({ where: { id: f.ids.appointment }, data: { appointmentDate: scope.clinicDate } });
    await db.prisma.paymentRecord.update({ where: { id: f.ids.payment }, data: { method: "ONLINE", paymongoPaymentIntentId: "pi_synthetic", paymongoQrPaymentMethodId: "pm_synthetic",
      paymongoQrGeneratedAt: new Date(), paymongoQrExpiresAt: new Date(Date.now() + 60000), paymongoStatus: "awaiting_next_action" } });
    for (const migration of ["20261021180000_lan_domain_fences", "20261021190000_lan_gateway_evidence"]) await db.client.query(await readFile(new URL(`../../prisma/migrations/${migration}/migration.sql`, import.meta.url), "utf8"));
    await db.prisma.lanScopeFence.create({ data: { scopeId: f.scopeId, serverId: f.serverId, epoch: 1n } });
    Object.assign(process.env, { DATABASE_URL: db.url, NODE_ENV: "test", JWT_SECRET: "synthetic-webhook-test-secret-minimum32", PAYMONGO_SECRET_KEY: "sk_test_synthetic_lan_webhook", PAYMONGO_PUBLIC_KEY: "pk_test_synthetic_lan_webhook",
      PAYMONGO_WEBHOOK_SECRET: "whsec_synthetic_lan_webhook", CLINIC_OUTAGE_STORAGE_KEYS_PATH: keyPath });
    const { processPayMongoWebhook } = await import("../../src/services/paymentService.js");
    applicationDatabase = (await import("../../src/config/prisma.js")).rawPrisma;
    const evidence = createGatewayEvidence({ database: db.prisma, storage });
    const runtime = { ...createCloudWriterRuntime({ database: db.prisma, signer: f.signer, buildSnapshot: async () => { throw new Error("No grants in fixture"); }, waitMs: 1500 }), evidence };
    configureClinicWriter({ database: db.prisma, runtime: async () => runtime });
    const event = (id, amount = 10000) => ({ data: { id, type: "event", attributes: { type: "payment.failed", data: { id: "pay_synthetic", type: "payment", attributes: {
      payment_intent_id: "pi_synthetic", status: "failed", amount, currency: "PHP", metadata: { financial_reference: "SYNTHETIC-PRIVATE-FINANCIAL-REFERENCE", patient_name: "DO NOT RETAIN" },
      billing: { name: "DO NOT RETAIN", email: "synthetic@example.invalid" }, client_key: "synthetic-never-store" } } } } });
    const send = payload => {
      const raw = JSON.stringify(payload), at = String(Math.floor(Date.now() / 1000));
      const signature = createHmac("sha256", process.env.PAYMONGO_WEBHOOK_SECRET).update(`${at}.${raw}`).digest("hex");
      return processPayMongoWebhook(raw, `t=${at},te=${signature}`);
    };
    await assert.rejects(processPayMongoWebhook(JSON.stringify(event("evt_bad")), "t=1,te=invalid"), /signature is invalid/);
    assert.equal(await db.prisma.lanGatewayEvidence.count(), 0);
    const deferred = await send(event("evt_local"));
    assert.equal(deferred.received, true); assert.equal(deferred.deferred, true);
    assert.equal((await send(event("evt_local"))).evidenceId, deferred.evidenceId);
    assert.equal(await db.prisma.lanGatewayEvidence.count(), 1);
    const original = await db.prisma.paymentRecord.findUnique({ where: { id: f.ids.payment } });
    assert.equal(original.paymongoStatus, "awaiting_next_action"); assert.equal(original.paymongoWebhookEventId, null);
    const retained = await evidence.load(deferred.evidenceId);
    assert.equal(retained.event.eventId, "evt_local");
    assert.equal(retained.event.paymentAttributes.client_key, undefined);
    assert.equal(retained.event.paymentAttributes.billing, undefined);
    assert.equal(retained.event.paymentAttributes.metadata.patient_name, undefined);
    const ciphertext = await db.prisma.lanGatewayEvidence.findUnique({ where: { id: deferred.evidenceId } });
    assert.equal(Buffer.from(ciphertext.encryptedPayload).includes(Buffer.from("SYNTHETIC-PRIVATE-FINANCIAL-REFERENCE")), false);
    assert.equal((await send(event("evt_local", 9000))).review, true);
    assert.equal(await db.prisma.lanGatewayEvidence.count(), 2);
    assert.equal(await db.prisma.lanGatewayApplication.count({ where: { state: "REVIEW" } }), 2);
    const missing = await send({ data: { id: "evt_missing", type: "event", attributes: { type: "payment.failed" } } });
    assert.equal(missing.reason, "Payment reference missing.");
    assert.equal(await db.prisma.lanGatewayEvidence.count({ where: { paymentId: null } }), 1);
    assert.deepEqual((await db.prisma.lanGatewayEvidence.findFirst({ where: { paymentId: null } })).scopeIds, []);
    assert.equal(await evidence.pendingForScopes(db.prisma, [f.scopeId]), true);

    await db.prisma.lanClinicScope.update({ where: { id: f.scopeId }, data: { state: "CLOUD" } });
    const racing = send(event("evt_conflicting_during_admission"));
    const deadline = Date.now() + 1000;
    while (!await db.prisma.lanWriteIntent.count({ where: { state: "RESERVED" } })) {
      assert.ok(Date.now() < deadline); await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal((await send(event("evt_conflicting_during_admission", 9999))).review, true);
    for (const row of await db.prisma.lanWriteIntent.findMany({ where: { state: "RESERVED" } })) {
      const message = await runtime.authority.intentMessage(row.id);
      await runtime.authority.acknowledge(row.id, signedControl({ ...bindIntent(message.payload), kind: "BLOCKED_ACK", issuer: f.serverId, audience: "eopd-cloud" }, f.appliance, Date.now()));
    }
    assert.equal((await racing).review, true);
    assert.equal((await db.prisma.paymentRecord.findUnique({ where: { id: f.ids.payment } })).paymongoStatus, "awaiting_next_action");
    assert.equal(await db.prisma.lanGatewayApplication.count({ where: { state: "APPLIED" } }), 0);
    assert.equal(await db.prisma.lanCloudCheckpoint.count({ where: { committed: true } }), 0);
    timer = setInterval(async () => {
      if (busy) return; busy = true;
      try {
        for (const row of await db.prisma.lanWriteIntent.findMany({ where: { state: "RESERVED" } })) {
          const message = await runtime.authority.intentMessage(row.id);
          await runtime.authority.acknowledge(row.id, signedControl({ ...bindIntent(message.payload), kind: "BLOCKED_ACK", issuer: f.serverId, audience: "eopd-cloud" }, f.appliance, Date.now()));
        }
      } catch (error) { ackError = error; }
      finally { busy = false; }
    }, 10);
    const canonical = await send(event("evt_cloud"));
    assert.equal(canonical.processed, true);
    const payment = await db.prisma.paymentRecord.findUnique({ where: { id: f.ids.payment } });
    assert.equal(payment.paymongoStatus, "failed"); assert.equal(payment.paymongoWebhookEventId, "evt_cloud");
    assert.equal(await db.prisma.lanGatewayApplication.count({ where: { state: "APPLIED" } }), 1);
    assert.equal((await send(event("evt_cloud"))).duplicate, true);
    assert.equal(await db.prisma.lanGatewayEvidence.count(), 6);
    assert.equal(await db.prisma.lanCloudCheckpoint.count({ where: { committed: true } }), 1);

    let externalCalls = 0;
    const outbound = protectClinicService(async (_paymentId, uncertain) => retainedGatewayCall("/synthetic_intents", {
      method: "POST", headers: { Authorization: "synthetic-secret" }, body: JSON.stringify({ amount: 10000, currency: "PHP", uncertain, client_key: "synthetic-secret" }),
    }, async () => {
      externalCalls++;
      const rows = await db.prisma.lanGatewayEvidence.findMany({ where: { sourceKind: "OUTBOUND_REQUEST" } });
      assert.equal(rows.length, uncertain ? 2 : 1);
      const requests = await Promise.all(rows.map(async row => ({ row, body: await evidence.load(row.id) })));
      const request = requests.find(item => item.body.body.uncertain === uncertain);
      assert.equal((await db.prisma.lanGatewayApplication.findUnique({ where: { evidenceId: request.row.id } })).state, "REVIEW");
      const storedRequest = request.body;
      assert.equal(storedRequest.body.client_key, undefined); assert.equal(storedRequest.headers, undefined);
      if (uncertain) throw Object.assign(new Error("synthetic unknown provider result"), { statusCode: 504 });
      return { id: "pi_synthetic_return", attributes: { status: "awaiting_payment_method", client_key: "synthetic-never-store" } };
    }), "payment:0");
    assert.equal((await outbound(f.ids.payment, false)).id, "pi_synthetic_return");
    await assert.rejects(outbound(f.ids.payment, true), /unknown provider result/);
    assert.equal(externalCalls, 2);
    const results = await db.prisma.lanGatewayEvidence.findMany({ where: { sourceKind: "OUTBOUND_RESULT" }, include: { application: true } });
    assert.equal(results.length, 2); assert.ok(results.every(row => row.application.state === "REVIEW"));
    const bodies = await Promise.all(results.map(row => evidence.load(row.id)));
    assert.ok(bodies.some(body => body.outcome === "UNCERTAIN" && body.statusCode === 504));
    assert.equal(bodies.find(body => body.result)?.result.attributes.client_key, undefined);
    assert.equal(await db.prisma.lanCloudCheckpoint.count({ where: { committed: true } }), 1);
    assert.equal(ackError, undefined);
  } finally {
    clearInterval(timer); while (busy) await new Promise(resolve => setTimeout(resolve, 10));
    configureClinicWriter(undefined); await applicationDatabase?.$disconnect(); await db.close();
    globalThis.fetch = originalFetch;
    for (const key of names) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; }
    await unlink(keyPath).catch(error => { if (error.code !== "ENOENT") throw error; }); await rmdir(directory);
  }
});
