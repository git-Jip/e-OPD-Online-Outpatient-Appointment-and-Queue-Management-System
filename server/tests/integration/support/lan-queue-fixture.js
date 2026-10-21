import assert from "node:assert/strict";
import { randomUUID, randomBytes, generateKeyPairSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createCloudTestDatabase } from "./lan-cloud-database.js";
import { createLocalTestDatabase } from "./lan-local-database.js";
import { accessFixture, deviceSign } from "./lan-access-fixtures.js";
import { insert } from "./lan-fixtures.js";
import { createCloudAccess } from "../../../src/clinic-outage/access.js";
import { createSnapshotProvider } from "../../../src/clinic-outage/snapshotProvider.js";
import { createCloudAuthority } from "../../../src/clinic-outage/authority.js";
import { createCloudArming } from "../../../src/clinic-outage/arming.js";
import { createCloudCheckpointFeed } from "../../../src/clinic-outage/checkpoints.js";
import { createCloudControl } from "../../../src/clinic-outage/control.js";
import { writerBarrier } from "../../../src/clinic-outage/barrier.js";
import { createLocalAccess } from "../../../src/lan/security/access.js";
import { createSnapshotStore } from "../../../src/lan/preparation/store.js";
import { createLocalCheckpointFeed } from "../../../src/lan/preparation/feed.js";
import { createLocalTakeover } from "../../../src/lan/authority/takeover.js";
import { createLocalInvalidation } from "../../../src/lan/authority/invalidation.js";
import { createLocalAuthorityLifecycle } from "../../../src/lan/authority/lifecycle.js";
import { createOutageSupervisor } from "../../../src/lan/connection/supervisor.js";
import { createLocalQueue } from "../../../src/lan/queue/service.js";
import { canonical, hash } from "../../../src/lan/security/envelopes.js";

