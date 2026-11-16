import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { parse } from "dotenv";
import { authorizeHospitalB2Setup, configureHospitalB2Keys, hospitalBackupKeyCapabilities } from "../../src/services/hospitalBackupKeySetup.js";

test("key setup creates exact bucket restrictions and never persists the master credential", async t => {
  const parent = await fs.realpath(os.tmpdir());
  const root = await fs.mkdtemp(path.join(parent, "eopd-b2-key-setup-"));
  const configFile = path.join(root, "backup.env");
  const original = [
    "BACKUP_ENCRYPTION_KEY=preserve-the-existing-encryption-key",
    "BACKUP_LOCAL_DIRECTORY=D:/eOPDBackups",
    "B2_BUCKET=fixture-backups", "B2_PREFIX=hospital/",
    "B2_KEY_ID=old-writer", "B2_APPLICATION_KEY=old-writer-secret",
    "B2_RETENTION_KEY_ID=", "B2_RETENTION_APPLICATION_KEY=",
  ].join("\n") + "\n";
  await fs.writeFile(configFile, original);
  const config = { bucket: "fixture-backups", prefix: "hospital/",
    endpoint: "https://s3.us-east-005.backblazeb2.com" };
  const created = [], deleted = [];
  let failRetention = false;
  let changeFile = false;
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const method = new URL(input).pathname.split("/").at(-1);
    if (method === "b2_authorize_account") return Response.json({
      accountId: "fixture-account", authorizationToken: "master-session",
      apiInfo: { storageApi: { apiUrl: "https://api005.backblazeb2.com",
        s3ApiUrl: config.endpoint, allowed: { capabilities: [
          "writeKeys", "deleteKeys", "listBuckets", "readBucketRetentions",
        ] } } },
    });
    const body = JSON.parse(options.body);
    assert.equal(options.headers.Authorization, "master-session");
    if (method === "b2_list_buckets") {
      assert.equal(body.bucketName, config.bucket);
      return Response.json({ buckets: [{ bucketName: config.bucket, bucketId: "fixture-bucket", bucketType: "allPrivate" }] });
    }
    if (method === "b2_delete_key") { deleted.push(body.applicationKeyId); return Response.json({}); }
    assert.equal(method, "b2_create_key");
    assert.deepEqual(body.bucketIds, ["fixture-bucket"]);
    assert.equal(body.namePrefix, "hospital/");
    const role = body.capabilities.includes("writeFiles") ? "upload" : "retention";
    assert.deepEqual(body.capabilities, hospitalBackupKeyCapabilities[role]);
    assert.match(body.keyName, /^eOpdBackup(Upload|Retention)\d+$/);
    if (role === "retention" && failRetention) return Response.json({}, { status: 503 });
    const id = "created-" + created.length;
    created.push(id);
    if (changeFile && role === "retention") await fs.appendFile(configFile, "# concurrent operator edit\n");
    return Response.json({ ...body, applicationKeyId: id, applicationKey: "secret-" + id });
  });
  try {
    const session = await authorizeHospitalB2Setup(config, { accessKeyId: "master-id", secretAccessKey: "master-secret" });
    const args = { session, config, configFile };
    await assert.rejects(configureHospitalB2Keys({ ...args, confirm: "cancel" }), /cancelled/);
    assert.equal(created.length, 0);
    const first = await configureHospitalB2Keys({ ...args, confirm: "CREATE BACKUP KEYS" });
    assert.equal(first.configured, true);
    const savedText = await fs.readFile(configFile, "utf8");
    const saved = parse(savedText);
    assert.equal(saved.BACKUP_ENCRYPTION_KEY, "preserve-the-existing-encryption-key");
    assert.equal(saved.B2_KEY_ID, "created-0");
    assert.equal(saved.B2_APPLICATION_KEY, "secret-created-0");
    assert.equal(saved.B2_RETENTION_KEY_ID, "created-1");
    assert.equal(saved.B2_RETENTION_APPLICATION_KEY, "secret-created-1");
    assert(!savedText.includes("master-secret"));
    assert(!savedText.includes("master-session"));
    assert.deepEqual(deleted, [], "Pre-existing keys are never revoked by setup");
    failRetention = true;
    await assert.rejects(configureHospitalB2Keys({ ...args, confirm: "CREATE BACKUP KEYS" }), /Backblaze rejected/);
    assert.deepEqual(deleted, ["created-2"]);
    assert.equal(await fs.readFile(configFile, "utf8"), savedText);
    failRetention = false; changeFile = true;
    await assert.rejects(configureHospitalB2Keys({ ...args, confirm: "CREATE BACKUP KEYS" }), /changed during setup/);
    assert.deepEqual(deleted, ["created-2", "created-3", "created-4"]);
    assert.equal(await fs.readFile(configFile, "utf8"), savedText + "# concurrent operator edit\n");
  } finally {
    const resolved = await fs.realpath(root);
    assert.equal(path.dirname(resolved), parent);
    assert(path.basename(resolved).startsWith("eopd-b2-key-setup-"));
    await fs.rm(resolved, { recursive: true, force: true });
  }
});
