import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import {
  cancelStaffAccountPairing,
  completeStaffAccountPairing,
  escalatePatientPendingRecordClaim,
  getPatientPendingRecordClaims,
  getStaffAccountPairing,
  issueStaffAccountPairing,
  refusePatientPendingRecordClaim,
} from "../../services/staffService.js";

function dateTime(value) {
  return value ? new Date(value).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" }) : "—";
}

export const StaffAccountConnection = forwardRef(function StaffAccountConnection({ patientId, patientName, claimId = null, onConnected, onReviewed, onBusyChange }, ref) {
  const activeRef = useRef(false);
  const requestRef = useRef(0);
  const claimsRequestRef = useRef(0);
  const permissionDeniedRef = useRef(false);
  const pairingIdRef = useRef("");
  const expectedAccountRef = useRef(null);
  const [claims, setClaims] = useState([]);
  const [claimsLoading, setClaimsLoading] = useState(true);
  const [claimsKnown, setClaimsKnown] = useState(false);
  const [permitted, setPermitted] = useState(true);
  const [pairingId, setPairingId] = useState("");
  const [preview, setPreview] = useState(null);
  const [code, setCode] = useState("");
  const [now, setNow] = useState(Date.now());
  const [selectedClaimId, setSelectedClaimId] = useState(claimId ?? "");
  const [issuanceIdChecked, setIssuanceIdChecked] = useState(false);
  const [physicalIdChecked, setPhysicalIdChecked] = useState(false);
  const [note, setNote] = useState("");
  const [refusalNotes, setRefusalNotes] = useState({});
  const [lastRefusal, setLastRefusal] = useState(null);
  const [mismatch, setMismatch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const denyPermission = useCallback(() => {
    permissionDeniedRef.current = true;
    claimsRequestRef.current += 1;
    requestRef.current += 1;
    setPermitted(false);
    setClaims([]);
    setClaimsKnown(false);
    setClaimsLoading(false);
    setPreview(null);
    setCode("");
    setPhysicalIdChecked(false);
  }, []);

  const loadClaims = useCallback(async () => {
    const request = ++claimsRequestRef.current;
    setClaimsLoading(true);
    try {
      const next = await getPatientPendingRecordClaims(patientId);
      if (activeRef.current && request === claimsRequestRef.current) {
        permissionDeniedRef.current = false;
        setClaims(claimId ? next.filter((claim) => claim.id === claimId) : next);
        setClaimsKnown(true);
        setPermitted(true);
      }
    } catch (requestError) {
      if (!activeRef.current || request !== claimsRequestRef.current) return;
      if (requestError.response?.status === 403) {
        denyPermission();
      } else {
        setClaimsKnown(false);
        setError(getApiError(requestError));
      }
    } finally {
      if (activeRef.current && request === claimsRequestRef.current) setClaimsLoading(false);
    }
  }, [claimId, denyPermission, patientId]);

  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);

  const refreshPreview = useCallback(async () => {
    if (!pairingId || pairingIdRef.current !== pairingId || permissionDeniedRef.current) return;
    const request = ++requestRef.current;
    try {
      const next = await getStaffAccountPairing(pairingId);
      if (!activeRef.current || request !== requestRef.current || pairingIdRef.current !== pairingId || permissionDeniedRef.current) return;
      if (next.pairing.id !== pairingId || next.pairing.targetPatientId !== patientId ||
          (expectedAccountRef.current && next.receivingAccount &&
            next.receivingAccount.userId !== expectedAccountRef.current)) {
        setMismatch(true);
        setCode("");
        setPhysicalIdChecked(false);
        try {
          const cancelled = await cancelStaffAccountPairing(pairingId);
          if (activeRef.current && request === requestRef.current && pairingIdRef.current === pairingId) {
            setPreview({ ...next, pairing: cancelled.pairing });
            setError("The selected record or account changed. This attempt was cancelled. Start again after checking the patient.");
          }
        } catch {
          if (activeRef.current && request === requestRef.current && pairingIdRef.current === pairingId) {
            setPreview(next);
            setError("The selected record or account changed. Do not continue; ask OPD staff to resolve this attempt.");
          }
        }
        return;
      }
      setPreview(next);
      if (next.pairing.status !== "ISSUED") setCode("");
      if (next.pairing.status !== "BOUND") setPhysicalIdChecked(false);
      setError("");
    } catch (requestError) {
      if (activeRef.current && request === requestRef.current && pairingIdRef.current === pairingId) {
        if (requestError.response?.status === 403) {
          denyPermission();
        } else {
          setError(getApiError(requestError));
        }
      }
    }
  }, [denyPermission, pairingId, patientId]);

  useEffect(() => {
    activeRef.current = true;
    loadClaims();
    return () => {
      activeRef.current = false;
      requestRef.current += 1;
      claimsRequestRef.current += 1;
    };
  }, [loadClaims]);

  useEffect(() => {
    if (!pairingId) return undefined;
    refreshPreview();
    const timer = window.setInterval(refreshPreview, 5000);
    return () => window.clearInterval(timer);
  }, [pairingId, refreshPreview]);
  useRealtimeRefresh(refreshPreview);

  useEffect(() => {
    if (!pairingId) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [pairingId]);

  const pairing = preview?.pairing?.id === pairingId ? preview.pairing : null;
  const expiredLocally = pairing?.expiresAt && now >= new Date(pairing.expiresAt).getTime();
  const status = expiredLocally && ["ISSUED", "BOUND"].includes(pairing?.status)
    ? "EXPIRED" : pairing?.status;
  useEffect(() => {
    if (status !== "ISSUED") setCode("");
  }, [status]);

  async function issue() {
    if (busy || !permitted || permissionDeniedRef.current || !issuanceIdChecked ||
        (claimId && !claims.some((claim) => claim.id === claimId))) return;
    setBusy(true);
    setError("");
    setNotice("");
    setCode("");
    setIssuanceIdChecked(false);
    setPhysicalIdChecked(false);
    setMismatch(false);
    try {
      const claim = claims.find((item) => item.id === selectedClaimId);
      const next = await issueStaffAccountPairing(patientId, {
        physicalIdChecked: true,
        ...(claim ? { legacyClaimId: claim.id } : {}),
      });
      if (!activeRef.current) return;
      if (next.pairing.targetPatientId !== patientId) {
        await cancelStaffAccountPairing(next.pairing.id);
        throw new Error("The issued code did not belong to the selected record.");
      }
      requestRef.current += 1;
      pairingIdRef.current = next.pairing.id;
      expectedAccountRef.current = claim?.claimant.userId ?? null;
      setPairingId(next.pairing.id);
      setPreview({ pairing: next.pairing, target: null, receivingAccount: null });
      setCode(next.code);
      setNow(Date.now());
    } catch (requestError) {
      if (activeRef.current) {
        setError(requestError.response ? getApiError(requestError) :
          "The code result could not be confirmed. Wait five minutes or ask a supervisor before trying again.");
      }
    } finally {
      if (activeRef.current) setBusy(false);
    }
  }

  async function cancel() {
    if (busy) return false;
    if (!pairingId) return true;
    setBusy(true);
    setCode("");
    setError("");
    try {
      const next = await cancelStaffAccountPairing(pairingId);
      if (activeRef.current && pairingIdRef.current === pairingId) {
        requestRef.current += 1;
        setPreview((current) => ({ ...current, pairing: next.pairing }));
        setPhysicalIdChecked(false);
      }
      return true;
    } catch (requestError) {
      if (activeRef.current && pairingIdRef.current === pairingId) {
        await refreshPreview();
        if (activeRef.current && pairingIdRef.current === pairingId) setError(getApiError(requestError));
      }
      return false;
    } finally {
      if (activeRef.current) setBusy(false);
    }
  }

  useImperativeHandle(ref, () => ({
    cancelBeforeClose: () => ["ISSUED", "BOUND", "STALE"].includes(status) ? cancel() : !busy,
  }));

  async function connect() {
    if (busy || !permitted || permissionDeniedRef.current || status !== "BOUND" || mismatch || !physicalIdChecked ||
        pairingIdRef.current !== pairingId || pairing?.id !== pairingId ||
        pairing.targetPatientId !== patientId || !preview?.receivingAccount) return;
    setBusy(true);
    setError("");
    try {
      await completeStaffAccountPairing(pairingId, {
        physicalIdChecked: true,
        ...(claimId ? { expectedLegacyClaimId: claimId } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      if (activeRef.current) {
        setCode("");
        setNotice("The patient account is connected to this hospital record. The visit and queue are unchanged.");
        await refreshPreview();
        await loadClaims();
        await onConnected?.();
      }
    } catch (requestError) {
      if (activeRef.current) {
        setError(getApiError(requestError));
        await refreshPreview();
      }
    } finally {
      if (activeRef.current) setBusy(false);
    }
  }

  async function refuseClaim(claim) {
    const reviewNote = (refusalNotes[claim.id] ?? "").trim();
    if (busy || !permitted || permissionDeniedRef.current || reviewNote.length < 3) return;
    setBusy(true);
    setError("");
    try {
      const result = await refusePatientPendingRecordClaim(patientId, claim.id, reviewNote);
      if (activeRef.current) {
        setLastRefusal(result);
        setSelectedClaimId((current) => current === claim.id ? "" : current);
        setNotice("Request refused. The patient was notified in the app; the decision remains in the request history.");
        setCode("");
        await loadClaims();
        await refreshPreview();
        await onReviewed?.();
      }
    } catch (requestError) {
      if (activeRef.current) setError(getApiError(requestError));
    } finally {
      if (activeRef.current) setBusy(false);
    }
  }

  async function escalateClaim(claim) {
    const reason = (refusalNotes[claim.id] ?? "").trim();
    if (busy || !permitted || permissionDeniedRef.current || reason.length < 3) return;
    setBusy(true);
    setError("");
    try {
      const result = await escalatePatientPendingRecordClaim(patientId, claim.id, reason);
      if (activeRef.current) setNotice(result.message);
    } catch (requestError) {
      if (activeRef.current) setError(getApiError(requestError));
    } finally {
      if (activeRef.current) setBusy(false);
    }
  }

  if (claimsLoading) return <p className="mt-4 text-sm text-ink-soft">Checking account connection permission and earlier requests...</p>;
  if (!permitted) return <p className="mt-4 text-sm text-ink-soft">Account connection is not available for your staff permissions. You can still register this visit.</p>;
  if (!claimsKnown) return <div className="mt-4 space-y-2 text-sm text-ink-soft"><p role="alert">{error || "Earlier requests could not be checked."} Account connection is unavailable until they load.</p><button type="button" onClick={loadClaims} className="quiet-action px-3 py-2">Retry request check</button></div>;

  return (
    <section className="mt-5 space-y-4 rounded-xl border border-brand-100 bg-canvas-soft p-4" aria-label={`Account connection for ${patientName}`}>
      <div>
        <h3 className="font-semibold text-ink">Connect an online account</h3>
        <p className="mt-1 text-sm text-ink-soft">Only start while the patient is present. They sign in privately on their own device; check their physical ID and the exact receiving account before connecting.</p>
      </div>
      {claims.length ? (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-ink">{claimId ? "Account requesting this record" : "Earlier pending requests for this record"}</p>
          {claims.map((claim) => (
            <div key={claim.id} className="rounded-lg border border-hairline bg-white p-3 text-sm">
              <div className="flex items-start gap-2 font-semibold text-ink">
                {!claimId ? <label>
                <input type="radio" name={`connection-claim-${patientId}`} checked={selectedClaimId === claim.id} onChange={() => setSelectedClaimId(claim.id)} disabled={busy || status === "ISSUED" || status === "BOUND"} />
                <span className="sr-only">Select {claim.claimant.email}</span>
                </label> : null}
                <span>Connect this pending account: {claim.claimant.email}</span>
              </div>
              <p className="mt-1 text-ink-soft">Submitted {dateTime(claim.submittedAt)} · {claim.claimant.submitted?.fullName ?? "Name unavailable"} · born {claim.claimant.submitted?.dateOfBirth ?? "unknown"} · {claim.claimant.submitted?.contactNumber ?? "No mobile supplied"}</p>
              <p className="mt-1 text-ink-soft">Counter record: {claim.record.name} · born {claim.record.dateOfBirth} · {claim.record.contactNumber}</p>
              <label className="mt-2 block font-semibold text-ink" htmlFor={`refuse-${claim.id}`}>Reason to refuse or escalate this request</label>
              <textarea id={`refuse-${claim.id}`} rows={2} maxLength={500} value={refusalNotes[claim.id] ?? ""} onChange={(event) => setRefusalNotes((current) => ({ ...current, [claim.id]: event.target.value }))} className="aesthetic-input mt-1" />
              <button type="button" disabled={busy || (refusalNotes[claim.id] ?? "").trim().length < 3} onClick={() => refuseClaim(claim)} className="mt-2 rounded-lg border border-danger-300 px-3 py-2 text-sm font-semibold text-danger-700 disabled:opacity-60">Refuse request with reason</button>
              <button type="button" disabled={busy || (refusalNotes[claim.id] ?? "").trim().length < 3} onClick={() => escalateClaim(claim)} className="mt-2 ml-2 quiet-action px-3 py-2 text-sm font-semibold disabled:opacity-60">Escalate to administrator</button>
            </div>
          ))}
          {!claimId ? <label className="flex items-center gap-2 text-sm text-ink">
            <input type="radio" name={`connection-claim-${patientId}`} checked={!selectedClaimId} onChange={() => setSelectedClaimId("")} disabled={busy || status === "ISSUED" || status === "BOUND"} />
            Connect another signed-in account after checking its identity
          </label> : null}
        </div>
      ) : <p className="text-sm text-ink-soft">{claimId ? "This request is no longer pending. Close this dialog and check History." : "No earlier pending request for this record."}</p>}
      {lastRefusal ? <p role="status" className="text-sm text-ink">Latest decision: {lastRefusal.status} · {lastRefusal.reviewNote}</p> : null}
      {(!claimId || claims.length > 0) && (!pairingId || ["EXPIRED", "CANCELLED"].includes(status)) ? (
        <div className="space-y-3">
          <label className="flex items-start gap-2 text-sm font-semibold text-ink">
            <input type="checkbox" checked={issuanceIdChecked} onChange={(event) => setIssuanceIdChecked(event.target.checked)} disabled={busy} />
            <span>I checked this patient’s physical ID before issuing a code for their existing record.</span>
          </label>
          <button type="button" onClick={issue} disabled={busy || !issuanceIdChecked} className="primary-action disabled:opacity-60">{busy ? "Working..." : "Issue five-minute code"}</button>
        </div>
      ) : null}
      {pairing ? (
        <div className="space-y-3 rounded-lg border border-hairline bg-white p-3 text-sm">
          <p className="font-semibold text-ink">Code status: {status === "ISSUED" ? "Waiting for patient" : status === "BOUND" ? "Account presented" : status === "CONSUMED" ? "Connected" : status}</p>
          {code && status === "ISSUED" ? <p className="text-center text-2xl font-bold tracking-widest text-ink print:hidden" aria-label="One-time counter code">{code}</p> : null}
          {status === "ISSUED" ? <p role="timer" aria-live="off" className="text-center text-sm font-medium text-ink-soft">Time remaining: {Math.floor(Math.max(0, new Date(pairing.expiresAt).getTime() - now) / 60000)}:{String(Math.floor(Math.max(0, new Date(pairing.expiresAt).getTime() - now) / 1000) % 60).padStart(2, "0")}</p> : null}
          {status === "ISSUED" ? <p className="text-ink-soft">Ask the patient to enter this code on their signed-in device. It expires {dateTime(pairing.expiresAt)}. Do not print or save it.</p> : null}
          {status === "BOUND" && preview?.target && preview?.receivingAccount ? (
            <div className="space-y-2">
              <p className="font-semibold text-ink">Selected counter record: {preview.target.firstName} {preview.target.lastName} · born {new Date(preview.target.dateOfBirth).toLocaleDateString("en-PH")}</p>
              <p className="font-semibold text-ink">Receiving signed-in account: {preview.receivingAccount.email}</p>
              {preview.legacyEvidence ? <p className="text-ink-soft">Pending request submitted as {preview.legacyEvidence.submittedFullName ?? "name unavailable"} · born {preview.legacyEvidence.submittedDateOfBirth ? new Date(preview.legacyEvidence.submittedDateOfBirth).toLocaleDateString("en-PH") : "unknown"} · {preview.legacyEvidence.submittedContactNumber ?? "no mobile supplied"}</p> : null}
              <label className="flex items-start gap-2 font-semibold text-ink"><input type="checkbox" checked={physicalIdChecked} onChange={(event) => setPhysicalIdChecked(event.target.checked)} disabled={busy || mismatch} /><span>I checked the patient’s physical ID and confirmed this exact signed-in account and counter record.</span></label>
              <label className="block font-semibold text-ink" htmlFor={`connection-note-${patientId}`}>Verification note (optional)</label>
              <textarea id={`connection-note-${patientId}`} maxLength={500} rows={2} value={note} onChange={(event) => setNote(event.target.value)} className="aesthetic-input" />
              <button type="button" disabled={busy || mismatch || !physicalIdChecked} onClick={connect} className="primary-action disabled:opacity-60">{busy ? "Connecting..." : "Confirm ID and connect account"}</button>
            </div>
          ) : null}
          {status === "STALE" ? <p className="text-danger-700">This attempt is stale. Cancel it and start again.</p> : null}
          {status === "EXPIRED" || status === "CANCELLED" ? <p className="text-ink-soft">This code is no longer active. The visit and queue are unchanged.</p> : null}
          {["ISSUED", "BOUND", "STALE"].includes(status) ? <button type="button" disabled={busy} onClick={cancel} className="quiet-action px-3 py-2 text-sm disabled:opacity-60">Cancel this code</button> : null}
          <button type="button" disabled={busy} onClick={refreshPreview} className="quiet-action px-3 py-2 text-sm disabled:opacity-60">Refresh code status</button>
        </div>
      ) : null}
      {notice ? <p role="status" className="text-sm font-semibold text-ink">{notice}</p> : null}
      {error ? <p role="alert" className="text-sm font-semibold text-danger-700">{error}</p> : null}
      <p className="text-xs text-ink-soft">If the patient leaves or cannot finish, they can return later. This does not change their current visit or queue.</p>
    </section>
  );
});
