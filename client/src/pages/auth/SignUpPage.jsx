import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { GoogleAuthButton } from "../../components/common/GoogleAuthButton.jsx";
import { PasswordField } from "../../components/common/PasswordField.jsx";
import { PasswordRequirements } from "../../components/common/PasswordRequirements.jsx";
import { getPasswordValidationError, minPasswordLength, passwordPolicyErrorMessage } from "../../config/passwordPolicy.js";
import { PreAccountPatientForm } from "../../components/patient/PreAccountPatientForm.jsx";
import { supabase } from "../../config/supabase.js";
import { rememberAuthMode, useAuth } from "../../contexts/AuthContext.jsx";
import { getSignupCompletionPath } from "../../utils/auth.js";
import {
  clearPatientSignupDraft, getPatientSignupDraft, savePatientSignupDraft, setPatientSignupDraftEmail,
} from "../../utils/patientSignupDraft.js";
import { clearPatientSignupChoice, setPatientSignupChoice } from "../../utils/patientSignupChoice.js";
import {
  clearPatientSignupVerification, getPatientSignupVerification, isExistingSignupAccount, savePatientSignupVerification,
  updatePatientSignupVerificationConsent,
} from "../../utils/patientSignupVerification.js";
import { PatientLegalConsent } from "../legal/LegalPages.jsx";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const verificationCodePattern = /^\d{6,10}$/;
const resendCooldownMs = 60 * 1000;

function signupRedirectUrl() {
  const redirectTo = new URL("/auth/complete", window.location.origin);
  redirectTo.searchParams.set("mode", "sign-up");
  return redirectTo.toString();
}

function verificationErrorMessage(requestError) {
  if (requestError.code === "otp_expired" || requestError.code === "otp_disabled"
    || /invalid.*(code|token)|expired/i.test(requestError.message ?? "")) {
    return "This code is invalid or has expired. Use the latest email or request a new code.";
  }
  if (requestError.status === 429) return "Too many attempts. Wait a moment before trying again.";
  return requestError.response?.data?.message ?? requestError.message
    ?? "Your email could not be verified. Please try again.";
}

