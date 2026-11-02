import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import {
  bindPatientAccountPairing,
  cancelPatientAccountPairing,
  getCurrentPatientAccountPairing,
} from "../../services/patientService.js";

const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function normalizeCode(value) {
  if (!/^[0-9A-Za-z -]+$/.test(value)) return null;
  const plain = value.toUpperCase().replace(/[ -]/g, "");
  return plain.length === 12 && [...plain].every((character) => alphabet.includes(character))
    ? plain
    : null;
}

export function PatientCounterConnection({ pending = false, onClose, onConnected }) {
  const { refreshUser } = useAuth();
  const navigate = useNavigate();
  const activeRef = useRef(false);
  const refreshRef = useRef(null);
  const stateVersionRef = useRef(0);
  const busyRef = useRef(false);
  const [code, setCode] = useState("");
  const [pairing, setPairing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [statusKnown, setStatusKnown] = useState(false);
  const [connectionConfirmed, setConnectionConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const refreshStatus = useCallback(async () => {
    const version = stateVersionRef.current;
    if (refreshRef.current?.version === version) return refreshRef.current.request;
    const request = (async () => {
      try {
        const account = await refreshUser();
        if (!activeRef.current || version !== stateVersionRef.current) return;
        const current = await getCurrentPatientAccountPairing();
        if (account.profileComplete && current?.status === "CONSUMED") {
          if (onConnected) onConnected();
          else navigate("/patient/dashboard", { replace: true });
          return;
        }
        if (activeRef.current && version === stateVersionRef.current) {
          setPairing(current);
          if (current?.status !== "CONSUMED") setConnectionConfirmed(false);
          setStatusKnown(true);
          setError("");
        }
      } catch (requestError) {
        if (activeRef.current && version === stateVersionRef.current) {
          setStatusKnown(false);
          setError(getApiError(requestError));
        }
      } finally {
        if (refreshRef.current?.version === version) refreshRef.current = null;
        if (activeRef.current && version === stateVersionRef.current) setLoading(false);
      }
    })();
    refreshRef.current = { version, request };
    return request;
  }, [navigate, onConnected, refreshUser]);

  useEffect(() => {
    activeRef.current = true;
    refreshStatus();
    const timer = window.setInterval(refreshStatus, 15000);
    return () => {
      activeRef.current = false;
      window.clearInterval(timer);
    };
  }, [refreshStatus]);
  useRealtimeRefresh(refreshStatus);

  async function submit(event) {
    event.preventDefault();
    if (busyRef.current) return;
    const normalized = normalizeCode(code);
    if (!normalized) {
      setError("Enter the 12-character code from OPD staff, grouped 4-4-4.");
      return;
    }
    busyRef.current = true;
    stateVersionRef.current += 1;
    setBusy(true);
    setCode("");
    setError("");
    try {
      const result = await bindPatientAccountPairing(normalized);
      if (!activeRef.current) return;
      stateVersionRef.current += 1;
      setPairing(result.pairing);
      setConnectionConfirmed(
        result.pairing?.status === "CONSUMED" && result.connection?.status === "CONSUMED",
      );
      setStatusKnown(true);
      await refreshStatus();
    } catch (requestError) {
      if (!activeRef.current) return;
      if (!requestError.response) {
        stateVersionRef.current += 1;
        setCode("");
        await refreshStatus();
        setError("We could not confirm whether the code was accepted. Check the current status before deliberately trying again.");
      } else {
        setError(`${getApiError(requestError)} Ask OPD staff for a new code if needed.`);
      }
    } finally {
      busyRef.current = false;
      if (activeRef.current) setBusy(false);
    }
  }

  async function cancel() {
    if (busyRef.current) return;
    busyRef.current = true;
    stateVersionRef.current += 1;
    setBusy(true);
    setCode("");
    setError("");
    try {
      const next = await cancelPatientAccountPairing();
      if (!activeRef.current) return;
      stateVersionRef.current += 1;
      setPairing(next);
      setConnectionConfirmed(false);
      setStatusKnown(true);
      await refreshStatus();
    } catch (requestError) {
      if (activeRef.current) setError(getApiError(requestError));
    } finally {
      busyRef.current = false;
      if (activeRef.current) setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-brand-100 bg-white p-5" aria-labelledby="counter-connection-title">
      <div className="flex items-start justify-between gap-3">
        <h2 id="counter-connection-title" className="text-xl font-semibold text-ink">Connect a counter record</h2>
        {onClose ? <button type="button" onClick={onClose} className="text-sm font-semibold text-brand-700">Close</button> : null}
      </div>
      <p className="mt-2 text-sm font-semibold leading-6 text-ink-soft">
        Ask OPD staff for a code while you are at the counter, then sign in privately on your own device. If staff just created your record during this walk-in visit, the code connects it when accepted. For an older record, staff must check your physical ID and this signed-in account before you can see its history.
      </p>
      {pending ? <p className="mt-2 text-sm font-semibold text-ink-soft">Your earlier request stays available. You can still withdraw it from the request page.</p> : null}
      {loading ? <p className="mt-4 text-sm font-semibold text-ink-soft">Checking connection status...</p> : null}
      {pairing?.status === "BOUND" && statusKnown ? (
        <div className="mt-4 space-y-3">
          <p role="status" className="text-sm font-semibold text-ink">Your account is presented. Wait for OPD staff to check your ID and confirm the connection.</p>
          <button type="button" disabled={busy} onClick={cancel} className="rounded-xl border border-hairline px-4 py-2.5 text-sm font-semibold text-ink disabled:opacity-60">{busy ? "Cancelling..." : "Cancel this code"}</button>
        </div>
      ) : pairing?.status === "CONSUMED" ? (
        <p role="status" className="mt-4 text-sm font-semibold text-ink">
          {connectionConfirmed
            ? "Your new hospital record is connected. Checking your account access now."
            : "The connection is complete. Refresh your account status to open your hospital record."}
        </p>
      ) : !loading && statusKnown ? (
        <form onSubmit={submit} className="mt-4 space-y-3">
          {pairing?.status === "EXPIRED" ? <p className="text-sm font-semibold text-ink-soft">That code expired. Ask OPD staff for a new one.</p> : null}
          {pairing?.status === "CANCELLED" ? <p className="text-sm font-semibold text-ink-soft">That code was cancelled. Your hospital record and visits remain unchanged. Ask OPD staff for a new code.</p> : null}
          <label htmlFor="counter-code" className="block text-sm font-semibold text-ink">Code from OPD staff</label>
          <input id="counter-code" type="text" autoComplete="off" spellCheck="false" maxLength={32} value={code} onChange={(event) => setCode(event.target.value)} placeholder="XXXX-XXXX-XXXX" className="aesthetic-input" aria-describedby="counter-code-help" />
          <p id="counter-code-help" className="text-xs font-semibold text-ink-soft">12 characters. Spaces and hyphens are accepted.</p>
          <button type="submit" disabled={busy} className="primary-action">{busy ? "Checking..." : "Use this code"}</button>
        </form>
      ) : !loading ? (
        <p className="mt-4 text-sm font-semibold text-ink-soft">Connection status is unavailable. Refresh it before entering another code.</p>
      ) : null}
      {error ? <p role="alert" className="mt-4 text-sm font-semibold text-danger-700">{error}</p> : null}
      <button type="button" onClick={refreshStatus} disabled={loading || busy} className="mt-4 block text-sm font-semibold text-brand-700 disabled:opacity-60">Refresh connection status</button>
    </section>
  );
}
