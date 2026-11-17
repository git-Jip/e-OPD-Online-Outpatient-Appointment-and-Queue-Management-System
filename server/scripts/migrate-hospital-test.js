import path from "node:path";
import { readHospitalMigrationConfig, writeHospitalTestWorkerConfig } from "./lib/hospitalMigrationConfig.js";

let lease;
try {
  const [action = "--check", configuration, ...extra] = process.argv.slice(2);
  if (!["--check", "--apply"].includes(action) || extra.length) throw new Error("Use --check or --apply and an optional private migration.env path.");
  const file = configuration || path.join(process.env.LOCALAPPDATA, "e-OPD/migration/migration.env");
  const config = await readHospitalMigrationConfig(file);
  Object.assign(process.env, config.sourceEnvironment, { NODE_ENV: "development", EOPD_HOSPITAL_BACKUP_REMOTE: "disabled",
    EOPD_OFFSITE_BACKUP_RELEASE: "disabled" });
  const service = await import("../src/services/hospitalCloudMigration.js");
  if (action === "--check") {
    console.log(JSON.stringify(await service.checkEmptyHospitalTestProject(config), null, 2));
  } else {
    const { tryHospitalBackupLock } = await import("../src/services/hospitalBackupLock.js");
    lease = await tryHospitalBackupLock();
    if (!lease) throw new Error("Another hospital backup or recovery is running.");
    const result = await service.migrateHospitalToTestProject(config);
    const worker = result.successful ? await writeHospitalTestWorkerConfig(config) : undefined;
    console.log(JSON.stringify({ successful: result.successful, projectRef: result.projectRef, phase: result.phase,
      failurePhase: result.failurePhase, errorCode: result.errorCode, allTablesVerified: result.allTablesVerified,
      modules: result.modules, documents: result.documents, doctorPictures: result.doctorPictures,
      security: result.security, identitiesPreserved: result.identitiesPreserved,
      sourceChanged: result.sourceChanged, reportPath: result.reportPath, worker }, null, 2));
    if (!result.successful) process.exitCode = 1;
  }
} catch (error) {
  console.error("Hospital test migration stopped.", { category: error.code ?? error.name });
  process.exitCode = 1;
} finally {
  await lease?.release().catch(() => {});
}
