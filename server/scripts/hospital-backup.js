import fs from "node:fs/promises";
import path from "node:path";
import { parse } from "dotenv";
import {
  createHospitalBackup,
  listHospitalBackups,
  verifyHospitalBackup,
} from "../src/services/hospitalBackupService.js";
import { rehearseHospitalBackup } from "../src/services/hospitalBackupRehearsal.js";

try {
  const [action, directory, configuredKeyFile, ...extra] = process.argv.slice(2);
  if (!["create", "list", "verify", "rehearse", "rehearse-b2"].includes(action) || !directory || extra.length ||
      (action === "list" && configuredKeyFile)) {
    throw new Error("Usage: npm run backup:hospital -- <create|list|verify|rehearse|rehearse-b2> <directory-or-snapshot-id> [backup.env]");
  }

  if (action === "list") {
    console.log(JSON.stringify(await listHospitalBackups(directory), null, 2));
  } else {
    const keyFile = configuredKeyFile || (process.env.LOCALAPPDATA &&
      path.join(process.env.LOCALAPPDATA, "e-OPD", "backup", "backup.env"));
    if (!keyFile) throw new Error("Pass the path to the recovery backup.env file.");
    const backupConfig = parse(await fs.readFile(keyFile));
    const { BACKUP_ENCRYPTION_KEY: key } = backupConfig;
    if (!key || key.length < 32) throw new Error("The backup encryption key is missing or invalid.");

    if (action === "create") {
      console.log(JSON.stringify(await createHospitalBackup(directory, key), null, 2));
    } else if (action === "verify") {
      const manifest = await verifyHospitalBackup(directory, key);
      console.log(JSON.stringify({
        snapshotId: manifest.snapshotId,
        verified: true,
        documentCount: manifest.documents.length,
        doctorPictureCount: manifest.doctorPictures.length,
      }, null, 2));
    } else {
      const { env } = await import("../src/config/env.js");
      const maintenance = new URL(env.DATABASE_URL);
      maintenance.pathname = "/postgres";
      maintenance.search = "";
      maintenance.hash = "";
      const source = action === "rehearse" ? { type: "local", directory } : {
        type: "b2", snapshotId: directory, config: {
          bucket: backupConfig.B2_BUCKET,
          endpoint: backupConfig.B2_ENDPOINT,
          region: backupConfig.B2_REGION,
          prefix: backupConfig.B2_PREFIX,
          snapshotPrefix: backupConfig.B2_SNAPSHOT_PREFIX || backupConfig.B2_PREFIX + "snapshots/",
          restore: {
            accessKeyId: backupConfig.B2_RESTORE_KEY_ID || backupConfig.B2_KEY_ID,
            secretAccessKey: backupConfig.B2_RESTORE_APPLICATION_KEY || backupConfig.B2_APPLICATION_KEY,
          },
        },
      };
      const outcome = await rehearseHospitalBackup({
        source, key, maintenanceUrl: maintenance.toString(),
        reportDirectory: path.join(path.dirname(await fs.realpath(keyFile)), "rehearsals"),
      });
      console.log(JSON.stringify(outcome, null, 2));
      if (!outcome.successful) process.exitCode = 1;
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
