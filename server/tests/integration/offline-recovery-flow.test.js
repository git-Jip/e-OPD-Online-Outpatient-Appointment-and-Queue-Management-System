import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { withOfflineTestDatabase } from "./support/offline-test-database.js";
import { preparationFixture, keyPair, proof } from "./support/offline-preparation-fixtures.js";
import { openOfflineDataKey, escrowBinding, sealOfflineDataKey } from "../../src/security/offlineRecoveryCrypto.js";
import { receiveOfflineAction } from "../../src/services/offlineActionReceiptService.js";
import { sampleSnapshot } from "./support/offline-capture-fixtures.js";
import { createOfflineDeviceService } from "../../src/services/offlineDeviceService.js";

const options = { applyCapture: true, applyPreparation: true };
const rejectsCode = (run, code) => assert.rejects(run, (e) => e.details?.code === code);

async function evidence(database) {
  return { envelopes: await database.offlineVaultRecoveryEnvelope.findMany({ orderBy: { id: "asc" } }),
    receipts: await database.offlineActionReceipt.findMany({ orderBy: { id: "asc" } }),
    cash: await database.offlineCashCapture.findMany(), grants: await database.offlineAccessGrant.findMany({ orderBy: { id: "asc" } }) };
}

async function recoveryChallenge(f, installed, prepared) {
  const responseKey = keyPair();
  const challenge = await f.recovery.challenge(installed.auth, installed.vaultId, { deviceId: installed.device.deviceId,
    grantId: prepared.result.grantId, responsePublicKey: responseKey.publicKey.export({ format: "jwk" }) });
  return { responseKey, challenge, input: { challengeId: challenge.challengeId, signature: proof(installed.pair, challenge) } };
}

test("expired exact-user recovery preserves staged cash and returns only a challenge-bound sealed key", async (t) => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await preparationFixture(database);
    const installed = await f.enroll();
    const prepared = await f.prepare(installed);
    await f.activate(installed, prepared);
    await receiveOfflineAction(database, { userId: installed.auth.userId, deviceId: installed.device.deviceId,
      grantId: prepared.result.grantId, actionId: randomUUID(), kind: "cash.capture", formatVersion: 1, capturedAt: f.now.toISOString(),
      payload: { doctorId: f.clinic.doctor.id, billActionId: randomUUID(), existingPaymentId: null, billRevision: null,
        snapshot: sampleSnapshot(f.clinic.price.id), amountCollectedCentavos: 70000, method: "CASH",
        collectedAt: f.now.toISOString(), paperReceiptReference: "RETAIN-PAPER-001" } }, { now: f.now });
    const before = await evidence(database);
    f.setTime(new Date("2026-10-19T09:00:00Z"));
    f.setRelease(false);
    await t.test("stale assurance is refused while recovery remains available with release disabled", async () => {
      await rejectsCode(recoveryChallenge(f, installed, prepared), "OFFLINE_MFA_REQUIRED");
      await database.userMfaSession.update({ where: { userId_clerkSessionId: { userId: installed.auth.userId, clerkSessionId: installed.auth.clerkSessionId } }, data: { stepUpAt: new Date("2026-10-19T09:00:00Z") } });
    });
    await t.test("expired grant is provenance only; key response decrypts only with the proved temporary key", async () => {
      const request = await recoveryChallenge(f, installed, prepared);
      const response = await f.recovery.recover(installed.auth, installed.vaultId, request.input);
      assert.equal(response.drainOnly, true);
      assert.equal(response.readyForOffline, false);
      assert.equal("grant" in response, false);
      assert.equal("dataKey" in response, false);
      assert.equal(JSON.stringify(response).includes(installed.dataKey.toString("base64")), false);
      assert.deepEqual(openOfflineDataKey(response.sealedKey, { keys: { [request.challenge.challengeId]: request.responseKey } }, response.binding), installed.dataKey);
      assert.throws(() => openOfflineDataKey(response.sealedKey, { keys: { [request.challenge.challengeId]: keyPair() } }, response.binding));
      assert.throws(() => openOfflineDataKey(response.sealedKey, { keys: { [request.challenge.challengeId]: request.responseKey } }, { ...response.binding, vaultId: randomUUID() }));
      await rejectsCode(f.recovery.recover(installed.auth, installed.vaultId, request.input), "OFFLINE_CHALLENGE_UNAVAILABLE");
      assert.deepEqual(await evidence(database), before);
      const audit = await database.auditTrail.findFirstOrThrow({ where: { action: "OFFLINE_VAULT_RECOVERED" } });
      assert.equal(audit.actorUserId, installed.auth.userId);
      assert.equal(audit.newValues.result, "SEALED_KEY_ISSUED");
      assert.equal(JSON.stringify(audit).includes("RETAIN-PAPER"), false);
      // A lost HTTP response can request another challenge; escrow is retained.
      const retry = await recoveryChallenge(f, installed, prepared);
      assert.equal((await f.recovery.recover(installed.auth, installed.vaultId, retry.input)).vaultId, installed.vaultId);
      assert.deepEqual(await evidence(database), before);
    });
  }, options);
});