export function SignUpPage() {
  const navigate = useNavigate();
  const { user, loading, authError, supabaseSignedIn, authenticationConfigured,
    completeSupabaseSession } = useAuth();
  const [patientChoice, setPatientChoice] = useState("");
  const [accountStep, setAccountStep] = useState(() => Boolean(getPatientSignupDraft()));
  const [formDetails, setFormDetails] = useState(null);
  const [pendingVerification, setPendingVerification] = useState(getPatientSignupVerification);
  const [email, setEmail] = useState(() => pendingVerification?.email ?? "");
  const [emailError, setEmailError] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [emailVerified, setEmailVerified] = useState(false);
  const [currentTime, setCurrentTime] = useState(Date.now);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(() => pendingVerification?.termsAccepted === true);
  const [autoOpenConsent, setAutoOpenConsent] = useState(true);
  const [busy, setBusy] = useState(false);
  const requestInFlight = useRef(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pendingEmail = pendingVerification?.email;
  const canCreateAccount = Boolean(supabase)
    && !busy
    && (supabaseSignedIn || emailPattern.test(email.trim()))
    && !getPasswordValidationError(password)
    && password === confirmPassword
    && termsAccepted;
  const resendSeconds = pendingVerification
    ? Math.max(0, Math.ceil((pendingVerification.requestedAt + resendCooldownMs - currentTime) / 1000))
    : 0;

  useEffect(() => {
    if (!loading && user) navigate(getSignupCompletionPath(user), { replace: true });
  }, [loading, navigate, user]);

  useEffect(() => {
    if (!pendingVerification) return undefined;
    const timer = window.setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [pendingVerification]);

  useEffect(() => {
    if (!supabaseSignedIn || !pendingEmail) return undefined;
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      const identity = data.session?.user;
      if (active && identity?.email_confirmed_at && identity.email?.trim().toLowerCase() === pendingEmail) {
        setEmailVerified(true);
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [pendingEmail, supabaseSignedIn]);

  function resetVerification() {
    rememberAuthMode("sign-up");
    clearPatientSignupVerification();
    setTermsAccepted(false);
    setPendingVerification(null);
    setVerificationCode("");
    setEmailVerified(false);
    setPassword("");
    setConfirmPassword("");
    setPasswordError("");
    setEmailError("");
    setShowPassword(false);
    setShowConfirmPassword(false);
    setError("");
    setNotice("");
  }

  function changeAccountConsent(accepted) {
    setTermsAccepted(accepted);
    if (!accepted) rememberAuthMode("sign-up");
  }

  function choosePatientType(choice) {
    resetVerification();
    setAutoOpenConsent(true);
    clearPatientSignupDraft();
    setPatientSignupChoice(choice);
    setPatientChoice(choice);
    setAccountStep(false);
  }
  function changePatientType(details) {
    resetVerification();
    setFormDetails(details);
    clearPatientSignupChoice();
    clearPatientSignupDraft();
    setPatientChoice("");
    setAccountStep(false);
  }
  function continueToAccount(details) {
    resetVerification();
    savePatientSignupDraft(patientChoice, details);
    setFormDetails(details);
    setAccountStep(true);
  }
  function editPatientInformation() {
    if (requestInFlight.current) return;
    resetVerification();
    setAutoOpenConsent(false);
    const draft = getPatientSignupDraft();
    if (draft) {
      setPatientChoice(draft.choice);
      setFormDetails(draft.details);
    }
    setAccountStep(false);
  }

  async function createAccount(event) {
    event.preventDefault();
    if (!supabase || requestInFlight.current) return;
    const validationError = getPasswordValidationError(password);
    if (validationError) { setPasswordError(validationError); return; }
    if (password !== confirmPassword) { setPasswordError("Passwords do not match."); return; }
    if (!termsAccepted) { setError("Accept the terms and privacy notice to continue."); return; }
    requestInFlight.current = true;
    setBusy(true); setError(""); setNotice(""); setPasswordError(""); setEmailError("");
    rememberAuthMode("sign-up", true);
    try {
      if (!supabaseSignedIn) setPatientSignupDraftEmail(email);
      const { data, error: signUpError } = supabaseSignedIn
        ? await supabase.auth.updateUser({ password })
        : await supabase.auth.signUp({
            email: email.trim().toLowerCase(), password,
            options: { emailRedirectTo: signupRedirectUrl() },
          });
      if (!supabaseSignedIn && isExistingSignupAccount(data, signUpError)) {
        rememberAuthMode("sign-up");
        setEmailError("This account is already in use.");
        return;
      }
      if (signUpError) throw signUpError;
      if (supabaseSignedIn || data?.session) {
        const result = await completeSupabaseSession("sign-up");
        clearPatientSignupVerification();
        navigate(getSignupCompletionPath(result.user), { replace: true });
      } else {
        const pending = savePatientSignupVerification(email, termsAccepted);
        if (!pending) throw new Error("Your patient information expired. Enter it again before creating an account.");
        rememberAuthMode("sign-up");
        setPendingVerification(pending);
        setCurrentTime(Date.now());
        setVerificationCode("");
        setPassword("");
        setConfirmPassword("");
        setShowPassword(false);
        setShowConfirmPassword(false);
      }
    } catch (requestError) {
      const policyError = passwordPolicyErrorMessage(requestError);
      if (policyError) setPasswordError(policyError);
      else setError(requestError.response?.data?.message ?? requestError.message ??
        "The account could not be created.");
    } finally {
      requestInFlight.current = false;
      setBusy(false);
    }
  }

  function currentVerification() {
    const pending = getPatientSignupVerification();
    if (pending && pending.email === pendingEmail &&
        pending.draftCreatedAt === pendingVerification.draftCreatedAt) return pending;
    resetVerification();
    setAccountStep(false);
    setPatientChoice("");
    setError("Your patient information expired. Enter it again before requesting a code.");
    return null;
  }

  function changeVerificationConsent(accepted) {
    const pending = currentVerification();
    if (!pending) return;
    const updated = updatePatientSignupVerificationConsent(pending.email, accepted);
    if (!updated) return;
    rememberAuthMode("sign-up");
    setPendingVerification(updated);
    setTermsAccepted(accepted);
  }

  async function verifyEmail(event) {
    event.preventDefault();
    if (!supabase || requestInFlight.current) return;
    const pending = currentVerification();
    if (!pending) return;
    if (!pending.termsAccepted) {
      setError("Accept the terms and privacy notice to continue.");
      return;
    }
    if (!emailVerified && !verificationCodePattern.test(verificationCode)) {
      setError("Enter the complete verification code from your email.");
      return;
    }
    requestInFlight.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      if (!emailVerified) {
        setPatientSignupDraftEmail(pending.email);
        rememberAuthMode("sign-up");
        const { data, error: verifyError } = await supabase.auth.verifyOtp({
          email: pending.email, token: verificationCode, type: "email",
        });
        if (verifyError) throw verifyError;
        if (!data?.session) throw new Error("Your verified session is not ready. Please try again.");
        setEmailVerified(true);
        setVerificationCode("");
      }
      const result = await completeSupabaseSession("sign-up");
      clearPatientSignupVerification();
      navigate(getSignupCompletionPath(result.user), { replace: true });
    } catch (requestError) {
      setError(verificationErrorMessage(requestError));
    } finally {
      requestInFlight.current = false;
      setBusy(false);
    }
  }

  async function resendCode() {
    if (!supabase || requestInFlight.current || emailVerified) return;
    const pending = currentVerification();
    if (!pending || Date.now() < pending.requestedAt + resendCooldownMs) return;
    requestInFlight.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: "signup", email: pending.email, options: { emailRedirectTo: signupRedirectUrl() },
      });
      if (resendError) throw resendError;
      const refreshed = savePatientSignupVerification(pending.email, pending.termsAccepted);
      if (!refreshed) throw new Error("Your patient information expired. Enter it again before requesting a code.");
      setPendingVerification(refreshed);
      setCurrentTime(Date.now());
      setVerificationCode("");
      setNotice("A new verification code was requested. Check your latest email.");
    } catch (requestError) {
      setError(verificationErrorMessage(requestError));
    } finally {
      requestInFlight.current = false;
      setBusy(false);
    }
  }

  function changeEmail() {
    if (requestInFlight.current) return;
    resetVerification();
    setAutoOpenConsent(true);
  }

  if (!authenticationConfigured) {
    return <div role="alert" className="rounded-xl border border-pending-200 bg-pending-50 p-5">
      Registration is unavailable until Supabase Auth is configured.
    </div>;
  }
  if (loading || user) return <p role="status" className="py-8 text-center">Preparing secure registration...</p>;
  if (!patientChoice && !accountStep) {
    return <section className="w-full" aria-labelledby="patient-type-heading">
      <p className="text-sm font-semibold text-accent-700">Patient registration</p>
      <h2 id="patient-type-heading" className="mt-3 text-2xl font-semibold tracking-tight text-ink">
        Have you visited this hospital before?
      </h2>
      <p className="mt-2 text-sm leading-6 text-ink-soft">Choose one to continue creating your e-OPD account.</p>
      {error ? <p role="alert" className="mt-4 rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p> : null}
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <button type="button" onClick={() => choosePatientType("new")}
          className="rounded-2xl border border-hairline bg-white p-5 text-left">
          <span className="block font-semibold text-ink">New patient</span>
          <span className="mt-2 block text-sm text-ink-soft">I have not visited this hospital before.</span>
        </button>
        <button type="button" onClick={() => choosePatientType("old")}
          className="rounded-2xl border border-hairline bg-white p-5 text-left">
          <span className="block font-semibold text-ink">Existing hospital patient</span>
          <span className="mt-2 block text-sm text-ink-soft">I have visited this hospital before.</span>
        </button>
      </div>
    </section>;
  }
  if (!accountStep) {
    return <PreAccountPatientForm patientChoice={patientChoice} initialDetails={formDetails}
      onChangeType={changePatientType} onContinue={continueToAccount} />;
  }
  return <div className="w-full space-y-5">
    <div className="flex items-center justify-between rounded-xl border border-hairline bg-canvas-muted px-4 py-3 text-sm">
      <span className="font-semibold text-ink">
        {(patientChoice || getPatientSignupDraft()?.choice) === "new" ? "New patient" : "Existing hospital patient"}
      </span>
      <button type="button" onClick={editPatientInformation} disabled={busy}
        className="font-semibold text-accent-700 underline">Edit patient information</button>
    </div>
    {pendingVerification ? <section aria-labelledby="signup-verification-heading" className="space-y-5">
      <div className="text-center">
        <h2 id="signup-verification-heading" className="text-2xl font-semibold text-ink">Verify your email</h2>
        <p className="mt-2 text-sm leading-6 text-ink-soft">Enter the verification code sent to{" "}
          <span className="break-all font-semibold text-ink">{pendingVerification.email}</span>.
          {" "}Keep this tab open while you check your inbox.</p>
      </div>
      {error ? <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p> : null}
      {notice ? <p role="status" className="rounded-xl bg-brand-50 p-3 text-sm text-brand-900">{notice}</p> : null}
      <form onSubmit={verifyEmail} className="space-y-4">
        {!emailVerified ? <>
          <label className="block text-sm font-medium" htmlFor="signup-verification-code">Verification code</label>
          <input id="signup-verification-code" className="aesthetic-input text-center text-xl tracking-[0.35em]"
            type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}"
            maxLength={10} value={verificationCode}
            onChange={(event) => { setVerificationCode(event.target.value.replace(/\D/g, "").slice(0, 10)); setError(""); }}
            required disabled={busy} />
        </> : <p role="status" className="text-center text-sm text-ink-soft">Your email is verified. Continue to finish setup.</p>}
        <PatientLegalConsent accepted={termsAccepted} onChange={changeVerificationConsent} autoOpen disabled={busy} />
        <button type="submit" disabled={busy || !termsAccepted || (!emailVerified && !verificationCodePattern.test(verificationCode))}
          className="primary-action w-full disabled:cursor-not-allowed">
          {busy ? "Verifying..." : emailVerified ? "Continue account setup" : "Create Account"}
        </button>
      </form>
      <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3 text-sm">
        {!emailVerified ? <button type="button" onClick={resendCode} disabled={busy || resendSeconds > 0}
          className="font-semibold text-accent-700 disabled:cursor-not-allowed disabled:text-ink-soft">
          {resendSeconds > 0 ? `Resend code in ${resendSeconds}s` : "Resend code"}
        </button> : null}
        {!emailVerified ? <button type="button" onClick={changeEmail} disabled={busy}
          className="font-semibold text-accent-700 underline">Change email</button> : null}
      </div>
    </section> : <>
    <div className="text-center">
      <h2 className="text-2xl font-semibold text-ink">Create your account</h2>
      <p className="mt-1 text-sm text-ink-soft">{supabaseSignedIn
        ? "Finish setting up your invited account." : "Verify your email before your patient profile is saved."}</p>
    </div>
    {supabaseSignedIn && authError ? <p role="status" className="rounded-xl bg-brand-50 p-3 text-sm text-brand-900">
      Your email is verified. Complete this form to finish registration.
    </p> : null}
    {error ? <p role="alert" className="rounded-xl bg-danger-50 p-3 text-sm text-danger-800">{error}</p> : null}
    {notice ? <p role="status" className="rounded-xl bg-brand-50 p-3 text-sm text-brand-900">{notice}</p> : null}
    <form onSubmit={createAccount} className="space-y-4">
      {!supabaseSignedIn ? <>
        <label className="block text-sm font-medium" htmlFor="signup-email">Email address</label>
        <input id="signup-email" className="aesthetic-input" type="email" autoComplete="email"
          aria-invalid={emailError ? "true" : undefined}
          aria-describedby={emailError ? "signup-email-error" : undefined}
          value={email} onChange={(event) => { setEmail(event.target.value); setEmailError(""); }}
          required disabled={busy} />
        {emailError ? <p id="signup-email-error" role="alert" className="text-sm text-danger-800">
          {emailError}{" "}<Link to="/login" className="font-semibold underline">Sign in instead</Link>.
        </p> : null}
      </> : null}
      <fieldset className="min-w-0 space-y-4">
        <legend className="sr-only">Choose a password</legend>
        <PasswordField id="signup-password" name="password" label="Password" minLength={minPasswordLength}
          describedBy="signup-password-requirements"
          aria-invalid={passwordError ? "true" : undefined}
          visible={showPassword} onToggleVisibility={() => setShowPassword((current) => !current)}
          autoComplete="new-password" value={password}
          onChange={(event) => { setPassword(event.target.value); setPasswordError(""); }} required disabled={busy} />
        <PasswordField id="signup-confirm-password" name="confirmPassword" label="Confirm password" minLength={minPasswordLength}
          describedBy="signup-password-requirements"
          visible={showConfirmPassword} onToggleVisibility={() => setShowConfirmPassword((current) => !current)}
          autoComplete="new-password" value={confirmPassword}
          onChange={(event) => { setConfirmPassword(event.target.value); setPasswordError(""); }} required disabled={busy} />
        <PasswordRequirements id="signup-password-requirements" password={password}
          confirmPassword={confirmPassword} error={passwordError} />
      </fieldset>
      <PatientLegalConsent accepted={termsAccepted} onChange={changeAccountConsent}
        autoOpen={autoOpenConsent} disabled={busy} />
      <button type="submit" disabled={!canCreateAccount}
        className="primary-action w-full disabled:cursor-not-allowed">
        {supabaseSignedIn ? (busy ? "Saving account..." : "Finish account setup")
          : (busy ? "Sending verification code..." : "Send verification code")}
      </button>
    </form>
    <div className="flex items-center gap-3" aria-hidden="true">
      <span className="h-px flex-1 bg-hairline" /><span className="text-xs text-ink-soft">Or</span>
      <span className="h-px flex-1 bg-hairline" />
    </div>
    {!supabaseSignedIn ? <GoogleAuthButton mode="sign-up" termsAccepted={termsAccepted}
      disabled={busy || !termsAccepted} onError={setError} /> : null}
    <p className="text-center text-sm text-ink-soft">Already have an account?{" "}
      <Link to="/login" className="font-semibold text-accent-700">Sign in</Link>
    </p>
    </>}
  </div>;
}
