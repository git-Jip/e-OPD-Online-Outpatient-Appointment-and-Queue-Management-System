import {
  TaskResetPassword,
  TaskSetupMFA,
  UserProfile,
  useReverification,
  useSession,
  useUser,
} from "@clerk/react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { isApplicationMfaClientEnabled } from "../../config/applicationMfa.js";
import {
  clerkAuthModeStorageKey,
  clerkPaths,
  isClerkConfigured,
} from "../../config/clerk.js";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { getSignupCompletionPath, getUserHomePath } from "../../utils/auth.js";
import { clearPatientSignupChoice } from "../../utils/patientSignupChoice.js";
import { clearPatientSignupDraft } from "../../utils/patientSignupDraft.js";
import { PasswordField } from "../../components/common/PasswordField.jsx";
import { PasswordRequirements } from "../../components/common/PasswordRequirements.jsx";
import { minPasswordLength, passwordHelperText } from "../../config/passwordPolicy.js";
import { usePasswordBreachCheck } from "../../hooks/usePasswordBreachCheck.js";
import { getClerkErrorMessage, getClerkFieldError } from "../../utils/clerkErrors.js";

function LoadingSecurityState({ label }) {
  return (
    <div className="space-y-4 py-8" role="status" aria-label={label}>
      <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-brand-100 border-t-brand-700" />
      <p className="text-center text-sm font-medium text-ink-soft">{label}</p>
    </div>
  );
}

function ConfigurationRequired() {
  return (
    <div className="rounded-xl border border-pending-200 bg-pending-50 p-5">
      <p className="font-semibold text-pending-950">Account security is unavailable</p>
      <p className="mt-2 text-sm leading-6 text-pending-800">
        Clerk must be configured before multi-factor authentication and account
        security settings can be used.
      </p>
    </div>
  );
}

function getClerkSecurityError(error) {
  return getClerkErrorMessage(error);
}

