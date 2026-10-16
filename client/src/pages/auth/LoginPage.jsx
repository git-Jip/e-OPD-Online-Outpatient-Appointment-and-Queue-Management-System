import { useSignIn } from "@clerk/react/legacy";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ClerkGoogleAuthButton } from "../../components/common/ClerkGoogleAuth.jsx";
import { AuthLegalNotice } from "../../components/common/LegalLinks.jsx";
import {
  EyeIcon,
  EyeOffIcon,
  PasswordField,
} from "../../components/common/PasswordField.jsx";
import { PasswordRequirements } from "../../components/common/PasswordRequirements.jsx";
import { minPasswordLength, passwordHelperText } from "../../config/passwordPolicy.js";
import { usePasswordBreachCheck } from "../../hooks/usePasswordBreachCheck.js";
import {
  getClerkErrorMessage,
  getClerkFieldError,
} from "../../utils/clerkErrors.js";
import {
  clerkAuthModeStorageKey,
  clerkPaths,
  isClerkConfigured,
} from "../../config/clerk.js";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { isApplicationMfaClientEnabled } from "../../config/applicationMfa.js";
import { getUserHomePath } from "../../utils/auth.js";
import { clearPatientSignupChoice } from "../../utils/patientSignupChoice.js";
import { clearPatientSignupDraft } from "../../utils/patientSignupDraft.js";
import {
  clearGoogleAuthFlow,
  hasFreshGoogleSyncPending,
} from "../../utils/clerkGoogleFlow.js";

function LoadingAuthState() {
  return (
    <div
      aria-label="Preparing secure sign-in"
      className="space-y-4 py-8"
      role="status"
    >
      <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-brand-100 border-t-brand-700" />
      <p className="text-center text-sm font-medium text-ink-soft">
        Preparing secure sign-in...
      </p>
    </div>
  );
}

function ConfigurationRequired() {
  return (
    <div className="rounded-xl border border-pending-200 bg-pending-50 p-5">
      <p className="font-semibold text-pending-950">Sign-in is not configured</p>
      <p className="mt-2 text-sm leading-6 text-pending-800">
        The administrator must add the Clerk publishable key before accounts can
        sign in. The previous local password form has been disabled so it cannot
        bypass multi-factor authentication.
      </p>
    </div>
  );
}

