import { z } from "zod";
import { requestAuditContext } from "../services/auditService.js";
import {
  createDoctorConcern, listDoctorConcerns, listPatientDoctorConcerns,
  removeDoctorConcern, updateDoctorConcern,
} from "../services/doctorConcernService.js";

const idParams = z.object({ id: z.uuid() });

export async function getManagedConcerns(req, res) {
  res.json({ concerns: await listDoctorConcerns(req.auth.userId) });
}

export async function createManagedConcern(req, res) {
  const concern = await createDoctorConcern(requestAuditContext(req), req.body);
  res.status(201).json({ concern });
}

export async function updateManagedConcern(req, res) {
  const { id } = idParams.parse(req.params);
  const concern = await updateDoctorConcern(requestAuditContext(req), id, req.body);
  res.json({ concern });
}

export async function removeManagedConcern(req, res) {
  const { id } = idParams.parse(req.params);
  await removeDoctorConcern(requestAuditContext(req), id);
  res.json({ message: "Concern removed." });
}

export async function getPatientDoctorConcerns(req, res) {
  const { id } = idParams.parse(req.params);
  res.json({ concerns: await listPatientDoctorConcerns(req.auth.userId, id) });
}
