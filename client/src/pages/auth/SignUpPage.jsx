import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { GoogleAuthButton } from "../../components/common/GoogleAuthButton.jsx";
import { PreAccountPatientForm } from "../../components/patient/PreAccountPatientForm.jsx";
import { supabase } from "../../config/supabase.js";
import { rememberAuthMode, useAuth } from "../../contexts/AuthContext.jsx";
import { getSignupCompletionPath } from "../../utils/auth.js";
import {
  clearPatientSignupDraft, getPatientSignupDraft, savePatientSignupDraft,
} from "../../utils/patientSignupDraft.js";
import { clearPatientSignupChoice, setPatientSignupChoice } from "../../utils/patientSignupChoice.js";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SignUpPage() {
  const navigate = useNavigate();
  const { user, loading, authError, supabaseSignedIn, authenticationConfigured,
    completeSupabaseSession } = useAuth();
  const [patientChoice, setPatientChoice] = useState("");
  const [accountStep, setAccountStep] = useState(() => Boolean(getPatientSignupDraft()));
  const [formDetails, setFormDetails] = useState(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const canCreateAccount = Boolean(supabase)
    && !busy
    && (supabaseSignedIn || emailPattern.test(email.trim()))
    && password.length >= 8
    && password === confirmPassword
    && termsAccepted;

  useEffect(() => {
    if (!loading && user) navigate(getSignupCompletionPath(user), { replace: true });
  }, [loading, navigate, user]);

  function choosePatientType(choice) {
    clearPatientSignupDraft();
    setPatientSignupChoice(choice);
    setPatientChoice(choice);
    setAccountStep(false);
  }
  function changePatientType(details) {
    setFormDetails(details);
    clearPatientSignupChoice();
    clearPatientSignupDraft();
    setPatientChoice("");
    setAccountStep(false);
  }
  function continueToAccount(details) {
    savePatientSignupDraft(patientChoice, details);
    setFormDetails(details);
    setAccountStep(true);
  }
  function editPatientInformation() {
    const draft = getPatientSignupDraft();
    if (draft) {
      setPatientChoice(draft.choice);
      setFormDetails(draft.details);
    }
    setAccountStep(false);
  }

  async function createAccount(event) {
    event.preventDefault();
    if (!supabase || busy) return;
    if (password.length < 8) { setError("Password must have at least 8 characters."); return; }
    if (password !== confirmPassword) { setError("Passwords do not match."); return; }
    if (!termsAccepted) { setError("Accept the terms and privacy notice to continue."); return; }
    setBusy(true); setError(""); setNotice("");
    rememberAuthMode("sign-up", true);
    const redirectTo = new URL("/auth/complete", window.location.origin);
    redirectTo.searchParams.set("mode", "sign-up");
    try {
      const { data, error: signUpError } = supabaseSignedIn
        ? await supabase.auth.updateUser({ password })
        : await supabase.auth.signUp({
            email: email.trim(), password,
            options: { emailRedirectTo: redirectTo.toString() },
          });
      if (signUpError) throw signUpError;
      if (supabaseSignedIn || data.session) {
        const result = await completeSupabaseSession("sign-up");
        navigate(getSignupCompletionPath(result.user), { replace: true });
      } else {
        setNotice("Check your email to verify the account, then return here to finish setup.");
      }
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? requestError.message ??
        "The account could not be created.");
    } finally {
      setBusy(false);
    }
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
      <button type="button" onClick={editPatientInformation}
        className="font-semibold text-accent-700 underline">Edit patient information</button>
    </div>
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
          value={email} onChange={(event) => setEmail(event.target.value)} required disabled={busy} />
      </> : null}
      <label className="block text-sm font-medium" htmlFor="signup-password">Password</label>
      <input id="signup-password" className="aesthetic-input" type="password" minLength={8}
        autoComplete="new-password" value={password}
        onChange={(event) => setPassword(event.target.value)} required disabled={busy} />
      <label className="block text-sm font-medium" htmlFor="signup-confirm-password">Confirm password</label>
      <input id="signup-confirm-password" className="aesthetic-input" type="password" minLength={8}
        autoComplete="new-password" value={confirmPassword}
        onChange={(event) => setConfirmPassword(event.target.value)} required disabled={busy} />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={termsAccepted}
          onChange={(event) => setTermsAccepted(event.target.checked)} required />
        <span>I accept the <Link to="/terms" className="font-semibold text-accent-700">Terms and Conditions</Link>
          {" "}and <Link to="/privacy" className="font-semibold text-accent-700">Privacy Notice</Link>.</span>
      </label>
      <button type="submit" disabled={!canCreateAccount}
        className="primary-action w-full disabled:cursor-not-allowed">
        {busy ? "Creating account..." : supabaseSignedIn ? "Finish account setup" : "Send Verification Email"}
      </button>
    </form>
    <div className="flex items-center gap-3" aria-hidden="true">
      <span className="h-px flex-1 bg-hairline" /><span className="text-xs text-ink-soft">Or</span>
      <span className="h-px flex-1 bg-hairline" />
    </div>
    {!supabaseSignedIn ? <GoogleAuthButton mode="sign-up" termsAccepted={termsAccepted}
      disabled={!termsAccepted} onError={setError} /> : null}
    <p className="text-center text-sm text-ink-soft">Already have an account?{" "}
      <Link to="/login" className="font-semibold text-accent-700">Sign in</Link>
    </p>
  </div>;
}
