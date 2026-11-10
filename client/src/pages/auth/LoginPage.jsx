import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { GoogleAuthButton } from "../../components/common/GoogleAuthButton.jsx";
import { EyeIcon, EyeOffIcon } from "../../components/common/PasswordField.jsx";
import { PwaInstallControl } from "../../components/common/PwaInstall.jsx";
import { supabase } from "../../config/supabase.js";
import { rememberAuthMode, useAuth } from "../../contexts/AuthContext.jsx";
import { getUserHomePath } from "../../utils/auth.js";
import { clearPatientSignupChoice } from "../../utils/patientSignupChoice.js";
import { clearPatientSignupDraft } from "../../utils/patientSignupDraft.js";
import { signInWithPassword } from "../../services/passwordLoginService.js";

export function LoginPage() {
  const navigate = useNavigate();
  const { user, loading, authError, authErrorCode, authErrorStatus, authRetryAt = 0,
    supabaseSignedIn, completeSupabaseSession,
    retryAuthSync, logout, authenticationConfigured } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pendingAction, setPendingAction] = useState("");
  const busy = Boolean(pendingAction);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [passwordFeedback, setPasswordFeedback] = useState({});
  const [now, setNow] = useState(Date.now);
  const normalizedEmail = email.trim().toLowerCase();
  const currentFeedback = passwordFeedback[normalizedEmail];
  const blockedUntil = currentFeedback?.blockedUntil ?? 0;
  const secondsUntilRetry = Math.max(0, Math.ceil((blockedUntil - now) / 1000));
  const secondsUntilSyncRetry = Math.max(0, Math.ceil((authRetryAt - now) / 1000));
  const registrationRequired = authErrorCode === "PATIENT_REGISTRATION_REQUIRED" ||
    (authErrorStatus === 403 && authError === "Create a patient account first or contact the hospital administrator.");
  const passwordBlocked = secondsUntilRetry > 0;
  const passwordMessage = currentFeedback?.code === "PASSWORD_LOGIN_BLOCKED"
    ? passwordBlocked ? currentFeedback.message : ""
    : currentFeedback?.message;

  useEffect(() => {
    if (!blockedUntil && !authRetryAt) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [blockedUntil, authRetryAt]);

  useEffect(() => {
    clearPatientSignupChoice();
    clearPatientSignupDraft();
  }, []);
  useEffect(() => {
    if (!loading && user) navigate(getUserHomePath(user), { replace: true });
  }, [loading, navigate, user]);

  async function signIn(event) {
    event.preventDefault();
    if (!supabase || busy || passwordBlocked) return;
    setPendingAction("sign-in"); setError(""); setNotice("");
    rememberAuthMode("sign-in");
    try {
      const session = await signInWithPassword(normalizedEmail, password);
      const { error: signInError } = await supabase.auth.setSession(session);
      if (signInError) throw signInError;
      setPasswordFeedback((current) => ({ ...current, [normalizedEmail]: null }));
      setPassword("");
      const result = await completeSupabaseSession("sign-in");
      navigate(getUserHomePath(result.user), { replace: true });
    } catch (requestError) {
      const response = requestError.response?.data;
      const details = response?.details;
      if (details?.code === "INVALID_CREDENTIALS" || details?.code === "PASSWORD_LOGIN_BLOCKED") {
        const blockedTimestamp = details.code === "PASSWORD_LOGIN_BLOCKED"
          ? Date.parse(details.blockedUntil) || Date.now() + (details.retryAfterSeconds ?? 900) * 1000
          : 0;
        setNow(Date.now());
        setPasswordFeedback((current) => ({
          ...current,
          [normalizedEmail]: { ...details, message: response.message, blockedUntil: blockedTimestamp },
        }));
      } else {
        setError(response?.message ?? requestError.message ?? "Unable to sign in.");
      }
    } finally {
      setPendingAction("");
    }
  }

  async function forgotPassword() {
    if (!email.trim()) {
      setError("Enter your email address before requesting a password reset.");
      return;
    }
    if (!supabase || busy) return;
    setPendingAction("password-reset"); setError(""); setNotice("");
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(
      email.trim(), {
        redirectTo: new URL("/reset-password", window.location.origin).toString(),
      },
    );
    setPendingAction("");
    if (resetError) setError(resetError.message);
    else setNotice("If this email has an account, a password reset link has been sent.");
  }

  if (!authenticationConfigured) {
    return <div role="alert" className="rounded-xl border border-pending-200 bg-pending-50 p-5">
      Sign-in is unavailable until the Supabase Auth project is configured.
    </div>;
  }
  if (loading || user) {
    return <p role="status" className="py-8 text-center">Preparing secure sign-in...</p>;
  }
  if (supabaseSignedIn && authError) {
    return <div role="alert" className="space-y-3 rounded-xl border border-danger-200 bg-danger-50 p-5">
      <p>We couldn&apos;t sign you in. {authError}</p>
      {secondsUntilSyncRetry > 0 ? <p role="status" className="text-sm text-ink-soft">
        Try again in {Math.floor(secondsUntilSyncRetry / 60)}:{String(secondsUntilSyncRetry % 60).padStart(2, "0")}.
      </p> : null}
      <div className="flex gap-3">
        <button type="button" className="primary-action disabled:cursor-not-allowed disabled:opacity-50"
          disabled={secondsUntilSyncRetry > 0} onClick={() => void retryAuthSync().catch(() => {})}>Try again</button>
        <button type="button" className="quiet-action" onClick={() => void logout()}>Sign out</button>
      </div>
      {registrationRequired ? <Link to="/signup" className="font-semibold text-accent-700">Finish patient registration</Link> : null}
    </div>;
  }
  return (
    <div className="w-full">
      <div className="text-center">
        <h2 className="text-2xl font-semibold tracking-tight text-ink">Sign in to e-OPD</h2>
        <p className="mt-1 text-sm leading-6 text-ink-soft">Welcome back. Please sign in to continue.</p>
      </div>
      <div className="mt-6 space-y-4">
        {error ? <p role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">{error}</p> : null}
        {passwordMessage ? <p role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">
          {passwordMessage}{currentFeedback?.code === "INVALID_CREDENTIALS" && Number.isInteger(currentFeedback.attemptsRemaining)
            ? ` ${currentFeedback.attemptsRemaining} ${currentFeedback.attemptsRemaining === 1 ? "attempt" : "attempts"} remaining.` : ""}
        </p> : null}
        {passwordBlocked ? <p role="status" className="text-sm text-ink-soft">
          Password sign-in available in {Math.floor(secondsUntilRetry / 60)}:{String(secondsUntilRetry % 60).padStart(2, "0")}.
        </p> : null}
        {notice ? <p role="status" className="rounded-xl border border-brand-200 bg-brand-50 p-3 text-sm text-brand-900">{notice}</p> : null}
        <form className="space-y-4" onSubmit={signIn}>
          <label className="block text-sm font-medium text-ink" htmlFor="login-email">Email address</label>
          <input id="login-email" className="aesthetic-input" type="email" autoComplete="username"
            value={email} onChange={(event) => { setEmail(event.target.value); setError(""); setNotice(""); setNow(Date.now()); }} disabled={busy} required />
          <div className="flex items-center justify-between gap-3">
            <label className="text-sm font-medium text-ink" htmlFor="login-password">Password</label>
            <button type="button" className="text-sm font-semibold text-accent-700"
              onClick={forgotPassword} disabled={busy}>Forgot password?</button>
          </div>
          <div className="relative">
            <input id="login-password" className="aesthetic-input pr-16"
              type={showPassword ? "text" : "password"} autoComplete="current-password"
              value={password} onChange={(event) => setPassword(event.target.value)}
              disabled={busy} required />
            <button type="button"
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-controls="login-password" aria-pressed={showPassword}
              className="absolute right-3 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-xl text-ink-soft hover:bg-canvas-muted"
              onClick={() => setShowPassword((value) => !value)}>
              {showPassword ? <EyeOffIcon /> : <EyeIcon />}
            </button>
          </div>
          <button type="submit" className="primary-action w-full" disabled={busy || passwordBlocked}>
            {pendingAction === "sign-in" ? "Signing in..." : passwordBlocked ? "Try again after cooldown" : "Sign in with password"}
          </button>
        </form>
        <div className="flex items-center gap-3" aria-hidden="true">
          <span className="h-px flex-1 bg-hairline" />
          <span className="text-xs font-medium text-ink-soft">Or</span>
          <span className="h-px flex-1 bg-hairline" />
        </div>
        <GoogleAuthButton mode="sign-in" onError={setError} />
        <p className="text-center text-sm text-ink-soft">
          Don&apos;t have an account?{" "}
          <Link className="font-semibold text-accent-700" to="/signup">Sign up</Link>
        </p>
        <PwaInstallControl />
      </div>
    </div>
  );
}
