import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectVersionsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { env } from "../config/env.js";

const bucket = "eopd-bbhmc-production-backups-2026";
const endpoint = "https://s3.us-east-005.backblazeb2.com";
const snapshotPrefix = "production/snapshots/";
// Leave headroom below the account's 10 GB no-charge storage cap.
const maximumStoredBytes = 8_000_000_000;
const retentionMs = 7 * 24 * 60 * 60 * 1000;
const incompleteGraceMs = 24 * 60 * 60 * 1000;

let client;

function storeClient() {
  if (!env.B2_KEY_ID || !env.B2_APPLICATION_KEY) {
    throw new Error("Offsite backup credentials are missing.");
  }
  client ??= new S3Client({
    endpoint,
    region: "us-east-005",
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: {
      accessKeyId: env.B2_KEY_ID,
      secretAccessKey: env.B2_APPLICATION_KEY,
    },
    maxAttempts: 3,
  });
  return client;
}

export function snapshotObjectKey(snapshotId, name) {
  if (!/^[0-9TZ-]{20,35}-[a-f0-9]{32}$/.test(snapshotId)) {
    throw new Error("Invalid offsite snapshot ID.");
  }
  if (!/^(database|manifest|medical-[a-f0-9]{32}|picture-[a-f0-9]{32})\.enc$/.test(name)) {
    throw new Error("Invalid offsite backup object name.");
  }
  return `${snapshotPrefix}${snapshotId}/${name}`;
}

export async function putSnapshotFile(key, filePath) {
  if (!key.startsWith(snapshotPrefix)) throw new Error("Invalid backup prefix.");
  const stat = await fs.stat(filePath);
  const usedBytes = await listStoredBytes();
  if (usedBytes + stat.size > maximumStoredBytes) {
    const error = new Error("Offsite backup storage budget reached.");
    error.code = "B2_STORAGE_BUDGET";
    throw error;
  }
  await storeClient().send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: createReadStream(filePath),
      ContentLength: stat.size,
      ContentType: "application/octet-stream",
    }),
  );
  const head = await storeClient().send(
    new HeadObjectCommand({ Bucket: bucket, Key: key }),
  );
  if (head.ContentLength !== stat.size) {
    throw new Error("Offsite backup upload length mismatch.");
  }
}

export async function listStoredBytes() {
  const versions = await listVersions(snapshotPrefix);
  return versions.reduce((total, version) => total + (version.Size ?? 0), 0);
}

async function listVersions(prefix) {
  let keyMarker;
  let versionIdMarker;
  const versions = [];
  let hasMore = true;
  while (hasMore) {
    const page = await storeClient().send(new ListObjectVersionsCommand({
      Bucket: bucket,
      Prefix: prefix,
      KeyMarker: keyMarker,
      VersionIdMarker: versionIdMarker,
    }));
    versions.push(...(page.Versions ?? []), ...(page.DeleteMarkers ?? []));
    hasMore = Boolean(page.IsTruncated);
    if (hasMore && (!page.NextKeyMarker || (page.NextKeyMarker === keyMarker && page.NextVersionIdMarker === versionIdMarker))) {
      throw new Error("Offsite backup storage listing did not advance.");
    }
    keyMarker = page.NextKeyMarker;
    versionIdMarker = page.NextVersionIdMarker;
  }
  return versions;
}

export async function ensureSnapshotCapacity(requiredBytes) {
  if (!Number.isSafeInteger(requiredBytes) || requiredBytes < 0) {
    throw new Error("Offsite backup size estimate is invalid.");
  }
  if (await listStoredBytes() + requiredBytes > maximumStoredBytes) {
    const error = new Error("Offsite backup storage budget reached.");
    error.code = "B2_STORAGE_BUDGET";
    throw error;
  }
}

export async function removeSnapshot(snapshotId) {
  const prefix = snapshotObjectKey(snapshotId, "manifest.enc").slice(0, -"manifest.enc".length);
  const versions = await listVersions(prefix);
  // Remove the completion marker before its data so readers do not select a partial snapshot.
  versions.sort((a, b) => Number(b.Key?.endsWith("/manifest.enc")) - Number(a.Key?.endsWith("/manifest.enc")));
  for (const version of versions) {
    if (!version.Key?.startsWith(prefix) || !version.VersionId) {
      throw new Error("Offsite backup version listing is invalid.");
    }
    await storeClient().send(new DeleteObjectCommand({
      Bucket: bucket,
      Key: version.Key,
      VersionId: version.VersionId,
    }));
  }
}

export async function retireOldSnapshots() {
  const manifests = await listSnapshotManifests();
  const now = Date.now();
  for (const manifest of manifests.slice(1)) {
    if (now - manifest.completedAt.getTime() >= retentionMs) {
      await removeSnapshot(manifest.key.split("/").at(-2));
    }
  }
  const completedIds = new Set(manifests.map((item) => item.key.split("/").at(-2)));
  const incomplete = new Map();
  for (const version of await listVersions(snapshotPrefix)) {
    const snapshotId = version.Key?.slice(snapshotPrefix.length).split("/")[0];
    if (!snapshotId || completedIds.has(snapshotId) || !version.LastModified) continue;
    const uploadedAt = version.LastModified.getTime();
    incomplete.set(snapshotId, Math.max(incomplete.get(snapshotId) ?? 0, uploadedAt));
  }
  for (const [snapshotId, uploadedAt] of incomplete) {
    if (now - uploadedAt >= incompleteGraceMs) {
      await removeSnapshot(snapshotId);
    }
  }
}

export async function getSnapshotFile(key, destinationPath) {
  if (!key.startsWith(snapshotPrefix)) throw new Error("Invalid backup prefix.");
  const response = await storeClient().send(
    new GetObjectCommand({ Bucket: bucket, Key: key }),
  );
  if (!response.Body) throw new Error("Offsite backup object is empty.");
  try {
    await pipeline(
      response.Body,
      createWriteStream(destinationPath, { flags: "wx", mode: 0o600 }),
    );
  } catch (error) {
    await fs.unlink(destinationPath).catch(() => {});
    throw error;
  }
}

export async function listSnapshotManifests() {
  const result = [];
  let continuationToken;
  do {
    const page = await storeClient().send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: snapshotPrefix,
        ContinuationToken: continuationToken,
      }),
    );
    for (const object of page.Contents ?? []) {
      if (object.Key?.endsWith("/manifest.enc") && object.LastModified) {
        result.push({ key: object.Key, completedAt: object.LastModified });
      }
    }
    continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (continuationToken);
  return result.sort((a, b) => b.completedAt - a.completedAt);
}

export const offsiteBackupBucket = bucket;