function EmailVerifiedPasswordChange() {
  const { isLoaded: isSessionLoaded, session } = useSession();
  const { isLoaded: isUserLoaded, isSignedIn, user } = useUser();
  const [step, setStep] = useState("request");
  const [code, setCode] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [newPasswordError, setNewPasswordError] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const updatePassword = useReverification((passwords) =>
    user?.updatePassword(passwords),
  );

  const primaryEmail = user?.primaryEmailAddress?.emailAddress;
  const newPasswordBreachStatus = usePasswordBreachCheck(newPassword);

  // Clear on change, otherwise a submit error stays red while the patient is
  // already typing the fix. Guarded so no no-op update runs per keystroke.
  function handleCurrentPasswordChange(event) {
    setCurrentPassword(event.target.value);
    if (error) setError("");
  }

  function handleNewPasswordChange(event) {
    setNewPassword(event.target.value);
    if (error) setError("");
    if (newPasswordError) setNewPasswordError("");
  }

  function handleConfirmPasswordChange(event) {
    setConfirmPassword(event.target.value);
    if (error) setError("");
  }

  async function sendVerificationCode() {
    if (!session || !user?.primaryEmailAddressId) {
      setError(
        "A verified primary email address is required to change your password.",
      );
      return;
    }

    setBusy(true);
    setError("");

    try {
      const verification = await session.startVerification({
        level: "first_factor",
      });
      const emailFactor = verification.supportedFirstFactors?.find(
        (factor) =>
          factor.strategy === "email_code" &&
          factor.emailAddressId === user.primaryEmailAddressId,
      );

      if (!emailFactor) {
        throw new Error(
          "Email-code verification is not available for this account.",
        );
      }

      await session.prepareFirstFactorVerification({
        strategy: "email_code",
        emailAddressId: emailFactor.emailAddressId,
      });
      setCode("");
      setStep("verify");
    } catch (requestError) {
      setError(getClerkSecurityError(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(event) {
    event.preventDefault();
    const normalizedCode = code.replace(/\D/g, "");

    if (normalizedCode.length !== 6) {
      setError("Enter the six-digit verification code from your email.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      const verification = await session?.attemptFirstFactorVerification({
        strategy: "email_code",
        code: normalizedCode,
      });

      if (verification?.status !== "complete") {
        throw new Error("The email code could not be verified.");
      }

      setStep("password");
    } catch (requestError) {
      setError(getClerkSecurityError(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(event) {
    event.preventDefault();

    if (newPassword.length < minPasswordLength) {
      setNewPasswordError(passwordHelperText);
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("The new password and confirmation do not match.");
      return;
    }

    if (user?.passwordEnabled && !currentPassword) {
      setError("Enter your current password.");
      return;
    }

    setBusy(true);
    setError("");
    setNewPasswordError("");

    try {
      const passwordUpdate = {
        newPassword,
        signOutOfOtherSessions: true,
      };

      if (user?.passwordEnabled) {
        passwordUpdate.currentPassword = currentPassword;
      }

      const result = await updatePassword(passwordUpdate);
      if (!result) {
        throw new Error("Password change was cancelled.");
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setCode("");
      setStep("complete");
    } catch (requestError) {
      // Field-scoped codes (too short, breached, too weak, reused) belong on
      // the input itself; a cancelled reverification and everything else goes
      // to the page-level alert.
      const fieldError = getClerkFieldError(requestError);

      if (fieldError) {
        setNewPasswordError(fieldError);
      } else {
        setError(getClerkSecurityError(requestError));
      }
    } finally {
      setBusy(false);
    }
  }

  if (!isSessionLoaded || !isUserLoaded) {
    return <LoadingSecurityState label="Loading password security..." />;
  }

  if (!isSignedIn || !user || !session) {
    return null;
  }

  return (
    <div className="rounded-xl border border-brand-200 bg-brand-50/60 p-5 sm:p-6">
      <div className="max-w-2xl">
        <p className="text-xs font-semibold text-brand-800">
          Email-verified password change
        </p>
        <h3 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
          Change password
        </h3>
        <p className="mt-2 text-sm leading-6 text-ink">
          Before accepting a new password, e-OPD sends a six-digit verification
          code to your primary email address. Other active sessions are signed
          out after the password changes.
        </p>
      </div>

      {error ? (
        <div
          className="mt-4 rounded-lg border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-semibold text-danger-800"
          role="alert"
        >
          {error}
        </div>
      ) : null}

      {step === "request" ? (
        <div className="mt-5 space-y-4">
          <p className="text-sm text-ink">
            Verification destination: <strong>{primaryEmail}</strong>
          </p>
          <button
            type="button"
            className="primary-action w-full sm:w-auto"
            onClick={sendVerificationCode}
            disabled={busy || !primaryEmail}
          >
            {busy ? "Sending code..." : "Send verification code"}
          </button>
        </div>
      ) : null}

      {step === "verify" ? (
        <form className="mt-5 max-w-md space-y-4" onSubmit={verifyCode}>
          <label
            className="block text-sm font-medium text-ink"
            htmlFor="password-change-code"
          >
            Six-digit email code
          </label>
          <input
            id="password-change-code"
            className="w-full rounded-lg border border-hairline bg-white px-3 py-2.5 text-base text-ink outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
            disabled={busy}
            required
          />
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="submit" className="primary-action" disabled={busy}>
              {busy ? "Verifying..." : "Verify code"}
            </button>
            <button
              type="button"
              className="quiet-action"
              onClick={sendVerificationCode}
              disabled={busy}
            >
              Send a new code
            </button>
          </div>
        </form>
      ) : null}

      {step === "password" ? (
        <form className="mt-5 max-w-md space-y-4" onSubmit={changePassword}>
          {user.passwordEnabled ? (
            <PasswordField
              label="Current password"
              id="current-password"
              name="current-password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={handleCurrentPasswordChange}
              visible={showCurrentPassword}
              onToggleVisibility={() => setShowCurrentPassword((current) => !current)}
              disabled={busy}
              required
            />
          ) : null}
          <div>
            <PasswordField
              label="New password"
              id="new-password"
              name="new-password"
              autoComplete="new-password"
              minLength={minPasswordLength}
              value={newPassword}
              onChange={handleNewPasswordChange}
              error={newPasswordError}
              describedBy="new-password-hint"
              visible={showNewPassword}
              onToggleVisibility={() => setShowNewPassword((current) => !current)}
              disabled={busy}
              required
            />
            <p className="mt-1 text-xs text-ink-soft" id="new-password-hint">
              {passwordHelperText}
            </p>
          </div>
          <PasswordField
            label="Confirm new password"
            id="confirm-password"
            name="confirm-password"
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
            password={newPassword}
            confirmPassword={confirmPassword}
            breachStatus={newPasswordBreachStatus}
          />
          <button
            type="submit"
            className="primary-action w-full sm:w-auto"
            disabled={busy}
          >
            {busy ? "Changing password..." : "Change password"}
          </button>
        </form>
      ) : null}

      {step === "complete" ? (
        <div className="mt-5 rounded-lg border border-success-200 bg-success-50 p-4">
          <p className="font-semibold text-success-900">
            Password changed securely
          </p>
          <p className="mt-1 text-sm leading-6 text-success-800">
            Your other sessions have been signed out. Use the new password the
            next time you sign in.
          </p>
          <button
            type="button"
            className="quiet-action mt-3"
            onClick={() => {
              setError("");
              setStep("request");
            }}
          >
            Change it again
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function SetupMfaTaskPage() {
  if (!isClerkConfigured) {
    return <ConfigurationRequired />;
  }

  const authMode = sessionStorage.getItem(clerkAuthModeStorageKey);

  return (
    <div className="w-full">
      <div className="mb-6 rounded-2xl border border-brand-200 bg-brand-50 p-4 text-left">
        <p className="font-semibold text-brand-950">
          Get this code from your authenticator app
        </p>
        <p className="mt-1 text-sm leading-6 text-brand-900">
          No code is sent to Gmail during this step. Open Google Authenticator,
          Microsoft Authenticator, or another authenticator app and enter its
          current six-digit code. If you did not scan the QR code, select Cancel
          and restart the authenticator setup.
        </p>
      </div>
      <div className="flex w-full justify-center">
        <TaskSetupMFA
          redirectUrlComplete={
            authMode === "sign-up"
              ? clerkPaths.signUpComplete
              : clerkPaths.signInComplete
          }
        />
      </div>
    </div>
  );
}

export function ResetPasswordTaskPage() {
  if (!isClerkConfigured) {
    return <ConfigurationRequired />;
  }

  return (
    <div className="flex w-full justify-center">
      <TaskResetPassword redirectUrlComplete={clerkPaths.signInComplete} />
    </div>
  );
}

export function AuthCompletePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    authError,
    clerkSignedIn,
    loading,
    logout,
    retryAuthSync,
    user,
  } = useAuth();

  useEffect(() => {
    if (!loading && user) {
      const isSignUp = new URLSearchParams(location.search).get("mode") === "sign-up";
      if (!isSignUp) {
        clearPatientSignupChoice();
        clearPatientSignupDraft();
      }
      navigate(isSignUp ? getSignupCompletionPath(user) : getUserHomePath(user), {
        replace: true,
      });
    }
  }, [loading, location.search, navigate, user]);

  if (!isClerkConfigured) {
    return <ConfigurationRequired />;
  }

  if (loading || user) {
    return <LoadingSecurityState label="Opening your secure account..." />;
  }

  if (!clerkSignedIn) {
    return <Navigate to={clerkPaths.signIn} replace />;
  }

  if (authError) {
    return (
      <div className="rounded-xl border border-danger-200 bg-danger-50 p-5">
        <p className="font-semibold text-danger-950">
          We could not connect your secure account to e-OPD
        </p>
        <p className="mt-2 text-sm leading-6 text-danger-800">{authError}</p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={retryAuthSync}
            className="primary-action flex-1"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={logout}
            className="quiet-action flex-1"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  return <LoadingSecurityState label="Finishing secure sign-in..." />;
}

export function PersonnelMfaEnrollmentPage() {
  const {
    authError,
    loading,
    logout,
    retryAuthSync,
    user: appUser,
  } = useAuth();
  const {
    isLoaded: isClerkUserLoaded,
    isSignedIn,
    user: clerkUser,
  } = useUser();
  const [totp, setTotp] = useState(null);
  const [code, setCode] = useState("");
  const [backupCodes, setBackupCodes] = useState([]);
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copiedLabel, setCopiedLabel] = useState("");

  const createTotp = useReverification(() => clerkUser?.createTOTP());
  const createBackupCodes = useReverification(() =>
    clerkUser?.createBackupCode(),
  );

  async function startEnrollment() {
    if (!clerkUser) {
      return;
    }

    setBusy(true);
    setError("");

    try {
      const result = await createTotp();
      if (!result?.uri || !result?.secret) {
        throw new Error("Authenticator setup could not be started.");
      }
      setTotp(result);
    } catch (requestError) {
      setError(getClerkSecurityError(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function verifyAuthenticator(event) {
    event.preventDefault();
    const normalizedCode = code.replace(/\D/g, "");

    if (normalizedCode.length !== 6) {
      setError("Enter the six-digit code shown in your authenticator app.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      const verifiedTotp = await clerkUser?.verifyTOTP({
        code: normalizedCode,
      });
      let codes = verifiedTotp?.backupCodes ?? [];

      if (codes.length === 0) {
        const backupCodeResource = await createBackupCodes();
        codes = backupCodeResource?.codes ?? [];
      }

      if (codes.length === 0) {
        throw new Error(
          "Backup codes could not be created. Please contact an administrator before continuing.",
        );
      }

      setBackupCodes(codes);
      setCode("");
    } catch (requestError) {
      setError(getClerkSecurityError(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function copySecurityValue(value, label) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedLabel(label);
      window.setTimeout(() => setCopiedLabel(""), 2500);
    } catch {
      setError("Copying was blocked by the browser. Select and copy it manually.");
    }
  }

  if (!isClerkConfigured) {
    return <ConfigurationRequired />;
  }

  if (loading || !isClerkUserLoaded) {
    return <LoadingSecurityState label="Checking account security..." />;
  }

  if (!isSignedIn || !clerkUser) {
    return <Navigate to={clerkPaths.signIn} replace />;
  }

  if (
    appUser &&
    (appUser.role === "PATIENT" || !appUser.mfa?.accessBlocked)
  ) {
    return <Navigate to={getUserHomePath(appUser)} replace />;
  }

  if (!appUser) {
    return (
      <div className="rounded-xl border border-danger-200 bg-danger-50 p-5">
        <p className="font-semibold text-danger-950">
          We could not check your hospital role
        </p>
        <p className="mt-2 text-sm leading-6 text-danger-800">
          {authError ||
            "Your secure account could not be connected to e-OPD. Try again or sign out."}
        </p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            className="primary-action flex-1"
            onClick={retryAuthSync}
          >
            Try again
          </button>
          <button
            type="button"
            className="quiet-action flex-1"
            onClick={logout}
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  const authenticatorIsConnected =
    clerkUser.totpEnabled || appUser.mfa?.enrolled;

  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm font-semibold text-accent-700">
          Required for hospital personnel
        </p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
          Secure your personnel account
        </h2>
        <p className="mt-2 text-sm leading-6 text-ink-soft">
          Personnel accounts must use an authenticator app. Patients can use
          e-OPD without completing this step.
        </p>
      </div>

      {error ? (
        <div
          className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-semibold text-danger-800"
          role="alert"
        >
          {error}
        </div>
      ) : null}

      {backupCodes.length > 0 ? (
        <section className="rounded-2xl border border-pending-200 bg-pending-50 p-5">
          <p className="text-sm font-semibold text-pending-800">
            Final step
          </p>
          <h3 className="mt-2 text-lg font-semibold text-ink">
            Save your backup codes
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink">
            Each code works once if your authenticator app is unavailable.
            Store them somewhere private before signing out.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-pending-200 bg-white p-4 font-mono text-sm font-semibold text-ink-soft">
            {backupCodes.map((backupCode) => (
              <span key={backupCode}>{backupCode}</span>
            ))}
          </div>
          <button
            type="button"
            className="quiet-action mt-3 w-full"
            onClick={() =>
              copySecurityValue(backupCodes.join("\n"), "backup codes")
            }
          >
            {copiedLabel === "backup codes"
              ? "Backup codes copied"
              : "Copy backup codes"}
          </button>
          <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-pending-200 bg-white p-3 text-sm font-semibold leading-6 text-ink">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 accent-brand-700"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
            />
            <span>I saved these backup codes somewhere private.</span>
          </label>
          <button
            type="button"
            className="primary-action mt-4 w-full disabled:cursor-not-allowed"
            disabled={!acknowledged || busy}
            onClick={logout}
          >
            Sign out and continue
          </button>
          <p className="mt-3 text-center text-xs leading-5 text-ink-soft">
            Sign in again and enter a code from your authenticator app to open
            your personnel workspace.
          </p>
        </section>
      ) : authenticatorIsConnected ? (
        <section className="rounded-2xl border border-brand-200 bg-brand-50 p-5">
          <p className="font-semibold text-brand-950">
            Your authenticator is connected
          </p>
          <p className="mt-2 text-sm leading-6 text-brand-900">
            This session has not completed authenticator verification. Sign out,
            then sign in again and enter the current six-digit code from your
            authenticator app.
          </p>
          <button
            type="button"
            className="primary-action mt-4 w-full"
            onClick={logout}
          >
            Sign out and sign in again
          </button>
        </section>
      ) : !totp ? (
        <section className="rounded-2xl border border-hairline bg-white p-5">
          <h3 className="text-lg font-semibold text-ink">
            1. Connect an authenticator app
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink-soft">
            Install Google Authenticator, Microsoft Authenticator, or another
            TOTP app on your phone. e-OPD does not send this code by Gmail.
          </p>
          <button
            type="button"
            className="primary-action mt-4 w-full"
            onClick={startEnrollment}
            disabled={busy}
          >
            {busy ? "Preparing setup..." : "Show setup code"}
          </button>
          <button
            type="button"
            className="quiet-action mt-2 w-full"
            onClick={logout}
            disabled={busy}
          >
            Sign out
          </button>
        </section>
      ) : (
        <section className="rounded-2xl border border-hairline bg-white p-5">
          <h3 className="text-lg font-semibold text-ink">
            2. Scan and verify
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink-soft">
            Scan this QR code in your authenticator app, then enter the
            six-digit code shown there.
          </p>
          <div className="mt-4 flex justify-center rounded-2xl border border-hairline bg-white p-4">
            <QRCodeSVG
              value={totp.uri}
              size={190}
              marginSize={2}
              title="Authenticator setup QR code"
            />
          </div>
          <div className="mt-4 rounded-xl border border-brand-200 bg-brand-50 p-3">
            <p className="text-xs font-semibold text-brand-800">
              Manual setup key
            </p>
            <p className="mt-1 break-all font-mono text-sm font-semibold text-ink">
              {totp.secret}
            </p>
            <button
              type="button"
              className="quiet-action mt-3 w-full"
              onClick={() => copySecurityValue(totp.secret, "setup key")}
            >
              {copiedLabel === "setup key" ? "Setup key copied" : "Copy setup key"}
            </button>
          </div>
          <form className="mt-4 space-y-3" onSubmit={verifyAuthenticator}>
            <label
              className="block text-sm font-medium text-ink"
              htmlFor="personnel-totp-code"
            >
              Six-digit authenticator code
            </label>
            <input
              id="personnel-totp-code"
              className="aesthetic-input text-center font-mono text-lg tracking-[0.35em]"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, ""))
              }
              disabled={busy}
              required
            />
            <button
              type="submit"
              className="primary-action w-full"
              disabled={busy}
            >
              {busy ? "Verifying..." : "Verify authenticator"}
            </button>
          </form>
        </section>
      )}
    </div>
  );
}

function ConnectedAccounts() {
  const { isLoaded, user } = useUser();
  const [accounts, setAccounts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const createAccount = useReverification((params) =>
    user?.createExternalAccount(params),
  );
  const destroyAccount = useReverification((account) => account.destroy());

  useEffect(() => {
    setAccounts(user?.externalAccounts ?? []);
  }, [user]);

  async function refreshAccounts() {
    if (!user) return;
    setBusy(true);
    setError("");
    try {
      const updated = await user.reload();
      setAccounts(updated.externalAccounts);
    } catch (refreshError) {
      setError(getClerkSecurityError(refreshError));
    } finally {
      setBusy(false);
    }
  }

  async function connectGoogle() {
    if (!user) return;
    setBusy(true);
    setError("");
    try {
      const result = await createAccount({
        strategy: "oauth_google",
        redirectUrl: `${window.location.origin}/account/security`,
      });
      const redirectUrl = result?.verification?.externalVerificationRedirectURL;
      if (!redirectUrl) {
        throw new Error("Google connection did not start. Please try again.");
      }
      window.location.assign(redirectUrl.toString());
    } catch (connectError) {
      setError(getClerkSecurityError(connectError));
      setBusy(false);
    }
  }

  async function disconnect(account) {
    if (!user || !window.confirm(`Disconnect ${account.providerTitle()}?`)) return;
    setBusy(true);
    setError("");
    try {
      await destroyAccount(account);
      const updated = await user.reload();
      setAccounts(updated.externalAccounts);
      if (updated.externalAccounts.some((item) => item.id === account.id)) {
        throw new Error("The account is still connected. Please try again.");
      }
    } catch (disconnectError) {
      setError(getClerkSecurityError(disconnectError));
    } finally {
      setBusy(false);
    }
  }

  const googleAccountExists = accounts.some(
    (account) => account.provider === "google" || account.provider === "oauth_google",
  );

  return (
    <div className="rounded-xl border border-hairline bg-white p-5 sm:p-6">
      <h3 className="text-lg font-semibold text-ink">Connected accounts</h3>
      <p className="mt-1 text-sm text-ink-soft">
        Manage sign-in providers connected to your account.
      </p>
      {error ? <p className="mt-3 text-sm text-danger-800" role="alert">{error}</p> : null}
      {!isLoaded ? <LoadingSecurityState label="Loading connected accounts..." /> : (
        <div className="mt-4 space-y-3">
          {accounts.length === 0 ? (
            <p className="text-sm text-ink-soft">No external accounts connected.</p>
          ) : accounts.map((account) => {
            const verified = account.verification?.status === "verified";
            const verificationUrl = account.verification?.externalVerificationRedirectURL;
            return (
              <div key={account.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-hairline px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-ink">{account.providerTitle()}</p>
                  <p className="text-xs text-ink-soft">{account.accountIdentifier()}</p>
                  <p className="text-xs text-ink-soft">
                    {verified
                      ? "Verified"
                      : account.verification?.error?.longMessage ?? "Not verified. Complete verification or remove this connection to try again."}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!verified && verificationUrl ? (
                    <a className="rounded-lg border border-hairline px-4 py-2 text-sm font-semibold text-accent-700 hover:bg-brand-50" href={verificationUrl.toString()}>
                      Continue verification
                    </a>
                  ) : null}
                  <button
                    type="button"
                    className="rounded-lg border border-hairline px-4 py-2 text-sm font-semibold text-ink hover:bg-brand-50 disabled:opacity-50"
                    disabled={busy}
                    onClick={() => disconnect(account)}
                  >
                    {verified ? "Disconnect" : "Remove connection"}
                  </button>
                </div>
              </div>
            );
          })}
          {!googleAccountExists ? (
            <button type="button" className="primary-action" disabled={busy} onClick={connectGoogle}>
              {busy ? "Connecting..." : "Connect Google"}
            </button>
          ) : null}
          <button type="button" className="text-sm font-semibold text-accent-700 underline disabled:opacity-50" disabled={busy} onClick={refreshAccounts}>
            Refresh connected accounts
          </button>
        </div>
      )}
    </div>
  );
}

function ActiveDevices() {
  const { isLoaded: isUserLoaded, user } = useUser();
  const { isLoaded: isSessionLoaded, session } = useSession();
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [revokingId, setRevokingId] = useState(null);
  const [error, setError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const revokeSession = useReverification((targetSession) =>
    targetSession.revoke(),
  );

  useEffect(() => {
    if (!isUserLoaded || !user) return;
    let active = true;
    setSessions([]);
    setLoading(true);
    setError("");
    setLoadFailed(false);
    user.getSessions().then(
      (result) => {
        if (active) {
          setSessions(result);
          setLoading(false);
        }
      },
      (loadError) => {
        if (active) {
          setError(getClerkSecurityError(loadError));
          setLoadFailed(true);
          setLoading(false);
        }
      },
    );
    return () => { active = false; };
  }, [isUserLoaded, user]);

  async function handleRevoke(targetSession) {
    if (!window.confirm("Sign out this other device?")) return;
    setRevokingId(targetSession.id);
    setError("");
    try {
      const result = await revokeSession(targetSession);
      if (!result) throw new Error("Session revocation was cancelled.");
      setSessions((current) => current.filter((item) => item.id !== targetSession.id));
    } catch (revokeError) {
      setError(getClerkSecurityError(revokeError));
    } finally {
      setRevokingId(null);
    }
  }

  const otherSessions = sessions.filter(
    (item) => item.status === "active" && item.id !== session?.id,
  );

  return (
    <div className="rounded-xl border border-hairline bg-white p-5 sm:p-6">
      <h3 className="text-lg font-semibold text-ink">Active devices</h3>
      <p className="mt-1 text-sm text-ink-soft">
        Review devices signed in to your account and sign out any you do not recognize.
      </p>
      {error ? <p className="mt-3 text-sm text-danger-800" role="alert">{error}</p> : null}
      {!isUserLoaded || !isSessionLoaded || (user && loading) ? (
        <LoadingSecurityState label="Loading active devices..." />
      ) : !user || !session ? (
        <p className="mt-4 text-sm text-ink-soft">Sign in to view active devices.</p>
      ) : loadFailed ? null : (
        <div className="mt-4 space-y-3">
          <p className="rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm font-medium text-ink">
            This device is signed in.
          </p>
          {otherSessions.length === 0 ? (
            <p className="text-sm text-ink-soft">No other active devices.</p>
          ) : otherSessions.map((item) => {
            const activity = item.latestActivity;
            const description = [activity?.browserName, activity?.deviceType, activity?.city, activity?.country]
              .filter(Boolean).join(" · ") || "Other device";
            return (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-hairline px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-ink">{description}</p>
                  {item.lastActiveAt ? (
                    <p className="text-xs text-ink-soft">Last active {new Date(item.lastActiveAt).toLocaleString()}</p>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="rounded-lg border border-hairline px-4 py-2 text-sm font-semibold text-ink hover:bg-brand-50 disabled:opacity-50"
                  disabled={revokingId !== null}
                  onClick={() => handleRevoke(item)}
                >
                  {revokingId === item.id ? "Signing out..." : "Sign out"}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function AccountSecurityPage() {
  const { user: appUser } = useAuth();

  if (!isClerkConfigured) {
    return <ConfigurationRequired />;
  }

  const isPatient = appUser?.role === "PATIENT";

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-hairline bg-white p-5 sm:p-6">
        <p className="text-sm font-semibold text-accent-700">
          Account protection
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
          Account security
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-ink-soft">
          {isApplicationMfaClientEnabled
            ? "Manage your password and authenticator security here."
            : isPatient
            ? "Manage your username, password, and active devices here. Authenticator verification is optional for patients and can be enabled for stronger account protection."
            : "Manage your username, password, backup codes, and active devices here. Authenticator verification is required for personnel accounts."}
        </p>
      </div>

      <EmailVerifiedPasswordChange />

      {isApplicationMfaClientEnabled ? (
        <>
          <div className="rounded-xl border border-hairline bg-white p-5">
            <h3 className="text-lg font-semibold text-ink">Authenticator app</h3>
            <p className="mt-1 text-sm text-ink-soft">
              {isPatient ? "Optional for patients." : "Required for personnel."}
            </p>
            <Link className="primary-action mt-3 inline-flex" to="/account/mfa-enrollment">
              Open authenticator security
            </Link>
          </div>
          <ConnectedAccounts />
          <ActiveDevices />
        </>
      ) : (

      <div className="min-w-0 overflow-x-auto rounded-xl border border-hairline bg-white p-2 sm:p-4">
        <div className="px-2 pb-3 pt-2 sm:px-3">
          <h3 className="text-lg font-semibold text-ink">
            Other security settings
          </h3>
          <p className="mt-1 text-sm leading-6 text-ink-soft">
            {isPatient
              ? "Optionally add an authenticator, or manage backup codes, connected accounts, and active devices."
              : "Manage your required authenticator, backup codes, connected accounts, and active devices."}
          </p>
        </div>
        <UserProfile
          routing="path"
          path="/account/security"
          appearance={{
            elements: {
              rootBox: "w-full",
              cardBox: "w-full shadow-none",
              card: "w-full border-0 bg-white shadow-none",
              profileSection__password: "hidden",
            },
          }}
        />
      </div>
      )}
    </section>
  );
}
