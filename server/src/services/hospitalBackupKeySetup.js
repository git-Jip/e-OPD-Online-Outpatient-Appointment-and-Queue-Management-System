import fs from "node:fs/promises";
import { parse } from "dotenv";
import { hospitalB2Method, hospitalB2Request, hospitalBackupKeyCapabilities } from "./hospitalBackupB2.js";
export { hospitalBackupKeyCapabilities } from "./hospitalBackupB2.js";

export async function authorizeHospitalB2Setup(config, credentials) {
  const encoded = Buffer.from(credentials.accessKeyId + ":" + credentials.secretAccessKey).toString("base64");
  const account = await hospitalB2Request("https://api.backblazeb2.com/b2api/v4/b2_authorize_account",
    { Authorization: "Basic " + encoded });
  const storage = account.apiInfo?.storageApi;
  const allowed = new Set(storage?.allowed?.capabilities);
  if (!["writeKeys", "deleteKeys", "listBuckets", "readBucketRetentions"].every(item => allowed.has(item)) ||
      storage.s3ApiUrl?.replace(/\/$/, "") !== config.endpoint ||
      !/^https:\/\/api[0-9]+\.backblazeb2\.com\/?$/.test(storage.apiUrl ?? "")) {
    throw new Error("Use the master key for the same Backblaze account and region as the configured backup bucket.");
  }
  const session = { accountId: account.accountId, apiUrl: storage.apiUrl, token: account.authorizationToken };
  const result = await hospitalB2Method(session, "b2_list_buckets", {
    accountId: account.accountId, bucketName: config.bucket,
  });
  if (result.buckets?.length !== 1 || result.buckets[0].bucketName !== config.bucket ||
      result.buckets[0].bucketType !== "allPrivate") {
    throw new Error("The configured private backup bucket could not be verified.");
  }
  return { ...session, bucket: result.buckets[0] };
}

function replaceValues(text, values) {
  const lines = text.split(/\r?\n/);
  const seen = new Set();
  const updated = lines.map(line => {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=/);
    if (!match || !(match[1] in values)) return line;
    seen.add(match[1]);
    return match[1] + "=" + JSON.stringify(values[match[1]]);
  });
  for (const [name, value] of Object.entries(values)) {
    if (!seen.has(name)) updated.push(name + "=" + JSON.stringify(value));
  }
  return updated.join("\n").replace(/\n*$/, "\n");
}

export async function configureHospitalB2Keys({ session, config, configFile, confirm }) {
  const target = await fs.realpath(configFile);
  const original = await fs.readFile(target, "utf8");
  const existing = parse(original);
  if (existing.B2_BUCKET !== config.bucket || existing.B2_PREFIX !== config.prefix) {
    throw new Error("The backup configuration changed. Restart setup.");
  }
  if (confirm !== "CREATE BACKUP KEYS") throw new Error("Setup cancelled. No keys were created.");
  const created = [];
  let committed = false;
  try {
    const keys = {};
    for (const role of ["upload", "retention"]) {
      const createdKey = await hospitalB2Method(session, "b2_create_key", {
        accountId: session.accountId, bucketIds: [session.bucket.bucketId],
        namePrefix: config.prefix, capabilities: hospitalBackupKeyCapabilities[role],
        keyName: (role === "upload" ? "eOpdBackupUpload" : "eOpdBackupRetention") + Date.now(),
      });
      if (createdKey.applicationKeyId) created.push(createdKey.applicationKeyId);
      if (!createdKey.applicationKeyId || !createdKey.applicationKey ||
          createdKey.bucketIds?.length !== 1 || createdKey.bucketIds[0] !== session.bucket.bucketId ||
          createdKey.namePrefix !== config.prefix || createdKey.capabilities?.length !== hospitalBackupKeyCapabilities[role].length ||
          !hospitalBackupKeyCapabilities[role].every(item => createdKey.capabilities.includes(item))) {
        throw new Error("Backblaze returned unexpected key restrictions. Existing configuration was preserved.");
      }
      keys[role] = { accessKeyId: createdKey.applicationKeyId, secretAccessKey: createdKey.applicationKey };
    }
    // Compare immediately before saving so a concurrent operator's edits cannot be overwritten.
    if (await fs.readFile(target, "utf8") !== original) throw new Error("The backup configuration changed during setup.");
    const pending = target + ".keySetup-" + process.pid + ".pending";
    try {
      await fs.writeFile(pending, replaceValues(original, {
        B2_KEY_ID: keys.upload.accessKeyId, B2_APPLICATION_KEY: keys.upload.secretAccessKey,
        B2_RETENTION_KEY_ID: keys.retention.accessKeyId, B2_RETENTION_APPLICATION_KEY: keys.retention.secretAccessKey,
      }), { flag: "wx", mode: 0o600, flush: true });
      await fs.rename(pending, target);
      committed = true;
    } finally { await fs.unlink(pending).catch(error => { if (error.code !== "ENOENT") throw error; }); }
    return { configured: true, bucket: config.bucket, prefix: config.prefix };
  } catch (error) {
    if (!committed) {
      for (const applicationKeyId of created) {
        try { await hospitalB2Method(session, "b2_delete_key", { applicationKeyId }); }
        catch { throw new Error("Setup failed and a newly created key could not be removed. Review the eOpdBackup keys in Backblaze."); }
      }
    }
    throw error;
  }
}
