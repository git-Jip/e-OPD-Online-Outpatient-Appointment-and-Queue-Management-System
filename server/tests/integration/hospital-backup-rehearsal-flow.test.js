import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { mock } from "node:test";
import { S3Client } from "@aws-sdk/client-s3";
import sharp from "sharp";
import pg from "pg";

process.env.R2_ACCOUNT_ID = "a".repeat(32);
process.env.R2_ACCESS_KEY_ID = "fixture-picture-access";
process.env.R2_SECRET_ACCESS_KEY = "fixture-picture-secret";
process.env.R2_PROFILE_PICTURE_BUCKET = "fixture-rehearsal-pictures";
const { prisma } = await import("../../src/config/prisma.js");
const { ensureSystemRoles } = await import("../../src/services/roleService.js");
const { createHospitalBackup, verifiedHospitalBackupFiles } = await import("../../src/services/hospitalBackupService.js");
const { createHospitalB2Store } = await import("../../src/services/hospitalBackupB2.js");
const { rehearseHospitalBackup } = await import("../../src/services/hospitalBackupRehearsal.js");
const { decryptToFile, encryptToFile } = await import("../../src/services/offsiteBackupCrypto.js");
const { medicalRequestDocumentDirectory } = await import("../../src/services/documentStorageService.js");
const { storePriorityDocument } = await import("../../src/services/priorityDocumentStorageService.js");

