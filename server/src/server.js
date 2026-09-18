import { app } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./config/prisma.js";
import { ensureSystemRoles } from "./services/roleService.js";
import { expirePastAppointments } from "./services/appointmentExpiryService.js";
import { autoCloseEndedQueueSessions } from "./services/queueSessionClosureService.js";

async function startServer() {
  await ensureSystemRoles();
  await expirePastAppointments();
  await autoCloseEndedQueueSessions();

  const appointmentExpiryTimer = setInterval(() => {
    expirePastAppointments().catch((error) => {
      console.error("Unable to expire past appointments.", error);
    });
  }, 60 * 60 * 1000);
  appointmentExpiryTimer.unref();

  const queueSessionClosureTimer = setInterval(() => {
    autoCloseEndedQueueSessions().catch((error) => {
      console.error("Unable to close ended queue sessions.", error);
    });
  }, 60 * 1000);
  queueSessionClosureTimer.unref();

  const server = app.listen(env.PORT, () => {
    console.log(`e-OPD API is running at http://localhost:${env.PORT}`);
  });

  const shutDown = async () => {
    clearInterval(appointmentExpiryTimer);
    clearInterval(queueSessionClosureTimer);
    server.close(async () => {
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
