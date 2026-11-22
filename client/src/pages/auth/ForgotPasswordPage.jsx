import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { FormField } from "../../components/common/FormField.jsx";
import { PasswordResetForm } from "../../components/common/PasswordResetForm.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { usePasswordRecovery } from "../../hooks/usePasswordRecovery.js";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const resendCooldownMs = 60_000;
const verificationCodePattern = /^\d{6,10}$/;
const recoveryMethods = [
  {
    id: "email", icon: "mailbox", title: "Get a code by email",
    description: "Enter the emailed code here to choose a new password.",
  },
  {
    id: "password", icon: "lock", title: "Continue with password",
    description: "Return to sign in if you remember your password.",
  },
];

export function ForgotPasswordPage() {
  const { auth, active, discard } = usePasswordRecovery();
  const { state } = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState(() => typeof state?.email === "string" ? state.email.slice(0, 254) : "");
  const [method, setMethod] = useState("email");
  const [enteringEmail, setEnteringEmail] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentEmail, setSentEmail] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [verifiedUserId, setVerifiedUserId] = useState("");
  const [requestedAt, setRequestedAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const inFlight = useRef(false);
  const secondsUntilResend = Math.max(0, Math.ceil((requestedAt + resendCooldownMs - now) / 1000));
  const returningEmail = email.trim().toLowerCase();
  const hasValidEmail = emailPattern.test(returningEmail) && returningEmail.length <= 254;

  useEffect(() => {
    if (!requestedAt) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [requestedAt]);

  function continueWithEmail(event) {
    if (!hasValidEmail) {
      event.preventDefault();
      setEmailError("");
      setError("");
      setEnteringEmail(true);
      return;
    }
    void sendResetCode(event);
  }

  async function sendResetCode(event) {
    event.preventDefault();
    if (!auth || inFlight.current || Date.now() < requestedAt + resendCooldownMs) return;
    const address = email.trim().toLowerCase();
    if (!emailPattern.test(address) || address.length > 254) {
      setEmailError(address ? "Enter a valid email address." : "Enter your email address.");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    setEmailError("");
    try {
      const { error: resetError } = await auth.resetPasswordForEmail(address, {
        redirectTo: new URL("/reset-password", window.location.origin).toString(),
      });
      if (!active.current) return;
      if (resetError) throw resetError;
      const timestamp = Date.now();
      setRequestedAt(timestamp);
      setNow(timestamp);
      setSentEmail(address);
      setVerificationCode("");
      setEnteringEmail(false);
    } catch (requestError) {
      if (active.current) setError(requestError.message || "The recovery code could not be sent. Please try again.");
    } finally {
      inFlight.current = false;
      if (active.current) setBusy(false);
    }
  }

  async function verifyRecoveryCode(event) {
    event.preventDefault();
    if (!auth || inFlight.current || !verificationCodePattern.test(verificationCode)) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const { data, error: verifyError } = await auth.verifyOtp({
        email: sentEmail, token: verificationCode, type: "recovery",
      });
      if (!active.current) { await discard(); return; }
      if (verifyError) throw verifyError;
      const identity = data?.session?.user;
      if (!identity?.id || identity.email?.trim().toLowerCase() !== sentEmail) {
        throw new Error("Your email could not be verified. Request a new code.");
      }
      setVerificationCode("");
      setVerifiedUserId(identity.id);
    } catch (requestError) {
      if (!active.current) { await discard(); return; }
      setError(requestError.code === "otp_expired" || /invalid.*(?:code|token)|expired/i.test(requestError.message ?? "")
        ? "This code is invalid or expired. Use the newest email or request a new code."
        : requestError.status === 429 ? "Too many attempts. Wait a moment before trying again."
          : requestError.message || "The code could not be verified. Please try again.");
    } finally {
      inFlight.current = false;
      if (active.current) setBusy(false);
    }
  }

  if (!auth) {
    return <div role="alert" className="rounded-xl border border-pending-200 bg-pending-50 p-5">
      Account recovery is unavailable until Supabase Auth is configured.
    </div>;
  }

  return <div className="w-full space-y-6">
    <Link to="/login" state={{ email: returningEmail }} aria-disabled={busy || undefined}
      onClick={(event) => { if (busy) event.preventDefault(); }}
      className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline">
      <LineIcon name="chevronLeft" className="h-4 w-4" />
      Back to sign in
    </Link>

    {verifiedUserId ? <>
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-ink">Choose a new password</h2>
        <p className="mt-2 text-sm leading-6 text-ink-soft">Your email is verified. Finish resetting your password in this tab.</p>
      </div>
      <PasswordResetForm expectedUserId={verifiedUserId} auth={auth} />
    </> : sentEmail ? <>
      <div className="space-y-3 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-700">
          <LineIcon name="mailbox" className="h-7 w-7" />
        </span>
        <h2 className="text-2xl font-semibold tracking-tight text-ink">Check your email</h2>
        <p role="status" className="text-sm leading-6 text-ink-soft">
          If an account uses <span className="break-all font-semibold text-ink">{sentEmail}</span>,
          a password reset code has been sent.
        </p>
        <p className="text-sm leading-6 text-ink-soft">Read the code in your email, then enter it here. Keep this e-OPD tab open.</p>
      </div>
      {error ? <p role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">{error}</p> : null}
      <form onSubmit={verifyRecoveryCode} className="space-y-4">
        <label htmlFor="recovery-code" className="block text-sm font-semibold text-ink">Verification code</label>
        <input id="recovery-code" className="aesthetic-input text-center text-xl tracking-[0.35em]"
          type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}"
          maxLength={10} value={verificationCode} required disabled={busy}
          onChange={(event) => { setVerificationCode(event.target.value.replace(/\D/g, "").slice(0, 10)); setError(""); }} />
        <button type="submit" disabled={busy || !verificationCodePattern.test(verificationCode)}
          className="primary-action w-full disabled:cursor-not-allowed disabled:opacity-60">
          {busy ? "Verifying..." : "Verify code"}
        </button>
      </form>
      <form onSubmit={sendResetCode}>
        <button type="submit" disabled={busy || secondsUntilResend > 0}
          className="mx-auto block min-h-11 bg-transparent px-3 py-2 text-sm font-semibold text-brand-700 hover:underline disabled:cursor-not-allowed disabled:text-ink-soft">
          {busy ? "Sending..." : secondsUntilResend > 0 ? <>
            Resend code in {Math.floor(secondsUntilResend / 60)}:{String(secondsUntilResend % 60).padStart(2, "0")}
          </> : "Resend code"}
        </button>
      </form>
      <button type="button" disabled={busy} onClick={() => { setSentEmail(""); setVerificationCode(""); setError(""); }}
        className="quiet-action w-full">Try another way</button>
    </> : enteringEmail ? <>
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-ink">Enter your email</h2>
        <p className="mt-2 text-sm leading-6 text-ink-soft">Use the email address connected to your e-OPD account.</p>
      </div>
      {error ? <p role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">{error}</p> : null}
      <form onSubmit={sendResetCode} className="space-y-4" noValidate>
        <FormField label="Email address" aria-label="Email address" name="recovery-email" type="email" autoComplete="email" autoFocus required
          maxLength={254} value={email} error={emailError} disabled={busy}
          onChange={(event) => { setEmail(event.target.value); setEmailError(""); setError(""); }} />
        <button type="submit" disabled={busy || secondsUntilResend > 0}
          className="primary-action w-full disabled:cursor-not-allowed disabled:opacity-60">
          {busy ? "Sending..." : "Continue"}
        </button>
      </form>
      <button type="button" disabled={busy}
        onClick={() => { setEnteringEmail(false); setEmailError(""); setError(""); }}
        className="quiet-action w-full">Back to recovery options</button>
    </> : <>
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-ink">Choose a way to continue</h2>
        <p className="mt-2 text-sm leading-6 text-ink-soft">Reset your password here with an email code, or return to password sign-in.</p>
      </div>
      <fieldset disabled={busy} className="space-y-3">
        <legend className="sr-only">Account recovery options</legend>
        {recoveryMethods.map((option) => <label key={option.id}
          className={"flex cursor-pointer items-center gap-3 rounded-2xl border p-4 transition focus-within:ring-2 focus-within:ring-brand-200 "
            + (method === option.id ? "border-brand-600 bg-brand-50" : "border-hairline bg-white hover:border-brand-300")}>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-hairline bg-white text-brand-700">
            <LineIcon name={option.icon} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-ink">{option.title}</span>
            <span className="mt-1 block break-all text-xs leading-5 text-ink-soft">
              {option.id === "email" && hasValidEmail ? returningEmail : option.description}
            </span>
          </span>
          <input type="radio" name="recoveryMethod" value={option.id}
            aria-label={option.title} checked={method === option.id}
            onChange={() => { setMethod(option.id); setError(""); setEmailError(""); }}
            className="h-4 w-4 shrink-0 accent-[var(--color-brand-700)]" />
        </label>)}
      </fieldset>
      {error ? <p role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">{error}</p> : null}
      {method === "email" ? <form onSubmit={continueWithEmail} className="space-y-4">
        <button type="submit" disabled={busy || secondsUntilResend > 0}
          className="primary-action w-full disabled:cursor-not-allowed disabled:opacity-60">
          {busy ? "Sending..." : secondsUntilResend > 0 ? <>
            Send again in {Math.floor(secondsUntilResend / 60)}:{String(secondsUntilResend % 60).padStart(2, "0")}
          </> : "Continue"}
        </button>
      </form> : <button type="button" onClick={() => navigate("/login", { state: { email: returningEmail } })}
          className="primary-action w-full">Continue</button>}
    </>}
  </div>;
}
