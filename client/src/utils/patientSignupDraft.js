import { clearPatientSignupChoice } from "./patientSignupChoice.js";

const storageKey = "eopd_patient_signup_draft";
export const patientSignupDraftLifetimeMs = 30 * 60 * 1000;
let expiryTimer = null;

function scheduleDraftExpiry(createdAt) {
  if (expiryTimer !== null) window.clearTimeout(expiryTimer);
  const remaining = createdAt + patientSignupDraftLifetimeMs - Date.now();
  expiryTimer = window.setTimeout(() => {
    expiryTimer = null;
    getPatientSignupDraft();
  }, Math.max(0, remaining));
}

export function clearPatientSignupDraft() {
  if (expiryTimer !== null) window.clearTimeout(expiryTimer);
  expiryTimer = null;
  sessionStorage.removeItem(storageKey);
}

export function getPatientSignupDraft() {
  const raw = sessionStorage.getItem(storageKey);
  if (!raw) return null;

  try {
    const draft = JSON.parse(raw);
    if (
      !draft ||
      !["new", "old"].includes(draft.choice) ||
      !draft.details ||
      typeof draft.details !== "object" ||
      !Number.isFinite(draft.createdAt) ||
      Date.now() - draft.createdAt >= patientSignupDraftLifetimeMs ||
      Date.now() < draft.createdAt
    ) {
      clearPatientSignupDraft();
      clearPatientSignupChoice();
      return null;
    }
    if (expiryTimer === null) scheduleDraftExpiry(draft.createdAt);
    return draft;
  } catch {
    clearPatientSignupDraft();
    clearPatientSignupChoice();
    return null;
  }
}

export function savePatientSignupDraft(choice, details) {
  if (!["new", "old"].includes(choice)) return false;
  const createdAt = Date.now();
  sessionStorage.setItem(storageKey, JSON.stringify({
    choice,
    details,
    createdAt,
    boundUserId: null,
  }));
  scheduleDraftExpiry(createdAt);
  return true;
}

export function setPatientSignupDraftEmail(email) {
  const draft = getPatientSignupDraft();
  const intendedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!draft || intendedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(intendedEmail)) return false;
  sessionStorage.setItem(storageKey, JSON.stringify({ ...draft, intendedEmail }));
  return true;
}

export function startPatientSignupOAuth() {
  const draft = getPatientSignupDraft();
  if (!draft || draft.boundUserId || draft.recoveryUserId) return false;
  sessionStorage.setItem(storageKey, JSON.stringify({
    ...draft, intendedEmail: undefined, intendedAuthUserId: undefined, oauthStartedAt: Date.now(),
  }));
  return true;
}

export function bindPatientSignupOAuth(authUser, isSignupCallback) {
  const draft = getPatientSignupDraft();
  const email = authUser?.email?.trim().toLowerCase();
  if (!isSignupCallback || !draft || draft.boundUserId || draft.recoveryUserId || !authUser?.id || !email ||
      !Number.isFinite(draft.oauthStartedAt) || draft.oauthStartedAt < draft.createdAt ||
      draft.oauthStartedAt > Date.now()) return false;
  if ((draft.intendedAuthUserId && draft.intendedAuthUserId !== authUser.id) ||
      (draft.intendedEmail && draft.intendedEmail !== email)) {
    clearPatientSignupDraft();
    clearPatientSignupChoice();
    return false;
  }
  sessionStorage.setItem(storageKey, JSON.stringify({ ...draft, intendedAuthUserId: authUser.id, intendedEmail: email }));
  return true;
}

export function bindPatientSignupDraft(user) {
  const draft = getPatientSignupDraft();
  if (!draft) return false;
  if (!user?.id || user.role !== "PATIENT" || user.profileComplete) {
    clearPatientSignupDraft();
    clearPatientSignupChoice();
    return false;
  }
  if ((draft.boundUserId && draft.boundUserId !== user.id) ||
      (draft.recoveryUserId && draft.recoveryUserId !== user.id) ||
      (draft.intendedEmail && draft.intendedEmail !== user.email?.trim().toLowerCase())) {
    clearPatientSignupDraft();
    clearPatientSignupChoice();
    return false;
  }
  sessionStorage.setItem(storageKey, JSON.stringify({ ...draft, boundUserId: user.id }));
  return true;
}

export function isCurrentClerkSignup(signUp, clerkUserId, sessionId) {
  return Boolean(
    signUp?.status === "complete" &&
    signUp.createdUserId &&
    signUp.createdUserId === clerkUserId &&
    signUp.createdSessionId &&
    signUp.createdSessionId === sessionId,
  );
}

export function reconcilePatientSignupDraft(user, createdDuringSync, currentClerkSignup = false) {
  const draft = getPatientSignupDraft();
  if (!draft) return false;
  const sameSignupEmail = typeof draft.intendedEmail === "string" && draft.intendedEmail.length > 0 &&
    draft.intendedEmail === user?.email?.trim().toLowerCase();
  if (createdDuringSync || draft.boundUserId === user?.id || sameSignupEmail) {
    return bindPatientSignupDraft(user);
  }
  if (
    currentClerkSignup &&
    user?.id &&
    user?.role === "PATIENT" &&
    !user.profileComplete &&
    !draft.boundUserId &&
    (!draft.recoveryUserId || draft.recoveryUserId === user.id)
  ) {
    sessionStorage.setItem(storageKey, JSON.stringify({ ...draft, recoveryUserId: user.id }));
    return true;
  }
  clearPatientSignupDraft();
  clearPatientSignupChoice();
  return false;
}

export function getPatientSignupDraftForUser(userId) {
  const draft = getPatientSignupDraft();
  return userId && draft?.boundUserId === userId ? draft : null;
}

export function getPatientSignupRecoveryDraftForUser(userId) {
  const draft = getPatientSignupDraft();
  return userId && draft?.recoveryUserId === userId ? draft : null;
}
