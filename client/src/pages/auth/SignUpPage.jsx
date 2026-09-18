import { SignUp } from "@clerk/react";
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { AuthLegalNotice } from "../../components/common/LegalLinks.jsx";
import {
  clerkAuthModeStorageKey,
  clerkPaths,
  isClerkConfigured,
} from "../../config/clerk.js";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { getUserHomePath } from "../../utils/auth.js";

function LoadingAuthState() {
  return (
    <div
      aria-label="Preparing secure registration"
      className="space-y-4 py-8"
      role="status"
    >
      <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-cyan-100 border-t-cyan-700" />
      <p className="text-center text-sm font-bold text-slate-600">
        Preparing secure registration...
      </p>
    </div>
  );
}

function ConfigurationRequired() {
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-5">
      <p className="font-black text-amber-950">Registration is not configured</p>
      <p className="mt-2 text-sm leading-6 text-amber-800">
        The administrator must add the Clerk publishable key before new patient
        accounts can be created. Registration remains disabled so an account
        cannot bypass the required security checks.
      </p>
    </div>
  );
}

function SyncFailure({ message, onRetry, onSignOut }) {
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-5">
      <p className="font-black text-red-950">
        Your secure account was created, but e-OPD could not finish setup
      </p>
      <p className="mt-2 text-sm leading-6 text-red-800">{message}</p>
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
      navigate(getUserHomePath(user), { replace: true });
    }
  }, [loading, navigate, user]);

  if (loading || user) {
    return <LoadingAuthState />;
  }

  if (!isClerkConfigured) {
    return <ConfigurationRequired />;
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

  return (
    <div className="w-full">
      <div className="flex w-full justify-center">
        <SignUp
          routing="path"
          path={clerkPaths.signUp}
          signInUrl={clerkPaths.signIn}
          forceRedirectUrl={clerkPaths.signUpComplete}
          fallbackRedirectUrl={clerkPaths.signUpComplete}
        />
      </div>
      <AuthLegalNotice registration />
    </div>
  );
}
