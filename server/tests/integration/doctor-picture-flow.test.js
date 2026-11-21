import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { mock } from "node:test";
import sharp from "sharp";
import jwt from "jsonwebtoken";
import { S3Client } from "@aws-sdk/client-s3";
import { Readable } from "node:stream";
import { readFile } from "node:fs/promises";
import pg from "pg";

process.env.R2_ACCOUNT_ID = "0".repeat(32);
process.env.R2_ACCESS_KEY_ID = "fixture-access";
process.env.R2_SECRET_ACCESS_KEY = "fixture-secret";
process.env.R2_PROFILE_PICTURE_BUCKET = "fixture-doctor-pictures";
const { app } = await import("../../src/app.js");
const { env } = await import("../../src/config/env.js");
const { prisma } = await import("../../src/config/prisma.js");
const { ensureSystemRoles } = await import("../../src/services/roleService.js");
const { getSessionVersion } = await import("../../src/services/authService.js");
const { cleanupDoctorPictures } = await import("../../src/services/doctorPictureCleanup.js");
const { doctorPictureBackupBytes, validateRecoveredDoctorPictures } = await import("../../src/services/doctorPictureBackup.js");
assert.match(new URL(env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/u);

const objects = new Map();
let failUpload = false;
let failDelete = false;
const storage = mock.method(S3Client.prototype, "send", async command => {
  assert.equal(command.input.Bucket, env.R2_PROFILE_PICTURE_BUCKET);
  const key = command.input.Key;
  if (command.constructor.name === "PutObjectCommand") {
    if (failUpload) throw new Error("Simulated R2 upload failure");
    assert.equal(command.input.ContentType, "image/webp");
    objects.set(key, Buffer.from(command.input.Body));
    return {};
  }
  if (command.constructor.name === "GetObjectCommand") {
    const bytes = objects.get(key);
    if (!bytes) throw new Error("Missing fixture object");
    return { Body: Readable.from([bytes]), ContentLength: bytes.length };
  }
  assert.equal(command.constructor.name, "DeleteObjectCommand");
  if (failDelete) throw new Error("Simulated R2 delete failure");
  objects.delete(key);
  return {};
});
const tag = randomUUID().slice(0, 8);
let server, baseUrl, checks = 0;
async function check(label, action) { await action(); checks++; console.log(`PASS ${label}`); }
async function account(code, name, doctor) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code } });
  const profile = code === "DOCTOR" ? { doctor: { create: { firstName: "Picture", lastName: name,
    contactNumber: `DOC-${tag}-${name}`, licenseNumber: `PRC-${tag}-${name}`, specialization: "Internal Medicine" } } }
    : code === "DOCTOR_SECRETARY" ? { doctorSecretary: { create: { firstName: "Picture", lastName: name,
      contactNumber: `SEC-${tag}`, employeeNumber: `SEC-${tag}`, assignedDoctorId: doctor.doctor.id } } }
      : { patient: { create: { firstName: "Picture", lastName: name, contactNumber: `PAT-${tag}`,
        dateOfBirth: new Date("1990-01-01"), addressLine: "Fictional address" } } };
  const user = await prisma.user.create({ data: { email: `picture-${name}-${tag}@eopd.test`, roleId: role.id,
    termsAcceptedAt: new Date(), termsVersion: "test", ...profile }, include: { doctor: true } });
  const token = jwt.sign({ role: code, sessionVersion: getSessionVersion(null) }, env.JWT_SECRET, { subject: user.id, expiresIn: "1h" });
  return { ...user, headers: { Authorization: `Bearer ${token}` } };
}
async function request(user, { method = "GET", bytes, mime = "image/png", revision = 0,
  endpoint = "/doctor/profile/picture", json } = {}) {
  const headers = { ...user?.headers, "X-Picture-Revision": String(revision) };
  let body;
  if (bytes) { body = new FormData(); body.append("picture", new Blob([bytes], { type: mime }), "fixture.png"); }
  if (json) { headers["Content-Type"] = "application/json"; body = JSON.stringify(json); }
  const response = await fetch(`${baseUrl}${endpoint}`, { method, headers, body });
  return { status: response.status, data: await response.json(), headers: response.headers };
}

