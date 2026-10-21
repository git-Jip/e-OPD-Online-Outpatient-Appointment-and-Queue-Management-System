import { createServer } from "node:http";
import { app } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./config/prisma.js";
import { ensureSystemRoles } from "./services/roleService.js";
import { backfillMissingDoctorPrices } from "./services/doctorPriceRuleService.js";
import { expirePastAppointments } from "./services/appointmentExpiryService.js";
import { autoCloseEndedQueueSessions } from "./services/queueSessionClosureService.js";
import { startOffsiteBackupScheduler } from "./services/offsiteBackupScheduler.js";
import { startAdminNotificationScheduler } from "./services/adminNotificationScheduler.js";
import { attachRealtime, publishDataChanged } from "./realtime.js";
import {
  failStaleProcessingSms,
  startSmsDispatcher,
} from "./services/smsService.js";

async function startServer() {
  if (process.env.EOPD_DEFENSE_PREVIEW === "1") {
    const { checkDefenseDatabase } = await import("../scripts/check-defense-database.js");
    console.log(JSON.stringify(await checkDefenseDatabase(process.env)));
  }
  await ensureSystemRoles();
  await backfillMissingDoctorPrices();
  await expirePastAppointments();
  await autoCloseEndedQueueSessions();
  await failStaleProcessingSms();
  const stopSmsDispatcher = startSmsDispatcher();
  const stopOffsiteBackupScheduler = startOffsiteBackupScheduler();
  const stopAdminNotificationScheduler = startAdminNotificationScheduler();

  const appointmentExpiryTimer = setInterval(() => {
    expirePastAppointments()
      .then((count) => {
        if (count > 0) publishDataChanged();
      })
      .catch((error) => {
        console.error("Unable to expire past appointments.", error);
      });
  }, 60 * 60 * 1000);
  appointmentExpiryTimer.unref();

  const queueSessionClosureTimer = setInterval(() => {
    autoCloseEndedQueueSessions()
      .then((count) => {
        if (count > 0) publishDataChanged();
      })
      .catch((error) => {
        console.error("Unable to close ended queue sessions.", error);
      });
  }, 60 * 1000);
  queueSessionClosureTimer.unref();

  const server = createServer(app);
  const io = attachRealtime(server);
  server.listen(env.PORT, () => {
    console.log(`e-OPD API is running at http://localhost:${env.PORT}`);
  });

  const shutDown = async () => {
    clearInterval(appointmentExpiryTimer);
    clearInterval(queueSessionClosureTimer);
    stopSmsDispatcher();
    stopOffsiteBackupScheduler();
    stopAdminNotificationScheduler();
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