test("wrong owner, changed key, failed proof or partial recovery cannot replace or erase evidence", async (t) => {
  await withOfflineTestDatabase(async ({ database, sql }) => {
    const f = await preparationFixture(database);
    const installed = await f.enroll();
    const prepared = await f.prepare(installed);
    await f.activate(installed, prepared);
    const request = await recoveryChallenge(f, installed, prepared);
    const before = await evidence(database);
    await t.test("foreign users, session replay and altered vault/proof are denied", async () => {
      await rejectsCode(f.recovery.challenge(f.auths.DOCTOR, installed.vaultId, { deviceId: installed.device.deviceId,
        grantId: prepared.result.grantId, responsePublicKey: keyPair().publicKey.export({ format: "jwk" }) }), "OFFLINE_DEVICE_UNAVAILABLE");
      await rejectsCode(f.recovery.recover(f.auths.DOCTOR, installed.vaultId, request.input), "OFFLINE_CHALLENGE_UNAVAILABLE");
      await rejectsCode(f.recovery.recover(installed.auth, randomUUID(), request.input), "OFFLINE_VAULT_UNAVAILABLE");
      await rejectsCode(f.recovery.recover(installed.auth, installed.vaultId, { ...request.input, signature: proof(keyPair(), request.challenge) }), "OFFLINE_DEVICE_PROOF_INVALID");
      assert.deepEqual(await evidence(database), before);
    });
    await t.test("a differently sealed key cannot overwrite an existing vault escrow", async () => {
      const binding = escrowBinding({ ownerUserId: installed.auth.userId, deviceId: installed.device.deviceId, vaultId: installed.vaultId, envelopeVersion: 1 });
      const envelope = sealOfflineDataKey(randomBytes(32), f.keys.recovery.keys.recovery_v1.jwk, "recovery_v1", binding);
      const input = { ...installed.escrowBody, envelope };
      await rejectsCode(f.recovery.escrow(installed.auth, { ...input, signature: proof(installed.pair, { purpose: "eopd:offline:escrow", ...input }) }), "OFFLINE_VAULT_KEY_CONFLICT");
      assert.deepEqual(await evidence(database), before);
    });
    await t.test("missing retained recovery key fails closed without consuming the challenge", async () => {
      const key = f.keys.recovery.keys.recovery_v1;
      delete f.keys.recovery.keys.recovery_v1;
      await rejectsCode(f.recovery.recover(installed.auth, installed.vaultId, request.input), "OFFLINE_RECOVERY_ENVELOPE_UNAVAILABLE");
      f.keys.recovery.keys.recovery_v1 = key;
      assert.equal((await database.offlineAuthorityChallenge.findUniqueOrThrow({ where: { id: request.challenge.challengeId } })).consumedAt, null);
    });
    await t.test("audit failure rolls back challenge consumption before any key response", async () => {
      await sql.query(`CREATE FUNCTION "_offline_test_control"."reject_recovery_audit"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF NEW.action = 'OFFLINE_VAULT_RECOVERED' THEN RAISE EXCEPTION 'Synthetic audit failure'; END IF; RETURN NEW; END $$`);
      await sql.query('CREATE TRIGGER "reject_recovery_audit" BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION "_offline_test_control"."reject_recovery_audit"()');
      try { await assert.rejects(f.recovery.recover(installed.auth, installed.vaultId, request.input)); }
      finally {
        await sql.query('DROP TRIGGER "reject_recovery_audit" ON "AuditLog"');
        await sql.query('DROP FUNCTION "_offline_test_control"."reject_recovery_audit"()');
      }
      assert.equal((await database.offlineAuthorityChallenge.findUniqueOrThrow({ where: { id: request.challenge.challengeId } })).consumedAt, null);
      assert.deepEqual(await evidence(database), before);
      assert.equal((await f.recovery.recover(installed.auth, installed.vaultId, request.input)).vaultId, installed.vaultId);
      assert.deepEqual(await evidence(database), before);
    });
  }, options);
});

