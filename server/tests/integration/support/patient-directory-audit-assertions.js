import assert from "node:assert/strict";
import { prisma } from "../../../src/config/prisma.js";

export async function assertRestoredOnce(patientId) {
  const archive = await prisma.archive.findFirstOrThrow({
    where: { entityType: "PATIENT", entityId: patientId },
  });
  assert.ok(archive.restoredAt, "active work restores the patient");
  const audits = await prisma.auditTrail.findMany({
    where: { action: "PATIENT_RESTORED", entityId: patientId },
  });
  assert.equal(audits.length, 1);
  assert.equal(audits[0].newValues.automatic, true);
}
