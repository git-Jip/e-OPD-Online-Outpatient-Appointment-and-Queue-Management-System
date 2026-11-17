import { createServer } from "node:http";
import { app } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./config/prisma.js";
import { ensureSystemRoles } from "./services/roleService.js";
import { backfillMissingDoctorPrices } from "./services/doctorPriceRuleService.js";
import { expirePastAppointments } from "./services/appointmentExpiryService.js";
import { autoCloseEndedQueueSessions } from "./services/queueSessionClosureService.js";
import { startOffsiteBackupScheduler } from "./services/offsiteBackupScheduler.js";
import { startHospitalBackupScheduler } from "./services/hospitalBackupScheduler.js";
import { recoverInterruptedHospitalRestore } from "./services/hospitalRestoreService.js";
import { runHospitalSystemTask } from "./services/hospitalRecoveryState.js";
import { startAdminNotificationScheduler } from "./services/adminNotificationScheduler.js";
import { startDoctorPictureCleanup } from "./services/doctorPictureCleanup.js";
import { reconcilePaidMedicalRequests } from "./services/medicalRequestService.js";
import { attachRealtime, publishDataChanged } from "./realtime.js";
import {
  failStaleProcessingSms,
  startSmsDispatcher,
} from "./services/smsService.js";

async function startServer() {
  if (env.EOPD_MIGRATION_STAGING === "enabled") {
    throw new Error("Migration staging requires npm run start:migration; ordinary startup jobs are prohibited.");
  }
  await recoverInterruptedHospitalRestore();
  await runHospitalSystemTask(async () => {
    await ensureSystemRoles();
    await backfillMissingDoctorPrices();
    await expirePastAppointments();
    await autoCloseEndedQueueSessions({ skipAppointmentSweep: true });
    await failStaleProcessingSms();
    await reconcilePaidMedicalRequests();
  });
  const stopSmsDispatcher = startSmsDispatcher();
  const stopOffsiteBackupScheduler = startOffsiteBackupScheduler();
  const stopHospitalBackupScheduler = startHospitalBackupScheduler();
  const stopAdminNotificationScheduler = startAdminNotificationScheduler();
  const stopPictureCleanup = startDoctorPictureCleanup();

  let clinicLifecycleRunning = false;
  const clinicLifecycleTimer = setInterval(async () => {
    if (clinicLifecycleRunning) return;
    clinicLifecycleRunning = true;
    try {
      await runHospitalSystemTask(async () => {
        const now = new Date();
        await expirePastAppointments({ now });
        const closedCount = await autoCloseEndedQueueSessions({
          now,
          skipAppointmentSweep: true,
        });
        const releasedCount = await reconcilePaidMedicalRequests();
        if (closedCount > 0 || releasedCount > 0) publishDataChanged();
      });
    } catch (error) {
      console.error("Unable to resolve ended clinic visits.", error);
    } finally {
      clinicLifecycleRunning = false;
    }
  }, 60 * 1000);
  clinicLifecycleTimer.unref();

  const server = createServer(app);
  const io = attachRealtime(server);
  server.listen(env.PORT, () => {
    console.log(`e-OPD API is running at http://localhost:${env.PORT}`);
  });

  const shutDown = async () => {
    clearInterval(clinicLifecycleTimer);
    stopSmsDispatcher();
    stopOffsiteBackupScheduler();
    stopHospitalBackupScheduler();
    stopAdminNotificationScheduler();
    stopPictureCleanup();
    io.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  };

  process.on("SIGINT", shutDown);
  process.on("SIGTERM", shutDown);
}

startServer().catch(async (error) => {
  console.error("Unable to start the e-OPD API.", error);
  await prisma.$disconnect();
  process.exit(1);
});
