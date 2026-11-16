import fs from "node:fs/promises";
import { constants } from "node:fs";
import { hospitalBackupConfigFile, readHospitalBackupConfig } from "../src/services/hospitalBackupConfig.js";
import { createHospitalB2Store } from "../src/services/hospitalBackupB2.js";

try {
  const [file, ...extra] = process.argv.slice(2);
  if (extra.length) throw new Error("Usage: npm run backup:check -- [backup.env]");
  const config = await readHospitalBackupConfig(file || hospitalBackupConfigFile());
  const store = createHospitalB2Store(config.b2);
  try {
    await fs.access(config.localDirectory, constants.R_OK | constants.W_OK);
    const volume = await fs.statfs(config.localDirectory);
    const cloud = await store.readiness();
    console.log(JSON.stringify({ ready: cloud.ready, localDrive: { accessible: true,
      freeBytes: volume.bavail * volume.bsize }, cloud }, null, 2));
    if (!cloud.ready) process.exitCode = 1;
  } finally { store.close(); }
} catch (error) {
  console.error(error.code ?? "BACKUP_CONFIGURATION", error.message);
  process.exitCode = 1;
}
