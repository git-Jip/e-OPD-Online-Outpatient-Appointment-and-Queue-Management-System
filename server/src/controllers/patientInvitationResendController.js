import rateLimit from "express-rate-limit";
import { resendPatientInvitationSchema, staffIdSchema } from "../common/validators/staffSchemas.js";
import { resolveClientOrigin } from "../config/allowedOrigin.js";
import { requestAuditContext } from "../services/auditService.js";
import { resendPatientInvitation } from "../services/patientInvitationResendService.js";
import { AppError } from "../common/utils/AppError.js";

const limiterOptions = { standardHeaders: "draft-8", legacyHeaders: false,
  message: { message: "Please wait before sending another invitation." } };

export const staffInvitationResendLimiter = rateLimit({
  ...limiterOptions, windowMs: 15 * 60 * 1000, limit: 10,
  keyGenerator: (req) => req.auth.userId,
});
export const patientInvitationResendLimiter = rateLimit({
  ...limiterOptions, windowMs: 60 * 1000, limit: 1,
  keyGenerator: (req) => req.params.id,
});

export async function resendInvitation(req, res) {
  const { id } = staffIdSchema.parse(req.params);
  const input = resendPatientInvitationSchema.parse(req.body);
  try {
    res.json(await resendPatientInvitation(requestAuditContext(req), id, resolveClientOrigin(req), { input }));
  } catch (error) {
    // This safe recovery flag tells the form the address was saved even when
    // delivery failed. Other server-error details remain hidden.
    if (error instanceof AppError && error.statusCode === 503 && error.details?.code === "INVITATION_EMAIL_SAVED") {
      return res.status(503).json({ message: error.message, details: { code: "INVITATION_EMAIL_SAVED" } });
    }
    throw error;
  }
}
