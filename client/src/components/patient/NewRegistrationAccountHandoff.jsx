import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { getApiError } from "../../services/api.js";
import {
  cancelStaffAccountPairing,
  getStaffAccountPairing,
  issueStaffAccountPairing,
} from "../../services/staffService.js";

function time(value) {
  return new Date(value).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });
}

export const NewRegistrationAccountHandoff = forwardRef(function NewRegistrationAccountHandoff({
  patientId,
  patientName,
  handoff,
  onClosed,
}, ref) {
  const mountedRef = useRef(false);
  const pairingRef = useRef(null);
  const issueTaskRef = useRef(null);
  const uncertainIssueRef = useRef(false);
  const requestVersionRef = useRef(0);
  const [pairing, setPairing] = useState(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusKnown, setStatusKnown] = useState(true);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  const deadlinePassed = now >= new Date(handoff.expiresAt).getTime();
  const codeExpired = pairing?.expiresAt && now >= new Date(pairing.expiresAt).getTime();
  const status = codeExpired && ["ISSUED", "BOUND"].includes(pairing?.status)
    ? "EXPIRED" : pairing?.status;

  const refresh = useCallback(async () => {
    const id = pairingRef.current?.id;
    if (!id) return;
    const version = ++requestVersionRef.current;
    try {
      const next = await getStaffAccountPairing(id);
      if (!mountedRef.current || version !== requestVersionRef.current ||
          pairingRef.current?.id !== id) return;
      if (next.pairing.id !== id || next.pairing.targetPatientId !== patientId) {
        setCode("");
        setStatusKnown(false);
        setError("The code no longer matches this registration. Stop and ask OPD staff for help.");
        return;
      }
      pairingRef.current = next.pairing;
      setPairing(next.pairing);
      setStatusKnown(true);
      setError("");
      if (next.pairing.status !== "ISSUED") setCode("");
    } catch (requestError) {
      if (mountedRef.current && version === requestVersionRef.current) {
        setStatusKnown(false);
        setError(getApiError(requestError));
      }
    }
  }, [patientId]);

  useEffect(() => {
    mountedRef.current = true;
    const poll = window.setInterval(refresh, 5000);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      mountedRef.current = false;
      requestVersionRef.current += 1;
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, [refresh]);

  async function issue() {
    if (issueTaskRef.current || uncertainIssueRef.current || deadlinePassed || !statusKnown) return;
    setBusy(true);
    setError("");
    setCode("");
    const task = (async () => {
      try {
        const next = await issueStaffAccountPairing(patientId, { registrationProof: handoff.proof });
        if (!mountedRef.current) return;
        if (next.pairing.targetPatientId !== patientId) {
          pairingRef.current = next.pairing;
          setStatusKnown(false);
          setError("The issued code does not match this registration. Stop and ask OPD staff for help.");
          return;
        }
        requestVersionRef.current += 1;
        pairingRef.current = next.pairing;
        setPairing(next.pairing);
        setCode(next.code);
        setStatusKnown(true);
        setNow(Date.now());
      } catch (requestError) {
        if (!mountedRef.current) return;
        if (!requestError.response) {
          uncertainIssueRef.current = true;
          setError("We could not confirm whether a code was issued. It may remain active until its five-minute expiry. Do not issue another code from this screen.");
        } else {
          setError(getApiError(requestError));
        }
      } finally {
        if (mountedRef.current) setBusy(false);
      }
    })();
    issueTaskRef.current = task;
    await task;
    issueTaskRef.current = null;
  }

  const cancelBeforeLeave = useCallback(async () => {
    if (issueTaskRef.current) await issueTaskRef.current;
    const current = pairingRef.current;
    if (!current) return !uncertainIssueRef.current;
    if (["CONSUMED", "CANCELLED", "EXPIRED"].includes(current.status)) return true;
    try {
      const next = await cancelStaffAccountPairing(current.id);
      if (!mountedRef.current) return false;
      if (next.pairing.id !== current.id) return false;
      pairingRef.current = next.pairing;
      setPairing(next.pairing);
      setCode("");
      setStatusKnown(true);
      return ["CANCELLED", "EXPIRED", "CONSUMED"].includes(next.pairing.status);
    } catch (requestError) {
      if (mountedRef.current) {
        setStatusKnown(false);
        setError(getApiError(requestError));
      }
      return false;
    }
  }, []);

  useImperativeHandle(ref, () => ({ cancelBeforeLeave }), [cancelBeforeLeave]);

  async function patientLeft() {
    setBusy(true);
    const confirmed = await cancelBeforeLeave();
    if (mountedRef.current) {
      setBusy(false);
      if (confirmed) onClosed();
      else setError("Cancellation could not be confirmed. The code may stay active until its server expiry. Please retry or wait for it to expire.");
    }
  }

  return (
    <section className="mt-4 space-y-3 rounded-xl border border-brand-100 bg-white p-4" aria-label={`New patient account handoff for ${patientName}`}>
      <h3 className="font-semibold text-ink">Give this patient their account code</h3>
      <p className="text-sm text-ink-soft">Only start while the patient is here. They sign in privately and enter the code on their own device. This new record connects when the valid code is accepted; no second ID check or staff confirmation is needed.</p>
      <p className="text-xs text-ink-soft">Each code lasts up to five minutes. This registration handoff closes at {time(handoff.expiresAt)}. The visit and queue remain even if account setup is unfinished.</p>
      {!pairing || ["EXPIRED", "CANCELLED"].includes(status) ? (
        !statusKnown ? (
          <p role="status" className="text-sm text-ink-soft">Refresh code status before another attempt.</p>
        ) : deadlinePassed || uncertainIssueRef.current ? (
          <p role="status" className="text-sm text-ink-soft">This handoff cannot issue another code. Later connection requires the older-record ID and account check.</p>
        ) : (
          <button type="button" onClick={issue} disabled={busy} className="primary-action disabled:opacity-60">{busy ? "Checking..." : "Issue five-minute code"}</button>
        )
      ) : null}
      {pairing && statusKnown ? (
        <div className="space-y-2 text-sm">
          <p role="status" className="font-semibold text-ink">{status === "ISSUED" ? "Waiting for patient" : status === "CONSUMED" ? "Account connected" : status === "BOUND" ? "Account presented; ask OPD staff for help" : `Code ${status.toLowerCase()}`}</p>
          {status === "ISSUED" && code ? <p className="text-center text-2xl font-bold tracking-widest text-ink print:hidden" aria-label="One-time counter code">{code.match(/.{1,4}/g)?.join("-")}</p> : null}
          {status === "ISSUED" ? <p className="text-ink-soft">Ask the patient to enter this code before {time(pairing.expiresAt)}. Do not email, print or save it.</p> : null}
          {status === "CONSUMED" ? <p className="text-ink-soft">The server confirmed the record transfer. The patient can refresh their account to see this visit.</p> : null}
          {status === "EXPIRED" || status === "CANCELLED" ? <p className="text-ink-soft">The visit and queue are unchanged. Reissue only while this registration handoff is still open.</p> : null}
        </div>
      ) : pairing ? <p role="status" className="text-sm text-ink-soft">Code status is unavailable. Refresh before relying on it.</p> : null}
      <div className="flex flex-wrap gap-3">
        {pairing ? <button type="button" onClick={refresh} disabled={busy} className="quiet-action px-3 py-2 text-sm disabled:opacity-60">Refresh code status</button> : null}
        <button type="button" onClick={patientLeft} disabled={busy} className="quiet-action px-3 py-2 text-sm disabled:opacity-60">Patient left / end handoff</button>
      </div>
      {error ? <p role="alert" className="text-sm font-semibold text-danger-700">{error}</p> : null}
    </section>
  );
});
