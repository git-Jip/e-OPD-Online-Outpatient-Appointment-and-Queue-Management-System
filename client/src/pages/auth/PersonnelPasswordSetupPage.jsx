import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { PasswordField } from "../../components/common/PasswordField.jsx";
import { PasswordRequirements } from "../../components/common/PasswordRequirements.jsx";
import { getPasswordValidationError, minPasswordLength } from "../../config/passwordPolicy.js";
import { supabase } from "../../config/supabase.js";
import { rememberAuthMode, useAuth } from "../../contexts/AuthContext.jsx";
import { api, getApiError } from "../../services/api.js";
import { signInWithPassword } from "../../services/passwordLoginService.js";
import { getUserHomePath, personnelMfaEnrollmentPath } from "../../utils/auth.js";

export function PersonnelPasswordSetupPage() {
  const navigate = useNavigate();
  const { user, loading, supabaseSignedIn, authError, completeSupabaseSession,
    retryAuthSync, logout } = useAuth();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [error, setError] = useState("");

  async function savePassword(event) {
    event.preventDefault();
    if (busy || passwordSaved) return;
    const passwordError = getPasswordValidationError(password);
    if (passwordError) {
      setError(passwordError);
      return;
    }
    if (password.length > 1024) {
      setError("Use no more than 1024 characters.");
      return;
    }
    if (password !== confirmation) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    setError("");
    const invitedUserId = user.id;
    const invitedEmail = user.email;
    const chosenPassword = password;
    try {
      await api.post("/auth/personnel/setup-password", { password: chosenPassword });
      setPassword("");
      setConfirmation("");
      setShowPassword(false);
      setShowConfirmation(false);
      setPasswordSaved(true);
      try {
        // The provider may end the invitation session when its password changes.
        // Use the normal application sign-in path so the new session has its
        // password-login grant and remains subject to the five-attempt limit.
        await supabase.auth.signOut({ scope: "local" }).catch(() => {});
        rememberAuthMode("sign-in");
        const session = await signInWithPassword(invitedEmail, chosenPassword);
        const { error: sessionError } = await supabase.auth.setSession(session);
        if (sessionError) throw sessionError;
        const result = await completeSupabaseSession("sign-in");
        if (result.user.id !== invitedUserId || result.user.personnelPasswordSetupRequired) {
          throw new Error("The new session could not be matched to your personnel invitation.");
        }
        navigate(personnelMfaEnrollmentPath, { replace: true, state: { autoEnroll: true } });
      } catch (continuationError) {
        await supabase.auth.signOut({ scope: "local" }).catch(() => {});
        setSessionEnded(true);
        setError(continuationError.response?.status === 429
          ? getApiError(continuationError)
          : "Your password was created, but automatic sign-in could not finish. Sign in with your new password to continue.");
      }
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setBusy(false);
    }
  }

  if (loading && !passwordSaved) {
    return <p role="status" className="py-8 text-center">Checking your invitation...</p>;
  }
  if (!passwordSaved && !user) {
    if (!supabaseSignedIn) return <Navigate to="/login" replace />;
    return <div className="space-y-4">
      <h2 className="text-2xl font-semibold text-ink">Complete personnel setup</h2>
      <p role="alert" className="rounded-xl bg-danger-50 p-4 text-danger-800">
        {authError || "We could not verify your personnel invitation. Try again."}
      </p>
      <button type="button" className="primary-action" onClick={() => void retryAuthSync().catch(() => {})}>
        Try again
      </button>
      <button type="button" className="quiet-action ml-2" onClick={() => void logout()}>
        Sign out
      </button>
    </div>;
  }
  if (!passwordSaved && user.role === "PATIENT") {
    return <Navigate to="/patient/dashboard" replace />;
  }
  if (!passwordSaved && !user.personnelPasswordSetupRequired) {
    return <Navigate to={getUserHomePath(user)} replace />;
  }

  return <div className="space-y-5">
    <div className="text-center">
      <h2 className="text-2xl font-semibold tracking-tight text-ink">
        {passwordSaved ? sessionEnded ? "Password created" : "Opening authenticator"
          : "Create your password"}
      </h2>
      <p className="mt-2 text-sm leading-6 text-ink-soft">
        {passwordSaved
          ? sessionEnded ? "Your password is saved. Sign in to continue to your authenticator."
            : "Your password is saved. Connecting your authenticator setup..."
          : "Set a password for your personnel account. Next, you will connect your authenticator app."}
      </p>
      {!passwordSaved ? <p className="mt-2 text-sm font-medium text-ink">{user.email}</p> : null}
    </div>
    {error ? <p role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">
      {error}
    </p> : null}
    {passwordSaved ? sessionEnded
      ? <button type="button" className="primary-action w-full"
          onClick={() => void logout("/login")}>Sign in with your new password</button>
      : <div role="status" className="flex justify-center py-5">
        <span aria-hidden="true" className="h-9 w-9 animate-spin rounded-full border-4 border-accent-100 border-t-accent-600 motion-reduce:animate-none" />
        <span className="sr-only">Opening authenticator setup...</span>
      </div>
      : <form className="space-y-4" onSubmit={savePassword}>
        <PasswordField id="personnel-new-password" name="personnel-new-password"
          label="Password" autoComplete="new-password" minLength={minPasswordLength} maxLength={1024} required
          describedBy="personnel-password-requirements"
          value={password} onChange={(event) => { setPassword(event.target.value); setError(""); }}
          visible={showPassword} onToggleVisibility={() => setShowPassword((value) => !value)} />
        <PasswordField id="personnel-confirm-password" name="personnel-confirm-password"
          label="Confirm password" autoComplete="new-password" minLength={minPasswordLength} maxLength={1024} required
          describedBy="personnel-password-requirements"
          value={confirmation} onChange={(event) => { setConfirmation(event.target.value); setError(""); }}
          visible={showConfirmation} onToggleVisibility={() => setShowConfirmation((value) => !value)} />
        <PasswordRequirements id="personnel-password-requirements" password={password} confirmPassword={confirmation} />
        <button type="submit" className="primary-action w-full" disabled={busy}>
          {busy ? "Saving password..." : "Save password and continue"}
        </button>
      </form>}
    <button type="button" className="quiet-action w-full" disabled={busy} onClick={() => void logout()}>
      Sign out
    </button>
  </div>;
}
