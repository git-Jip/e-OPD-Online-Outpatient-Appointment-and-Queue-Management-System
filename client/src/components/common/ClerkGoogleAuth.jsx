import { useCallback, useEffect, useRef } from "react";
import {
  useAuth as useClerkAuth,
  useClerk,
} from "@clerk/react";
import { useSignIn } from "@clerk/react/legacy";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { isClerkConfigured } from "../../config/clerk.js";
import {
  clearGoogleAuthFlow,
  clearGoogleRestartAfterSignOut,
  clearGoogleSyncPending,
  getGoogleAuthMode,
  hasFreshGoogleRestartAfterSignOut,
  hasFreshGoogleSyncPending,
  markGoogleRestartAfterSignOut,
  markGoogleSyncPending,
  rememberGoogleReturnPath,
} from "../../utils/clerkGoogleFlow.js";

const tokenRetryIntervalMs = 500;
const tokenWaitTimeoutMs = 30000;

function wait(milliseconds) {
  return new Promise((resolve) => {
    window.setTimeout(resolve, milliseconds);
  });
}

async function waitForClerkToken(getToken) {
  let token = await getToken();
  const tokenDeadline = Date.now() + tokenWaitTimeoutMs;

  while (!token && Date.now() < tokenDeadline) {
    await wait(tokenRetryIntervalMs);
    token = await getToken();
  }

  if (!token) {
    throw new Error("Clerk session is not ready yet. Please try again.");
  }

  return token;
}

function GoogleIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5">
      <path
        fill="#4285F4"
        d="M21.6 12.23c0-.74-.07-1.45-.19-2.14H12v4.05h5.38a4.6 4.6 0 0 1-2 3.02v2.5h3.24c1.9-1.75 2.98-4.33 2.98-7.43Z"
      />
      <path
        fill="#34A853"
        d="M12 22c2.7 0 4.97-.9 6.62-2.43l-3.24-2.5c-.9.6-2.05.96-3.38.96-2.6 0-4.8-1.76-5.59-4.12H3.06v2.58A10 10 0 0 0 12 22Z"
      />
      <path
        fill="#FBBC05"
        d="M6.41 13.91a6 6 0 0 1 0-3.82V7.51H3.06a10 10 0 0 0 0 8.98l3.35-2.58Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.97c1.47 0 2.78.51 3.82 1.5l2.87-2.88A9.65 9.65 0 0 0 12 2a10 10 0 0 0-8.94 5.51l3.35 2.58C7.2 7.73 9.4 5.97 12 5.97Z"
      />
    </svg>
  );
}

function getGoogleButtonLabel(mode) {
  return mode === "sign-up" ? "Create account with Google" : "Continue with Google";
}

function LoadingSpinner() {
  return (
    <span
      aria-hidden="true"
      className="h-5 w-5 rounded-full border-2 border-brand-deep-200 border-t-brand-deep-700 motion-safe:animate-spin"
    />
  );
}

