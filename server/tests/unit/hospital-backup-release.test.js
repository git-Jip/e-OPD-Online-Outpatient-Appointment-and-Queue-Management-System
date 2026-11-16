import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import { S3Client } from "@aws-sdk/client-s3";
import { createHospitalB2Store, hospitalBackupKeyCapabilities } from "../../src/services/hospitalBackupB2.js";
import { newHospitalBackupId } from "../../src/services/hospitalBackupService.js";

test("release refuses broad keys, unknown locks and partially protected snapshots", async t => {
  const parent = await fs.realpath(os.tmpdir());
  const root = await fs.mkdtemp(path.join(parent, "eopd-backup-release-"));
  const now = Date.now();
  const snapshotId = newHospitalBackupId(new Date(now));
  const config = {
    bucket: "fixture-release", endpoint: "https://s3.us-east-005.backblazeb2.com", region: "us-east-005",
    prefix: "hospital/", snapshotPrefix: "hospital/snapshots/",
    upload: { accessKeyId: "writer", secretAccessKey: "fixture-writer-secret" },
    retention: { accessKeyId: "retention", secretAccessKey: "fixture-retention-secret" },
  };
  const prefix = config.snapshotPrefix + snapshotId + "/";
  const objects = new Map();
  let broadWriter = false, readable = false, protectedCount = 0;
  let puts = 0;
  const files = [];
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const method = new URL(input).pathname.split("/").at(-1);
    if (method === "b2_authorize_account") {
      const role = Buffer.from(options.headers.Authorization.slice(6), "base64").toString().startsWith("writer:") ? "upload" : "retention";
      return Response.json({ accountId: "fixture-account", authorizationToken: role, apiInfo: { storageApi: {
        apiUrl: "https://api005.backblazeb2.com", s3ApiUrl: config.endpoint,
        allowed: { buckets: [{ id: "fixture-bucket", name: config.bucket }], namePrefix: config.prefix,
          capabilities: [...hospitalBackupKeyCapabilities[role], ...(role === "upload" && broadWriter ? ["deleteFiles"] : [])] },
      } } });
    }
    if (method === "b2_list_buckets") return Response.json({ buckets: [{ bucketType: "allPrivate",
      fileLockConfiguration: { isClientAuthorizedToRead: readable, value: readable ? {
        isFileLockEnabled: true, defaultRetention: { mode: "compliance", period: { duration: 7, unit: "days" } },
      } : null },
    }] });
    assert.equal(method, "b2_list_file_versions");
    assert.equal(JSON.parse(options.body).prefix, prefix);
    return Response.json({ files: files.map((file, index) => ({
      fileName: prefix + file.name, fileId: "version-" + index, action: "upload",
      fileRetention: { isClientAuthorizedToRead: readable, value: readable && index < protectedCount
        ? { mode: "compliance", retainUntilTimestamp: now + 7 * 86400000 + 60000 } : null },
      legalHold: { isClientAuthorizedToRead: readable, value: null },
    })) });
  });
  t.mock.method(S3Client.prototype, "send", async command => {
    const key = command.input.Key;
    if (command.constructor.name === "GetObjectCommand") {
      const bytes = objects.get(key);
      if (!bytes) throw Object.assign(new Error("Missing fixture object"), { name: "NoSuchKey" });
      return { Body: Readable.from([bytes]), ContentLength: bytes.length };
    }
    assert.equal(command.constructor.name, "PutObjectCommand");
    const bytes = Buffer.concat(await Array.fromAsync(command.input.Body));
    assert.equal(command.input.ContentMD5, createHash("md5").update(bytes).digest("base64"),
      "Object Lock uploads must provide the checksum required by the provider");
    objects.set(key, bytes);
    puts++;
    return {};
  });
  const strict = createHospitalB2Store(config, { requireProtection: true });
  try {
    for (const name of ["database.enc", "manifest.enc", "catalog.json"]) {
      const bytes = Buffer.from("encrypted fixture " + name);
      await fs.writeFile(path.join(root, name), bytes);
      files.push({ name, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
    }
    const snapshot = { directory: root, files, catalog: { snapshotId, createdAt: new Date(now).toISOString() } };
    assert((await strict.readiness()).issues.includes("B2_LOCK_METADATA"));
    readable = true;
    assert.equal((await strict.readiness()).ready, true);
    protectedCount = 2;
    await assert.rejects(strict.publish(snapshot), { code: "B2_PROTECTION" });
    const partial = await strict.retentionStatus(snapshotId);
    assert.equal(partial.state, "LOCKED");
    assert.equal(partial.fullyProtected, false);
    assert.equal(partial.protectedFiles, 2);
    protectedCount = 3;
    await strict.publish(snapshot);
    assert.equal(puts, 3, "A retry verifies existing files without uploading duplicates");
    assert.equal((await strict.retentionStatus(snapshotId)).fullyProtected, true);
    broadWriter = true;
    const broad = createHospitalB2Store(config, { requireProtection: true });
    try {
      assert((await broad.readiness()).issues.includes("B2_UPLOAD_PRIVILEGES"));
      await assert.rejects(broad.publish(snapshot), { code: "B2_KEY_SCOPE" });
      assert.equal(puts, 3);
    } finally { broad.close(); }
    const missing = createHospitalB2Store({ ...config, retention: undefined });
    try {
      assert((await missing.readiness()).issues.includes("B2_RETENTION_CONFIG"));
    } finally { missing.close(); }
  } finally {
    strict.close();
    const resolved = await fs.realpath(root);
    assert.equal(path.dirname(resolved), parent);
    assert(path.basename(resolved).startsWith("eopd-backup-release-"));
    await fs.rm(resolved, { recursive: true, force: true });
  }
});
