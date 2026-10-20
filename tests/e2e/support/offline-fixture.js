import { randomUUID, createPrivateKey } from "node:crypto";
import { build } from "../../../client/node_modules/vite/dist/node/index.js";
import { fileURLToPath } from "node:url";
import { testKeys, keyPair } from "../../../server/tests/unit/support/offline-crypto-fixtures.js";
import { offlineDigest, signOfflineGrant } from "../../../server/src/security/offlineGrantCrypto.js";
import { OFFLINE_ACTIONS, OFFLINE_AUDIENCE, OFFLINE_ISSUER } from "../../../shared/offlineProtocol.js";
import { OFFLINE_SNAPSHOT_SECTIONS } from "../../../shared/offlineSnapshotProtocol.js";

let bundled;
let dashboardBundled;
export async function fixtureBundle() {
  if (!bundled) bundled = build({ configFile: false, logLevel: "silent", root: fileURLToPath(new URL("../../../client/", import.meta.url)),
    build: { write: false, minify: false, lib: { entry: fileURLToPath(new URL("../../fixtures/offline-vault-entry.js", import.meta.url)),
      name: "OfflineFixture", formats: ["iife"] } } }).then((result) => (Array.isArray(result) ? result[0] : result).output.find((r) => r.type === "chunk").code);
  return bundled;
}
export async function loadVaultFixture(page) {
  await page.addScriptTag({ content: await fixtureBundle() });
}
export async function loadDashboardFixture(page) {
  if (!dashboardBundled) dashboardBundled = build({ configFile: false, logLevel: "silent", esbuild: { jsx: "automatic" },
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{
      name: "offline-dashboard-fixture-no-realtime",
      enforce: "pre",
      resolveId(id) {
        return id.endsWith("useRealtimeRefresh.js") ? "\0offline-dashboard-no-realtime" : null;
      },
      load(id) {
        return id === "\0offline-dashboard-no-realtime" ? "export function useRealtimeRefresh() {}" : null;
      },
    }],
    root: fileURLToPath(new URL("../../../client/", import.meta.url)),
    build: { write: false, minify: false,
      lib: { entry: fileURLToPath(new URL("../../../client/tests/offline-dashboard-entry.jsx", import.meta.url)),
        name: "OfflineDashboardFixture", formats: ["iife"] } } })
    .then((result) => (Array.isArray(result) ? result[0] : result).output.find((row) => row.type === "chunk").code);
  await page.addScriptTag({ content: await dashboardBundled });
}

