// Run on the hospital server with access to the protected backup configuration.
const [action, configFile, ...extra] = process.argv.slice(2);
if (!["status", "recover"].includes(action) || extra.length) {
  console.error("Usage: npm run backup:recover -- <status|recover> [backup.env]");
  process.exitCode = 1;
} else {
  if (configFile) process.env.EOPD_HOSPITAL_BACKUP_CONFIG = configFile;
  let prisma;
  try {
    ({ prisma } = await import("../src/config/prisma.js"));
    const { recoverInterruptedHospitalRestore, hospitalRestoreStatus } = await import("../src/services/hospitalRestoreService.js");
    if (action === "recover") await recoverInterruptedHospitalRestore();
    const state = await hospitalRestoreStatus();
    console.log(JSON.stringify({
      phase: state.phase, active: state.active, restoreId: state.restoreId, snapshotId: state.snapshotId,
      successful: state.successful, canReopen: state.canReopen, canRollback: state.canRollback,
    }, null, 2));
    if (state.phase === "RECOVERY_REQUIRED") process.exitCode = 1;
  } catch {
    console.error("Hospital recovery could not complete. Check PostgreSQL, the protected recovery journal and backup key.");
    process.exitCode = 1;
  } finally {
    await prisma?.$disconnect();
  }
}
