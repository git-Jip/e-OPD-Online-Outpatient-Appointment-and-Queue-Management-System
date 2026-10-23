import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { GoogleAuthButton } from "../../components/common/GoogleAuthButton.jsx";
import { supabase } from "../../config/supabase.js";
import { rememberAuthMode, useAuth } from "../../contexts/AuthContext.jsx";
import { getUserHomePath, personnelMfaEnrollmentPath } from "../../utils/auth.js";
import { clearPatientSignupChoice } from "../../utils/patientSignupChoice.js";
import { clearPatientSignupDraft } from "../../utils/patientSignupDraft.js";

export function LoginPage() {
  const navigate = useNavigate();
  const { user, loading, authError, supabaseSignedIn, completeSupabaseSession,
    retryAuthSync, logout, authenticationConfigured } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    clearPatientSignupChoice();
    clearPatientSignupDraft();
  }, []);
  useEffect(() => {
    if (!loading && user) navigate(getUserHomePath(user), { replace: true });
  }, [loading, navigate, user]);

  async function signIn(event) {
    event.preventDefault();
    if (!supabase || busy) return;
    setBusy(true); setError(""); setNotice("");
    rememberAuthMode("sign-in");
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(), password,
      });
      if (signInError) throw signInError;
      const result = await completeSupabaseSession("sign-in");
      navigate(result.user.mfa?.accessBlocked
        ? personnelMfaEnrollmentPath : getUserHomePath(result.user), { replace: true });
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? requestError.message ??
        "Unable to sign in.");
    } finally {
      setBusy(false);
    }
  }

  async function forgotPassword() {
    if (!email.trim()) {
      setError("Enter your email address before requesting a password reset.");
      return;
    }
    if (!supabase || busy) return;
    setBusy(true); setError(""); setNotice("");
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(
      email.trim(), {
        redirectTo: new URL("/reset-password", window.location.origin).toString(),
      },
    );
    setBusy(false);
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
      <p>Your account could not finish setup: {authError}</p>
      <div className="flex gap-3">
        <button type="button" className="primary-action" onClick={() => void retryAuthSync().catch(() => {})}>Try again</button>
        <button type="button" className="quiet-action" onClick={() => void logout()}>Sign out</button>
      </div>
      <Link to="/signup" className="font-semibold text-accent-700">Finish patient registration</Link>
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
        {notice ? <p role="status" className="rounded-xl border border-brand-200 bg-brand-50 p-3 text-sm text-brand-900">{notice}</p> : null}
        <form className="space-y-4" onSubmit={signIn}>
          <label className="block text-sm font-medium text-ink" htmlFor="login-email">Email address</label>
          <input id="login-email" className="aesthetic-input" type="email" autoComplete="username"
            value={email} onChange={(event) => setEmail(event.target.value)} disabled={busy} required />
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
            <button type="button" className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-ink-soft"
              onClick={() => setShowPassword((value) => !value)}>
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
          <button type="submit" className="primary-action w-full" disabled={busy}>
            {busy ? "Signing in..." : "Sign in with password"}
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
      </div>
      <div className="mt-5 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-center text-xs leading-5 text-brand-900">
        Patients may sign in with a password or Google. An authenticator app is optional for patients
        and required for personnel.
      </div>
    </div>
  );
}
