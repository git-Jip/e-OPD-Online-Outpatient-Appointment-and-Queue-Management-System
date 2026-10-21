import { prisma } from "../src/config/prisma.js";
import { copySharedPricesToDoctor } from "../src/services/doctorPriceRuleService.js";
import { doctorRoster } from "./fixtures/doctor-roster.js";

try {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Demo doctor roster seeding is only available outside production.");
  }
  const role = await prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } });
  let created = 0;
  for (const { email, ...profile } of doctorRoster) {
    const added = await prisma.$transaction(async (transaction) => {
      const existing = await transaction.user.findUnique({
        where: { email }, include: { doctor: true, role: true },
      });
      if (existing) {
        if (!existing.isDemo || existing.firebaseUid || existing.role.code !== "DOCTOR" || !existing.doctor) {
          throw new Error(`Refusing to modify a non-demo roster account: ${email}`);
        }
        return false;
      }
      const user = await transaction.user.create({
        data: {
          email,
          roleId: role.id,
          isDemo: true,
          termsAcceptedAt: new Date(),
          termsVersion: "DEMO-ROSTER",
          doctor: { create: {
            ...profile,
            bio: "Demo roster record. Contact and license details are placeholders.",
          } },
        },
        include: { doctor: true },
      });
      await copySharedPricesToDoctor(transaction, user.doctor.id);
      return true;
    });
    if (added) created += 1;
  }
  console.log(`Doctor roster: ${created} created, ${doctorRoster.length - created} already present and preserved.`);
} finally {
  await prisma.$disconnect();
}
