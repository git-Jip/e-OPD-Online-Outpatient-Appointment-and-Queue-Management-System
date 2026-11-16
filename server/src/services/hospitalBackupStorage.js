import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import {
  createHospitalBackup,
  isHospitalBackupId,
  verifiedHospitalBackupFiles,
} from "./hospitalBackupService.js";

export const hospitalBackupCatalogName = "catalog.json";

export async function backupFileMatches(stream, file) {
  const hash = createHash("sha256");
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    hash.update(chunk);
  }
  return size === file.size && hash.digest("hex") === file.sha256;
}

async function status(target) {
  try {
    return await fs.lstat(target);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function managedDirectory(root, name) {
  if (path.basename(name) !== name) throw new Error("Invalid backup directory name.");
  const directory = path.join(root, name);
  const info = await status(directory);
  if (!info) return null;
  if (!info.isDirectory() || path.dirname(await fs.realpath(directory)) !== root) {
    throw new Error("The backup directory is outside its configured destination.");
  }
  return directory;
}

async function flatSnapshotEntries(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  if (entries.some(entry => !entry.isFile() ||
      (entry.name !== hospitalBackupCatalogName && !/^[a-z][a-z0-9-]*\.enc$/.test(entry.name)))) {
    throw new Error("The backup directory contains unmanaged entries.");
  }
  return entries;
}

async function removeFlatSnapshot(root, name) {
  const directory = await managedDirectory(root, name);
  if (!directory) return;
  const entries = await flatSnapshotEntries(directory);
  for (const entry of entries) await fs.unlink(path.join(directory, entry.name));
  await fs.rmdir(directory);
}

export async function prepareHospitalSnapshot(spool, key, snapshotId, { create = true } = {}) {
  if (!isHospitalBackupId(snapshotId)) throw new Error("Invalid backup identifier.");
  await fs.mkdir(spool, { recursive: true, mode: 0o700 });
  const root = await fs.realpath(spool);
  if (!await managedDirectory(root, snapshotId)) {
    if (!create) throw new Error("The staged copy of this backup is missing.");
    await removeFlatSnapshot(root, ".partial-" + snapshotId);
    await createHospitalBackup(root, key, { snapshotId });
  }
  const directory = await managedDirectory(root, snapshotId);
  const snapshot = await verifiedHospitalBackupFiles(directory, key);
  if (snapshot.catalog.snapshotId !== snapshotId) throw new Error("The source backup has the wrong identifier.");
  return { directory, ...snapshot };
}

async function verifyLocalFiles(directory, files) {
  for (const file of files) {
    const target = path.join(directory, file.name);
    if (!(await fs.lstat(target)).isFile() || !await backupFileMatches(createReadStream(target), file)) {
      throw new Error("A copied backup file failed its checksum.");
    }
  }
}

export async function publishLocalHospitalSnapshot(destination, snapshot) {
  const root = await fs.realpath(destination);
  const spoolRoot = path.dirname(snapshot.directory);
  const toSpool = path.relative(root, spoolRoot);
  const toDestination = path.relative(spoolRoot, root);
  const within = relative => relative === "" || (!path.isAbsolute(relative) && !relative.startsWith(".." + path.sep) && relative !== "..");
  if (within(toSpool) || within(toDestination)) {
    throw new Error("Local backup storage must be separate from the working directory.");
  }
  const snapshotId = snapshot.catalog.snapshotId;
  if (!isHospitalBackupId(snapshotId)) throw new Error("Invalid backup identifier.");
  const published = await managedDirectory(root, snapshotId);
  if (published) {
    await verifyLocalFiles(published, snapshot.files);
    return;
  }

  const stagingName = ".incoming-" + snapshotId;
  await removeFlatSnapshot(root, stagingName);
  const staging = path.join(root, stagingName);
  await fs.mkdir(staging, { mode: 0o700 });
  for (const file of snapshot.files) {
    const target = path.join(staging, file.name);
    await fs.copyFile(path.join(snapshot.directory, file.name), target, constants.COPYFILE_EXCL);
    const handle = await fs.open(target, "r+");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  }
  await verifyLocalFiles(staging, snapshot.files);
  await fs.rename(await managedDirectory(root, stagingName), path.join(root, snapshotId));
}

export async function discardOlderHospitalSpool(spool, currentId, { includeCurrent = false } = {}) {
  if (!isHospitalBackupId(currentId)) throw new Error("Invalid backup identifier.");
  const root = await fs.realpath(spool);
  for (const name of await fs.readdir(root)) {
    const id = name.startsWith(".partial-") ? name.slice(".partial-".length) : name;
    if (isHospitalBackupId(id) && (id < currentId || (includeCurrent && id === currentId))) {
      await removeFlatSnapshot(root, name);
    }
  }
}

export async function localHospitalBackupBytes(destination) {
  const root = await fs.realpath(destination);
  let bytes = 0n;
  for (const name of await fs.readdir(root)) {
    const id = name.replace(/^\.(?:incoming|retiring)-/, "");
    if (!isHospitalBackupId(id)) continue;
    const directory = await managedDirectory(root, name);
    if (!directory) continue;
    for (const file of await flatSnapshotEntries(directory)) {
      bytes += (await fs.stat(path.join(directory, file.name), { bigint: true })).size;
    }
  }
  return bytes;
}

export async function pruneLocalHospitalSnapshot(destination, snapshotId, { incomplete = false } = {}) {
  if (!isHospitalBackupId(snapshotId)) throw new Error("Invalid backup identifier.");
  const root = await fs.realpath(destination);
  const published = await managedDirectory(root, snapshotId);
  const retiringName = ".retiring-" + snapshotId;
  if (published && incomplete) return false;
  if (published) {
    await flatSnapshotEntries(published);
    const catalog = JSON.parse(await fs.readFile(path.join(published, hospitalBackupCatalogName), "utf8"));
    if (catalog.snapshotId !== snapshotId) throw new Error("The local backup catalog does not match the tracked copy.");
    if (await managedDirectory(root, retiringName)) throw new Error("Local retention found a conflicting directory.");
    await fs.rename(published, path.join(root, retiringName));
  }
  await removeFlatSnapshot(root, retiringName);
  await removeFlatSnapshot(root, ".incoming-" + snapshotId);
  return true;
}
