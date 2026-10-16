import { AppError } from "../common/utils/AppError.js";
import { clerkSyncSchema } from "../common/validators/authSchemas.js";
import { markClerkSyncStage } from "./clerkSyncTrace.js";

export function createClerkSyncHandler({
  isConfigured,
  getSessionAuth,
  fetchClerkUser,
  syncUser,
  getMfaState,
}) {
  return async function clerkSync(req, res) {
    markClerkSyncStage(req, "session");
    if (!isConfigured()) {
      throw new AppError("Clerk authentication is not configured.", 503);
    }

    if (!req.headers.authorization?.startsWith("Bearer ")) {
      throw new AppError("Clerk authentication is required.", 401);
    }

    const clerkAuth = getSessionAuth(req, {
      acceptsToken: "session_token",
    });
    const { isAuthenticated, userId } = clerkAuth;

    if (!isAuthenticated || !userId) {
      throw new AppError("Clerk authentication is required.", 401);
    }

    markClerkSyncStage(req, "clerk-user");
    const clerkUser = await fetchClerkUser(userId);
    markClerkSyncStage(req, "input");
    const input = clerkSyncSchema.parse(req.body);
    const result = await syncUser(clerkUser, {
      mode: input.mode,
      onStage: (stage) => markClerkSyncStage(req, stage),
    });
    markClerkSyncStage(req, "mfa");
    const mfa = getMfaState({
      auth: clerkAuth,
      role: result.user.role,
      totpEnabled: clerkUser.totpEnabled,
    });

    markClerkSyncStage(req, "response");
    res.json({
      message: "Clerk sign-in successful.",
      ...result,
      user: {
        ...result.user,
        mfa,
      },
    });
  };
}