const sourceUrl = new URL(process.env.DATABASE_URL);
assert(["localhost", "127.0.0.1"].includes(sourceUrl.hostname));
assert.match(sourceUrl.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
const maintenanceUrl = new URL(sourceUrl);
maintenanceUrl.pathname = "/postgres";
maintenanceUrl.search = "";
maintenanceUrl.hash = "";
const admin = new pg.Client({ connectionString: maintenanceUrl.toString() });
const parent = await fs.realpath(os.tmpdir());
const root = await fs.mkdtemp(path.join(parent, "hospital-rehearsal-flow-"));
const sourceFiles = [];
const objects = new Map();
const key = randomBytes(32).toString("base64url");
const tag = randomUUID().slice(0, 8);
let failPictureUpload = false;
const b2Config = {
  bucket: "fixture-rehearsal-backups", prefix: "hospital/", snapshotPrefix: "hospital/snapshots/",
  endpoint: "https://s3.us-east-005.backblazeb2.com", region: "us-east-005",
  upload: { accessKeyId: "fixture-upload", secretAccessKey: "fixture-upload-secret" },
  restore: { accessKeyId: "fixture-restore", secretAccessKey: "fixture-restore-secret" },
};
const b2 = createHospitalB2Store(b2Config);
const storage = mock.method(S3Client.prototype, "send", async command => {
  const objectId = command.input.Bucket + "/" + command.input.Key;
  if (command.constructor.name === "PutObjectCommand") {
    if (failPictureUpload && command.input.Bucket === process.env.R2_PROFILE_PICTURE_BUCKET) {
      throw new Error("Simulated picture upload failure");
    }
    const content = Buffer.isBuffer(command.input.Body)
      ? command.input.Body : Buffer.concat(await Array.fromAsync(command.input.Body));
    objects.set(objectId, Buffer.from(content));
    return {};
  }
  if (command.constructor.name === "GetObjectCommand") {
    const content = objects.get(objectId);
    if (!content) throw Object.assign(new Error("Missing fixture object"), { name: "NoSuchKey" });
    return { Body: Readable.from([content]), ContentLength: content.length };
  }
  assert.equal(command.constructor.name, "DeleteObjectCommand");
  objects.delete(objectId);
  return {};
});
const native = mock.method(globalThis, "fetch", async (url, options) => {
  const method = new URL(url).pathname.split("/").at(-1);
  if (method === "b2_authorize_account") {
    const restored = Buffer.from(options.headers.Authorization.slice(6), "base64").toString().startsWith("fixture-restore:");
    return Response.json({
      authorizationToken: "fixture-token", accountId: "fixture-account",
      apiInfo: { storageApi: {
        apiUrl: "https://api005.backblazeb2.com", s3ApiUrl: b2Config.endpoint,
        allowed: {
          buckets: [{ id: "fixture-bucket", name: b2Config.bucket }], namePrefix: b2Config.prefix,
          capabilities: ["listBuckets", "listFiles", "readFiles", ...(restored ? [] : ["writeFiles"])],
        },
      } },
    });
  }
  assert.equal(method, "b2_list_buckets");
  return Response.json({ buckets: [{ bucketType: "allPrivate" }] });
});

try {
  await admin.connect();
  const beforeDatabases = (await admin.query("SELECT datname FROM pg_database WHERE datname LIKE 'eopd_rehearsal_%' ORDER BY datname")).rows;
  await ensureSystemRoles();
  const doctorRole = await prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } });
  const patientRole = await prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } });
  const doctor = await prisma.user.create({ data: {
    email: "rehearsal-doctor-" + tag + "@eopd.test", roleId: doctorRole.id,
    termsAcceptedAt: new Date(), termsVersion: "test",
    doctor: { create: {
      firstName: "Restore", lastName: "Doctor", specialization: "Internal Medicine",
      contactNumber: "DOC-" + tag, licenseNumber: "PRC-" + tag,
    } },
  }, include: { doctor: true } });
  const patient = await prisma.user.create({ data: {
    email: "rehearsal-patient-" + tag + "@eopd.test", roleId: patientRole.id,
    termsAcceptedAt: new Date(), termsVersion: "test",
    patient: { create: {
      firstName: "Restore", lastName: "Patient", contactNumber: "PAT-" + tag,
      dateOfBirth: new Date("1990-01-01"), addressLine: "Synthetic test address",
    } },
  }, include: { patient: true } });
  const appointment = await prisma.appointment.create({ data: {
    patientId: patient.patient.id, doctorId: doctor.doctor.id, appointmentDate: new Date(),
    startTime: "09:00", endTime: "09:15", source: "ONLINE", bookedById: patient.id,
    status: "COMPLETED", completedAt: new Date(),
  } });
  await prisma.paymentRecord.create({ data: {
    appointmentId: appointment.id, subtotal: 200, amountDue: 200, amountPaid: 200,
    method: "CASH", status: "VERIFIED",
  } });
  await prisma.patientFeedback.create({ data: {
    submittedById: patient.id, patientId: patient.patient.id, appointmentId: appointment.id, rating: 5,
  } });

  await fs.mkdir(medicalRequestDocumentDirectory, { recursive: true });
  const currentPath = path.join(medicalRequestDocumentDirectory, randomUUID() + ".pdf");
  const retainedPath = path.join(medicalRequestDocumentDirectory, randomUUID() + ".pdf");
  for (const [file, content] of [[currentPath, "%PDF-1.7\nSynthetic current certificate"],
    [retainedPath, "%PDF-1.7\nSynthetic retained certificate"]]) {
    await fs.writeFile(file, content, { flag: "wx", mode: 0o600 });
    sourceFiles.push(file);
  }
  const priorityBytes = Buffer.from("%PDF-1.7\nSynthetic priority proof");
  const priorityFile = await storePriorityDocument({
    buffer: priorityBytes, size: priorityBytes.length, mimetype: "application/pdf", originalname: "proof.pdf",
  });
  sourceFiles.push(priorityFile.documentStoragePath);
  await prisma.priorityRequest.create({ data: {
    patientId: patient.patient.id, appointmentId: appointment.id, category: "SENIOR_CITIZEN", ...priorityFile,
  } });
  const request = await prisma.medicalRequest.create({ data: {
    patientId: patient.patient.id, doctorId: doctor.doctor.id, appointmentId: appointment.id,
    purpose: "Synthetic restore check", requestType: "MEDICAL_CERTIFICATE",
    documentStoragePath: currentPath, documentFileSize: BigInt((await fs.stat(currentPath)).size),
  } });
  const certificate = await prisma.medicalCertificate.create({ data: {
    doctorId: doctor.doctor.id, patientId: patient.patient.id, appointmentId: appointment.id,
    requestId: request.id, purpose: "Synthetic restore check", documentStoragePath: currentPath,
  } });
  await prisma.medicalCertificateVersion.create({ data: {
    certificateId: certificate.id, requestId: request.id, generatedByDoctorId: doctor.doctor.id,
    certificateNumber: "FIXTURE-" + tag, verificationTokenHash: "a".repeat(64),
    snapshot: {}, documentStoragePath: retainedPath,
  } });
  const pictureBytes = await sharp({ create: { width: 64, height: 64, channels: 3,
    background: { r: 50, g: 90, b: 100 } } }).webp().toBuffer();
  const originalPicture = {
    bucket: process.env.R2_PROFILE_PICTURE_BUCKET,
    objectKey: "doctor-profile-pictures/" + doctor.doctor.id + "/" + randomUUID() + ".webp",
    contentType: "image/webp", size: pictureBytes.length,
    sha256: createHash("sha256").update(pictureBytes).digest("hex"),
  };
  const originalPictureId = originalPicture.bucket + "/" + originalPicture.objectKey;
  objects.set(originalPictureId, pictureBytes);
  await prisma.doctor.update({ where: { id: doctor.doctor.id }, data: { profilePicture: originalPicture } });

  const catalog = await createHospitalBackup(path.join(root, "snapshots"), key);
  const snapshot = path.join(root, "snapshots", catalog.snapshotId);
  const options = {
    key, maintenanceUrl: maintenanceUrl.toString(), reportDirectory: path.join(root, "reports"),
  };
  const local = await rehearseHospitalBackup({ ...options, source: { type: "local", directory: snapshot } });
  assert.equal(local.successful, true, JSON.stringify(local.errors));
  assert.equal(local.checks.documents.files, 3);
  assert.equal(local.checks.documents.references, 4);
  assert.equal(local.checks.doctorPictures, 1);
  for (const module of ["patients", "visits", "payments", "feedback", "certificates", "certificateVersions", "doctors"]) {
    assert.equal(local.checks.schemaAndModules[module], 1, module);
  }
  assert.equal((await prisma.medicalRequest.findUniqueOrThrow({ where: { id: request.id } })).documentStoragePath, currentPath);
  assert.deepEqual((await prisma.doctor.findUniqueOrThrow({ where: { id: doctor.doctor.id } })).profilePicture, originalPicture);

  await b2.publish({ directory: snapshot, ...await verifiedHospitalBackupFiles(snapshot, key) });
  const offsite = await rehearseHospitalBackup({ ...options, source: { type: "b2", snapshotId: catalog.snapshotId, config: b2Config } });
  assert.equal(offsite.successful, true, JSON.stringify(offsite.errors));
  assert.deepEqual(offsite.checks, local.checks);
  assert.deepEqual([...objects.keys()].filter(item => item.startsWith(originalPicture.bucket + "/")), [originalPictureId]);

  const wrongKey = await rehearseHospitalBackup({
    ...options, key: randomBytes(32).toString("base64url"), source: { type: "local", directory: snapshot },
  });
  assert.equal(wrongKey.successful, false);
  assert.deepEqual(wrongKey.errors, ["BACKUP_VERIFICATION"]);

  failPictureUpload = true;
  const failedUpload = await rehearseHospitalBackup({ ...options, source: { type: "local", directory: snapshot } });
  failPictureUpload = false;
  assert.equal(failedUpload.successful, false);
  assert.deepEqual(failedUpload.errors, ["PICTURE_RECOVERY"]);
  assert.deepEqual([...objects.keys()].filter(item => item.startsWith(originalPicture.bucket + "/")), [originalPictureId]);

  const tampered = path.join(root, "missing-certificate");
  await fs.cp(snapshot, tampered, { recursive: true });
  await decryptToFile(path.join(tampered, "manifest.enc"), path.join(root, "manifest.json"), key);
  const manifest = JSON.parse(await fs.readFile(path.join(root, "manifest.json"), "utf8"));
  manifest.documents = manifest.documents.filter(file => file.storagePath !== retainedPath);
  await fs.unlink(path.join(tampered, "manifest.enc"));
  const metadata = await encryptToFile(Readable.from([Buffer.from(JSON.stringify(manifest))]), path.join(tampered, "manifest.enc"), key);
  const alteredCatalog = JSON.parse(await fs.readFile(path.join(tampered, "catalog.json"), "utf8"));
  alteredCatalog.manifest = { name: "manifest.enc", encryptedSize: metadata.encryptedSize, encryptedSha256: metadata.encryptedSha256 };
  await fs.writeFile(path.join(tampered, "catalog.json"), JSON.stringify(alteredCatalog));
  const missing = await rehearseHospitalBackup({ ...options, source: { type: "local", directory: tampered } });
  assert.equal(missing.successful, false);
  assert.deepEqual(missing.errors, ["DOCUMENT_RECOVERY"]);
  for (const result of [local, offsite, wrongKey, failedUpload, missing]) {
    const report = JSON.parse(await fs.readFile(result.reportPath, "utf8"));
    assert.equal(report.successful, result.successful);
    assert(report.durationMs >= 0 && report.completedAt);
  }
  assert.deepEqual((await admin.query("SELECT datname FROM pg_database WHERE datname LIKE 'eopd_rehearsal_%' ORDER BY datname")).rows,
    beforeDatabases);
  console.log("Local and B2 rehearsals restored the database and files through app readers; failures were recorded and all test databases and R2 objects were cleaned up.");
} finally {
  b2.close();
  native.mock.restore();
  storage.mock.restore();
  await admin.end();
  await prisma.$disconnect();
  for (const file of sourceFiles) await fs.unlink(file).catch(error => { if (error.code !== "ENOENT") throw error; });
  const absolute = await fs.realpath(root);
  assert.equal(path.dirname(absolute), parent);
  assert(path.basename(absolute).startsWith("hospital-rehearsal-flow-"));
  await fs.rm(absolute, { recursive: true, force: true });
}