function GoogleButtonContent({
  busy = false,
  disabled,
  label,
  mode,
  onClick,
  onUnavailable,
}) {
  return (
    <button
      type="button"
      aria-busy={busy ? "true" : undefined}
      disabled={disabled}
      onClick={onClick ?? onUnavailable}
      className="flex w-full items-center justify-center gap-3 rounded-2xl border border-brand-deep-100 bg-white px-4 py-3.5 text-sm font-black text-slate-800 shadow-sm shadow-brand-deep-950/5 ring-1 ring-white/80 transition hover:-translate-y-0.5 hover:border-brand-300 hover:bg-brand-50/80 hover:text-brand-deep-700 hover:shadow-lg hover:shadow-brand-deep-700/10 disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {busy ? <LoadingSpinner /> : <GoogleIcon />}
      {label ?? getGoogleButtonLabel(mode)}
    </button>
  );
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getGoogleLoginHint(value) {
  const email = value?.trim() ?? "";
  return emailPattern.test(email) ? email : "";
}

function getClerkErrorMessage(error) {
  return (
    error?.errors?.[0]?.longMessage ??
    error?.errors?.[0]?.message ??
    error?.message ??
    "Unable to open Google sign-in. Please try again."
  );
}

function ConfiguredClerkGoogleAuthButton({ loginHint, mode, onError, onStatus }) {
  const clerk = useClerk();
  const { isSignedIn } = useClerkAuth();
  const { isLoaded: isSignInLoaded, signIn } = useSignIn();
  const [opening, setOpening] = useState(false);
  const isLoaded = Boolean(clerk.loaded && isSignInLoaded && signIn);

  const openClerkAuth = useCallback(async () => {
    if (!isLoaded || opening) {
      return;
    }

    setOpening(true);
    onError?.("");
    onStatus?.("");

    try {
      const origin = window.location.origin;
      const returnPath = mode === "sign-up" ? "/signup" : "/login";
      rememberGoogleReturnPath(returnPath);

      if (clerk.user) {
        markGoogleRestartAfterSignOut();
        await clerk.signOut({ redirectUrl: `${origin}${returnPath}` });
        return;
      }

      markGoogleSyncPending();

      const callbackUrl = `${origin}/sso-callback`;
      const googleLoginHint = getGoogleLoginHint(loginHint);

      if (googleLoginHint) {
        // Google opens the typed account directly (or its sign-in page when
        // that account is not in this browser yet). authenticateWithRedirect
        // cannot pass a login hint, so start the attempt the same way it does.
        const attempt = await signIn.create({
          strategy: "oauth_google",
          redirectUrl: clerk.buildUrlWithAuth(callbackUrl),
          actionCompleteRedirectUrl: callbackUrl,
          oidcLoginHint: googleLoginHint,
        });
        const { status, externalVerificationRedirectURL } =
          attempt.firstFactorVerification;

        if (status !== "unverified" || !externalVerificationRedirectURL) {
          throw new Error("Unable to open Google sign-in. Please try again.");
        }

        window.location.assign(externalVerificationRedirectURL.toString());
        return;
      }

      await signIn.authenticateWithRedirect({
        strategy: "oauth_google",
        redirectUrl: callbackUrl,
        redirectUrlComplete: callbackUrl,
        oidcPrompt: "select_account",
      });
    } catch (error) {
      clearGoogleAuthFlow();
      setOpening(false);
      onStatus?.("");
      onError?.(getClerkErrorMessage(error));
    }
  }, [clerk, isLoaded, loginHint, mode, onError, onStatus, opening, signIn]);

  useEffect(() => {
    if (!isLoaded || opening) {
      return;
    }

    if (!hasFreshGoogleRestartAfterSignOut()) {
      return;
    }

    clearGoogleRestartAfterSignOut();
    void openClerkAuth();
  }, [isLoaded, opening, openClerkAuth]);

  useEffect(() => {
    if (!opening) {
      return undefined;
    }

    function unlockInterruptedGoogleRedirect() {
      if (document.visibilityState !== "visible") {
        return;
      }

      if (!isSignedIn && !hasFreshGoogleRestartAfterSignOut()) {
        clearGoogleSyncPending();
      }

      setOpening(false);
      onStatus?.("");
    }

    window.addEventListener("pageshow", unlockInterruptedGoogleRedirect);
    window.addEventListener("focus", unlockInterruptedGoogleRedirect);
    document.addEventListener("visibilitychange", unlockInterruptedGoogleRedirect);

    return () => {
      window.removeEventListener("pageshow", unlockInterruptedGoogleRedirect);
      window.removeEventListener("focus", unlockInterruptedGoogleRedirect);
      document.removeEventListener(
        "visibilitychange",
        unlockInterruptedGoogleRedirect,
      );
    };
  }, [isSignedIn, onStatus, opening]);

  return (
    <GoogleButtonContent
      busy={opening}
      disabled={!isLoaded || opening}
      label={opening ? "Opening Google..." : isLoaded ? undefined : getGoogleButtonLabel(mode)}
      mode={mode}
      onClick={openClerkAuth}
    />
  );
}

export function ClerkGoogleAuthButton({
  loginHint,
  mode = "sign-in",
  onError,
  onStatus,
  onUnavailable,
}) {
  if (!isClerkConfigured) {
    return (
      <GoogleButtonContent
        mode={mode}
        onUnavailable={onUnavailable}
      />
    );
  }

  return (
    <ConfiguredClerkGoogleAuthButton
      loginHint={loginHint}
      mode={mode}
      onError={onError}
      onStatus={onStatus}
    />
  );
}

export function ClerkSessionBridge({ onError, onStatus }) {
  const navigate = useNavigate();
  const { completeClerkSession } = useAuth();
  const { getToken, isLoaded, isSignedIn } = useClerkAuth();
  const syncingRef = useRef(false);

  const syncCurrentClerkSession = useCallback(() => {
    if (!isLoaded || syncingRef.current) {
      return;
    }

    if (!hasFreshGoogleSyncPending()) {
      return;
    }

    if (!isSignedIn) {
      return;
    }

    syncingRef.current = true;
    onError("");
    onStatus("");

    waitForClerkToken(getToken)
      .then((token) => completeClerkSession(token, getGoogleAuthMode()))
      .then((result) => {
        clearGoogleSyncPending();
        onStatus("");
        navigate(result.redirectPath, { replace: true });
      })
      .catch((error) => {
        clearGoogleSyncPending();
        syncingRef.current = false;
        onStatus("");
        onError(
          error.response?.data?.message ??
            error.message ??
            "Unable to complete Clerk sign-in. Please try again.",
        );
      });
  }, [
    completeClerkSession,
    getToken,
    isLoaded,
    isSignedIn,
    navigate,
    onError,
    onStatus,
  ]);

  useEffect(() => {
    syncCurrentClerkSession();
  }, [syncCurrentClerkSession]);

  return null;
}
