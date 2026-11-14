import { z } from "zod";
import { requestAuditContext } from "../services/auditService.js";
import { doctorModuleIdSchema } from "../common/validators/doctorModuleSchemas.js";
import { getOwnedDoctorPicture, getVisibleDoctorPicture, removeDoctorPicture, saveDoctorPicture } from "../services/doctorPictureService.js";

const revisionSchema = z.coerce.number().int().min(0).max(2147483646);
function revisionHeader(req) {
  return revisionSchema.parse(z.string().regex(/^\d+$/).parse(req.get("X-Picture-Revision")));
}

export async function getProfilePicture(req, res) {
  res.set("Cache-Control", "private, no-store");
  res.json(await getOwnedDoctorPicture(req.auth.userId));
}

export async function saveProfilePicture(req, res) {
  const revision = revisionHeader(req);
  res.set("Cache-Control", "private, no-store");
  res.json(await saveDoctorPicture(requestAuditContext(req), req.file, revision));
}

export async function removeProfilePicture(req, res) {
  res.set("Cache-Control", "private, no-store");
  res.json(await removeDoctorPicture(requestAuditContext(req), revisionHeader(req)));
}

export async function viewProfilePicture(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const { revision } = z.object({ revision: revisionSchema.optional() }).parse(req.query);
  res.set("Cache-Control", "private, no-store");
  res.json(await getVisibleDoctorPicture(req.auth, id, revision));
}
