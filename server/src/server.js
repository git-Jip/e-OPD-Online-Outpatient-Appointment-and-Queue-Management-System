import { app } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./config/prisma.js";
import { ensureSystemRoles } from "./services/roleService.js";

async function startServer() {
  await ensureSystemRoles();

  const server = app.listen(env.PORT, () => {
    console.log(`e-OPD API is running at http://localhost:${env.PORT}`);
  });

  const shutDown = async () => {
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
