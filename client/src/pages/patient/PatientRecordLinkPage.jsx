import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import {
  dismissRecordClaim,
  getRecordClaims,
} from "../../services/patientService.js";
import { patientProfileSetupPath } from "../../utils/auth.js";

/* Where a patient waits while the OPD counter confirms that an existing record
 * is theirs.
 *
 * They have no patient record yet, so the rest of the portal is closed to them.
 * That is the price of having no way to merge two records after the fact: the
 * decision has to be made before a second record exists. The withdraw control
 * is what keeps that from being a lockout -- it is always available, and it
 * returns them to the profile form immediately.
 */

function formatDateTime(value) {
  return new Date(value).toLocaleString("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function PatientRecordLinkPage() {
  const { refreshUser } = useAuth();
  const navigate = useNavigate();
  const [claims, setClaims] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [withdrawing, setWithdrawing] = useState(false);

  const loadClaims = useCallback(async () => {
    try {
      setClaims(await getRecordClaims());
      setError("");
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  /* Both, on purpose. The socket makes the approval land while the patient is
     still looking at the screen; the interval covers a dropped connection or a
     backgrounded tab, which is the difference between a patient who thinks it
     worked and one who thinks it did not. */
  useEffect(() => {
    loadClaims();
    const timer = window.setInterval(loadClaims, 15000);
    return () => window.clearInterval(timer);
  }, [loadClaims]);
  useRealtimeRefresh(loadClaims);

  const pending = claims.find((claim) => claim.status === "PENDING");
  const approved = claims.find((claim) => claim.status === "APPROVED");
  const rejected = claims.find((claim) => claim.status === "REJECTED");

  // The approval already moved the record onto this account, so re-reading the
  // session is all that is left before the portal opens.
  useEffect(() => {
    if (!approved) {
      return;
    }

    refreshUser().then(() => navigate("/patient/dashboard", { replace: true }));
  }, [approved, navigate, refreshUser]);

  async function withdraw() {
    if (!pending) {
      return;
    }

    setWithdrawing(true);
    setError("");

    try {
      await dismissRecordClaim(pending.targetPatientId);
      await refreshUser();
      navigate(patientProfileSetupPath, { replace: true });
    } catch (requestError) {
      setError(getApiError(requestError));
      setWithdrawing(false);
    }
  }

  if (loading) {
    return (
      <section className="mx-auto max-w-3xl">
        <div className="patient-hero-card">
          <p className="mt-3 text-2xl font-black tracking-tight text-white">
            Loading your request...
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-3xl">
      <div className="patient-hero-card">
        <p className="text-sm font-black uppercase tracking-[0.22em] text-brand-300">
          Hospital record
        </p>
        <h1 className="mt-3 text-4xl font-black tracking-tight text-white">
          {pending ? "Waiting for verification" : "Record link request"}
        </h1>
        <p className="mt-2 text-sm font-semibold leading-6 text-slate-300">
          {pending
            ? "OPD staff need to confirm in person that the hospital record belongs to you."
            : "Your request has been reviewed."}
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
          <p className="text-xl font-black tracking-tight text-ink">
            Bring a valid government ID to the OPD counter
          </p>
          <ol className="mt-4 space-y-3 text-sm font-semibold leading-6 text-slate-600">
            <li>
              <span className="font-black text-ink-soft">1.</span> Go to the OPD
              counter at Balayan Bayview Hospital and Medical Center during
              clinic hours.
            </li>
            <li>
              <span className="font-black text-ink-soft">2.</span> Tell the
              staff you requested to link your existing hospital record online.
            </li>
            <li>
              <span className="font-black text-ink-soft">3.</span> Show your ID.
              Once staff confirm it, your past visits appear in this account
              straight away.
            </li>
          </ol>
          <p className="mt-4 text-xs font-semibold text-slate-500">
            {`Requested ${formatDateTime(pending.submittedAt)}. This page updates on its own once staff approve it.`}
          </p>

          <div className="mt-6 border-t border-slate-200 pt-5">
            <p className="text-sm font-semibold leading-6 text-slate-600">
              Changed your mind, or realised the record is not yours? Withdraw
              the request and set up a new patient record instead.
            </p>
            <button
              type="button"
              onClick={withdraw}
              disabled={withdrawing}
              className="mt-3 inline-flex items-center justify-center rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-black text-slate-700 disabled:opacity-60"
            >
              {withdrawing ? "Withdrawing..." : "Withdraw and continue as a new patient"}
            </button>
          </div>
        </div>
      ) : (
        <div className="patient-empty-state mt-6 text-left">
          <p className="text-xl font-black tracking-tight text-ink">
            {rejected
              ? "Staff could not confirm the record is yours"
              : "No request is waiting"}
          </p>
          {rejected?.reviewNote ? (
            <p className="mt-2 text-sm font-semibold leading-6 text-slate-600">
              {`Reason given: ${rejected.reviewNote}`}
            </p>
          ) : null}
          <p className="mt-2 text-sm font-semibold leading-6 text-slate-600">
            You can finish setting up your profile as a new patient. If you
            believe this is a mistake, ask OPD staff at the counter.
          </p>
          <button
            type="button"
            onClick={() => navigate(patientProfileSetupPath)}
            className="primary-action mt-4"
          >
            Continue as a new patient
          </button>
        </div>
      )}
    </section>
  );
}
