import { clearPatientSignupChoice } from "./patientSignupChoice.js";
import { clearPatientSignupDraft } from "./patientSignupDraft.js";
import { clearPatientSignupVerification } from "./patientSignupVerification.js";

const storageKey = "eopd_patient_invitation_setup";
const lifetimeMs = 30 * 60 * 1000;

// This remembers which invitation owns the setup screen. It grants no access
// to a hospital record; the server verifies the staff-issued invitation.
export function clearPatientInvitationSetup() {
  sessionStorage.removeItem(storageKey);
}

export function clearPatientInvitationSignupState() {
  clearPatientSignupDraft();
  clearPatientSignupChoice();
  clearPatientSignupVerification();
}

export function beginPatientInvitationSetup(user) {
  clearPatientInvitationSetup();
  if (!user?.id || !user.email) throw new Error("This invitation could not be verified. Open the latest invitation email again.");
  sessionStorage.setItem(storageKey, JSON.stringify({
    authUserId: user.id, email: user.email.trim().toLowerCase(), createdAt: Date.now(),
  }));
}

export function getPatientInvitationSetup(authUserId) {
  try {
    const invitation = JSON.parse(sessionStorage.getItem(storageKey));
    if (!invitation || typeof invitation.authUserId !== "string" || !invitation.authUserId ||
        typeof invitation.email !== "string" || !invitation.email ||
        !Number.isFinite(invitation.createdAt) || invitation.createdAt > Date.now() ||
        Date.now() - invitation.createdAt >= lifetimeMs) {
      clearPatientInvitationSetup();
      return null;
    }
    return !authUserId || invitation.authUserId === authUserId ? invitation : null;
  } catch {
    return null;
  }
}

export function rememberInvitedPatientAccount(authUserId, localUserId) {
  const invitation = getPatientInvitationSetup(authUserId);
  if (!invitation || (invitation.localUserId && invitation.localUserId !== localUserId)) {
    throw new Error("Your sign-in changed. Open the invitation email again.");
  }
  sessionStorage.setItem(storageKey, JSON.stringify({ ...invitation, localUserId }));
}

export function rememberPatientInvitationPasswordSaved(authUserId) {
  const invitation = getPatientInvitationSetup(authUserId);
  if (!invitation) throw new Error("Your sign-in changed. Open the invitation email again.");
  sessionStorage.setItem(storageKey, JSON.stringify({ ...invitation, passwordSaved: true }));
}
