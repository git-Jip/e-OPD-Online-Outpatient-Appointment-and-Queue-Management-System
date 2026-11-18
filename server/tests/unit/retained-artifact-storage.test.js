import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
const { createRetainedArtifactStorage } = await import("../../src/services/retainedArtifactStorage.js");
const directory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-retained-artifacts-"));
after(() => fs.rm(directory, { recursive: true, force: true }));
const bucket = "e-opd-medical-requests";
const id = "11111111-1111-4111-8111-111111111111";
const migration = "22222222-2222-4222-8222-222222222222";

function fixture({ cloud = true, failure } = {}) {
  const files = new Map(), calls = [];
  const api = {
    async upload(key, bytes, options) {
      calls.push({ action: "upload", key, options });
      if (failure) return { error: new Error("fixture storage error") };
      files.set(key, Buffer.from(bytes)); return { error: null };
    },
    async download(key) {
      calls.push({ action: "download", key });
      return failure || !files.has(key) ? { error: new Error("fixture unavailable") }
        : { data: new Blob([files.get(key)]), error: null };
    },
    async remove(keys) {
      calls.push({ action: "remove", keys });
      if (failure) return { error: new Error("fixture removal failure") };
      keys.forEach(key => files.delete(key)); return { error: null };
    },
  };
  return { files, calls, service: createRetainedArtifactStorage({ bucket, cloudEnabled: () => cloud, storage: () => api }) };
}

test("migrated reports and encrypted backups download exact private bytes and remove only their object", async () => {
  const { files, calls, service } = fixture();
  for (const [kind, fileName, bytes] of [["reports", "saved.xlsx", Buffer.from("PK-fixture")], ["backups", "saved.dump.enc", Buffer.from("EOPDBAK1-fixture")]]) {
    const object = `${kind}/migration-${migration}/${fileName}`;
    const storagePath = `supabase://${bucket}/${object}`;
    files.set(object, bytes);
    assert.deepEqual(await service.read(kind, storagePath, { id, fileName }), bytes);
    await service.remove(kind, storagePath, { id, fileName });
    assert.equal(files.has(object), false);
  }
  assert.equal(calls.filter(call => call.action === "download").length, 2);
});

test("cloud references reject other buckets, artifact kinds, filenames, traversal and encoded paths before storage access", async () => {
  const { service, calls } = fixture();
  const record = { id, fileName: "report.xlsx" };
  for (const value of [
    "supabase://other-bucket/reports/report.xlsx",
    `supabase://${bucket}/backups/report.xlsx`,
    `supabase://${bucket}/reports/other.xlsx`,
    `supabase://${bucket}/reports/../report.xlsx`,
    `supabase://${bucket}/reports/%2e%2e/report.xlsx`,
    `supabase://${bucket}/reports/report.xlsx?token=fixture`,
    `supabase://${bucket}/reports/arbitrary-folder/report.xlsx`,
  ]) {
    await assert.rejects(service.read("reports", value, record), { statusCode: 400 });
    await assert.rejects(service.remove("reports", value, record), { statusCode: 400 });
  }
  assert.deepEqual(calls, []);
});

test("new cloud files retain a record-specific name, correct type and no-overwrite uploads", async () => {
  const { service, calls, files } = fixture();
  const fileName = "payments.xlsx";
  const localPath = path.join(directory, `${id}-${fileName}`);
  const bytes = Buffer.from("PK-new-spreadsheet");
  await fs.writeFile(localPath, bytes);
  const storagePath = await service.store("reports", localPath, { id, fileName }, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.equal(storagePath, `supabase://${bucket}/reports/${id}-${fileName}`);
  assert.equal(calls[0].options.upsert, false);
  assert.equal(calls[0].options.contentType, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.deepEqual(files.get(`reports/${id}-${fileName}`), bytes);
});

test("local generation keeps its existing path without accessing cloud storage", async () => {
  const { service, calls } = fixture({ cloud: false });
  const localPath = path.join(directory, "local.dump.enc");
  assert.equal(await service.store("backups", localPath, { id, fileName: "local.dump.enc" }, "application/octet-stream"), localPath);
  assert.deepEqual(calls, []);
});

test("cloud upload, read and removal failures are reported to callers", async () => {
  const { service } = fixture({ failure: true });
  const fileName = "failure.xlsx", localPath = path.join(directory, fileName);
  await fs.writeFile(localPath, "fixture");
  await assert.rejects(service.store("reports", localPath, { id, fileName }, "application/pdf"), { statusCode: 503 });
  const storagePath = `supabase://${bucket}/reports/${fileName}`;
  await assert.rejects(service.read("reports", storagePath, { id, fileName }), { statusCode: 503 });
  await assert.rejects(service.remove("reports", storagePath, { id, fileName }), { statusCode: 503 });
});
