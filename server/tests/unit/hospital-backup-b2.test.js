import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createHospitalB2Store } from "../../src/services/hospitalBackupB2.js";
import { keptHospitalBackupIds } from "../../src/services/hospitalBackupPolicy.js";
import { newHospitalBackupId } from "../../src/services/hospitalBackupService.js";

test("retention keeps recent, daily, monthly and last verified copies", () => {
  const now = new Date("2026-11-15T12:00:00Z");
  const copies = Object.entries({
    mostRecent: "2026-11-15T11:00:00Z",
    secondRecent: "2026-11-15T10:00:00Z",
    daily: "2026-11-06T11:00:00Z",
    redundantDaily: "2026-11-06T10:00:00Z",
    monthly: "2026-10-04T11:00:00Z",
    redundantMonthly: "2026-10-03T11:00:00Z",
    monthlySeptember: "2026-09-01T11:00:00Z",
    monthlyAugust: "2026-08-01T11:00:00Z",
    expired: "2026-07-31T11:00:00Z",
  }).map(([snapshotId, date]) => ({ snapshotId, capturedAt: new Date(date) }));
  assert.deepEqual(keptHospitalBackupIds(copies, now), new Set([
    "mostRecent", "secondRecent", "daily", "monthly", "monthlySeptember", "monthlyAugust",
  ]));
  assert.deepEqual(keptHospitalBackupIds([copies.at(-1)], now), new Set(["expired"]));
});

test("Backblaze commits only a verified set and preserves locked versions during retention", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "hospital-b2-test-"));
  const config = {
    bucket: "fixture-backups",
    endpoint: "https://s3.us-east-005.backblazeb2.com",
    region: "us-east-005",
    prefix: "hospital/",
    snapshotPrefix: "hospital/snapshots/",
    upload: { accessKeyId: "upload-fixture", secretAccessKey: "synthetic-upload" },
    retention: { accessKeyId: "retention-fixture", secretAccessKey: "synthetic-retention" },
  };
  const now = new Date("2026-11-15T12:00:00Z");
  const snapshotId = newHospitalBackupId(now);
  const prefix = config.snapshotPrefix + snapshotId + "/";
  const files = [];
  const uploaded = new Map();
  const writes = [];
  const removals = [];
  let badScope = true;
  let interrupted = true;
  let versions = [];

  t.mock.method(globalThis, "fetch", async (url, options) => {
    const method = new URL(url).pathname.split("/").at(-1);
    const authorization = options.headers.Authorization;
    if (method === "b2_authorize_account") {
      const key = Buffer.from(authorization.slice("Basic ".length), "base64").toString().split(":")[0];
      const retention = key === config.retention.accessKeyId;
      const capabilities = ["listBuckets", "listFiles", ...(retention
        ? ["deleteFiles", "readFileRetentions", "readFileLegalHolds"]
        : ["readFiles", "writeFiles", "deleteFiles", "writeBuckets"])];
      return Response.json({
        accountId: "mock-account",
        authorizationToken: retention ? "retention-token" : "upload-token",
        apiInfo: { storageApi: {
          apiUrl: "https://api005.backblazeb2.com", s3ApiUrl: config.endpoint,
          allowed: { buckets: [{ id: "fixture-bucket", name: config.bucket }], namePrefix: badScope ? "other/" : config.prefix, capabilities },
        } },
      });
    }
    if (method === "b2_list_buckets") return Response.json({ buckets: [{ bucketType: "allPrivate" }] });
    assert.equal(authorization, "retention-token");
    const input = JSON.parse(options.body);
    if (method === "b2_list_file_versions") {
      assert.equal(input.prefix, prefix);
      return Response.json({ files: versions });
    }
    assert.equal(method, "b2_delete_file_version");
    assert.equal(input.bypassGovernance, undefined);
    removals.push(input.fileName);
    return Response.json({});
  });
  t.mock.method(S3Client.prototype, "send", async command => {
    const key = command.input.Key;
    if (command instanceof GetObjectCommand) {
      if (!uploaded.has(key)) throw Object.assign(new Error("Missing object"), { name: "NoSuchKey" });
      const content = uploaded.get(key);
      return { Body: Readable.from([content]), ContentLength: content.length };
    }
    assert(command instanceof PutObjectCommand);
    const content = Buffer.concat(await Array.fromAsync(command.input.Body));
    if (interrupted && key.endsWith("/manifest.enc")) {
      interrupted = false;
      throw new Error("Simulated network interruption");
    }
    uploaded.set(key, content);
    writes.push(key);
    return {};
  });

  const store = createHospitalB2Store(config);
  try {
    for (const name of ["database.enc", "manifest.enc", "catalog.json"]) {
      const content = Buffer.from("fixture " + name);
      await fs.writeFile(path.join(directory, name), content);
      files.push({ name, size: content.length, sha256: createHash("sha256").update(content).digest("hex") });
    }
    const snapshot = { directory, catalog: { snapshotId }, files };
    await assert.rejects(() => store.publish(snapshot), { code: "B2_KEY_SCOPE" });
    assert.equal(writes.length, 0);
    badScope = false;
    await assert.rejects(() => store.publish(snapshot), /network interruption/);
    assert.deepEqual(writes, [prefix + "database.enc"]);
    assert(!uploaded.has(prefix + "catalog.json"));
    await store.publish(snapshot);
    await store.publish(snapshot);
    assert.deepEqual(writes, files.map(file => prefix + file.name));
    uploaded.set(prefix + "database.enc", Buffer.alloc(files[0].size));
    await assert.rejects(() => store.publish(snapshot), { code: "B2_INTEGRITY" });
    assert.equal(writes.length, files.length);

    versions = files.map((file, index) => ({
      action: "upload", fileName: prefix + file.name, fileId: "version-" + index,
      uploadTimestamp: now.getTime() - 100,
      fileRetention: { isClientAuthorizedToRead: true, value: null },
      legalHold: { isClientAuthorizedToRead: true, value: null },
    }));
    versions[0].fileRetention.value = { mode: "compliance", retainUntilTimestamp: now.getTime() + 1000 };
    assert.equal(await store.prune(snapshotId, now), false);
    assert.deepEqual(removals, []);
    versions[0].fileRetention.value = null;
    versions[1].legalHold.value = "on";
    assert.equal(await store.prune(snapshotId, now), false);
    versions[1].legalHold.value = null;
    assert.equal(await store.prune(snapshotId, now, { incomplete: true }), false);
    assert.deepEqual(removals, []);
    assert.equal(await store.prune(snapshotId, now), true);
    assert.equal(removals[0], prefix + "catalog.json");
    assert.equal(removals.length, files.length);
  } finally {
    store.close();
    for (const file of files) await fs.unlink(path.join(directory, file.name));
    await fs.rmdir(directory);
  }
});
