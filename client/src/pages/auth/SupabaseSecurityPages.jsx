import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "../../config/supabase.js";
import { rememberAuthMode, useAuth } from "../../contexts/AuthContext.jsx";
import { getUserHomePath } from "../../utils/auth.js";
import { api, getApiError } from "../../services/api.js";
import { acceptFragmentSession } from "../../utils/supabaseCallback.js";

const exchangeRequests = new Map();

function exchangeCode(code, flowId) {
  if (!exchangeRequests.has(code)) {
    exchangeRequests.set(code, supabase.auth.exchangeCodeForSession(
      code, flowId ? { flowId } : undefined,
    ));
  }
  return exchangeRequests.get(code);
}

export function AuthCompletePage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { completeSupabaseSession } = useAuth();
  const [error, setError] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !supabase) return;
    started.current = true;
    const code = params.get("code");
    const requestedMode = params.get("mode");
    const mode = requestedMode === "sign-up" ? "sign-up" : "sign-in";
    if (params.get("error")) {
      setError(params.get("error_description") || "Authentication was cancelled.");
      return;
    }
    void (async () => {
      try {
        if (requestedMode === "invitation") rememberAuthMode("sign-up");
        const fragmentAccepted = await acceptFragmentSession(supabase.auth, window);
        if (code && !fragmentAccepted) {
          const { error: exchangeError } = await exchangeCode(code, params.get("sb_flow_id"));
          if (exchangeError) throw exchangeError;
        }
        if (requestedMode === "invitation") {
          rememberAuthMode("sign-up");
          navigate("/signup", { replace: true });
          return;
        }
        const result = await completeSupabaseSession(mode);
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
  }, [completeSupabaseSession, navigate, params]);

  return <div className="space-y-4 text-center">
    <h2 className="text-2xl font-semibold">Finishing your account</h2>
    {error ? <p role="alert" className="rounded-xl bg-danger-50 p-4 text-danger-800">{error}</p>
      : <p role="status">Checking your verified account...</p>}
    {error ? <Link className="font-semibold text-accent-700" to="/login">Return to sign in</Link> : null}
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
          const { error: exchangeError } = await exchangeCode(code, params.get("sb_flow_id"));
          if (exchangeError) throw exchangeError;
        }
        setReady(true);
      } catch (requestError) { setError(requestError.message); }
    })();
  }, [params]);

  async function save(event) {
    event.preventDefault();
    if (password.length < 8) { setError("Use at least 8 characters."); return; }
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
        minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} />
      <label htmlFor="reset-confirm-password">Confirm new password</label>
      <input id="reset-confirm-password" type="password" className="aesthetic-input" required
        minLength={8} value={confirm} onChange={(event) => setConfirm(event.target.value)} />
      <button type="submit" disabled={busy} className="primary-action w-full">
        {busy ? "Saving..." : "Save new password"}
      </button>
    </form> : !error ? <p role="status">Checking reset link...</p> : null}
    <Link to="/login" className="font-semibold text-accent-700">Back to sign in</Link>
  </div>;
}

export function AccountSecurityPage() {
  const { user, logout } = useAuth();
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
      await api.post(`/auth/sessions/${id}/revoke`);
      setSessions((current) => current.filter((session) => session.id !== id));
      setMessage("Session revoked.");
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally { setBusy(false); }
  }

  return <div className="mx-auto max-w-3xl space-y-6 p-4">
    <h1 className="text-2xl font-semibold">Account security</h1>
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
    <section className="space-y-3 rounded-2xl border border-hairline bg-white p-5">
      <h2 className="text-lg font-semibold">Authenticator app</h2>
      <p className="text-sm text-ink-soft">
        Required for personnel, optional for patients. Keep your recovery codes private.
      </p>
      <Link to="/account/mfa-enrollment" className="quiet-action inline-block">
        Manage authenticator
      </Link>
    </section>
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