test("discarding an older device session releases an empty queue claim but preserves received work", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await preparationFixture(database);
    const installed = await f.enroll();
    const prepared = await f.prepare(installed);
    await f.activate(installed, prepared);
    const devices = createOfflineDeviceService({ database, requirePreparation: () => {}, clock: () => f.now });
    const input = { deviceId: installed.device.deviceId, grantId: prepared.result.grantId,
      signature: proof(installed.pair, { purpose: "eopd:offline:abandon", deviceId: installed.device.deviceId,
        vaultId: installed.vaultId, grantId: prepared.result.grantId }) };
    await devices.abandon(installed.auth, installed.vaultId, input);
    const grant = await database.offlineAccessGrant.findUniqueOrThrow({ where: { id: input.grantId } });
    const claim = await database.offlineQueueClaim.findUniqueOrThrow({ where: { grantId: input.grantId } });
    assert.ok(grant.revokedAt);
    assert.equal(claim.releaseReason, "ABANDONED");
    assert.ok(claim.releasedAt);
    assert.equal((await devices.abandon(installed.auth, installed.vaultId, input)).abandoned, true);
    await rejectsCode(devices.abandon(installed.auth, installed.vaultId, { ...input, signature: proof(keyPair(), {
      purpose: "eopd:offline:abandon", deviceId: installed.device.deviceId,
      vaultId: installed.vaultId, grantId: prepared.result.grantId,
    }) }), "OFFLINE_DEVICE_PROOF_INVALID");
  }, { ...options, applyAbandonedClaim: true });

  await withOfflineTestDatabase(async ({ database }) => {
    const f = await preparationFixture(database);
    const installed = await f.enroll();
    const prepared = await f.prepare(installed);
    await f.activate(installed, prepared);
    await database.offlineAccessGrant.update({ where: { id: prepared.result.grantId }, data: {
      revokedAt: f.now, revocationReason: "Earlier authority revocation",
    } });
    const devices = createOfflineDeviceService({ database, requirePreparation: () => {}, clock: () => f.now });
    await devices.abandon(installed.auth, installed.vaultId, {
      deviceId: installed.device.deviceId, grantId: prepared.result.grantId,
      signature: proof(installed.pair, { purpose: "eopd:offline:abandon", deviceId: installed.device.deviceId,
        vaultId: installed.vaultId, grantId: prepared.result.grantId }),
    });
    const claim = await database.offlineQueueClaim.findUniqueOrThrow({ where: { grantId: prepared.result.grantId } });
    assert.equal(claim.releaseReason, "ABANDONED");
    assert.equal((await database.offlineAccessGrant.findUniqueOrThrow({ where: { id: prepared.result.grantId } })).revocationReason,
      "Earlier authority revocation");
  }, { ...options, applyAbandonedClaim: true });

  await withOfflineTestDatabase(async ({ database }) => {
    const f = await preparationFixture(database);
    const installed = await f.enroll();
    const prepared = await f.prepare(installed);
    await f.activate(installed, prepared);
    await receiveOfflineAction(database, { userId: installed.auth.userId, deviceId: installed.device.deviceId,
      grantId: prepared.result.grantId, actionId: randomUUID(), kind: "cash.capture", formatVersion: 1, capturedAt: f.now.toISOString(),
      payload: { doctorId: f.clinic.doctor.id, billActionId: randomUUID(), existingPaymentId: null, billRevision: null,
        snapshot: sampleSnapshot(f.clinic.price.id), amountCollectedCentavos: 70000, method: "CASH",
        collectedAt: f.now.toISOString(), paperReceiptReference: "RETAIN-PAPER-002" } }, { now: f.now });
    const devices = createOfflineDeviceService({ database, requirePreparation: () => {}, clock: () => f.now });
    await rejectsCode(devices.abandon(installed.auth, installed.vaultId,
      { deviceId: installed.device.deviceId, grantId: prepared.result.grantId,
        signature: proof(installed.pair, { purpose: "eopd:offline:abandon", deviceId: installed.device.deviceId,
          vaultId: installed.vaultId, grantId: prepared.result.grantId }) }), "OFFLINE_ABANDON_HAS_RECEIPTS");
    assert.equal((await database.offlineAccessGrant.findUniqueOrThrow({ where: { id: prepared.result.grantId } })).revokedAt, null);
    assert.equal((await database.offlineQueueClaim.findUniqueOrThrow({ where: { grantId: prepared.result.grantId } })).releasedAt, null);
  }, { ...options, applyAbandonedClaim: true });
});
