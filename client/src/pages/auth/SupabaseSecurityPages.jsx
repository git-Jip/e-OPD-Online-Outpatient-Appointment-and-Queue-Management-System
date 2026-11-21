import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "../../config/supabase.js";
import { PasswordRequirements } from "../../components/common/PasswordRequirements.jsx";
import { getPasswordValidationError, minPasswordLength } from "../../config/passwordPolicy.js";
import { rememberAuthMode, useAuth } from "../../contexts/AuthContext.jsx";
import { getUserHomePath } from "../../utils/auth.js";
import { api } from "../../services/api.js";
import { acceptCodeSession, acceptFragmentSession } from "../../utils/supabaseCallback.js";
import { beginPatientInvitationSetup, clearPatientInvitationSetup,
  clearPatientInvitationSignupState } from "../../utils/patientInvitationSetup.js";
import { getSensitiveActionError, useReverifiedAction } from "../../hooks/useReverifiedAction.js";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function AuthCompletePage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { completeSupabaseSession } = useAuth();
  const [error, setError] = useState("");
  const [resendEmail, setResendEmail] = useState("");
  const [resendError, setResendError] = useState("");
  const [resendMessage, setResendMessage] = useState("");
  const [resendBusy, setResendBusy] = useState(false);
  const started = useRef(false);
  const requestedMode = params.get("mode");
  const canResendSignUpVerification = requestedMode === "sign-up" && (
    params.get("error_code") === "otp_expired" ||
    /(?:email )?link.*(?:invalid|expired)|otp.*expired/i.test(error)
  );

  useEffect(() => {
    if (started.current || !supabase) return;
    started.current = true;
    const code = params.get("code");
    const mode = requestedMode === "sign-up" ? "sign-up" : "sign-in";
    if (params.get("error")) {
      setError(params.get("error_description") || "Authentication was cancelled.");
      return;
    }
    void (async () => {
      try {
        if (requestedMode === "invitation") {
          clearPatientInvitationSetup();
          clearPatientInvitationSignupState();
          rememberAuthMode("sign-in");
        }
        if (requestedMode === "personnel-invitation") rememberAuthMode("sign-in");
        const fragmentAccepted = await acceptFragmentSession(supabase.auth, window);
        if (!code && !fragmentAccepted) {
          throw new Error("This sign-in link is incomplete or expired. Please start again.");
        }
        if (code && !fragmentAccepted) {
          await acceptCodeSession(supabase.auth, window, code, params.get("sb_flow_id"));
        }
        if (requestedMode === "invitation") {
          const { data, error: sessionError } = await supabase.auth.getSession();
          if (sessionError) throw sessionError;
          beginPatientInvitationSetup(data.session?.user);
          navigate("/patient/setup-password", { replace: true });
          return;
        }
        const result = await completeSupabaseSession(mode, {
          signupCallbackCompleted: mode === "sign-up" && Boolean(code || fragmentAccepted),
        });
        navigate(getUserHomePath(result.user), { replace: true });
      } catch (requestError) {
        if (mode === "sign-up" &&
            /Accept the Terms and Conditions/i.test(requestError.response?.data?.message ?? "")) {
          rememberAuthMode("sign-up");
          navigate("/signup", { replace: true });
          return;
        }
        setError(requestError.response?.data?.message ??
          requestError.message ?? "Account verification could not finish.");
      }
    })();
  }, [completeSupabaseSession, navigate, params, requestedMode]);

  async function resendVerification(event) {
    event.preventDefault();
    const email = resendEmail.trim();
    if (!emailPattern.test(email)) {
      setResendError("Enter a valid email address.");
      return;
    }

    if (!supabase) {
      setResendError("Account verification is unavailable. Please try again later.");
      return;
    }

    setResendBusy(true);
    setResendError("");
    setResendMessage("");
    try {
      const redirectTo = new URL("/auth/complete", window.location.origin);
      redirectTo.searchParams.set("mode", "sign-up");
      const { error: requestError } = await supabase.auth.resend({
        type: "signup",
        email,
        options: { emailRedirectTo: redirectTo.toString() },
      });

      if (requestError) {
        setResendError("A new verification email could not be sent. Wait a moment and try again.");
        return;
      }

      setResendMessage("If this address is awaiting verification, a new verification link has been sent.");
    } catch {
      setResendError("A new verification email could not be sent. Wait a moment and try again.");
    } finally {
      setResendBusy(false);
    }
  }

  return <div className="space-y-4 text-center">
    {error ? <p role="alert" className="rounded-xl bg-danger-50 p-4 text-danger-800">{error}</p>
      : <div role="status" className="flex justify-center py-8">
        <span aria-hidden="true" className="h-12 w-12 animate-spin rounded-full border-4 border-accent-100 border-t-accent-600 motion-reduce:animate-none" />
        <span className="sr-only">Signing you in...</span>
      </div>}
    {canResendSignUpVerification ? <>
      <p className="text-sm text-ink-soft">Enter your email address to receive a new verification link.</p>
      <form className="space-y-3 text-left" onSubmit={resendVerification} noValidate>
        <label className="block text-sm font-medium" htmlFor="resend-verification-email">Email address</label>
        <input id="resend-verification-email" className="aesthetic-input" type="email" autoComplete="email"
          value={resendEmail} onChange={(event) => setResendEmail(event.target.value)} disabled={resendBusy} required />
        {resendError ? <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{resendError}</p> : null}
        {resendMessage ? <p role="status" className="rounded-xl border border-success-200 bg-success-50 p-3 text-sm text-success-800">{resendMessage}</p> : null}
        <button type="submit" className="primary-action w-full disabled:cursor-not-allowed disabled:opacity-50"
          disabled={resendBusy || !emailPattern.test(resendEmail.trim())}>
          {resendBusy ? "Sending..." : "Send new verification link"}
        </button>
      </form>
      <Link className="font-semibold text-accent-700" to="/signup">Return to account setup</Link>
    </> : error ? <Link className="font-semibold text-accent-700" to="/login" reloadDocument>Return to sign in</Link> : null}
  </div>;
}

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !supabase) return;
    started.current = true;
    const code = params.get("code");
    void (async () => {
      try {
        const fragmentAccepted = await acceptFragmentSession(supabase.auth, window);
        if (!fragmentAccepted) {
          if (!code) throw new Error("This reset link is invalid or expired.");
          await acceptCodeSession(supabase.auth, window, code, params.get("sb_flow_id"));
        }
        setReady(true);
      } catch (requestError) { setError(requestError.message); }
    })();
  }, [params]);

  async function save(event) {
    event.preventDefault();
    const passwordError = getPasswordValidationError(password);
    if (passwordError) { setError(passwordError); return; }
    if (password !== confirm) { setError("Passwords do not match."); return; }
    setBusy(true); setError("");
    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) { setError(updateError.message); setBusy(false); return; }
    try {
      await api.post("/auth/sessions/revoke-all");
      await supabase.auth.signOut({ scope: "global" });
      navigate("/login", { replace: true });
    } catch {
      setError("Password changed, but session revocation could not be confirmed. Retry before leaving this page.");
    } finally { setBusy(false); }
  }

  return <div className="space-y-4">
    <h2 className="text-2xl font-semibold">Reset password</h2>
    {error ? <p role="alert" className="rounded-xl bg-danger-50 p-3 text-danger-800">{error}</p> : null}
    {ready ? <form className="space-y-4" onSubmit={save}>
      <label htmlFor="reset-new-password">New password</label>
      <input id="reset-new-password" type="password" className="aesthetic-input" required
        minLength={minPasswordLength} aria-describedby="reset-password-requirements"
        value={password} onChange={(event) => setPassword(event.target.value)} />
      <label htmlFor="reset-confirm-password">Confirm new password</label>
      <input id="reset-confirm-password" type="password" className="aesthetic-input" required
        minLength={minPasswordLength} aria-describedby="reset-password-requirements"
        value={confirm} onChange={(event) => setConfirm(event.target.value)} />
      <PasswordRequirements id="reset-password-requirements" password={password} confirmPassword={confirm} />
      <button type="submit" disabled={busy} className="primary-action w-full">
        {busy ? "Saving..." : "Save new password"}
      </button>
    </form> : !error ? <p role="status">Checking reset link...</p> : null}
    <Link to="/login" className="font-semibold text-accent-700">Back to sign in</Link>
  </div>;
}

