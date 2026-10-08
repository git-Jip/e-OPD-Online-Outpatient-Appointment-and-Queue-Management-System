import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PatientCounterConnection } from "../../components/patient/PatientCounterConnection.jsx";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import {
  dismissRecordClaim,
  getRecordClaims,
} from "../../services/patientService.js";
import { patientProfileSetupPath } from "../../utils/auth.js";

/* An account without a patient record can present a counter code here. Earlier
 * pending requests remain visible and withdrawable until staff resolve them. */

function formatDateTime(value) {
  return new Date(value).toLocaleString("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function PatientRecordLinkPage() {
  const { user } = useAuth();
  return <PatientRecordLinkContent key={user?.id ?? "signed-out"} />;
}

function PatientRecordLinkContent() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const activeRef = useRef(false);
  const requestRef = useRef(null);
  const withdrawingRef = useRef(false);
  const [claims, setClaims] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [withdrawing, setWithdrawing] = useState(false);

  const loadClaims = useCallback(async () => {
    if (requestRef.current) return requestRef.current;
    const request = (async () => {
      try {
        const next = await getRecordClaims();
        if (activeRef.current) {
          setClaims(next);
          setError("");
        }
      } catch (requestError) {
        if (activeRef.current) setError(getApiError(requestError));
      } finally {
        requestRef.current = null;
        if (activeRef.current) setLoading(false);
      }
    })();
    requestRef.current = request;
    return request;
  }, []);

  /* Both, on purpose. The socket makes the approval land while the patient is
     still looking at the screen; the interval covers a dropped connection or a
     backgrounded tab, which is the difference between a patient who thinks it
     worked and one who thinks it did not. */
  useEffect(() => {
    activeRef.current = true;
    loadClaims();
    const timer = window.setInterval(loadClaims, 15000);
    return () => {
      activeRef.current = false;
      window.clearInterval(timer);
    };
  }, [loadClaims]);
  useRealtimeRefresh(loadClaims);

  const pending = claims.find((claim) => claim.status === "PENDING");
  const rejected = claims.find((claim) => claim.status === "REJECTED");

  async function withdraw() {
    if (!pending || withdrawingRef.current) {
      return;
    }

    withdrawingRef.current = true;
    setWithdrawing(true);
    setError("");

    try {
      await dismissRecordClaim(pending.targetPatientId);
      const account = await refreshUser();
      if (!activeRef.current) return;
      if (account.profileComplete) {
        navigate("/patient/dashboard", { replace: true });
      } else {
        await loadClaims();
        if (!activeRef.current) return;
        navigate(patientProfileSetupPath, { replace: true });
      }
    } catch (requestError) {
      const account = await refreshUser().catch(() => null);
      if (!activeRef.current) return;
      if (account?.profileComplete) {
        navigate("/patient/dashboard", { replace: true });
      } else {
        await loadClaims();
        if (activeRef.current) setError(getApiError(requestError));
      }
    } finally {
      withdrawingRef.current = false;
      if (activeRef.current) setWithdrawing(false);
    }
  }

  if (loading) {
    return (
      <section className="mx-auto max-w-3xl">
        <div className="patient-hero-card">
          <p className="mt-3 text-2xl font-semibold tracking-tight text-ink">
            Loading your connection status...
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-3xl">
      <div className="patient-hero-card">
        <p className="text-sm font-semibold text-accent-700">
          Hospital record
        </p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight text-ink">
          {pending ? "Complete your counter connection" : "Connect your hospital record"}
        </h1>
        <p className="mt-2 text-sm font-semibold leading-6 text-ink-soft">
          {pending
            ? "Your earlier request is still waiting. Visit the OPD counter with your physical ID and sign in privately."
            : "If OPD staff registered your record before you signed in, they can help you connect it here."}
        </p>
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-6 rounded-xl bg-danger-50 px-4 py-3 text-sm font-semibold text-danger-700"
        >
          {error}
        </p>
      ) : null}

      {pending ? (
        <div className="patient-empty-state mt-6 text-left">
          <p className="text-xl font-semibold tracking-tight text-ink">
            Bring your physical ID to the OPD counter
          </p>
          <ol className="mt-4 space-y-3 text-sm font-semibold leading-6 text-ink-soft">
            <li>
              <span className="font-semibold text-ink-soft">1.</span> Go to the OPD
              counter at Balayan Bayview Hospital and Medical Center.
            </li>
            <li>
              <span className="font-semibold text-ink-soft">2.</span> Tell the
              staff you have an earlier request and want to connect your signed-in account.
            </li>
            <li>
              <span className="font-semibold text-ink-soft">3.</span> Sign in privately, enter the code staff provide below, and show your ID. Staff must confirm both before the record becomes available.
            </li>
          </ol>
          <p className="mt-4 text-xs font-semibold text-ink-soft">
            {`Requested ${formatDateTime(pending.submittedAt)}. This page checks for updates while it is open.`}
          </p>

          <div className="mt-6 border-t border-hairline pt-5">
            <p className="text-sm font-semibold leading-6 text-ink-soft">
              Changed your mind, or realised the record is not yours? Withdraw
              the request and set up a new patient record instead.
            </p>
            <button
              type="button"
              onClick={withdraw}
              disabled={withdrawing}
              className="mt-3 inline-flex items-center justify-center rounded-xl border border-hairline px-4 py-2.5 text-sm font-semibold text-ink disabled:opacity-60"
            >
              {withdrawing ? "Withdrawing..." : "Withdraw and continue as a new patient"}
            </button>
          </div>
        </div>
      ) : (
        <div className="patient-empty-state mt-6 text-left">
          <p className="text-xl font-semibold tracking-tight text-ink">
            {rejected
              ? "An earlier request was refused"
              : "No request is waiting"}
          </p>
          {rejected?.reviewNote ? (
            <p className="mt-2 text-sm font-semibold leading-6 text-ink-soft">
              {`Reason given: ${rejected.reviewNote}`}
            </p>
          ) : null}
          <p className="mt-2 text-sm font-semibold leading-6 text-ink-soft">You may continue as a new patient, or ask OPD staff at the counter about an existing record.</p>
          <button
            type="button"
            onClick={() => navigate(patientProfileSetupPath)}
            className="primary-action mt-4"
          >
            Continue as a new patient
          </button>
        </div>
      )}
      <div className="mt-6">
        <PatientCounterConnection key={user?.id} pending={Boolean(pending)} />
      </div>
      <button type="button" onClick={loadClaims} className="mt-4 text-sm font-semibold text-brand-700">Refresh earlier request status</button>
    </section>
  );
}
