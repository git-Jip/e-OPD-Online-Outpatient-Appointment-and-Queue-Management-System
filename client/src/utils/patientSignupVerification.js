import { getPatientSignupDraft } from "./patientSignupDraft.js";

const storageKey = "eopd_patient_signup_verification";
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
    };
  } catch {
    clearPatientSignupVerification();
    return null;
  }
}

export function savePatientSignupVerification(email) {
  const draft = getPatientSignupDraft();
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!draft || normalizedEmail.length > 254 || !emailPattern.test(normalizedEmail)) {
    clearPatientSignupVerification();
    return null;
  }
  const pending = { email: normalizedEmail, requestedAt: Date.now(), draftCreatedAt: draft.createdAt };
  sessionStorage.setItem(storageKey, JSON.stringify(pending));
  return pending;
}
