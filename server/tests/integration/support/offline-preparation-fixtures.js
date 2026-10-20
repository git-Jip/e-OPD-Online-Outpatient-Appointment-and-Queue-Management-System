import { randomBytes, randomUUID } from "node:crypto";
import { keyPair, proof, testKeys } from "../../unit/support/offline-crypto-fixtures.js";
import { escrowBinding, sealOfflineDataKey } from "../../../src/security/offlineRecoveryCrypto.js";
import { createOfflineDeviceService } from "../../../src/services/offlineDeviceService.js";
import { createOfflinePreparationService } from "../../../src/services/offlinePreparationService.js";
import { createOfflineRecoveryService } from "../../../src/services/offlineRecoveryService.js";
import { claimTime, seedOfflineClinic } from "./offline-authority-fixtures.js";

export { keyPair, proof, testKeys };

export async function preparationFixture(database, options = {}) {
  const clinic = await seedOfflineClinic(database);
  const now = options.now ?? claimTime;
  const keys = options.keys ?? testKeys();
  const sessionId = "sess_offline_preparation_tests";
  const auths = {};
  for (const [role, user] of Object.entries(clinic.users)) {
    const clerkUserId = `user_${user.id}`;
    await database.user.update({ where: { id: user.id }, data: { firebaseUid: `clerk:${clerkUserId}` } });
    auths[role] = { userId: user.id, role, clerkUserId, clerkSessionId: sessionId };
    await database.userMfaFactor.upsert({ where: { userId: user.id }, update: { confirmedAt: now }, create: { userId: user.id, confirmedAt: now, secretEnvelope: "test-only-encrypted-secret" } });
    await database.userMfaSession.create({ data: { userId: user.id, clerkSessionId: sessionId, factorVersion: 1,
      verifiedAt: now, stepUpAt: now, expiresAt: new Date(now.getTime() + 43_200_000) } });
  }
  await database.oPDStaff.create({ data: { userId: clinic.users.OPD_STAFF.id, employeeNumber: randomUUID(),
    firstName: "Test", lastName: "Staff", position: "Staff", contactNumber: randomUUID().slice(0, 20) } });
  for (const [code, roles] of [["OPD_OPERATIONS_ACCESS", ["OPD_STAFF"]], ["DOCTOR_MODULE_ACCESS", ["DOCTOR", "DOCTOR_SECRETARY"]]]) {
    const permission = await database.permission.create({ data: { code, name: code } });
    for (const role of roles) await database.rolePermission.create({ data: { roleId: clinic.users[role].roleId, permissionId: permission.id } });
  }
  const schedule = await database.doctorSchedule.create({ data: { doctorId: clinic.doctor.id, dayOfWeek: "MONDAY",
    startTime: "08:00", endTime: "17:00", effectiveFrom: new Date("2026-01-01T00:00:00Z"), createdById: clinic.users.DOCTOR.id } });
  let instant = now;
  let release = true;
  const projectDataset = options.projectDataset ?? (async (_tx, { context, selection, clinicDate }) => ({
    dataset: { v: 1, clinicDate, role: context.role, patientIds: selection.patientIds },
    scope: { patientIds: selection.patientIds },
  }));
  const deps = { database, keys, clock: () => instant, requirePreparation: () => {
    if (!release) { const error = new Error("Preparation disabled"); error.statusCode = 503; throw error; }
  } };
  const devices = createOfflineDeviceService(deps);
  const recovery = createOfflineRecoveryService(deps);
  const preparation = createOfflinePreparationService({ ...deps, projectDataset });
  const fixture = { clinic, schedule, keys, devices, recovery, preparation, deps, auths, now,
    setTime: (time) => { instant = time; }, setRelease: (enabled) => { release = enabled; } };
  fixture.enroll = async (auth = auths.DOCTOR_SECRETARY) => {
    const pair = keyPair();
    const challenge = await devices.challenge(auth, { installationId: randomUUID(), publicKey: pair.publicKey.export({ format: "jwk" }) });
    const input = { challengeId: challenge.challengeId, signature: proof(pair, challenge) };
    const device = await devices.enroll(auth, input);
    const vaultId = randomUUID();
    const dataKey = randomBytes(32);
    const binding = escrowBinding({ ownerUserId: auth.userId, deviceId: device.deviceId, vaultId, envelopeVersion: 1 });
    const envelope = sealOfflineDataKey(dataKey, keys.recovery.keys[keys.recovery.activeKid].jwk, keys.recovery.activeKid, binding);
    const escrowBody = { deviceId: device.deviceId, vaultId, envelopeVersion: 1, envelope };
    const escrow = await recovery.escrow(auth, { ...escrowBody, signature: proof(pair, { purpose: "eopd:offline:escrow", ...escrowBody }) });
    return { auth, pair, device, vaultId, dataKey, challenge, enrollmentInput: input, escrow, escrowBody };
  };
  fixture.prepare = async (installed, overrides = {}) => {
    const input = { preparationId: randomUUID(), deviceId: installed.device.deviceId, vaultId: installed.vaultId,
      recoveryEnvelopeId: installed.escrow.recoveryEnvelopeId, clinicWindowId: installed.auth.role === "OPD_STAFF" ? null : schedule.id,
      queueSessionId: installed.auth.role === "DOCTOR_SECRETARY" ? clinic.queue.id : null, patientIds: [], ...overrides };
    const body = { ...input, signature: proof(installed.pair, { purpose: "eopd:offline:prepare", ...input }) };
    return { input: body, result: await preparation.prepare(installed.auth, body) };
  };
  fixture.activate = async (installed, prepared, overrides = {}) => {
    const input = { deviceId: installed.device.deviceId, manifestHash: prepared.result.manifestHash, formatVersion: 1,
      encryptedSnapshotSaved: true, persistenceVerified: true, ...overrides };
    const body = { ...input, signature: proof(installed.pair, { purpose: "eopd:offline:activate", preparationId: prepared.result.preparationId, ...input }) };
    return preparation.activate(installed.auth, prepared.result.preparationId, body);
  };
  return fixture;
}
