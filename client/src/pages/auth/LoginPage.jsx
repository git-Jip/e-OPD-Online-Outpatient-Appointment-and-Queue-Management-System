import { useSignIn } from "@clerk/react/legacy";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ClerkGoogleAuthButton } from "../../components/common/ClerkGoogleAuth.jsx";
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
      aria-label="Preparing secure sign-in"
      className="space-y-4 py-8"
      role="status"
    >
      <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-cyan-100 border-t-cyan-700" />
      <p className="text-center text-sm font-bold text-slate-600">
        Preparing secure sign-in...
      </p>
    </div>
  );
}

function ConfigurationRequired() {
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-5">
      <p className="font-black text-amber-950">Sign-in is not configured</p>
      <p className="mt-2 text-sm leading-6 text-amber-800">
        The administrator must add the Clerk publishable key before accounts can
        sign in. The previous local password form has been disabled so it cannot
        bypass multi-factor authentication.
      </p>
    </div>
  );
}

function SyncFailure({ message, onRetry, onSignOut }) {
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-5">
      <p className="font-black text-red-950">We could not open your e-OPD account</p>
      <p className="mt-2 text-sm leading-6 text-red-800">{message}</p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <button type="button" onClick={onRetry} className="primary-action flex-1">
          Try again
        </button>
        <button type="button" onClick={onSignOut} className="quiet-action flex-1">
          Sign out
        </button>
      </div>
    </div>
  );
}

function getClerkErrorMessage(error) {
  const clerkError = error?.errors?.[0];

  if (
    clerkError?.code === "strategy_for_user_invalid" ||
    /verification strategy is not valid for this account/i.test(
      clerkError?.longMessage ?? clerkError?.message ?? error?.message ?? "",
    )
  ) {
    return "This account does not have a password yet. Sign in with an email verification code or Google, then create a password in Account Security.";
  }

  return (
    clerkError?.longMessage ??
    clerkError?.message ??
    error?.message ??
    "Sign-in could not be completed. Please try again."
  );
}

function FormError({ message }) {
  if (!message) {
    return null;
  }

  return (
    <div
      className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold leading-6 text-red-800"
      role="alert"
    >
      {message}
    </div>
  );
}

