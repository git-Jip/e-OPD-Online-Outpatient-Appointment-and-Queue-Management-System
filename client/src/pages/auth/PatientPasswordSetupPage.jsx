import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { PasswordField } from "../../components/common/PasswordField.jsx";
import { PasswordRequirements } from "../../components/common/PasswordRequirements.jsx";
import { getPasswordValidationError, minPasswordLength } from "../../config/passwordPolicy.js";
import { supabase } from "../../config/supabase.js";
import { rememberAuthMode, useAuth } from "../../contexts/AuthContext.jsx";
import { api, getApiError } from "../../services/api.js";
import { signInWithPassword } from "../../services/passwordLoginService.js";
import { getUserHomePath } from "../../utils/auth.js";
import {
  clearPatientInvitationSetup, clearPatientInvitationSignupState,
  getPatientInvitationSetup, rememberInvitedPatientAccount,
  rememberPatientInvitationPasswordSaved,
} from "../../utils/patientInvitationSetup.js";
import { PatientLegalConsent } from "../legal/LegalPages.jsx";

async function invitationSession() {
  const { data, error } = await supabase.auth.getSession();
  const session = data?.session;
  const invitation = session && getPatientInvitationSetup(session.user?.id);
  if (error || !session || !invitation ||
      session.user.email?.trim().toLowerCase() !== invitation.email) {
    throw new Error("This invitation is no longer available. Open the latest invitation email again.");
  }
  return { session, invitation };
}

