import { changeDoctorSpecialization, listDoctorSpecializations } from "../services/doctorSpecializationService.js";
import { requestAuditContext } from "../services/auditService.js";

export async function getSpecializations(_req, res) {
  res.json({ specializations: await listDoctorSpecializations() });
}

export async function addSpecialization(req, res) {
  const specializations = await changeDoctorSpecialization(requestAuditContext(req), req.body?.name, "add");
  res.status(201).json({ specializations });
}

export async function removeSpecialization(req, res) {
  const specializations = await changeDoctorSpecialization(requestAuditContext(req), req.params.name, "remove");
  res.json({ specializations });
}
