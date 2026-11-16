import { createReadStream, createWriteStream } from "node:fs";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { addAbortSignal } from "node:stream";
import { pipeline } from "node:stream/promises";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { isHospitalBackupId, readHospitalBackupManifest, verifyHospitalBackup } from "./hospitalBackupService.js";
import { backupFileMatches, hospitalBackupCatalogName } from "./hospitalBackupStorage.js";

const requestTimeout = 20_000;
const transferTimeout = 5 * 60 * 1000;
export const hospitalBackupKeyCapabilities = Object.freeze({
  upload: ["listBuckets", "listFiles", "readFiles", "writeFiles",
    "readBucketRetentions", "readFileRetentions", "readFileLegalHolds"],
  retention: ["listBuckets", "listFiles", "deleteFiles",
    "readBucketRetentions", "readFileRetentions", "readFileLegalHolds"],
});
function exactCapabilities(capabilities, role) {
  const expected = hospitalBackupKeyCapabilities[role];
  return capabilities.length === expected.length && expected.every(item => capabilities.includes(item));
}
async function uploadContentMd5(file) {
  const hash = createHash("md5");
  for await (const bytes of createReadStream(file)) hash.update(bytes);
  return hash.digest("base64");
}
function failure(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

export async function hospitalB2Request(url, headers, body) {
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { ...headers, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body && JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(requestTimeout),
  });
  if (!response.ok) throw failure("B2_REQUEST_FAILED", "Backblaze rejected a backup request.");
  return response.json();
}

export function hospitalB2Method(session, method, body) {
  return hospitalB2Request(new URL("/b2api/v4/" + method, session.apiUrl), {
    Authorization: session.token,
  }, body);
}

async function authorize(config, credentials, role) {
  const { accessKeyId, secretAccessKey } = credentials;
  const basic = Buffer.from(accessKeyId + ":" + secretAccessKey).toString("base64");
  const account = await hospitalB2Request("https://api.backblazeb2.com/b2api/v4/b2_authorize_account", {
    Authorization: "Basic " + basic,
  });
  const storage = account.apiInfo?.storageApi;
  const scope = storage?.allowed;
  const bucket = scope?.buckets?.[0];
  const permissions = new Set(scope?.capabilities);
  const requirements = {
    upload: ["listBuckets", "listFiles", "readFiles", "writeFiles"],
    restore: ["listBuckets", "listFiles", "readFiles"],
    inspect: ["listBuckets", "listFiles"],
    retention: ["listBuckets", "listFiles", "deleteFiles", "readFileRetentions", "readFileLegalHolds"],
  };
  const required = requirements[role];
  if (scope?.buckets?.length !== 1 || bucket?.name !== config.bucket || !bucket.id ||
      ![config.prefix, config.snapshotPrefix].includes(scope.namePrefix) ||
      !required.every(capability => permissions.has(capability)) ||
      storage.s3ApiUrl?.replace(/\/$/, "") !== config.endpoint ||
      !/^https:\/\/api[0-9]+\.backblazeb2\.com\/?$/.test(storage.apiUrl ?? "")) {
    throw failure("B2_KEY_SCOPE", "The Backblaze key does not match the required backup access.");
  }
  const session = { token: account.authorizationToken, apiUrl: storage.apiUrl, bucketId: bucket.id };
  const listing = await hospitalB2Method(session, "b2_list_buckets", {
    accountId: account.accountId, bucketId: bucket.id,
  });
  if (listing.buckets?.length !== 1 || listing.buckets[0].bucketType !== "allPrivate") {
    throw failure("B2_BUCKET_PRIVACY", "The Backblaze backup bucket must be private.");
  }
  return { ...session, capabilities: [...permissions], bucket: listing.buckets[0] };
}

async function* listVersions(session, prefix) {
  let cursor = {};
  for (;;) {
    const page = await hospitalB2Method(session, "b2_list_file_versions", {
      bucketId: session.bucketId, prefix, maxFileCount: 1000, ...cursor,
    });
    if (!Array.isArray(page.files)) throw failure("B2_VERSION_LIST", "The backup version listing is invalid.");
    for (const file of page.files) {
      if (!file.fileName?.startsWith(prefix) || !file.fileId) {
        throw failure("B2_VERSION_LIST", "The backup version listing contains an unexpected object.");
      }
      yield file;
    }
    if (!page.nextFileName && !page.nextFileId) return;
    if (!page.nextFileName || !page.nextFileId ||
        (page.nextFileName === cursor.startFileName && page.nextFileId === cursor.startFileId)) {
      throw failure("B2_VERSION_LIST", "The backup version listing did not advance.");
    }
    cursor = { startFileName: page.nextFileName, startFileId: page.nextFileId };
  }
}

function canRemove(file, now) {
  if (file.action === "hide") return true;
  if (file.action !== "upload" || file.fileRetention?.isClientAuthorizedToRead !== true ||
      file.legalHold?.isClientAuthorizedToRead !== true ||
      ![null, "off"].includes(file.legalHold.value) || file.fileRetention.value === undefined) return false;
  const retention = file.fileRetention.value;
  if (retention === null || (retention.mode === null && retention.retainUntilTimestamp === null)) return true;
  const until = Number(retention.retainUntilTimestamp);
  return ["governance", "compliance"].includes(retention.mode) && until > 0 && until <= now.getTime();
}