export function PatientPasswordSetupPage() {
  const navigate = useNavigate();
  const { completeSupabaseSession, refreshUser, logout } = useAuth();
  const [invitation, setInvitation] = useState(null);
  const [checking, setChecking] = useState(true);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [canContinue, setCanContinue] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (!supabase) throw new Error("Account setup is unavailable. Please try again later.");
        const current = await invitationSession();
        if (active) {
          setInvitation(current.invitation);
          setPasswordSaved(Boolean(current.invitation.passwordSaved));
          setCanContinue(Boolean(current.invitation.passwordSaved));
        }
      } catch (requestError) {
        if (active) setError(requestError.message);
      } finally {
        if (active) setChecking(false);
      }
    })();
    return () => { active = false; };
  }, []);

  async function connectInvitation(account) {
    const current = await invitationSession();
    if (current.invitation.authUserId !== invitation.authUserId) throw new Error("Your sign-in changed.");
    const user = account ?? (await completeSupabaseSession("sign-in")).user;
    if (user.role !== "PATIENT" || user.id !== current.invitation.localUserId ||
        user.email?.trim().toLowerCase() !== current.invitation.email) {
      throw new Error("Your sign-in changed. Sign in with the account that received this invitation.");
    }
    await api.post("/patient/invitation/activate", {}, {
      headers: { Authorization: `Bearer ${current.session.access_token}` },
    });
    const verified = await invitationSession();
    if (verified.session.user.id !== current.session.user.id) throw new Error("Your sign-in changed.");
    const connectedUser = await refreshUser();
    if (connectedUser.id !== user.id || connectedUser.role !== "PATIENT" || !connectedUser.profileComplete) {
      throw new Error("Your account connection could not finish. Please try again.");
    }
    clearPatientInvitationSetup();
    navigate(getUserHomePath(connectedUser), { replace: true });
  }

  async function retryConnection() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await connectInvitation();
    } catch (requestError) {
      setError(requestError.response || requestError.request ? getApiError(requestError)
        : requestError.message || "Your account connection could not finish. Please try again.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function savePassword(event) {
    event.preventDefault();
    if (busyRef.current || passwordSaved) return;
    const passwordError = getPasswordValidationError(password);
    if (passwordError) { setError(passwordError); return; }
    if (password.length > 1024) {
      setError("Use no more than 1024 characters.");
      return;
    }
    if (password !== confirmation) { setError("Passwords do not match."); return; }
    if (!termsAccepted) { setError("Accept the Terms and Conditions and Privacy Notice to continue."); return; }
    busyRef.current = true;
    setBusy(true);
    setError("");
    const chosenPassword = password;
    let saved = false;
    let signedIn = false;
    try {
      const current = await invitationSession();
      if (current.invitation.authUserId !== invitation.authUserId) throw new Error("Your sign-in changed. Open the invitation email again.");
      // Establish the consented account before changing the password so a
      // failed automatic sign-in can recover through the normal login page.
      clearPatientInvitationSignupState();
      rememberAuthMode("sign-up", true);
      const account = await completeSupabaseSession("sign-up");
      if (account.user.role !== "PATIENT" ||
          account.user.email?.trim().toLowerCase() !== invitation.email) {
        throw new Error("This invitation is not for a patient account.");
      }
      rememberInvitedPatientAccount(invitation.authUserId, account.user.id);
      const verified = await invitationSession();
      if (verified.session.user.id !== invitation.authUserId) throw new Error("Your sign-in changed. Open the invitation email again.");
      const { error: updateError } = await supabase.auth.updateUser({ password: chosenPassword });
      if (updateError) throw updateError;
      saved = true;
      rememberPatientInvitationPasswordSaved(invitation.authUserId);
      setPasswordSaved(true);
      setPassword("");
      setConfirmation("");
      setShowPassword(false);
      setShowConfirmation(false);

      const { data: latest } = await supabase.auth.getSession();
      if (latest.session && latest.session.user.id !== invitation.authUserId) {
        throw new Error("Your sign-in changed.");
      }
      if (latest.session) {
        await api.post("/auth/session/revoke", {}, {
          headers: { Authorization: `Bearer ${latest.session.access_token}` },
        });
      }
      await supabase.auth.signOut({ scope: "local" }).catch(() => {});
      rememberAuthMode("sign-in");
      const session = await signInWithPassword(invitation.email, chosenPassword);
      const { data: established, error: sessionError } = await supabase.auth.setSession(session);
      if (sessionError) throw sessionError;
      if (established.session?.user.id !== invitation.authUserId) throw new Error("Your sign-in changed.");
      const result = await completeSupabaseSession("sign-in");
      if (result.user.id !== account.user.id || result.user.role !== "PATIENT") {
        throw new Error("Your sign-in changed.");
      }
      signedIn = true;
      setCanContinue(true);
      await connectInvitation(result.user);
    } catch (requestError) {
      setError(saved && !signedIn
        ? "Your password was created, but automatic sign-in could not finish. Sign in with your new password to continue."
        : requestError.response || requestError.request ? getApiError(requestError)
          : requestError.message || "Your password could not be saved. Please try again.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  if (checking) return <p role="status" className="py-8 text-center">Checking your invitation...</p>;

  return <div className="space-y-5">
    <div className="text-center">
      <h2 className="text-2xl font-semibold tracking-tight text-ink">
        {!invitation ? "Invitation unavailable" : passwordSaved ? "Password created" : "Create your password"}
      </h2>
      <p className="mt-2 text-sm leading-6 text-ink-soft">
        {!invitation ? "Open your latest invitation email to set up your account."
          : passwordSaved ? "Your password is saved."
          : "Set a password for your patient account. Your patient information does not need to be entered again."}
      </p>
      {invitation ? <p className="mt-2 break-words text-sm font-medium text-ink">{invitation.email}</p> : null}
    </div>
    {error ? <p role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">{error}</p> : null}
    {invitation && !passwordSaved ? <form className="space-y-4" onSubmit={savePassword}>
      <PasswordField id="patient-new-password" name="patient-new-password" label="Password"
        autoComplete="new-password" minLength={minPasswordLength} maxLength={1024} required disabled={busy}
        describedBy="patient-password-requirements"
        value={password} onChange={(event) => { setPassword(event.target.value); setError(""); }}
        visible={showPassword} onToggleVisibility={() => setShowPassword((value) => !value)} />
      <PasswordField id="patient-confirm-password" name="patient-confirm-password" label="Confirm password"
        autoComplete="new-password" minLength={minPasswordLength} maxLength={1024} required disabled={busy}
        describedBy="patient-password-requirements"
        value={confirmation} onChange={(event) => { setConfirmation(event.target.value); setError(""); }}
        visible={showConfirmation} onToggleVisibility={() => setShowConfirmation((value) => !value)} />
      <PasswordRequirements id="patient-password-requirements" password={password} confirmPassword={confirmation} />
      <PatientLegalConsent accepted={termsAccepted} onChange={setTermsAccepted} autoOpen disabled={busy} />
      <button type="submit" className="primary-action w-full" disabled={busy || !termsAccepted}>
        {busy ? "Saving password..." : "Save password and continue"}
      </button>
    </form> : passwordSaved && !busy ? <div className="space-y-3">
      {canContinue ? <button type="button" className="primary-action w-full"
        onClick={() => void retryConnection()}>Continue to dashboard</button> : null}
      <button type="button" className={canContinue ? "quiet-action w-full" : "primary-action w-full"}
        onClick={() => void logout("/login")}>Sign in with your new password</button>
    </div> : null}
    {busy && passwordSaved ? <p role="status" className="text-center text-sm">Opening your account...</p> : null}
    {invitation ? <button type="button" className="quiet-action w-full" disabled={busy}
      onClick={() => void logout()}>Sign out</button>
      : <Link className="primary-action w-full" to="/login">Return to sign in</Link>}
  </div>;
}
