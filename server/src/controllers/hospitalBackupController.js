import { hospitalBackupQuerySchema, hospitalRehearsalSchema, hospitalSnapshotParamSchema,
  hospitalProductionRestoreSchema, hospitalRecoveryDecisionSchema } from "../common/validators/adminSchemas.js";
import { requestAuditContext } from "../services/auditService.js";
import {
  getHospitalSnapshotRetention, listHospitalBackupRegister,
  startHospitalBackup, startHospitalRestoreTest, startHospitalProductionRestore,
} from "../services/hospitalBackupAdminService.js";
import { finishHospitalRecovery, hospitalRestoreStatus } from "../services/hospitalRestoreService.js";

export async function getHospitalBackups(req, res) {
  res.json(await listHospitalBackupRegister(hospitalBackupQuerySchema.parse(req.query)));
}

export async function makeHospitalBackup(req, res) {
  res.status(202).json({ operation: await startHospitalBackup(requestAuditContext(req)) });
}

export async function retryHospitalBackup(req, res) {
  const { snapshotId } = hospitalSnapshotParamSchema.parse(req.params);
  res.status(202).json({ operation: await startHospitalBackup(requestAuditContext(req), snapshotId) });
}

export async function testHospitalRestore(req, res) {
  const { snapshotId } = hospitalSnapshotParamSchema.parse(req.params);
  const { source } = hospitalRehearsalSchema.parse(req.body);
  res.status(202).json({ operation: await startHospitalRestoreTest(requestAuditContext(req), snapshotId, source) });
}

export async function getHospitalBackupRetention(req, res) {
  const { snapshotId } = hospitalSnapshotParamSchema.parse(req.params);
  res.json(await getHospitalSnapshotRetention(snapshotId));
}

export async function beginHospitalRestore(req, res) {
  const { snapshotId } = hospitalSnapshotParamSchema.parse(req.params);
  const { source, confirmation } = hospitalProductionRestoreSchema.parse(req.body);
  res.status(202).json({ operation: await startHospitalProductionRestore(requestAuditContext(req), snapshotId, source, confirmation) });
}

export async function getHospitalRecoveryStatus(_req, res) {
  res.json(await hospitalRestoreStatus());
}

export async function decideHospitalRecovery(req, res) {
  res.json(await finishHospitalRecovery(requestAuditContext(req), hospitalRecoveryDecisionSchema.parse(req.body)));
}