export function createHospitalB2Store(config, { requireProtection = false } = {}) {
  let uploadSession;
  let retentionSession;
  let client;
  let restoreSession;
  let restoreClient;

  function storageClient(credentials) {
    return new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      credentials,
      forcePathStyle: true,
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      maxAttempts: 1,
    });
  }

  function snapshotPrefix(snapshotId) {
    if (!isHospitalBackupId(snapshotId)) throw new Error("Invalid hospital backup identifier.");
    return config.snapshotPrefix + snapshotId + "/";
  }

  async function checkObject(key, file) {
    const signal = AbortSignal.timeout(transferTimeout);
    let response;
    try {
      response = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }), { abortSignal: signal });
    } catch (error) {
      if (error.name === "NoSuchKey" || error.$metadata?.httpStatusCode === 404) return "missing";
      throw error;
    }
    if (!response.Body) return "invalid";
    if (response.ContentLength !== file.size) {
      response.Body.destroy();
      return "invalid";
    }
    return await backupFileMatches(addAbortSignal(signal, response.Body), file) ? "valid" : "invalid";
  }

  async function publish(snapshot) {
    uploadSession ??= await authorize(config, config.upload, "upload");
    if (requireProtection && !exactCapabilities(uploadSession.capabilities, "upload")) {
      throw failure("B2_KEY_SCOPE", "Scheduled backups require the restricted backup writer key.");
    }
    client ??= storageClient(config.upload);
    const prefix = snapshotPrefix(snapshot.catalog.snapshotId);
    const catalog = snapshot.files.find(file => file.name === hospitalBackupCatalogName);
    const published = await checkObject(prefix + catalog.name, catalog);
    if (published === "invalid") throw failure("B2_INTEGRITY", "An existing recovery catalog failed verification.");
    // A visible catalog is the commit marker. Recheck its files on retry without overwriting it.
    const components = snapshot.files.filter(file => file !== catalog);
    const files = published === "valid" ? components : [...components, catalog];
    for (const file of files) {
      const key = prefix + file.name;
      const state = file === catalog ? published : await checkObject(key, file);
      if (state === "valid") continue;
      if (published === "valid") throw failure("B2_INTEGRITY", "An already published backup failed verification.");
      // Object Lock requires an upload checksum, in addition to our archive SHA-256 checks.
      const contentMd5 = await uploadContentMd5(path.join(snapshot.directory, file.name));
      const signal = AbortSignal.timeout(transferTimeout);
      const body = createReadStream(path.join(snapshot.directory, file.name));
      try {
        await client.send(new PutObjectCommand({
          Bucket: config.bucket, Key: key, Body: body,
          ContentLength: file.size,
          ContentMD5: contentMd5,
          ContentType: "application/octet-stream",
        }), { abortSignal: signal });
      } finally {
        body.destroy();
      }
      if (await checkObject(key, file) !== "valid") {
        throw failure("B2_INTEGRITY", "An uploaded backup file failed its checksum.");
      }
    }
    if (requireProtection) {
      const protection = await retentionStatus(snapshot.catalog.snapshotId);
      const minimum = new Date(snapshot.catalog.createdAt).getTime() + 7 * 24 * 60 * 60 * 1000;
      if (!protection.fullyProtected || new Date(protection.protectedUntil).getTime() < minimum) {
        throw failure("B2_PROTECTION", "The offsite copy does not have complete seven-day compliance protection.");
      }
    }
  }

  async function storedBytes() {
    uploadSession ??= await authorize(config, config.upload, "upload");
    let bytes = 0n;
    for await (const file of listVersions(uploadSession, config.snapshotPrefix)) {
      bytes += BigInt(file.contentLength ?? 0);
    }
    return bytes;
  }

  async function download(snapshotId, directory, key) {
    const prefix = snapshotPrefix(snapshotId);
    const credentials = config.restore ?? config.upload;
    restoreSession ??= await authorize(config, credentials, "restore");
    restoreClient ??= storageClient(credentials);
    await fs.mkdir(directory, { mode: 0o700 });
    async function downloadFile(name, expectedSize) {
      const signal = AbortSignal.timeout(transferTimeout);
      const response = await restoreClient.send(new GetObjectCommand({
        Bucket: config.bucket, Key: prefix + name,
      }), { abortSignal: signal });
      if (!response.Body || (expectedSize != null && response.ContentLength !== expectedSize)) {
        response.Body?.destroy();
        throw failure("B2_INTEGRITY", "A backup component has an invalid download size.");
      }
      await pipeline(response.Body,
        createWriteStream(path.join(directory, name), { flags: "wx", mode: 0o600 }), { signal });
    }
    try {
      await downloadFile(hospitalBackupCatalogName);
      await downloadFile("manifest.enc");
      const manifest = await readHospitalBackupManifest(directory, key);
      if (manifest.snapshotId !== snapshotId) throw failure("B2_INTEGRITY", "The backup catalog has the wrong snapshot identifier.");
      for (const file of [manifest.database, ...manifest.documents, ...manifest.doctorPictures]) {
        await downloadFile(file.name, file.encryptedSize);
      }
      await verifyHospitalBackup(directory, key);
      return manifest;
    } catch (error) {
      for (const name of await fs.readdir(directory)) await fs.unlink(path.join(directory, name));
      await fs.rmdir(directory);
      throw error;
    }
  }

  async function prune(snapshotId, now, { incomplete = false, assertLease } = {}) {
    if (!config.retention) return false;
    retentionSession ??= await authorize(config, config.retention, "retention");
    const prefix = snapshotPrefix(snapshotId);
    const versions = [];
    for await (const file of listVersions(retentionSession, prefix)) versions.push(file);
    const catalogKey = prefix + hospitalBackupCatalogName;
    if ((incomplete && versions.some(file => file.fileName === catalogKey)) ||
        versions.some(file => !canRemove(file, now))) return false;

    // Older catalog versions go first so an earlier version cannot become visible.
    versions.sort((a, b) => Number(b.fileName === catalogKey) - Number(a.fileName === catalogKey) ||
      Number(a.uploadTimestamp) - Number(b.uploadTimestamp));
    for (const file of versions) {
      await assertLease?.();
      await hospitalB2Method(retentionSession, "b2_delete_file_version", {
        fileName: file.fileName, fileId: file.fileId,
      });
    }
    return true;
  }

  async function retentionStatus(snapshotId) {
    const credentials = config.retention ?? config.restore ?? config.upload;
    const session = await authorize(config, credentials, "inspect");
    let count = 0;
    let unknown = false;
    let legalHold = false;
    let lockedUntil = null;
    let protectedUntil = null;
    let uploadedFiles = 0;
    let protectedFiles = 0;
    for await (const file of listVersions(session, snapshotPrefix(snapshotId))) {
      count++;
      if (file.action === "hide") continue;
      uploadedFiles++;
      if (file.fileRetention?.isClientAuthorizedToRead !== true || file.legalHold?.isClientAuthorizedToRead !== true ||
          file.fileRetention.value === undefined || file.legalHold.value === undefined) {
        unknown = true;
        continue;
      }
      legalHold ||= file.legalHold.value === "on";
      const until = Number(file.fileRetention.value?.retainUntilTimestamp);
      if (until > Date.now()) lockedUntil = Math.max(lockedUntil ?? 0, until);
      if (file.fileRetention.value?.mode === "compliance" && until > Date.now()) {
        protectedFiles++;
        protectedUntil = Math.min(protectedUntil ?? until, until);
      }
    }
    return {
      state: !count ? "MISSING" : legalHold || lockedUntil ? "LOCKED" : unknown ? "UNKNOWN" : "UNLOCKED",
      legalHold, metadataComplete: !unknown, lockedUntil: lockedUntil ? new Date(lockedUntil).toISOString() : null,
      checkedAt: new Date().toISOString(),
      fullyProtected: !unknown && uploadedFiles > 0 && uploadedFiles === protectedFiles,
      uploadedFiles, protectedFiles, protectedUntil: protectedUntil ? new Date(protectedUntil).toISOString() : null,
    };
  }

  async function readiness() {
    const issues = [];
    const keys = {};
    let bucket;
    for (const role of ["upload", "retention"]) {
      if (!config[role]) {
        issues.push(role === "retention" ? "B2_RETENTION_CONFIG" : "B2_KEY_SCOPE");
        keys[role] = { configured: false, restricted: false };
        continue;
      }
      try {
        const session = await authorize(config, config[role], role);
        const expected = hospitalBackupKeyCapabilities[role];
        keys[role] = { configured: true, restricted: exactCapabilities(session.capabilities, role),
          missing: expected.filter(item => !session.capabilities.includes(item)),
          excess: session.capabilities.filter(item => !expected.includes(item)) };
        if (!keys[role].restricted) issues.push("B2_" + role.toUpperCase() + "_PRIVILEGES");
        if (session.bucket.fileLockConfiguration?.isClientAuthorizedToRead) bucket = session.bucket;
      } catch (error) {
        keys[role] = { configured: true, restricted: false };
        issues.push(error.code ?? "B2_REQUEST_FAILED");
      }
    }
    const lock = bucket?.fileLockConfiguration?.value;
    const protection = { readable: Boolean(bucket), enabled: lock?.isFileLockEnabled === true,
      mode: lock?.defaultRetention?.mode ?? null, period: lock?.defaultRetention?.period ?? null };
    if (!protection.readable) issues.push("B2_LOCK_METADATA");
    else if (!protection.enabled || protection.mode !== "compliance" || protection.period?.unit !== "days" || protection.period.duration !== 7) {
      issues.push("B2_DEFAULT_PROTECTION");
    }
    return { ready: issues.length === 0, issues: [...new Set(issues)], keys, protection };
  }

  return { publish, storedBytes, download, prune, retentionStatus, readiness, close: () => {
    client?.destroy();
    restoreClient?.destroy();
  } };
}
