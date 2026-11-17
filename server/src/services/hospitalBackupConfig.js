import fs from "node:fs/promises";
import path from "node:path";
import { parse } from "dotenv";
import { env } from "../config/env.js";

export function hospitalBackupConfigFile() {
  return env.EOPD_HOSPITAL_BACKUP_CONFIG ||
    (process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "e-OPD", "backup", "backup.env"));
}

export async function readHospitalBackupConfig(file = hospitalBackupConfigFile()) {
  if (!file) throw new Error("Hospital backup configuration is missing.");
  const location = await fs.realpath(file);
  const values = parse(await fs.readFile(location));
  const {
    BACKUP_LOCAL_DIRECTORY: localDirectory, BACKUP_ENCRYPTION_KEY: key,
    B2_BUCKET: bucket, B2_ENDPOINT: endpoint, B2_REGION: region, B2_PREFIX: prefix,
    B2_KEY_ID: accessKeyId, B2_APPLICATION_KEY: secretAccessKey,
    B2_RETENTION_KEY_ID: retentionKeyId, B2_RETENTION_APPLICATION_KEY: retentionSecret,
    B2_RESTORE_KEY_ID: restoreKeyId, B2_RESTORE_APPLICATION_KEY: restoreSecret,
  } = values;
  const snapshotPrefix = values.B2_SNAPSHOT_PREFIX || (prefix && prefix + "snapshots/");
  if (!path.isAbsolute(localDirectory ?? "") || !key || key.length < 32 ||
      !/^[a-z0-9][a-z0-9-]{4,61}[a-z0-9]$/.test(bucket ?? "") ||
      !/^[a-z0-9-]+$/.test(region ?? "") || endpoint !== "https://s3." + region + ".backblazeb2.com" ||
      !/^(?:[a-zA-Z0-9_-]+\/)+$/.test(prefix ?? "") || !accessKeyId || !secretAccessKey ||
      !/^(?:[a-zA-Z0-9_-]+\/)+$/.test(snapshotPrefix ?? "") || !snapshotPrefix.startsWith(prefix) || snapshotPrefix === prefix ||
      Boolean(retentionKeyId) !== Boolean(retentionSecret) || retentionKeyId === accessKeyId ||
      Boolean(restoreKeyId) !== Boolean(restoreSecret)) {
    throw new Error("Hospital backup configuration is incomplete.");
  }
  return {
    localDirectory, spool: path.join(path.dirname(location), "scheduled-snapshots"),
    reportDirectory: path.join(path.dirname(location), "rehearsals"), key,
    b2: {
      bucket, endpoint, region, prefix, snapshotPrefix,
      upload: { accessKeyId, secretAccessKey },
      retention: retentionKeyId ? { accessKeyId: retentionKeyId, secretAccessKey: retentionSecret } : undefined,
      restore: restoreKeyId ? { accessKeyId: restoreKeyId, secretAccessKey: restoreSecret } : undefined,
    },
  };
}
