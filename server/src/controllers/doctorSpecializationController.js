import {
  changeDoctorSpecialization,
  changeDoctorSubSpecialization,
  getDoctorSpecializationCatalog,
} from "../services/doctorSpecializationService.js";
import { requestAuditContext } from "../services/auditService.js";

export async function getSpecializations(_req, res) {
  res.json(await getDoctorSpecializationCatalog());
}

export async function addSpecialization(req, res) {
  await changeDoctorSpecialization(requestAuditContext(req), req.body?.name, "add");
  res.status(201).json(await getDoctorSpecializationCatalog());
}

export async function removeSpecialization(req, res) {
  await changeDoctorSpecialization(requestAuditContext(req), req.params.name, "remove");
  res.json(await getDoctorSpecializationCatalog());
}

export async function addSubSpecialization(req, res) {
  const catalog = await changeDoctorSubSpecialization(
    requestAuditContext(req), req.params.specialization, req.body?.name, "add",
  );
  res.status(201).json(catalog);
}

export async function removeSubSpecialization(req, res) {
  const catalog = await changeDoctorSubSpecialization(
    requestAuditContext(req), req.params.specialization, req.params.name, "remove",
  );
  res.json(catalog);
}
