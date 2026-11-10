import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { getApiError } from "../../services/api.js";
import {
  beginApplicationMfaEnrollment,
  confirmApplicationMfaEnrollment,
  getApplicationMfaStatus,
  verifyApplicationMfaCode,
} from "../../services/applicationMfaService.js";
import { getUserHomePath, personnelPasswordSetupPath } from "../../utils/auth.js";

export function ApplicationMfaPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, supabaseSignedIn, completeSupabaseSession, loading, logout } = useAuth();
  const autoEnrollmentPending = useRef(location.state?.autoEnroll === true);
  const autoEnrollmentRequest = useRef(null);
  const [status, setStatus] = useState(null);
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (loading || !supabaseSignedIn || user?.role === "PATIENT" || user?.personnelPasswordSetupRequired) return undefined;
    let active = true;
    const showEnrollment = async (request) => {
      setBusy(true);
      try {
        const enrollment = await request;
        if (active) setSetup(enrollment);
      } catch (requestError) {
        if (active) {
          autoEnrollmentRequest.current = null;
          setError(getApiError(requestError));
        }
      } finally {
        if (active) setBusy(false);
      }
    };

    // A session refresh can restart this effect while enrollment is in flight.
    // Resume that request without another status call or a second enrollment.
    if (autoEnrollmentRequest.current) {
      void showEnrollment(autoEnrollmentRequest.current);
      return () => { active = false; };
    }
    getApplicationMfaStatus()
      .then((result) => {
        if (active) {
          setStatus(result);
          setError("");
          const shouldAutoEnroll = autoEnrollmentPending.current;
          autoEnrollmentPending.current = false;
          if (!result.enrolled && shouldAutoEnroll) {
            // A newly invited staff member goes directly from password creation
            // to the QR code. Another enrollment would rotate its setup key.
            autoEnrollmentRequest.current = beginApplicationMfaEnrollment();
            void showEnrollment(autoEnrollmentRequest.current);
          }
        }
      })
      .catch((requestError) => {
        if (active) setError(getApiError(requestError));
      });
    return () => { active = false; };
  }, [supabaseSignedIn, loading, reload, user?.role, user?.personnelPasswordSetupRequired]);

  if (!loading && !supabaseSignedIn) {
    return <Navigate to="/login" replace />;
  }
  if (!loading && user?.role === "PATIENT") {
    return <Navigate to={getUserHomePath(user)} replace />;
  }
  if (!loading && user?.personnelPasswordSetupRequired) {
    return <Navigate to={personnelPasswordSetupPath} replace />;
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
    if (!/^\d{6}$/.test(entered)) {
      setError("Enter the six-digit authenticator code.");
      return;
    }
    const result = await run(() => setup
      ? confirmApplicationMfaEnrollment(entered)
      : verifyApplicationMfaCode(entered));
    if (!result) return;
    autoEnrollmentRequest.current = null;
    autoEnrollmentPending.current = false;
    setCode("");
    setSetup(null);
    setStatus((current) => ({ ...current, sessionVerified: true }));
    await finish();
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-semibold text-ink">Authenticator security</h2>
        <p className="mt-2 text-sm text-ink-soft">
          Hospital personnel must verify an authenticator for this session.
        </p>
      </div>
      {error ? <p role="alert" className="rounded-xl bg-danger-50 p-3 text-danger-800">{error}</p> : null}
      {!status ? (
        <div className="space-y-3" role="status">
          <p>Checking account security...</p>
          {error ? <button type="button" className="quiet-action" onClick={() => setReload((value) => value + 1)}>Try again</button> : null}
        </div>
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
              Six-digit authenticator code
            </label>
            <input id="application-mfa-code" className="aesthetic-input" type="text"
              inputMode="numeric" autoComplete="one-time-code"
              value={code} onChange={(event) => setCode(event.target.value)} disabled={busy} required />
            <button type="submit" className="primary-action" disabled={busy}>
              {busy ? "Verifying..." : "Verify"}
            </button>
          </form>
        </section>
      )}
      <button type="button" className="quiet-action" disabled={busy || loading || !supabaseSignedIn}
        onClick={() => { void run(logout); }}>Sign out</button>
    </div>
  );
}
