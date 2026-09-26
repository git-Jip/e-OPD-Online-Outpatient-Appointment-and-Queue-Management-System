import {
  HandleSSOCallback,
  useAuth as useClerkAuth,
  useClerk,
} from "@clerk/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext.jsx";
import {
  clearGoogleAuthFlow,
  clearGoogleSyncPending,
  consumeGoogleReturnPath,
  getGoogleAuthMode,
} from "../../utils/clerkGoogleFlow.js";

const callbackTimeoutMs = 30000;
const tokenRetryIntervalMs = 500;
const cancelledGoogleMessage =
  "Google sign-in was cancelled. You can try again or continue with email.";

function wait(milliseconds) {
  return new Promise((resolve) => {
    window.setTimeout(resolve, milliseconds);
  });
}

export function SSOCallbackPage() {
  const navigate = useNavigate();
  const clerk = useClerk();
  const { isLoaded, isSignedIn } = useClerkAuth();
  const { completeClerkSession } = useAuth();
  const [error, setError] = useState("");
  const syncingRef = useRef(false);

  const returnToAuthPage = useCallback(
    (message = cancelledGoogleMessage, messageType = "notice") => {
      const returnPath = consumeGoogleReturnPath();
      clearGoogleAuthFlow();
      navigate(returnPath, {
        replace: true,
        state: { [messageType]: message },
      });
    },
    [navigate],
  );

  const completeGoogleSignIn = useCallback(async ({ session } = {}) => {
    if (syncingRef.current) {
      return;
    }

    syncingRef.current = true;

    try {
      if (!session) {
        throw new Error("Clerk did not return a completed session. Please try again.");
      }

      let token = await session.getToken();
      const tokenDeadline = Date.now() + callbackTimeoutMs;

      while (!token && Date.now() < tokenDeadline) {
        await wait(tokenRetryIntervalMs);
        token = await session.getToken();
      }

      if (!token) {
        throw new Error("Clerk session is not ready yet. Please try again.");
      }

      const result = await completeClerkSession(token, getGoogleAuthMode());
      clearGoogleSyncPending();
      consumeGoogleReturnPath();
      navigate(result.redirectPath, { replace: true });
    } catch (syncError) {
      clearGoogleSyncPending();
      syncingRef.current = false;
      const message =
        syncError.response?.data?.message ??
        syncError.message ??
        "Unable to complete Google sign-in. Please try again.";

      if (syncError.response?.status === 409) {
        returnToAuthPage(message, "error");
        return;
      }

      setError(message);
    }
  }, [completeClerkSession, navigate, returnToAuthPage]);

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !clerk.session) {
      return;
    }

    void completeGoogleSignIn({ session: clerk.session });
  }, [clerk.session, completeGoogleSignIn, isLoaded, isSignedIn]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get("error");

    if (!oauthError) {
      return;
    }

    returnToAuthPage(
      oauthError === "access_denied"
        ? cancelledGoogleMessage
        : "Google sign-in could not be completed. Please try again or continue with email.",
    );
  }, [returnToAuthPage]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      if (!syncingRef.current) {
        returnToAuthPage(
          "Google sign-in did not finish. Please try again or continue with email.",
        );
      }
    }, callbackTimeoutMs);

    return () => window.clearTimeout(timeout);
  }, [returnToAuthPage]);

  function returnToLogin() {
    returnToAuthPage();
  }

  return (
    <div className="py-12 text-center">
      <p className="text-sm font-black uppercase tracking-[0.22em] text-brand-deep-600">
        Google sign-in
      </p>
      <h1 className="mt-3 text-3xl font-black text-ink">
        Completing secure sign-in
      </h1>
      <p className="mt-3 text-sm leading-6 text-slate-600">
        Please wait while we connect your Google account to e-OPD.
      </p>
      {error ? (
        <div className="status-error">
          {error}
          <button
            type="button"
            onClick={() =>
              returnToAuthPage(
                "Google sign-in could not be completed. Please try again or continue with email.",
              )
            }
            className="mt-3 block font-black text-danger-700 underline"
          >
            Return to sign in
          </button>
        </div>
      ) : null}
      <HandleSSOCallback
        navigateToApp={completeGoogleSignIn}
        navigateToSignIn={returnToLogin}
        navigateToSignUp={() => navigate("/signup", { replace: true })}
      />
    </div>
  );
}