try {
  await ensureSystemRoles();
  const owner = await account("DOCTOR", "Owner");
  const other = await account("DOCTOR", "Other");
  const secretary = await account("DOCTOR_SECRETARY", "Secretary", owner);
  const patient = await account("PATIENT", "Patient");
  const doctorId = owner.doctor.id;
  const visiblePath = `/doctors/${doctorId}/picture`;
  const png = await sharp({ create: { width: 1200, height: 800, channels: 3,
    background: { r: 30, g: 110, b: 90 } } }).png().toBuffer();
  const jpeg = await sharp(png).jpeg().toBuffer();
  const webp = await sharp(png).webp().toBuffer();
  const signature = { dataUrl: `data:image/png;base64,${png.toString("base64")}`, mimeType: "image/png", width: 1200, height: 800 };
  await prisma.doctor.update({ where: { id: doctorId }, data: { certificateSignature: signature, certificateSignatureRevision: 3 } });
  server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const load = () => prisma.doctor.findUniqueOrThrow({ where: { id: doctorId } });

  await check("picture management requires the authenticated doctor and defaults to initials", async () => {
    assert.deepEqual((await request(owner)).data, { picture: null, revision: 0, storageConfigured: true });
    for (const method of ["GET", "PUT", "DELETE"]) {
      const extra = method === "PUT" ? { bytes: png } : {};
      assert.equal((await request(null, { method, ...extra })).status, 401);
      for (const actor of [patient, secretary]) assert.equal((await request(actor, { method, ...extra })).status, 403);
    }
  });
  await check("upload validates pixels and stores a private normalized R2 object", async () => {
    const saved = await request(owner, { method: "PUT", bytes: png });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    assert.equal(saved.data.revision, 1);
    assert.equal(JSON.stringify(saved.data).includes("objectKey"), false);
    const row = await load();
    const bytes = objects.get(row.profilePicture.objectKey);
    const metadata = await sharp(bytes).metadata();
    assert.equal(metadata.format, "webp");
    assert.equal(metadata.width, 512);
    assert.equal(metadata.height, 512);
    assert.ok(bytes.length <= 256 * 1024);
    assert.equal(row.profilePicture.width, metadata.width);
    assert.equal(row.profilePicture.height, metadata.height);
    assert.equal(metadata.exif, undefined);
    assert.deepEqual(row.certificateSignature, signature);
    assert.equal(row.certificateSignatureRevision, 3);
    assert.equal(await prisma.doctorPictureCleanup.count(), 0);
  });
  await check("authorized reads expose the picture while ownership and private references stay enforced", async () => {
    const image = await request(patient, { endpoint: `${visiblePath}?revision=1` });
    assert.equal(image.status, 200);
    assert.equal(image.data.picture.width, 512);
    assert.equal(image.data.picture.height, 512);
    assert.match(image.data.picture.dataUrl, /^data:image\/webp;base64,/u);
    assert.equal(image.headers.get("cache-control"), "private, no-store");
    assert.equal((await request(other, { endpoint: visiblePath })).status, 404);
    assert.equal((await request(null, { endpoint: visiblePath })).status, 401);
    assert.equal((await request(secretary, { endpoint: visiblePath })).status, 403);
    const profile = await request(owner, { endpoint: "/doctor/profile" });
    assert.equal(profile.data.profile.profilePicture.doctorId, doctorId);
    assert.equal(profile.data.profile.profilePicture.width, 512);
    assert.equal(profile.data.profile.profilePicture.height, 512);
    const identity = await request(owner, { endpoint: "/auth/me" });
    assert.equal(identity.data.user.profilePicture.revision, 1);
    const directory = await request(patient, { endpoint: "/doctors" });
    assert.equal(directory.data.doctors.find(doctor => doctor.id === doctorId).profilePicture.revision, 1);
    assert.equal(JSON.stringify([profile.data, identity.data, directory.data]).includes("objectKey"), false);
  });
  await check("invalid images, stale revisions, and R2 failures preserve the saved picture", async () => {
    const before = await load();
    for (const [bytes, mime] of [[Buffer.from("<svg/>"), "image/png"], [Buffer.alloc(5 * 1024 * 1024 + 1), "image/png"], [png, "image/svg+xml"]]) {
      assert.equal((await request(owner, { method: "PUT", bytes, mime, revision: 1 })).status, 400);
    }
    assert.equal((await request(owner, { method: "PUT", bytes: png, revision: 0 })).status, 409);
    failUpload = true;
    assert.equal((await request(owner, { method: "PUT", bytes: png, revision: 1 })).status, 503);
    failUpload = false;
    assert.deepEqual((await load()).profilePicture, before.profilePicture);
    const originalTransaction = prisma.$transaction;
    prisma.$transaction = async () => { throw new Error("Simulated database failure"); };
    try {
      assert.equal((await request(owner, { method: "PUT", bytes: png, revision: 1 })).status, 500);
    } finally { prisma.$transaction = originalTransaction; }
    assert.equal((await load()).profilePictureRevision, 1);
    await cleanupDoctorPictures();
    assert.equal(objects.size, 1);
  });
  await check("simultaneous replacements select one complete picture and retain the other for cleanup", async () => {
    const outcomes = await Promise.all([jpeg, webp].map(bytes => request(owner, { method: "PUT", bytes, revision: 1 })));
    assert.deepEqual(outcomes.map(result => result.status).sort(), [200, 409]);
    const current = await load();
    assert.equal(current.profilePictureRevision, 2);
    assert.ok(objects.has(current.profilePicture.objectKey));
    assert.equal((await request(patient, { endpoint: `${visiblePath}?revision=1` })).status, 409);
    await prisma.doctorPictureCleanup.create({ data: {
      bucket: current.profilePicture.bucket, objectKey: current.profilePicture.objectKey, notBefore: new Date(0),
    } });
    await cleanupDoctorPictures();
    assert.ok(objects.has(current.profilePicture.objectKey), "Cleanup must preserve an object referenced by the current picture.");
  });
  await check("backup data includes verified picture bytes and rejects a missing recovery object", async () => {
    const row = await load();
    const bytes = await doctorPictureBackupBytes(row.profilePicture);
    const file = { doctorId, ...row.profilePicture, plaintextSize: bytes.length,
      plaintextSha256: createHash("sha256").update(bytes).digest("hex") };
    assert.equal(validateRecoveredDoctorPictures({ doctorPictures: [file] }, [{ doctorId, picture: row.profilePicture }]), 1);
    assert.throws(() => validateRecoveredDoctorPictures({}, [{ doctorId, picture: row.profilePicture }]), /missing from the backup/);
  });
  await check("offline preparation saves a thumbnail without storage keys", async () => {
    const prepared = await request(owner, { method: "POST", endpoint: "/pwa/bootstrap", json: { deviceId: randomUUID() } });
    assert.equal(prepared.status, 200, JSON.stringify(prepared.data));
    const response = prepared.data.snapshot.responses.find(record => record.url === visiblePath);
    assert.equal(response.data.revision, 2);
    assert.equal(response.data.picture.width, 512);
    assert.equal(response.data.picture.height, 512);
    assert.match(response.data.picture.dataUrl, /^data:image\/webp;base64,/u);
    const metadata = prepared.data.snapshot.responses.find(record => record.url === "/doctor/profile/picture");
    assert.equal(metadata.data.picture.doctorId, doctorId);
    assert.equal(metadata.data.revision, 2);
    assert.equal(JSON.stringify(prepared.data.snapshot).includes("objectKey"), false);
    const otherPicture = objects.get((await load()).profilePicture.objectKey);
    objects.delete((await load()).profilePicture.objectKey);
    const unavailable = await request(owner, { method: "POST", endpoint: "/pwa/bootstrap", json: { deviceId: randomUUID() } });
    assert.equal(unavailable.status, 200, "An optional unavailable picture must not block clinical offline preparation");
    objects.set((await load()).profilePicture.objectKey, otherPicture);
  });
  await check("removal restores initials and cleanup retries without deleting a referenced object", async () => {
    assert.equal((await request(owner, { method: "DELETE", revision: 1 })).status, 409);
    const removed = await request(owner, { method: "DELETE", revision: 2 });
    assert.equal(removed.status, 200);
    assert.equal(removed.data.picture, null);
    assert.equal(removed.data.revision, 3);
    await prisma.doctorPictureCleanup.updateMany({ data: { notBefore: new Date(0) } });
    failDelete = true;
    await cleanupDoctorPictures();
    assert.ok(await prisma.doctorPictureCleanup.count() > 0);
    failDelete = false;
    await prisma.doctorPictureCleanup.updateMany({ data: { notBefore: new Date(0) } });
    await cleanupDoctorPictures();
    assert.equal(objects.size, 0);
    assert.equal(await prisma.doctorPictureCleanup.count(), 0);
    assert.equal((await request(patient, { endpoint: visiblePath })).data.picture, null);
    assert.equal((await request(owner, { method: "DELETE", revision: 3 })).data.revision, 3);
    const audits = await prisma.auditTrail.findMany({ where: { entityId: doctorId, action: { startsWith: "DOCTOR_PICTURE_" } } });
    assert.equal(audits.length, 3);
    assert.equal(JSON.stringify(audits).includes("base64"), false);
    assert.equal(JSON.stringify(audits).includes("objectKey"), false);
  });
  await check("the additive migration rolls back and reapplies while preserving existing doctor data", async () => {
    const database = new pg.Client({ connectionString: env.DATABASE_URL });
    await database.connect();
    try {
      const before = await load();
      const migrationRoot = new URL("../../prisma/migrations/20261114120000_doctor_profile_picture/", import.meta.url);
      await database.query(await readFile(new URL("rollback.sql", migrationRoot), "utf8"));
      const preserved = await database.query('SELECT "licenseNumber", "certificateSignature" FROM "DoctorProfile" WHERE id = $1', [doctorId]);
      assert.equal(preserved.rows[0].licenseNumber, before.licenseNumber);
      assert.deepEqual(preserved.rows[0].certificateSignature, before.certificateSignature);
      await database.query(await readFile(new URL("migration.sql", migrationRoot), "utf8"));
      assert.equal((await load()).profilePicture, null);
      assert.equal((await load()).profilePictureRevision, 0);
    } finally { await database.end(); }
  });
  console.log(`${checks} doctor profile-picture lifecycle checks passed.`);
} finally {
  storage.mock.restore();
  if (server) await new Promise(resolve => server.close(resolve));
  await prisma.$disconnect();
}
