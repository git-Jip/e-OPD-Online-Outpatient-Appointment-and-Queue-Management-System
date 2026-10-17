import { SignUp } from "@clerk/react";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  clerkAuthModeStorageKey,
  clerkPaths,
  isClerkConfigured,
} from "../../config/clerk.js";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { PreAccountPatientForm } from "../../components/patient/PreAccountPatientForm.jsx";
import { getSignupCompletionPath } from "../../utils/auth.js";
import {
  clearPatientSignupDraft,
  getPatientSignupDraft,
  savePatientSignupDraft,
} from "../../utils/patientSignupDraft.js";
import {
  clearPatientSignupChoice,
  setPatientSignupChoice,
} from "../../utils/patientSignupChoice.js";

function LoadingAuthState() {
  return (
    <div
      aria-label="Preparing secure registration"
      className="space-y-4 py-8"
      role="status"
    >
      <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-brand-100 border-t-brand-700" />
      <p className="text-center text-sm font-medium text-ink-soft">
        Preparing secure registration...
      </p>
    </div>
  );
}

function ConfigurationRequired() {
  return (
    <div className="rounded-xl border border-pending-200 bg-pending-50 p-5">
      <p className="font-semibold text-pending-950">Registration is not configured</p>
      <p className="mt-2 text-sm leading-6 text-pending-800">
        The administrator must add the Clerk publishable key before new patient
        accounts can be created. Registration remains disabled so an account
        cannot bypass the required security checks.
      </p>
    </div>
  );
}

function SyncFailure({ message, onRetry, onSignOut }) {
  return (
    <div className="rounded-xl border border-danger-200 bg-danger-50 p-5">
      <p className="font-semibold text-danger-950">
        Your secure account was created, but e-OPD could not finish setup
      </p>
      <p className="mt-2 text-sm leading-6 text-danger-800">{message}</p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <button type="button" onClick={onRetry} className="primary-action flex-1">
          Finish setup
        </button>
        <button type="button" onClick={onSignOut} className="quiet-action flex-1">
          Sign out
        </button>
      </div>
    </div>
  );
}

export function SignUpPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const isPublicSignup = location.pathname.replace(/\/+$/, "") === clerkPaths.signUp;
  const isInvitationContinuation = location.pathname.replace(/\/+$/, "") === `${clerkPaths.signUp}/continue`;
  const [patientChoice, setPatientChoice] = useState("");
  const [accountStep, setAccountStep] = useState(() => {
    const draft = getPatientSignupDraft();
    return Boolean(draft && !draft.boundUserId);
  });
  const [formDetails, setFormDetails] = useState(null);
  const {
    authError,
    clerkSignedIn,
    loading,
    logout,
    retryAuthSync,
    user,
  } = useAuth();

  useEffect(() => {
    sessionStorage.setItem(clerkAuthModeStorageKey, "sign-up");
  }, []);

  useEffect(() => {
    if (!loading && user) {
      navigate(getSignupCompletionPath(user), { replace: true });
    }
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
    if (!isPublicSignup) navigate(clerkPaths.signUp);
  }

  if (loading || user) {
    return <LoadingAuthState />;
  }

  if (clerkSignedIn && authError) {
    return (
      <SyncFailure
        message={authError}
        onRetry={retryAuthSync}
        onSignOut={logout}
      />
    );
  }

  if (!isClerkConfigured) {
    return <ConfigurationRequired />;
  }

  if (isPublicSignup && !patientChoice && !accountStep) {
    return (
      <section className="w-full" aria-labelledby="patient-type-heading">
        <p className="text-sm font-semibold text-accent-700">Patient registration</p>
        <h2 id="patient-type-heading" className="mt-3 text-2xl font-semibold tracking-tight text-ink">
          Have you visited this hospital before?
        </h2>
        <p className="mt-2 text-sm leading-6 text-ink-soft">
          Choose one to continue creating your e-OPD account.
        </p>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <button type="button" onClick={() => choosePatientType("new")} className="rounded-2xl border border-hairline bg-white p-5 text-left transition hover:border-accent-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-600">
            <span className="block font-semibold text-ink">New patient</span>
            <span className="mt-2 block text-sm leading-6 text-ink-soft">I have not visited this hospital before.</span>
          </button>
          <button type="button" onClick={() => choosePatientType("old")} className="rounded-2xl border border-hairline bg-white p-5 text-left transition hover:border-accent-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-600">
            <span className="block font-semibold text-ink">Existing hospital patient</span>
            <span className="mt-2 block text-sm leading-6 text-ink-soft">I have visited this hospital before.</span>
          </button>
        </div>
      </section>
    );
  }

  if (isPublicSignup && !accountStep) {
    return (
      <PreAccountPatientForm
        patientChoice={patientChoice}
        initialDetails={formDetails}
        onChangeType={changePatientType}
        onContinue={continueToAccount}
      />
    );
  }

  return (
    <div className="w-full">
      {!isInvitationContinuation && accountStep && getPatientSignupDraft() ? (
        <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-hairline bg-canvas-muted px-4 py-3 text-sm">
          <span className="font-semibold text-ink">
            {(patientChoice || getPatientSignupDraft()?.choice) === "new" ? "New patient" : "Existing hospital patient"}
          </span>
          <button type="button" onClick={editPatientInformation} className="font-semibold text-accent-700 underline underline-offset-2">
            Edit patient information
          </button>
        </div>
      ) : null}
      <div className="mx-auto flex w-full max-w-md justify-center">
        <SignUp
          routing="path"
          path={clerkPaths.signUp}
          signInUrl={clerkPaths.signIn}
          forceRedirectUrl={clerkPaths.signUpComplete}
          fallbackRedirectUrl={clerkPaths.signUpComplete}
        />
      </div>
    </div>
  );
}