function SyncFailure({ message, onRetry, onSignOut }) {
  return (
    <div className="rounded-xl border border-danger-200 bg-danger-50 p-5">
      <p className="font-semibold text-danger-950">We could not open your e-OPD account</p>
      <p className="mt-2 text-sm leading-6 text-danger-800">{message}</p>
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

// Collapsing unknown-account and wrong-password into a single message is a
// security behaviour scoped to this one call, so it stays an explicit argument
// rather than becoming the shared default.
function getPasswordSignInErrorMessage(error) {
  return getClerkErrorMessage(error, { collapseCredentials: true });
}

// Sign-in states that still need a code before Clerk can create the session.
const pendingSecondFactorStatuses = ["needs_second_factor", "needs_client_trust"];

const secondFactorCopy = {
  totp: {
    title: "Two-step verification",
    description: () =>
      "Enter the six-digit code from your authenticator app (not your email).",
    label: "Authenticator code",
    missing: "Enter the six-digit code from your authenticator app.",
  },
  backup_code: {
    title: "Two-step verification",
    description: () =>
      "Enter one of the backup codes you saved when you set up your authenticator.",
    label: "Backup code",
    missing: "Enter one of your backup codes.",
  },
  email_code: {
    title: "Confirm it's you",
    description: (destination) =>
      `This browser is new for your account. Enter the six-digit code we sent to ${destination}.`,
    label: "Email code",
    missing: "Enter the six-digit code we sent to your email.",
  },
};

function FormError({ message }) {
  if (!message) {
    return null;
  }

  return (
    <div
      className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-semibold leading-6 text-danger-800"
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
  const [emailCodeStrategy, setEmailCodeStrategy] = useState("email_code");
  const [emailAddressId, setEmailAddressId] = useState("");
  const [emailDestination, setEmailDestination] = useState("");
  const [secondFactorCode, setSecondFactorCode] = useState("");
  const [secondFactorStrategy, setSecondFactorStrategy] = useState("totp");
  const [secondFactorStrategies, setSecondFactorStrategies] = useState([]);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [newPasswordError, setNewPasswordError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const resumedPendingSignInRef = useRef(false);
  const newPasswordBreachStatus = usePasswordBreachCheck(newPassword);

  // Clear on change, otherwise a submit error stays red while the patient is
  // already typing the fix. Guarded so no no-op update runs per keystroke.
  function handleNewPasswordChange(event) {
    setNewPassword(event.target.value);
    if (error) setError("");
    if (newPasswordError) setNewPasswordError("");
  }

  function handleConfirmPasswordChange(event) {
    setConfirmPassword(event.target.value);
    if (error) setError("");
  }

  useEffect(() => {
    sessionStorage.setItem(clerkAuthModeStorageKey, "sign-in");
  }, []);

  useEffect(() => {
    if (!loading && user) {
      navigate(getUserHomePath(user), { replace: true });
    }
  }, [loading, navigate, user]);

  // After Google, Clerk parks a sign-in that still needs a code and sends the
  // browser here (as #/factor-two). Resume it instead of showing a fresh form,
  // which would otherwise restart Google and loop back to this page. Only do
  // this right after a Google redirect, so a plain visit shows the normal form.
  useEffect(() => {
    const returnedFromGoogle =
      window.location.hash.startsWith("#/factor-two") ||
      hasFreshGoogleSyncPending();

    if (
      !isSignInLoaded ||
      !signIn ||
      resumedPendingSignInRef.current ||
      !returnedFromGoogle ||
      !pendingSecondFactorStatuses.includes(signIn.status)
    ) {
      return;
    }

    resumedPendingSignInRef.current = true;
    if (window.location.hash) {
      navigate(clerkPaths.signIn, { replace: true });
    }
    completeSignIn(signIn).catch((requestError) => {
      setError(getClerkErrorMessage(requestError));
    });
  });

  async function completeSignIn(result) {
    if (result.status === "complete" && result.createdSessionId) {
      await setActive({ session: result.createdSessionId });
      navigate(clerkPaths.signInComplete, { replace: true });
      return true;
    }

    if (pendingSecondFactorStatuses.includes(result.status)) {
      const factors = result.supportedSecondFactors ?? [];
      const hasTotp = factors.some((factor) => factor.strategy === "totp");
      const hasBackupCode = factors.some(
        (factor) => factor.strategy === "backup_code",
      );
      const emailFactor = factors.find(
        (factor) => factor.strategy === "email_code",
      );

      if (isApplicationMfaClientEnabled && (hasTotp || hasBackupCode)) {
        throw new Error(
          "This account still requires Clerk-managed MFA. Contact an administrator to finish the security migration.",
        );
      }

      if (hasTotp || hasBackupCode) {
        setSecondFactorStrategies(
          [hasTotp ? "totp" : null, hasBackupCode ? "backup_code" : null].filter(
            Boolean,
          ),
        );
        setSecondFactorStrategy(hasTotp ? "totp" : "backup_code");
      } else if (emailFactor) {
        // New-device (client trust) verification sends a code to the email.
        await result.prepareSecondFactor({
          strategy: "email_code",
          emailAddressId: emailFactor.emailAddressId,
        });
        setSecondFactorStrategies(["email_code"]);
        setSecondFactorStrategy("email_code");
        setEmailDestination(emailFactor.safeIdentifier ?? "your verified email");
      } else {
        throw new Error(
          "This account requires a second factor that is not available in e-OPD. Contact an administrator.",
        );
      }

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
      setError(getPasswordSignInErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  // Sends a sign-in code ("email_code") or a password reset code
  // ("reset_password_email_code"); both continue in the email-code step.
  async function sendEmailCode(strategy = "email_code") {
    const normalizedIdentifier = identifier.trim();
    const isReset = strategy === "reset_password_email_code";

    if (!normalizedIdentifier) {
      setError(
        isReset
          ? "Enter your username or email first, then choose Forgot password."
          : "Enter your username or email before requesting a code.",
      );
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
        (factor) => factor.strategy === strategy,
      );

      if (!emailFactor?.emailAddressId) {
        throw new Error(
          isReset
            ? "Password reset is unavailable for this account. Sign in with an email verification code or Google instead."
            : "Email verification code sign-in is unavailable for this account.",
        );
      }

      await identified.prepareFirstFactor({
        strategy,
        emailAddressId: emailFactor.emailAddressId,
      });
      setEmailCodeStrategy(strategy);
      setEmailAddressId(emailFactor.emailAddressId);
      setEmailDestination(emailFactor.safeIdentifier ?? "your verified email");
      setEmailCode("");
      setStep("email-code");
    } catch (requestError) {
      setError(getClerkErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function resendEmailCode() {
    if (!emailAddressId) {
      await sendEmailCode(emailCodeStrategy);
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");

    try {
      await signIn.prepareFirstFactor({
        strategy: emailCodeStrategy,
        emailAddressId,
      });
      setNotice("We sent you a new code.");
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
        strategy: emailCodeStrategy,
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
      setError(secondFactorCopy[secondFactorStrategy].missing);
      return;
    }

    setBusy(true);
    setError("");

    try {
      const result = await signIn.attemptSecondFactor({
        strategy: secondFactorStrategy,
        code:
          secondFactorStrategy === "backup_code"
            ? normalizedCode
            : normalizedCode.replace(/\D/g, ""),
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

    if (newPassword.length < minPasswordLength) {
      setNewPasswordError(passwordHelperText);
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("The password and confirmation do not match.");
      return;
    }

    setBusy(true);
    setError("");
    setNewPasswordError("");

    try {
      const result = await signIn.resetPassword({
        password: newPassword,
        signOutOfOtherSessions: true,
      });
      await completeSignIn(result);
    } catch (requestError) {
      // Field-scoped codes (too short, breached, too weak) belong on the input
      // itself; everything else goes to the page-level alert.
      const fieldError = getClerkFieldError(requestError);

      if (fieldError) {
        setNewPasswordError(fieldError);
      } else {
        setError(getClerkErrorMessage(requestError));
      }
    } finally {
      setBusy(false);
    }
  }

  function returnToCredentials() {
    setStep("credentials");
    setPassword("");
    setEmailCode("");
    setEmailCodeStrategy("email_code");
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

  const isPasswordReset = emailCodeStrategy === "reset_password_email_code";
  const heading = {
    credentials: {
      title: "Sign in to e-OPD",
      description: "Welcome back. Please sign in to continue.",
    },
    "email-code": {
      title: isPasswordReset ? "Reset your password" : "Check your email",
      description: `Enter the six-digit code we sent to ${emailDestination || "your email"}.`,
    },
    "second-factor": {
      title: secondFactorCopy[secondFactorStrategy].title,
      description: secondFactorCopy[secondFactorStrategy].description(
        emailDestination || "your email",
      ),
    },
    "new-password": isPasswordReset
      ? {
          title: "Choose a new password",
          description:
            `${passwordHelperText} Other devices signed in to this account will be signed out.`,
        }
      : {
          title: "Set a new password",
          description:
            "This account must set a new password before sign-in can finish.",
        },
  }[step];
  const textLinkClass =
    "font-semibold text-accent-700 transition hover:text-accent-800 disabled:opacity-50";

  return (
    <div className="w-full">
      <div className="text-center">
        <h2 className="text-2xl font-semibold tracking-tight text-ink">{heading.title}</h2>
        <p className="mt-1 text-sm leading-6 text-ink-soft">
          {heading.description}
        </p>
      </div>

      <div className="mt-6 space-y-4">
        <FormError message={error} />
        {notice ? (
          <div
            className="rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm font-semibold leading-6 text-brand-900"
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
                  className="block text-sm font-medium text-ink"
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
                <div className="flex items-center justify-between gap-3">
                  <label
                    className="block text-sm font-medium text-ink"
                    htmlFor="login-password"
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    className="text-sm font-semibold text-accent-700 transition hover:text-accent-800 disabled:opacity-50"
                    onClick={() => sendEmailCode("reset_password_email_code")}
                    disabled={busy}
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative mt-1">
                  <input
                    id="login-password"
                    className="aesthetic-input pr-14"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    disabled={busy}
                    required
                  />
                  <button
                    type="button"
                    className="absolute right-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-xl text-ink-soft transition hover:bg-brand-50 hover:text-brand-700 disabled:opacity-50"
                    onClick={() => setShowPassword((current) => !current)}
                    disabled={busy}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? <EyeOffIcon /> : <EyeIcon />}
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
              <span className="h-px flex-1 bg-hairline" />
              <span className="text-xs font-medium text-ink-soft">
                Other methods
              </span>
              <span className="h-px flex-1 bg-hairline" />
            </div>

            <button
              type="button"
              className="quiet-action w-full py-3"
              onClick={() => sendEmailCode()}
              disabled={busy}
            >
              Sign in with email verification code
            </button>
            <ClerkGoogleAuthButton
              loginHint={identifier}
              mode="sign-in"
              onError={setError}
              onStatus={setNotice}
            />
            <p className="text-center text-sm text-ink-soft">
              Don&apos;t have an account?{" "}
              <Link
                className="font-semibold text-accent-700 hover:text-accent-800"
                to={clerkPaths.signUp}
              >
                Sign up
              </Link>
            </p>
          </>
        ) : null}

        {step === "email-code" ? (
          <form className="space-y-4" onSubmit={verifyEmailCode}>
            <label className="sr-only" htmlFor="login-email-code">
              Six-digit email code
            </label>
            <input
              id="login-email-code"
              className="aesthetic-input text-center font-mono text-lg tracking-[0.35em]"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="000000"
              value={emailCode}
              onChange={(event) =>
                setEmailCode(event.target.value.replace(/\D/g, ""))
              }
              disabled={busy}
              required
            />
            <button type="submit" className="primary-action w-full" disabled={busy}>
              {busy
                ? "Verifying..."
                : isPasswordReset
                  ? "Continue"
                  : "Verify and sign in"}
            </button>
            <div className="flex items-center justify-between text-sm">
              <button
                type="button"
                className={textLinkClass}
                onClick={resendEmailCode}
                disabled={busy}
              >
                Resend code
              </button>
              <button
                type="button"
                className={textLinkClass}
                onClick={returnToCredentials}
                disabled={busy}
              >
                Back to sign in
              </button>
            </div>
          </form>
        ) : null}

        {step === "second-factor" ? (
          <form className="space-y-4" onSubmit={verifySecondFactor}>
            <label className="sr-only" htmlFor="login-second-factor">
              {secondFactorCopy[secondFactorStrategy].label}
            </label>
            <input
              id="login-second-factor"
              className="aesthetic-input text-center font-mono text-lg"
              type="text"
              inputMode={secondFactorStrategy === "backup_code" ? "text" : "numeric"}
              autoComplete="one-time-code"
              maxLength={secondFactorStrategy === "backup_code" ? undefined : 6}
              placeholder={secondFactorStrategy === "backup_code" ? "Backup code" : "000000"}
              value={secondFactorCode}
              onChange={(event) => setSecondFactorCode(event.target.value)}
              disabled={busy}
              required
            />
            <button type="submit" className="primary-action w-full" disabled={busy}>
              {busy ? "Verifying..." : "Verify and continue"}
            </button>
            <div className="flex items-center justify-between text-sm">
              {secondFactorStrategies.length > 1 ? (
                <button
                  type="button"
                  className={textLinkClass}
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
              ) : (
                <span />
              )}
              <button
                type="button"
                className={textLinkClass}
                onClick={() => {
                  clearGoogleAuthFlow();
                  returnToCredentials();
                }}
                disabled={busy}
              >
                Back to sign in
              </button>
            </div>
          </form>
        ) : null}

        {step === "new-password" ? (
          <form className="space-y-4" onSubmit={setRequiredPassword}>
            <PasswordField
              label="New password"
              id="required-password"
              name="required-password"
              autoComplete="new-password"
              minLength={minPasswordLength}
              value={newPassword}
              onChange={handleNewPasswordChange}
              error={newPasswordError}
              describedBy="required-password-requirements"
              visible={showNewPassword}
              onToggleVisibility={() => setShowNewPassword((current) => !current)}
              disabled={busy}
              required
            />
            <PasswordField
              label="Confirm new password"
              id="required-password-confirmation"
              name="required-password-confirmation"
              autoComplete="new-password"
              minLength={minPasswordLength}
              value={confirmPassword}
              onChange={handleConfirmPasswordChange}
              visible={showConfirmPassword}
              onToggleVisibility={() => setShowConfirmPassword((current) => !current)}
              disabled={busy}
              required
            />
            <PasswordRequirements
              id="required-password-requirements"
              password={newPassword}
              confirmPassword={confirmPassword}
              breachStatus={newPasswordBreachStatus}
            />
            <button type="submit" className="primary-action w-full" disabled={busy}>
              {busy
                ? "Saving password..."
                : isPasswordReset
                  ? "Save new password"
                  : "Set password and continue"}
            </button>
          </form>
        ) : null}
      </div>

      {step === "credentials" ? (
        <>
          <div className="mt-5 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-center text-xs leading-5 text-brand-900">
            <strong>Patients:</strong> password sign-in is the main option. Email
            verification code and Google are available as other methods. An
            authenticator app is optional for patients and required for personnel.
          </div>
          <AuthLegalNotice />
        </>
      ) : null}
    </div>
  );
}

export function LoginPage() {
  useEffect(() => {
    clearPatientSignupChoice();
    clearPatientSignupDraft();
  }, []);

  if (!isClerkConfigured) {
    return <ConfigurationRequired />;
  }

  return <ConfiguredLoginPage />;
}