export function AccountSecurityPage() {
  const { user, logout } = useAuth();
  const revokeSessionWithVerification = useReverifiedAction((id) => api.post(`/auth/sessions/${id}/revoke`));
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [sessions, setSessions] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api.get("/auth/sessions")
      .then((response) => { if (active) setSessions(response.data.sessions ?? []); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  if (!user) return <Navigate to="/login" replace />;

  async function sendPasswordReset() {
    setBusy(true); setError(""); setMessage("");
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(user.email, {
      redirectTo: new URL("/reset-password", window.location.origin).toString(),
    });
    setBusy(false);
    if (resetError) setError(resetError.message);
    else setMessage("A password reset link was sent to your verified email address.");
  }

  async function revokeSession(id) {
    setBusy(true); setError(""); setMessage("");
    try {
      await revokeSessionWithVerification(id);
      setSessions((current) => current.filter((session) => session.id !== id));
      setMessage("Session revoked.");
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally { setBusy(false); }
  }

  return <div className="mx-auto max-w-3xl space-y-6 p-4">
    <h1 className="text-2xl font-semibold">Password and Security</h1>
    <p className="text-sm text-ink-soft">Signed in as {user.email}</p>
    {error ? <p role="alert" className="rounded-xl bg-danger-50 p-3 text-danger-800">{error}</p> : null}
    {message ? <p role="status" className="rounded-xl bg-brand-50 p-3 text-brand-900">{message}</p> : null}
    <section className="space-y-3 rounded-2xl border border-hairline bg-white p-5">
      <h2 className="text-lg font-semibold">Password</h2>
      <p className="text-sm text-ink-soft">Use a secure email link to change your password.</p>
      <button type="button" className="primary-action" disabled={busy} onClick={sendPasswordReset}>
        Send password reset link
      </button>
    </section>
    {user.role !== "PATIENT" ? <section className="space-y-3 rounded-2xl border border-hairline bg-white p-5">
      <h2 className="text-lg font-semibold">Authenticator app</h2>
      <p className="text-sm text-ink-soft">
        Required for hospital personnel. Contact an administrator if you lose access to your authenticator.
      </p>
      <Link to="/account/mfa-enrollment" className="quiet-action inline-block">
        Manage authenticator
      </Link>
    </section> : null}
    <section className="space-y-3 rounded-2xl border border-hairline bg-white p-5">
      <h2 className="text-lg font-semibold">Active sessions</h2>
      {sessions.length ? sessions.map((session) =>
        <div key={session.id} className="flex items-center justify-between gap-3 border-t border-hairline pt-3 text-sm">
          <span>{session.current ? "This device" : "Other device"} · {new Date(session.lastSeenAt).toLocaleString()}</span>
          {!session.current ? <button type="button" className="quiet-action" disabled={busy}
            onClick={() => void revokeSession(session.id)}>Sign out</button> : null}
        </div>) : <p className="text-sm text-ink-soft">No other active sessions.</p>}
    </section>
    <button type="button" className="quiet-action" onClick={() => void logout()}>Sign out</button>
  </div>;
}
