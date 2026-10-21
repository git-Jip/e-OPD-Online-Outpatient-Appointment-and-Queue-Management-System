import { prisma } from "../src/config/prisma.js";
import { copySharedPricesToDoctor } from "../src/services/doctorPriceRuleService.js";
import { doctorRoster } from "./fixtures/doctor-roster.js";

try {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Demo doctor roster seeding is only available outside production.");
  }
  const role = await prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } });
  const demoBio = "Demo roster record. Contact and license details are placeholders.";
  const effectiveFrom = new Date("2026-10-21T00:00:00.000Z");
  let created = 0;
  let schedulesCreated = 0;
  for (const { email, schedules, scheduleNote, ...profile } of doctorRoster) {
    await prisma.$transaction(async (transaction) => {
      const existing = await transaction.user.findUnique({
        where: { email }, include: { doctor: true, role: true },
      });
      if (existing) {
        if (!existing.isDemo || existing.firebaseUid || existing.role.code !== "DOCTOR" || !existing.doctor) {
          throw new Error(`Refusing to modify a non-demo roster account: ${email}`);
        }
      }
      const user = existing ?? await transaction.user.create({
        data: {
          email,
          roleId: role.id,
          isDemo: true,
          termsAcceptedAt: new Date(),
          termsVersion: "DEMO-ROSTER",
          doctor: { create: {
            ...profile,
            bio: scheduleNote ? `${demoBio} ${scheduleNote}` : demoBio,
          } },
        },
        include: { doctor: true },
      });
      if (!existing) {
        await copySharedPricesToDoctor(transaction, user.doctor.id);
        created += 1;
      } else if (scheduleNote && user.doctor.bio === demoBio) {
        await transaction.doctor.update({
          where: { id: user.doctor.id }, data: { bio: `${demoBio} ${scheduleNote}` },
        });
      }

      // Populate empty demo calendars only. Re-running must preserve any
      // schedule changes already made by a doctor or secretary.
      const scheduleCount = await transaction.doctorSchedule.count({
        where: { doctorId: user.doctor.id },
      });
      if (scheduleCount === 0 && schedules.length > 0) {
        const added = await transaction.doctorSchedule.createMany({
          data: schedules.map((schedule) => ({
            ...schedule,
            doctorId: user.doctor.id,
            createdById: user.id,
            effectiveFrom,
            bookingMethod: "SCHEDULE",
            patientBookingOpensAt: "06:00",
            slotDurationMinutes: 30,
            maxPatients: 1,
          })),
          skipDuplicates: true,
        });
        schedulesCreated += added.count;
      }
    });
  }
  console.log(`Doctor roster: ${created} created, ${doctorRoster.length - created} already present and preserved.`);
  console.log(`Doctor schedules: ${schedulesCreated} added. Existing calendars preserved; unspecified hours remain closed.`);
} finally {
  await prisma.$disconnect();
}
