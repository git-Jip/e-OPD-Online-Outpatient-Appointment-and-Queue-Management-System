import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { getApiError } from "../../services/api.js";
import {
  beginApplicationMfaEnrollment,
  confirmApplicationMfaEnrollment,
  getApplicationMfaStatus,
  verifyApplicationMfaCode,
  verifyApplicationMfaRecoveryCode,
} from "../../services/applicationMfaService.js";
import { getUserHomePath } from "../../utils/auth.js";

export function ApplicationMfaPage() {
  const navigate = useNavigate();
  const { supabaseSignedIn, completeSupabaseSession, loading, logout } = useAuth();
  const [status, setStatus] = useState(null);
  const [setup, setSetup] = useState(null);
  const [recoveryCodes, setRecoveryCodes] = useState(null);
  const [savedCodes, setSavedCodes] = useState(false);
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (loading || !supabaseSignedIn) return undefined;
    let active = true;
    getApplicationMfaStatus()
      .then((result) => {
        if (active) {
          setStatus(result);
          setError("");
        }
      })
      .catch((requestError) => {
        if (active) setError(getApiError(requestError));
      });
    return () => { active = false; };
  }, [supabaseSignedIn, loading, reload]);

  if (!loading && !supabaseSignedIn) {
    return <Navigate to="/login" replace />;
  }

  async function run(action) {
    setBusy(true);
    setError("");
    try {
      return await action();
    } catch (requestError) {
      setError(requestError.response ? getApiError(requestError) :
        requestError.message || "The request could not be completed.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    await run(async () => {
      const result = await completeSupabaseSession("sign-in");
      if (result.user.mfa?.accessBlocked) {
        throw new Error("Authenticator verification is still required for this session.");
      }
      navigate(getUserHomePath(result.user), { replace: true });
    });
  }

  async function startEnrollment() {
    const result = await run(beginApplicationMfaEnrollment);
    if (result) setSetup(result);
  }

  async function submitCode(event) {
    event.preventDefault();
    const entered = code.trim();
    if ((!useRecoveryCode && !/^\d{6}$/.test(entered)) ||
        (useRecoveryCode && !entered)) {
      setError(useRecoveryCode ? "Enter one saved recovery code." :
        "Enter the six-digit authenticator code.");
      return;
    }
    const result = await run(() => setup
      ? confirmApplicationMfaEnrollment(entered)
      : useRecoveryCode
        ? verifyApplicationMfaRecoveryCode(entered)
        : verifyApplicationMfaCode(entered));
    if (!result) return;
    setCode("");
    if (setup) {
      setRecoveryCodes(result.recoveryCodes);
      setSetup(null);
      return;
    }
    setStatus((current) => ({ ...current, sessionVerified: true }));
    await finish();
  }

  async function copyRecoveryCodes() {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join("\n"));
    } catch {
      setError("Copying was blocked. Select and save the codes manually.");
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-semibold text-ink">Authenticator security</h2>
        <p className="mt-2 text-sm text-ink-soft">
          Hospital personnel must verify an authenticator for this session.
          Patients may choose to add one for extra protection.
        </p>
      </div>
      {error ? <p role="alert" className="rounded-xl bg-danger-50 p-3 text-danger-800">{error}</p> : null}
      {!status ? (
        <div className="space-y-3" role="status">
          <p>Checking account security...</p>
          {error ? <button type="button" className="quiet-action" onClick={() => setReload((value) => value + 1)}>Try again</button> : null}
        </div>
      ) : recoveryCodes ? (
        <section className="space-y-4 rounded-xl border border-pending-200 bg-pending-50 p-5">
          <h3 className="font-semibold">Save your recovery codes now</h3>
          <p className="text-sm">Each code works once. They will not be shown again.</p>
          <div className="grid grid-cols-2 gap-2 font-mono text-sm">
            {recoveryCodes.map((item) => <span key={item}>{item}</span>)}
          </div>
          <button type="button" className="quiet-action" onClick={copyRecoveryCodes}>Copy codes</button>
          <label className="flex gap-2 text-sm">
            <input type="checkbox" checked={savedCodes} onChange={(event) => setSavedCodes(event.target.checked)} />
            I saved these codes somewhere private.
          </label>
          <button type="button" className="primary-action" disabled={!savedCodes || busy} onClick={finish}>Continue</button>
        </section>
      ) : status.sessionVerified && !setup ? (
        <section className="rounded-xl border border-success-200 bg-success-50 p-5">
          <p className="font-semibold">This session is verified.</p>
          <button type="button" className="primary-action mt-3" disabled={busy} onClick={finish}>Continue</button>
        </section>
      ) : !status.enrolled && !setup ? (
        <section className="space-y-3 rounded-xl border border-hairline bg-white p-5">
          <p>Connect Google Authenticator, Microsoft Authenticator, or another TOTP app.</p>
          <button type="button" className="primary-action" disabled={busy} onClick={startEnrollment}>Show setup code</button>
          {!status.required ? <button type="button" className="quiet-action ml-2" disabled={busy} onClick={finish}>Not now</button> : null}
        </section>
      ) : (
        <section className="space-y-4 rounded-xl border border-hairline bg-white p-5">
          {setup ? (
            <>
              <p>Scan this QR code, or enter the setup key in your authenticator app.</p>
              <QRCodeSVG value={setup.uri} size={190} title="Authenticator setup QR code" />
              <p className="break-all font-mono text-sm">{setup.secret}</p>
            </>
          ) : <p>Enter your authenticator code to finish signing in.</p>}
          <form className="space-y-3" onSubmit={submitCode}>
            <label className="block text-sm font-medium" htmlFor="application-mfa-code">
              {useRecoveryCode ? "Recovery code" : "Six-digit authenticator code"}
            </label>
            <input id="application-mfa-code" className="aesthetic-input" type="text"
              inputMode={useRecoveryCode ? "text" : "numeric"} autoComplete="one-time-code"
              value={code} onChange={(event) => setCode(event.target.value)} disabled={busy} required />
            <button type="submit" className="primary-action" disabled={busy}>
              {busy ? "Verifying..." : "Verify"}
            </button>
          </form>
          {!setup ? <button type="button" className="quiet-action" disabled={busy}
            onClick={() => { setCode(""); setUseRecoveryCode((value) => !value); }}>
            {useRecoveryCode ? "Use authenticator code" : "Use a recovery code"}
          </button> : null}
        </section>
      )}
      <button type="button" className="quiet-action" disabled={busy || loading || !supabaseSignedIn}
        onClick={() => { void run(logout); }}>Sign out</button>
    </div>
  );
}
