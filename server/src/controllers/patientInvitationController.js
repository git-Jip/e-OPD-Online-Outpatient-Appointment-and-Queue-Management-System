import { z } from "zod";
import { requestAuditContext } from "../services/auditService.js";
import { activatePatientInvitation } from "../services/patientInvitationActivationService.js";

const activationSchema = z.object({}).strict();

export async function activateInvitation(req, res) {
  activationSchema.parse(req.body ?? {});
  res.json(await activatePatientInvitation({
    ...requestAuditContext(req),
    authUserId: req.auth.authUserId,
    authSessionId: req.auth.authSessionId,
  }));
}
