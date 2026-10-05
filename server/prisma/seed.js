import { ensureSystemRoles } from "../src/services/roleService.js";
import { prisma } from "../src/config/prisma.js";

try {
  await ensureSystemRoles();
  console.log("System roles are ready.");
} finally {
  await prisma.$disconnect();
}
