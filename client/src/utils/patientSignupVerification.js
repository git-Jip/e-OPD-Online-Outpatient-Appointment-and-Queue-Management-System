import { getPatientSignupDraft } from "./patientSignupDraft.js";

const storageKey = "eopd_patient_signup_verification";
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isExistingSignupAccount(data, error) {
  if (error) {
    return error.code === "user_already_exists" || error.code === "email_exists"
      || /^(?:user already registered|a user with this email address has already been registered|email address is already in use)\.?$/i
        .test(error.message ?? "");
  }
  const user = data?.user;
  // Supabase masks confirmed duplicates with empty identities. Unconfirmed
  // invitations can also omit identities, but retain their authenticated role.
  return !data?.session && Array.isArray(user?.identities) && user.identities.length === 0
    && (!user.invited_at || user.role === "");
}

export function clearPatientSignupVerification() {
  sessionStorage.removeItem(storageKey);
}

export function getPatientSignupVerification() {
  const raw = sessionStorage.getItem(storageKey);
  if (!raw) return null;

  try {
    const pending = JSON.parse(raw);
    const draft = getPatientSignupDraft();
    if (!draft || !pending || typeof pending.email !== "string"
      || pending.email !== pending.email.trim().toLowerCase()
      || pending.email.length > 254 || !emailPattern.test(pending.email)
      || !Number.isFinite(pending.requestedAt) || pending.requestedAt > Date.now()
      || pending.requestedAt < draft.createdAt || pending.draftCreatedAt !== draft.createdAt) {
      clearPatientSignupVerification();
      return null;
    }
    return {
      email: pending.email,
      requestedAt: pending.requestedAt,
      draftCreatedAt: pending.draftCreatedAt,
      ...(pending.termsAccepted === true ? { termsAccepted: true } : {}),
    };
  } catch {
    clearPatientSignupVerification();
    return null;
  }
}

export function savePatientSignupVerification(email, termsAccepted = false) {
  const draft = getPatientSignupDraft();
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!draft || normalizedEmail.length > 254 || !emailPattern.test(normalizedEmail)) {
    clearPatientSignupVerification();
    return null;
  }
  const pending = {
    email: normalizedEmail,
    requestedAt: Date.now(),
    draftCreatedAt: draft.createdAt,
    ...(termsAccepted === true ? { termsAccepted: true } : {}),
  };
  sessionStorage.setItem(storageKey, JSON.stringify(pending));
  return pending;
}

export function updatePatientSignupVerificationConsent(email, termsAccepted) {
  const pending = getPatientSignupVerification();
  if (pending?.email !== email) return null;
  const updated = { ...pending, termsAccepted: termsAccepted === true };
  sessionStorage.setItem(storageKey, JSON.stringify(updated));
  return updated;
}