export async function createQueueFixture({ origin = "https://clinic.test", autoTakeover = true, preparedDiagnosis = null, omitWalkInFrom = null, beforePrepare } = {}) {
  const cloud = await createCloudTestDatabase(); let local, supervisor;
  try {
    local = await createLocalTestDatabase();
    if (!(await local.client.query(`SELECT to_regclass('public."LocalQueueState"') AS table`)).rows[0].table)
      await local.client.query(await readFile(new URL("../../../prisma/lan/migrations/20261021210000_local_shared_queue/migration.sql", import.meta.url), "utf8"));
    const at = Date.now(), f = await accessFixture(cloud, at, origin), scope = await cloud.prisma.lanClinicScope.findUniqueOrThrow({ where: { id: f.scopeId } });
    const coverageHash = "c".repeat(64), scheduleId = randomUUID(), selectedPatientIds = [f.ids.patient], arrivalIds = [];
    await cloud.prisma.appointment.update({ where: { id: f.ids.appointment }, data: { appointmentDate: scope.clinicDate, bookingPath: "SCHEDULE", status: "IN_QUEUE", diagnosis: preparedDiagnosis } });
    await cloud.prisma.queueSession.update({ where: { id: f.ids.session }, data: { queueDate: scope.clinicDate, lastIssuedNumber: 1 } });
    const patientRole = await cloud.prisma.role.create({ data: { code: "PATIENT", name: "Synthetic patient" } });
    for (let index = 0; index < 4; index++) {
      const user = await cloud.prisma.user.create({ data: { roleId: patientRole.id, email: `${randomUUID()}@example.invalid`, termsAcceptedAt: new Date(at), termsVersion: "synthetic" } });
      const patient = await cloud.prisma.patient.create({ data: { userId: user.id, firstName: "Synthetic", lastName: `Queue${index}`, contactNumber: `0917000010${index}`,
        addressLine: "Synthetic address only", dateOfBirth: new Date("1990-01-01T00:00:00Z") } });
      selectedPatientIds.push(patient.id);
      const visit = await cloud.prisma.appointment.create({ data: { doctorId: f.ids.doctor, patientId: patient.id, bookedById: f.ids.user,
        appointmentDate: index < 3 ? scope.clinicDate : new Date(+scope.clinicDate - 86400000), startTime: "09:00", endTime: "09:15",
        bookingPath: "SCHEDULE", source: "WALK_IN", status: index < 3 ? "CONFIRMED" : "COMPLETED" } });
      if (index < 3) arrivalIds.push(visit.id);
    }
    const actors = { doctor: { userId: f.ids.user, clerkSessionId: f.session, device: f.device, deviceId: f.deviceId } };
    for (const [name, roleCode, permission] of [["secretary", "DOCTOR_SECRETARY", "DOCTOR_MODULE_ACCESS"], ["staff", "OPD_STAFF", "OPD_OPERATIONS_ACCESS"]]) {
      const role = await cloud.prisma.role.create({ data: { code: roleCode, name: `Synthetic ${name}` } });
      const permissionRow = await cloud.prisma.permission.upsert({ where: { code: permission }, update: {}, create: { code: permission, name: "Synthetic access" } });
      await cloud.prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permissionRow.id } });
      const userId = randomUUID(), clerkSessionId = `synthetic_${randomUUID()}`;
      await cloud.prisma.user.create({ data: { id: userId, roleId: role.id, email: `${userId}@example.invalid`, firebaseUid: `clerk:${userId}`, termsAcceptedAt: new Date(at), termsVersion: "synthetic" } });
      const profile = { userId, employeeNumber: userId, firstName: "Synthetic", lastName: name, contactNumber: name === "secretary" ? "09170000201" : "09170000202" };
      if (name === "secretary") await cloud.prisma.doctorSecretary.create({ data: { ...profile, assignedDoctorId: f.ids.doctor } });
      else await cloud.prisma.oPDStaff.create({ data: { ...profile, position: "Synthetic OPD" } });
      await insert(cloud.client, "UserMfaFactor", { userId, secretEnvelope: "SYNTHETIC-NEVER-EXPORT", confirmedAt: new Date(at).toISOString(), updatedAt: new Date(at).toISOString() });
      await insert(cloud.client, "UserMfaSession", { id: randomUUID(), userId, clerkSessionId, factorVersion: 1, verifiedAt: new Date(at).toISOString(), stepUpAt: new Date(at).toISOString(), expiresAt: new Date(at + 3600000).toISOString() });
      actors[name] = { userId, clerkSessionId, device: generateKeyPairSync("ec", { namedCurve: "prime256v1" }), deviceId: randomUUID() };
    }
    actors.secretary2 = { ...actors.secretary, device: generateKeyPairSync("ec", { namedCurve: "prime256v1" }), deviceId: randomUUID() };
    await cloud.prisma.lanClinicScope.update({ where: { id: f.scopeId }, data: { state: "CLOUD" } });
    await cloud.prisma.lanScopeFence.create({ data: { scopeId: f.scopeId, serverId: f.serverId, epoch: 1n, coverageHash, protectedAt: new Date(at - 1000) } });
    await insert(cloud.client, "DoctorSchedule", { id: scheduleId, doctorId: f.ids.doctor, dayOfWeek: new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(scope.clinicDate).toUpperCase(),
      startTime: "00:00", endTime: "23:59", effectiveFrom: scope.clinicDate, createdById: f.ids.user, updatedAt: new Date(at) });
    await insert(cloud.client, "DoctorServicePriceRule", { id: randomUUID(), doctorId: f.ids.doctor, code: "OPD_SCHEDULE_CONSULTATION", category: "APPOINTMENT",
      name: "Synthetic consultation", amount: "100.00", createdById: f.ids.user, updatedById: f.ids.user, updatedAt: new Date(at) });
    await beforePrepare?.({ cloud, f, scope, selectedPatientIds, arrivalIds, scheduleId, at });
    const storage = { activeKeyId: "synthetic", keys: new Map([["synthetic", randomBytes(32)]]) }, bootId = randomUUID();
    const identity = { id: f.serverId, origin, signer: f.appliance }, cloudKeys = new Map([[f.signer.keyId, f.signer]]);
    let trustedTime = at, mono = 0, alive = true, online = true, checkedSessions = 0;
    const clock = { now: () => ({ earliest: trustedTime, latest: trustedTime }), anchor() {}, invalidate() {} };
    const provider = createSnapshotProvider({ signer: f.signer, storage }), store = createSnapshotStore({ identity, cloudKeys, storage, clock, clinicalEnabled: true });
    // Synthetic fixture coverage bypass is explicit; this is not production qualification.
    const cloudAccess = createCloudAccess({ database: cloud.prisma, signer: f.signer, buildSnapshot: provider, clinicalAccess: true,
      activateScope: async () => coverageHash, now: () => at, liveSession: async actor => {
        assert.ok(Object.values(actors).some(current => current.userId === actor.userId && current.clerkSessionId === actor.clerkSessionId)); checkedSessions++;
      } });
    const accessOptions = { identity, cloudKeys, clock, wall: () => at, monotonic: () => mono,
      exchange: input => cloudAccess.redeem(input), importSnapshot: (tx, snapshot, cap) => store.importInitial(tx, snapshot, cap) };
    const access = createLocalAccess({ ...accessOptions, database: local.prisma });
    for (const [actorName, actor] of Object.entries(actors)) {
      const publicKey = actor.device.publicKey.export({ format: "jwk" });
      const challenge = await access.challenge({ deviceId: actor.deviceId, doctorId: f.ids.doctor, publicKey });
      const prepared = await cloudAccess.prepare({ actorId: actor.userId, clerkSessionId: actor.clerkSessionId, challenge,
        devicePublicKey: publicKey, deviceProof: deviceSign(actor.device, challenge.payload),
        selectedPatientIds: actorName === omitWalkInFrom ? selectedPatientIds.slice(0, -1) : selectedPatientIds });
      actor.bound = await access.redeem({ challengeId: challenge.payload.id, code: prepared.code, deviceProof: deviceSign(actor.device, {
        kind: "REDEEM_DEVICE", codeHash: hash(prepared.code), challengeHash: hash(canonical(challenge)), serverId: f.serverId }) });
    }
    assert.equal(checkedSessions, 4);
    for (const name of ["20261021180000_lan_domain_fences", "20261021190000_lan_gateway_evidence", "20261022030000_lan_clinical_application", "20261022040000_lan_financial_application", "20261022050000_lan_handover", "20261022060000_lan_provider_review"])
      await cloud.client.query(await readFile(new URL(`../../../prisma/migrations/${name}/migration.sql`, import.meta.url), "utf8"));
    const options = { database: local.prisma, identity, cloudKeys, clock, bootId, store, storage, coverageHash, isAlive: () => alive };
    const lifecycle = createLocalAuthorityLifecycle(options); await lifecycle.initialize();
    const takeover = createLocalTakeover(options), invalidate = createLocalInvalidation(options), feed = createLocalCheckpointFeed(options);
    const authority = createCloudAuthority({ database: cloud.prisma, signer: f.signer, buildSnapshot: provider, now: () => at, globalGuard: writerBarrier });
    const control = createCloudControl({ database: cloud.prisma, signer: f.signer, authority, coverageHash, now: () => at, qualify: async () => coverageHash,
      arm: createCloudArming({ database: cloud.prisma, signer: f.signer, buildSnapshot: provider, coverageHash, now: () => at, globalGuard: writerBarrier }) });
    const cloudFeed = createCloudCheckpointFeed({ database: cloud.prisma, signer: f.signer, buildSnapshot: provider, now: () => at });
    const exchange = (path, input) => {
      if (!online) throw Object.assign(new Error("Synthetic transport outage"), { code: "CLOUD_TRANSPORT_UNAVAILABLE" });
      return path === "checkpoints/read" ? cloudFeed(input) : control[path === "control/ack" ? "acknowledge" : path.split("/").at(-1)](input);
    };
    supervisor = createOutageSupervisor({ ...options, lifecycle, takeover, invalidate, feed, exchange, wall: () => at, monotonic: () => mono });
    const expected = { scopeId: f.scopeId, epoch: "1" }, tick = async () => { mono += 2000; await supervisor.tick(expected); };
    const activate = async () => {
      online = true; await tick(); assert.equal((await lifecycle.status(expected)).state, "READY");
      online = false; await tick(); await tick(); await tick(); assert.equal((await lifecycle.status(expected)).state, "LOCAL");
    };
    if (autoTakeover) await activate();
    const queueOptions = { ...options, access, takeover }, queue = createLocalQueue(queueOptions);
    const proof = async (name, path, body = null, service = access) => {
      const actor = actors[name], nonce = await service.nonce({ token: actor.bound.token, csrf: actor.bound.csrf, method: "POST", path, bodyHash: hash(canonical(body)) });
      return { token: actor.bound.token, csrf: actor.bound.csrf, ...nonce, body, signature: deviceSign(actor.device, { kind: "LOCAL_REQUEST", protocolVersion: 1, ...nonce }) };
    };
    const snapshot = async (name = "secretary") => queue.snapshot(await proof(name, "/api/lan/v1/queue/snapshot"));
    const command = async (name, data) => queue.command(await proof(name, "/api/lan/v1/queue/command", data), data);
    const operation = async (name, data) => queue.operation(await proof(name, "/api/lan/v1/queue/operation", data), data);
    return { cloud, local, f, at, actors, queue, access, queueOptions, accessOptions, expected, lifecycle, proof, snapshot, command, operation, store, origin, activate,
      onlinePrepare: (name, input) => cloudAccess.prepare({ ...input, actorId: actors[name].userId, clerkSessionId: actors[name].clerkSessionId }),
      selectedPatientIds, arrivalIds, scheduleId, walkInPatientId: selectedPatientIds.at(-1), tick,
      time: value => { trustedTime = value; }, health: value => { alive = value; }, cloudOnline: value => { online = value; },
      withDatabase: database => { const gated = createLocalAccess({ ...accessOptions, database }); return { access: gated, queue: createLocalQueue({ ...queueOptions, database, access: gated }) }; },
      close: async () => { supervisor.close(); await local.close(); await cloud.close(); } };
  } catch (error) { supervisor?.close(); await local?.close(); await cloud.close(); throw error; }
}
