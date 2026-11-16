import { prisma } from "../config/prisma.js";
import { deleteDoctorPicture, isDoctorPictureStorageConfigured } from "./doctorPictureStorage.js";
import { runHospitalSystemTask } from "./hospitalRecoveryState.js";

let running = false;

export async function cleanupDoctorPictures() {
  if (running || !isDoctorPictureStorageConfigured()) return;
  running = true;
  try {
    const pending = await prisma.doctorPictureCleanup.findMany({
      where: { notBefore: { lte: new Date() } }, orderBy: { notBefore: "asc" }, take: 20,
    });
    for (const row of pending) {
      try {
        const referenced = await prisma.doctor.findFirst({
          where: { profilePicture: { path: ["objectKey"], equals: row.objectKey } }, select: { id: true },
        });
        if (!referenced) await deleteDoctorPicture(row);
        await prisma.doctorPictureCleanup.deleteMany({ where: { id: row.id } });
      } catch {
        await prisma.doctorPictureCleanup.updateMany({
          where: { id: row.id }, data: { notBefore: new Date(Date.now() + 5 * 60 * 1000) },
        });
        console.error("Profile picture cleanup will retry.", { cleanupId: row.id });
      }
    }
  } finally {
    running = false;
  }
}

export function startDoctorPictureCleanup() {
  if (!isDoctorPictureStorageConfigured()) return () => {};
  const run = () => runHospitalSystemTask(() => cleanupDoctorPictures()).catch(() => console.error("Profile picture cleanup could not run."));
  const timer = setInterval(run, 60 * 1000);
  timer.unref();
  void run();
  return () => clearInterval(timer);
}
