import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import {
  dismissRecordClaim,
  getPatientProfile,
  getRecordClaims,
  requestRecordClaimFromProfile,
} from "../../services/patientService.js";
import { FormDialog } from "../common/FormDialog.jsx";
import { ExistingRecordMatchDialog } from "./ExistingRecordMatchDialog.jsx";
import { PatientCounterConnection } from "./PatientCounterConnection.jsx";

export function PatientRecordConnectionAction() {
  const { user } = useAuth();
  return user?.role === "PATIENT"
    ? <RecordConnectionAction key={user.id} />
    : null;
}

function RecordConnectionAction() {
  const { user, refreshUser } = useAuth();
  const { pathname } = useLocation();
  const activeRef = useRef(false);
  const versionRef = useRef(0);
  const requestRef = useRef(null);
  const busyRef = useRef(false);
  const viewRef = useRef(null);
  const [recordState, setRecordState] = useState(null);
  const [open, setOpen] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [candidates, setCandidates] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(false);

  useEffect(() => {
    // Switching views removes the focused control; keep focus inside the modal.
    viewRef.current?.querySelector("input:not(:disabled), button:not(:disabled)")?.focus();
  }, [showCode]);

  const loadStatus = useCallback(async () => {
    if (busyRef.current) return;
    const version = versionRef.current;
    if (requestRef.current?.version === version) return requestRef.current.promise;
    const promise = (async () => {
      try {
        const [profile, claims] = await Promise.all([getPatientProfile(), getRecordClaims()]);
        if (!activeRef.current || version !== versionRef.current) return;
        setRecordState({ profile, claims });
        const eligible = !profile.recordConnected &&
          (profile.hasMatchingPreviousRecord || claims.some((claim) => claim.status === "PENDING"));
        if (eligible) {
          const key = `eopd_record_connection_notice:${user.id}`;
          // This is only a discovery hint. Storage availability never gates access.
          try {
            if (!sessionStorage.getItem(key)) {
              sessionStorage.setItem(key, "shown");
              setNotice(true);
            }
          } catch { /* The icon remains usable with browser storage disabled. */ }
        }
      } catch (requestError) {
        if (activeRef.current && version === versionRef.current) setError(getApiError(requestError));
      } finally {
        if (requestRef.current?.version === version) requestRef.current = null;
      }
    })();
    requestRef.current = { version, promise };
    return promise;
  }, [user.id]);

  useEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
      versionRef.current += 1;
    };
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus, pathname, user.pendingRecordClaim]);
  useRealtimeRefresh(loadStatus);

  useEffect(() => {
    const refresh = () => { void loadStatus(); };
    window.addEventListener("focus", refresh);
    window.addEventListener("eopd:patient-profile-updated", refresh);
    const timer = open ? window.setInterval(refresh, 15000) : null;
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("eopd:patient-profile-updated", refresh);
      if (timer !== null) window.clearInterval(timer);
    };
  }, [loadStatus, open]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(false), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const pending = recordState?.claims.find((claim) => claim.status === "PENDING");
  const eligible = Boolean(recordState && !recordState.profile.recordConnected &&
    (recordState.profile.hasMatchingPreviousRecord || pending));

  function close() {
    if (busyRef.current) return;
    setOpen(false);
    setShowCode(false);
    setError("");
  }

  async function mutate(action) {
    if (busyRef.current) return;
    busyRef.current = true;
    versionRef.current += 1;
    setBusy(true);
    setError("");
    try {
      await action();
      await refreshUser().catch(() => null);
    } finally {
      busyRef.current = false;
      if (activeRef.current) {
        setBusy(false);
        await loadStatus();
      }
    }
  }

  async function sendRequest(targetPatientId) {
    try {
      await mutate(async () => {
        const claim = await requestRecordClaimFromProfile(targetPatientId);
        if (!activeRef.current) return;
        setRecordState((current) => ({
          ...current,
          claims: [claim, ...current.claims.filter((entry) => entry.id !== claim.id)],
        }));
        setCandidates([]);
      });
    } catch (requestError) {
      if (!activeRef.current) return;
      const details = requestError.response?.data?.details;
      if (!targetPatientId && details?.code === "PATIENT_RECORD_MATCH_FOUND") {
        setCandidates(details.candidates);
      } else {
        setError(getApiError(requestError));
        // Let the candidate dialog keep failed actions visible for retry.
        if (targetPatientId) throw new Error(getApiError(requestError), { cause: requestError });
      }
    }
  }

  async function dismissCandidate(candidate) {
    await mutate(async () => {
      await dismissRecordClaim(candidate.id);
      if (activeRef.current) setCandidates((current) => current.filter((entry) => entry.id !== candidate.id));
    });
  }

  async function withdrawRequest() {
    try {
      await mutate(async () => {
        await dismissRecordClaim(pending.targetPatientId);
        if (activeRef.current) setRecordState((current) => ({
          ...current,
          claims: current.claims.map((claim) => claim.id === pending.id ? { ...claim, status: "DISMISSED" } : claim),
        }));
      });
    } catch (requestError) {
      if (activeRef.current) setError(getApiError(requestError));
    }
  }

  const finishConnection = useCallback(() => {
    setOpen(false);
    setShowCode(false);
    void loadStatus();
  }, [loadStatus]);

  return (
    <>
      {eligible ? (
        <button
          type="button"
          aria-label="Connect hospital record"
          title="Connect hospital record"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => {
            setOpen(true);
            setNotice(false);
            setError("");
            void loadStatus();
          }}
          className="relative grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-hairline bg-white text-brand-800 transition hover:border-brand-300 hover:text-brand-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
        >
          <svg aria-hidden="true" className="h-5 w-5" fill="none" viewBox="0 0 24 24">
            <path d="m10 13 4-4m-6 1-2 2a4 4 0 0 0 6 6l2-2m-4-8 2-2a4 4 0 0 1 6 6l-2 2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {pending ? <span aria-label="Verification pending" className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-pending-500 ring-2 ring-white" /> : null}
        </button>
      ) : null}

      {eligible && notice && !open ? (
        <div role="status" className="status-info">
          To connect your previous hospital record, use the link icon beside notifications.
        </div>
      ) : null}

      <FormDialog
        open={open && eligible && candidates.length === 0}
        onClose={close}
        closeDisabled={busy}
        title="Connect hospital record"
        description="Keep using all patient features while OPD staff verify your previous record."
        scrollBody
      >
        <div ref={viewRef} className="space-y-5">
          {error ? <p role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm text-danger-700">{error}</p> : null}
          {showCode ? (
            <>
              <PatientCounterConnection key={user.id} pending={Boolean(pending)} onConnected={finishConnection} />
              <button type="button" onClick={() => setShowCode(false)} className="secondary-action">Back to request</button>
            </>
          ) : (
            <>
              <div className="rounded-xl border border-hairline bg-canvas-soft p-4">
                <h3 className="font-semibold text-ink">{pending ? "Your previous record is awaiting verification" : "Connect your previous record"}</h3>
                <p className="mt-2 text-sm leading-6 text-ink-soft">
                  {pending
                    ? "Your request was sent to OPD staff. Bring your physical ID and show your signed-in account at the OPD counter. Staff will check your details and give you a connection code."
                    : "Send your request using the details you entered at signup. OPD staff will check your physical ID at the counter before giving you a connection code."}
                </p>
              </div>
              <p className="text-sm leading-6 text-ink-soft">Your previous visits, bills, and certificates stay private until verification is complete. Your current account and new visits remain available.</p>
              <div className="flex flex-wrap items-center gap-3">
                {pending ? (
                  <button type="button" disabled={busy} onClick={withdrawRequest} className="secondary-action">{busy ? "Withdrawing..." : "Withdraw request"}</button>
                ) : (
                  <button type="button" disabled={busy} onClick={() => { void sendRequest(); }} className="primary-action">{busy ? "Sending request..." : "Send connection request"}</button>
                )}
                <button type="button" disabled={busy} onClick={() => setShowCode(true)} className="secondary-action">I already have a code</button>
              </div>
            </>
          )}
        </div>
      </FormDialog>

      <ExistingRecordMatchDialog
        open={open && eligible && candidates.length > 0}
        candidates={candidates}
        onClose={() => setCandidates([])}
        onConnect={(candidate) => sendRequest(candidate.id)}
        onDismiss={dismissCandidate}
        requestOnly
      />
    </>
  );
}
