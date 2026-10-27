import { AppError } from "../common/utils/AppError.js";
import { prisma } from "../config/prisma.js";
import { getSupabaseAuthAdmin, supabaseIdentityId } from "../security/supabaseIdentity.js";

async function updateSupabasePassword(authUserId, password) {
  return getSupabaseAuthAdmin().auth.admin.updateUserById(authUserId, { password });
}

export async function createInvitedPersonnelPassword(auth, password, {
  database = prisma,
  setAuthPassword = updateSupabasePassword,
} = {}) {
  const user = await database.user.findUnique({
    where: { id: auth.userId },
    select: {
      id: true, email: true, firebaseUid: true, status: true,
      personnelPasswordSetupRequired: true,
      role: { select: { code: true, isActive: true } },
    },
  });
  const verifiedEmail = auth.authIdentityEmailConfirmedAt &&
    typeof auth.authIdentityEmail === "string" &&
    auth.authIdentityEmail.trim().toLowerCase();
  if (!user || user.status !== "ACTIVE" || !user.role.isActive ||
      user.role.code === "PATIENT" || user.firebaseUid !== supabaseIdentityId(auth.authUserId) ||
      !verifiedEmail || user.email.trim().toLowerCase() !== verifiedEmail) {
    throw new AppError("This invitation does not belong to an active personnel account.", 403);
  }
  if (!user.personnelPasswordSetupRequired) {
    throw new AppError("This personnel account has already completed password setup.", 409);
  }

  const claimedAt = new Date();
  const staleBefore = new Date(claimedAt.getTime() - 15 * 60_000);
  const claim = await database.user.updateMany({
    where: {
      id: user.id,
      firebaseUid: user.firebaseUid,
      status: "ACTIVE",
      personnelPasswordSetupRequired: true,
      OR: [
        { personnelPasswordSetupClaimedAt: null },
        { personnelPasswordSetupClaimedAt: { lt: staleBefore } },
      ],
    },
    data: { personnelPasswordSetupClaimedAt: claimedAt },
  });
  if (!claim.count) {
    throw new AppError("Password setup is already in progress. Wait a moment and try again.", 409);
  }

  // The server updates the exact verified Supabase identity before releasing
  // the local access gate; a browser cannot claim that it set a password.
  try {
    let providerResult;
    try {
      providerResult = await setAuthPassword(auth.authUserId, password);
    } catch {
      throw new AppError("Password setup is temporarily unavailable. Please try again.", 502);
    }
    const error = providerResult?.error;
    if (!providerResult) {
      throw new AppError("Password setup is temporarily unavailable. Please try again.", 502);
    }
    if (error) {
      throw new AppError(
        error.status >= 400 && error.status < 500
          ? "The password does not meet the account password requirements."
          : "Password setup is temporarily unavailable. Please try again.",
        error.status >= 400 && error.status < 500 ? 400 : 502,
      );
    }

    const updated = await database.user.updateMany({
      where: {
        id: user.id,
        firebaseUid: user.firebaseUid,
        status: "ACTIVE",
        personnelPasswordSetupRequired: true,
        personnelPasswordSetupClaimedAt: claimedAt,
      },
      data: {
        personnelPasswordSetupRequired: false,
        personnelPasswordSetupClaimedAt: null,
      },
    });
    if (!updated.count) {
      throw new AppError("Password setup changed while being completed. Contact an administrator.", 409);
    }
  } finally {
    // A provider failure or interrupted database write must be retryable. The
    // owner-only predicate cannot release a newer request's claim.
    await database.user.updateMany({
      where: {
        id: user.id,
        personnelPasswordSetupRequired: true,
        personnelPasswordSetupClaimedAt: claimedAt,
      },
      data: { personnelPasswordSetupClaimedAt: null },
    }).catch(() => {});
  }
}