function ConfiguredLoginPage() {
  const navigate = useNavigate();
  const {
    isLoaded: isSignInLoaded,
    setActive,
    signIn,
  } = useSignIn();
  const {
    authError,
    clerkSignedIn,
    loading,
    logout,
    retryAuthSync,
    user,
  } = useAuth();
  const [step, setStep] = useState("credentials");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [emailCode, setEmailCode] = useState("");
  const [emailAddressId, setEmailAddressId] = useState("");
  const [emailDestination, setEmailDestination] = useState("");
  const [secondFactorCode, setSecondFactorCode] = useState("");
  const [secondFactorStrategy, setSecondFactorStrategy] = useState("totp");
  const [secondFactorStrategies, setSecondFactorStrategies] = useState([]);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    sessionStorage.setItem(clerkAuthModeStorageKey, "sign-in");
  }, []);

  useEffect(() => {
    if (!loading && user) {
      navigate(getUserHomePath(user), { replace: true });
    }
  }, [loading, navigate, user]);

  async function completeSignIn(result) {
    if (result.status === "complete" && result.createdSessionId) {
      await setActive({ session: result.createdSessionId });
      navigate(clerkPaths.signInComplete, { replace: true });
      return true;
    }

    if (result.status === "needs_second_factor") {
      const factors = result.supportedSecondFactors ?? [];
      const hasTotp = factors.some((factor) => factor.strategy === "totp");
      const hasBackupCode = factors.some(
        (factor) => factor.strategy === "backup_code",
      );

      if (!hasTotp && !hasBackupCode) {
        throw new Error(
          "This account requires a second factor that is not available in e-OPD. Contact an administrator.",
        );
      }

      setSecondFactorStrategies(
        [hasTotp ? "totp" : null, hasBackupCode ? "backup_code" : null].filter(
          Boolean,
        ),
      );
      setSecondFactorStrategy(hasTotp ? "totp" : "backup_code");
      setSecondFactorCode("");
      setStep("second-factor");
      return false;
    }

    if (result.status === "needs_new_password") {
      setNewPassword("");
      setConfirmPassword("");
      setStep("new-password");
      return false;
    }

    throw new Error("Clerk could not finish sign-in. Please try again.");
  }

  async function signInWithPassword(event) {
    event.preventDefault();
    const normalizedIdentifier = identifier.trim();

    if (!normalizedIdentifier || !password) {
      setError("Enter your username or email and password.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");

    try {
      const result = await signIn.create({
        strategy: "password",
        identifier: normalizedIdentifier,
        password,
      });
      await completeSignIn(result);
    } catch (requestError) {
      setError(getClerkErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function sendEmailCode() {
    const normalizedIdentifier = identifier.trim();

    if (!normalizedIdentifier) {
      setError("Enter your username or email before requesting a code.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");

    try {
      const identified = await signIn.create({
        identifier: normalizedIdentifier,
      });
      const emailFactor = identified.supportedFirstFactors?.find(
        (factor) => factor.strategy === "email_code",
      );

      if (!emailFactor?.emailAddressId) {
        throw new Error(
          "Email verification code sign-in is unavailable for this account.",
        );
      }

      await identified.prepareFirstFactor({
        strategy: "email_code",
        emailAddressId: emailFactor.emailAddressId,
      });
      setEmailAddressId(emailFactor.emailAddressId);
      setEmailDestination(emailFactor.safeIdentifier ?? "your verified email");
      setEmailCode("");
      setStep("email-code");
      setNotice(
        `We sent a six-digit code to ${emailFactor.safeIdentifier ?? "your verified email"}.`,
      );
    } catch (requestError) {
      setError(getClerkErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function resendEmailCode() {
    if (!emailAddressId) {
      await sendEmailCode();
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");

    try {
      await signIn.prepareFirstFactor({
        strategy: "email_code",
        emailAddressId,
      });
      setNotice(`A new code was sent to ${emailDestination}.`);
    } catch (requestError) {
      setError(getClerkErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function verifyEmailCode(event) {
    event.preventDefault();
    const normalizedCode = emailCode.replace(/\D/g, "");

    if (normalizedCode.length !== 6) {
      setError("Enter the six-digit verification code from your email.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");

    try {
      const result = await signIn.attemptFirstFactor({
        strategy: "email_code",
        code: normalizedCode,
      });
      await completeSignIn(result);
    } catch (requestError) {
      setError(getClerkErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function verifySecondFactor(event) {
    event.preventDefault();
    const normalizedCode = secondFactorCode.trim();

    if (!normalizedCode) {
      setError(
        secondFactorStrategy === "totp"
          ? "Enter the six-digit code from your authenticator app."
          : "Enter one of your backup codes.",
      );
      return;
    }

    setBusy(true);
    setError("");

    try {
      const result = await signIn.attemptSecondFactor({
        strategy: secondFactorStrategy,
        code:
          secondFactorStrategy === "totp"
            ? normalizedCode.replace(/\D/g, "")
            : normalizedCode,
      });
      await completeSignIn(result);
    } catch (requestError) {
      setError(getClerkErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function setRequiredPassword(event) {
    event.preventDefault();

    if (newPassword.length < 12) {
      setError("Your password must contain at least 12 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("The password and confirmation do not match.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      const result = await signIn.resetPassword({
        password: newPassword,
        signOutOfOtherSessions: true,
      });
      await completeSignIn(result);
    } catch (requestError) {
      setError(getClerkErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  function returnToCredentials() {
    setStep("credentials");
    setPassword("");
    setEmailCode("");
    setSecondFactorCode("");
    setError("");
    setNotice("");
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

  if (!isSignInLoaded || !signIn) {
    return <LoadingAuthState />;
  }

  return (
    <div className="w-full">
      <div className="text-center">
        <h2 className="text-xl font-black text-slate-950">Sign in to e-OPD</h2>
        <p className="mt-1 text-sm text-slate-500">
          Welcome back. Please sign in to continue.
        </p>
      </div>

      <div className="mt-6 space-y-4">
        <FormError message={error} />
        {notice ? (
          <div
            className="rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm font-semibold leading-6 text-cyan-900"
            role="status"
          >
            {notice}
          </div>
        ) : null}

        {step === "credentials" ? (
          <>
            <form className="space-y-4" onSubmit={signInWithPassword}>
              <div>
                <label
                  className="block text-sm font-bold text-slate-800"
                  htmlFor="login-identifier"
                >
                  Username or email address
                </label>
                <input
                  id="login-identifier"
                  className="aesthetic-input mt-1"
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                  disabled={busy}
                  required
                />
              </div>
              <div>
                <label
                  className="block text-sm font-bold text-slate-800"
                  htmlFor="login-password"
                >
                  Password
                </label>
                <div className="relative mt-1">
                  <input
                    id="login-password"
                    className="aesthetic-input pr-20"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    disabled={busy}
                    required
                  />
                  <button
                    type="button"
                    className="absolute inset-y-0 right-0 flex items-center px-4 text-sm font-black text-cyan-700 transition hover:text-cyan-900 disabled:opacity-50"
                    onClick={() => setShowPassword((current) => !current)}
                    disabled={busy}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                className="primary-action w-full"
                disabled={busy}
              >
                {busy ? "Signing in..." : "Sign in with password"}
              </button>
            </form>

            <div className="flex items-center gap-3" aria-hidden="true">
              <span className="h-px flex-1 bg-slate-200" />
              <span className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">
                Other methods
              </span>
              <span className="h-px flex-1 bg-slate-200" />
            </div>

            <button
              type="button"
              className="quiet-action w-full py-3"
              onClick={sendEmailCode}
              disabled={busy}
            >
              Sign in with email verification code
            </button>
            <ClerkGoogleAuthButton
              mode="sign-in"
              onError={setError}
              onStatus={setNotice}
            />
            <p className="text-center text-sm text-slate-600">
              Don&apos;t have an account?{" "}
              <Link
                className="font-black text-cyan-700 hover:text-cyan-900"
                to={clerkPaths.signUp}
              >
                Sign up
              </Link>
            </p>
          </>
        ) : null}

        {step === "email-code" ? (
          <form className="space-y-4" onSubmit={verifyEmailCode}>
            <div>
              <label
                className="block text-sm font-bold text-slate-800"
                htmlFor="login-email-code"
              >
                Six-digit email code
              </label>
              <input
                id="login-email-code"
                className="aesthetic-input mt-1 text-center font-mono text-lg tracking-[0.35em]"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={emailCode}
                onChange={(event) =>
                  setEmailCode(event.target.value.replace(/\D/g, ""))
                }
                disabled={busy}
                required
              />
            </div>
            <button type="submit" className="primary-action w-full" disabled={busy}>
              {busy ? "Verifying..." : "Verify and sign in"}
            </button>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                className="quiet-action"
                onClick={resendEmailCode}
                disabled={busy}
              >
                Send a new code
              </button>
              <button
                type="button"
                className="quiet-action"
                onClick={returnToCredentials}
                disabled={busy}
              >
                Back to password
              </button>
            </div>
          </form>
        ) : null}

        {step === "second-factor" ? (
          <form className="space-y-4" onSubmit={verifySecondFactor}>
            <div>
              <p className="text-sm font-black text-slate-950">
                Complete two-step verification
              </p>
              <p className="mt-1 text-sm leading-6 text-slate-600">
                {secondFactorStrategy === "totp"
                  ? "Enter the current code from your authenticator app. No code is sent to Gmail for this step."
                  : "Enter one of the backup codes you saved when authenticator verification was connected."}
              </p>
            </div>
            <div>
              <label
                className="block text-sm font-bold text-slate-800"
                htmlFor="login-second-factor"
              >
                {secondFactorStrategy === "totp"
                  ? "Six-digit authenticator code"
                  : "Backup code"}
              </label>
              <input
                id="login-second-factor"
                className="aesthetic-input mt-1 text-center font-mono text-lg"
                type="text"
                inputMode={secondFactorStrategy === "totp" ? "numeric" : "text"}
                autoComplete="one-time-code"
                maxLength={secondFactorStrategy === "totp" ? 6 : undefined}
                value={secondFactorCode}
                onChange={(event) => setSecondFactorCode(event.target.value)}
                disabled={busy}
                required
              />
            </div>
            <button type="submit" className="primary-action w-full" disabled={busy}>
              {busy ? "Verifying..." : "Verify and continue"}
            </button>
            {secondFactorStrategies.length > 1 ? (
              <button
                type="button"
                className="quiet-action w-full"
                onClick={() => {
                  setSecondFactorStrategy((current) =>
                    current === "totp" ? "backup_code" : "totp",
                  );
                  setSecondFactorCode("");
                  setError("");
                }}
                disabled={busy}
              >
                {secondFactorStrategy === "totp"
                  ? "Use a backup code"
                  : "Use authenticator code"}
              </button>
            ) : null}
          </form>
        ) : null}

        {step === "new-password" ? (
          <form className="space-y-4" onSubmit={setRequiredPassword}>
            <p className="text-sm leading-6 text-slate-600">
              This account must set a new password before sign-in can finish.
            </p>
            <div>
              <label
                className="block text-sm font-bold text-slate-800"
                htmlFor="required-password"
              >
                New password
              </label>
              <input
                id="required-password"
                className="aesthetic-input mt-1"
                type="password"
                autoComplete="new-password"
                minLength={12}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                disabled={busy}
                required
              />
            </div>
            <div>
              <label
                className="block text-sm font-bold text-slate-800"
                htmlFor="required-password-confirmation"
              >
                Confirm new password
              </label>
              <input
                id="required-password-confirmation"
                className="aesthetic-input mt-1"
                type="password"
                autoComplete="new-password"
                minLength={12}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                disabled={busy}
                required
              />
            </div>
            <button type="submit" className="primary-action w-full" disabled={busy}>
              {busy ? "Saving password..." : "Set password and continue"}
            </button>
          </form>
        ) : null}
      </div>

      <div className="mt-5 rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-3 text-center text-xs leading-5 text-cyan-900">
        <strong>Patients:</strong> password sign-in is the main option. Email
        verification code and Google are available as other methods. An
        authenticator app is optional for patients and required for personnel.
      </div>
      <AuthLegalNotice />
    </div>
  );
}

export function LoginPage() {
  if (!isClerkConfigured) {
    return <ConfigurationRequired />;
  }

  return <ConfiguredLoginPage />;
}
