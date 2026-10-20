import { z } from "zod";

export const offlineClinicReleaseSchema = z.enum(["disabled", "enabled"]).default("disabled");

export function isOfflineClinicReleaseEnabled(value = process.env.EOPD_OFFLINE_CLINIC_RELEASE) {
  return offlineClinicReleaseSchema.safeParse(value).data === "enabled";
}