export function syntheticOfflineFixture(role = "OPD_STAFF", { expired = false, withOfficialEntry = false,
  withRate = false, withPreparedBill = false } = {}) {
  const keys = testKeys();
  const pair = keyPair();
  const publicKey = pair.publicKey.export({ format: "jwk" });
  const identity = { ownerUserId: randomUUID(), deviceId: randomUUID(), vaultId: randomUUID() };
  const installationId = randomUUID();
  const now = new Date();
  const issued = new Date(now.getTime() - (expired ? 3_600_000 : 1000));
  const clinicDate = new Date(issued.getTime() + 28_800_000).toISOString().slice(0, 10);
  const expires = new Date(Math.min(Date.parse(`${clinicDate}T00:00:00+08:00`) + 86_400_000, issued.getTime() + (expired ? 60000 : 3_600_000)));
  const preparationId = randomUUID();
  const grantId = randomUUID();
  const doctorId = role === "OPD_STAFF" ? null : randomUUID();
  const queueSessionId = role === "DOCTOR_SECRETARY" ? randomUUID() : null;
  const manifestIdentity = { preparationId, grantId, deviceId: identity.deviceId, ownerUserId: identity.ownerUserId,
    doctorId, queueSessionId, clinicDate, role };
  const sections = Object.fromEntries(OFFLINE_SNAPSHOT_SECTIONS[role].map((name) => [name, []]));
  const row = (value) => ({ ...value, version: offlineDigest(value) });
  sections.clinic = [row({ id: doctorId ?? "registration", clinicDate, hospitalTimeZone: "Asia/Manila", doctorId, doctor: null,
    queueSession: role === "DOCTOR_SECRETARY" ? { id: queueSessionId, status: "OPEN" } : null })];
  if (role === "OPD_STAFF") sections.registration = [row({ id: "patient-registration-v1",
    fields: ["firstName", "middleName", "lastName", "suffix", "contactNumber", "gender", "addressLine", "city", "province", "postalCode", "dateOfBirth"],
    schemaVersion: 1, officialRegistrationRequiresOnlineReview: true, createsAppointment: false, createsQueueEntry: false })];
  else {
    const patientId = randomUUID();
    sections.patients = [row({ id: patientId, name: "Synthetic Sealed Patient", dateOfBirth: "1990-01-01", contactNumberSuffix: "0000", updatedAt: issued.toISOString() })];
    const visit = { id: randomUUID(), patientId, doctorId, status: withPreparedBill ? "COMPLETED" : "IN_CONSULTATION",
      bookingPath: "SCHEDULE", startTime: "09:00", updatedAt: issued.toISOString(),
      ...(role === "DOCTOR" ? { reasonForVisit: "Prepared consultation", currentDiagnosis: "Synthetic sealed diagnosis",
        baseDiagnosisHash: offlineDigest("Synthetic sealed diagnosis"), canDraftDiagnosis: true, officialDiagnosisRequiresServing: true } : {}) };
    if (role === "DOCTOR_SECRETARY" && withPreparedBill) visit.bill = { id: randomUUID(), appointmentId: visit.id, billRevision: 2,
      cashEligible: true, captureSnapshot: { rateRuleId: null, rateUpdatedAt: null, rateAmountCentavos: 70000,
        lineItems: [{ label: "Prepared procedure", amountCentavos: 20000 }], subtotalCentavos: 90000,
        discountCentavos: 5000, amountDueCentavos: 85000 } };
    sections.visits = [row(visit)];
    if (role === "DOCTOR_SECRETARY" && withRate) sections.rates = [row({ id: randomUUID(), doctorId,
      code: "OPD_SCHEDULE_CONSULTATION", category: "APPOINTMENT", name: "Consultation", amount: "700.00",
      currency: "PHP", updatedAt: issued.toISOString() })];
    if (role === "DOCTOR_SECRETARY" && withOfficialEntry) {
      sections.queue = [row({ id: randomUUID(), patientId, appointmentId: sections.visits[0].id,
        queueNumber: 7, status: "WAITING", updatedAt: issued.toISOString(), priority: null })];
      sections.patients.push(row({ id: randomUUID(), name: "Second Prepared Patient", dateOfBirth: "1985-06-01",
        contactNumberSuffix: "1234", updatedAt: issued.toISOString() }));
    }
  }
  const dataset = { v: 1, manifest: { v: 1, complete: true, identity: manifestIdentity, generatedAt: issued.toISOString(),
    sections: Object.fromEntries(Object.entries(sections).map(([name, rows]) => [name, { count: rows.length, digest: offlineDigest(rows), rows: rows.map(({ id, version }) => ({ id, version })) }])),
    contentHash: offlineDigest(sections) }, sections };
  const manifestHash = offlineDigest(dataset);
  const payload = { v: 1, iss: OFFLINE_ISSUER, aud: OFFLINE_AUDIENCE, grantId, preparationId, ...identity, installationId,
    keyThumbprint: offlineDigest(publicKey), role, actions: OFFLINE_ACTIONS[role], doctorId, queueSessionId,
    claimId: role === "DOCTOR_SECRETARY" ? randomUUID() : null, clinicDate, issuedAt: issued.toISOString(), expiresAt: expires.toISOString(),
    scope: { patientIds: sections.patients?.map((p) => p.id) ?? [], appointmentIds: sections.visits?.map((v) => v.id) ?? [] }, manifestHash, signingKeyId: "signing_v1" };
  return { expired, identity, installationId, publicKey, privateJwk: createPrivateKey(pair.privateKey.export({ type: "pkcs8", format: "pem" })).export({ format: "jwk" }),
    keyThumbprint: payload.keyThumbprint, phrase: "four unrelated words for clinic", trustedKeys: { signing_v1: keys.signing.keys.signing_v1.jwk },
    recovery: { kid: "recovery_v1", publicKey: keys.recovery.keys.recovery_v1.jwk },
    prepared: { preparationId, grantId, manifestHash, formatVersion: 1, dataset, issuedAt: payload.issuedAt, expiresAt: payload.expiresAt },
    activated: { grantId, claimId: payload.claimId, grant: signOfflineGrant(payload, keys.signing), requiresLocalGrantSave: true },
    escrowAcknowledgement: { vaultId: identity.vaultId, recoveryEnvelopeId: randomUUID() } };
}

export async function installSyntheticVault(page, fixture) {
  return page.evaluate(async (f) => {
    const material = await globalThis.OfflineFixture.vault.createSealedVault(f);
    await material.session.savePreparedSnapshot(f.prepared);
    if (f.expired) {
      // Simulate a vault that was activated in the past. Only this test helper
      // can seed it; the production activation verifier refuses expired grants.
      const header = await globalThis.OfflineFixture.vault.getOfflineVault(material.header.key);
      await globalThis.OfflineFixture.database.vaultTransaction(["vaults"], "readwrite", ({ vaults }) => vaults.put({
        ...header, state: "ACTIVE", grant: f.activated.grant, recoveryEnvelopeId: f.escrowAcknowledgement.recoveryEnvelopeId,
      }));
    } else await material.session.activate(f.activated, f.escrowAcknowledgement);
    material.session.lock();
    return material.header.key;
  }, fixture);
}
