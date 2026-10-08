import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import { getDuplicateFlags } from "../../services/staffService.js";

function RecordSummary({ patient }) {
  if (!patient) return <p className="text-sm text-ink-soft">Record no longer available.</p>;
  return (
    <div className="rounded-lg border border-hairline bg-canvas-soft p-3 text-sm">
      <p className="font-semibold text-ink">{patient.name}</p>
      <p className="text-ink-soft">Born {patient.dateOfBirth} · {patient.contactNumber}</p>
      <p className="mt-1 text-ink-soft">{patient.hasOnlineAccount ? "Online account linked" : "Counter record, not linked online"}</p>
    </div>
  );
}

export function StaffPossibleDuplicates() {
  const activeRef = useRef(false);
  const requestRef = useRef(0);
  const [flags, setFlags] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [permitted, setPermitted] = useState(true);

  const refresh = useCallback(async () => {
    if (!activeRef.current) return;
    const request = ++requestRef.current;
    setLoading(true);
    try {
      const next = await getDuplicateFlags();
      if (!activeRef.current || request !== requestRef.current) return;
      setFlags(next);
      setPermitted(true);
      setError("");
    } catch (requestError) {
      if (!activeRef.current || request !== requestRef.current) return;
      setFlags([]);
      if (requestError.response?.status === 403) {
        setPermitted(false);
        setError("");
      } else {
        setError(getApiError(requestError));
      }
    } finally {
      if (activeRef.current && request === requestRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    activeRef.current = true;
    refresh();
    return () => {
      activeRef.current = false;
      requestRef.current += 1;
    };
  }, [refresh]);
  useRealtimeRefresh(refresh);

  return (
    <section className="mt-5 space-y-4" aria-labelledby="possible-duplicates-title">
      <div className="rounded-xl border border-hairline bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="possible-duplicates-title" className="text-xl font-semibold text-ink">Possible duplicate records</h2>
            <p className="mt-1 text-sm text-ink-soft">Read-only flags from the last 90 days, limited to 100 results. This is not a complete patient reconciliation list. Records are never merged here.</p>
          </div>
          <button type="button" onClick={refresh} disabled={loading} className="quiet-action px-4 py-2 text-sm disabled:opacity-60">{loading ? "Loading..." : "Refresh flags"}</button>
        </div>
      </div>
      {!permitted ? <p role="status" className="rounded-xl border border-hairline bg-white p-4 text-sm text-ink-soft">Your staff permissions do not include duplicate flags. The patient directory remains available.</p> : null}
      {error ? <p role="alert" className="status-error">{error}</p> : null}
      {permitted && !loading && !error && flags.length === 0 ? <p className="rounded-xl border border-hairline bg-white p-4 text-sm text-ink-soft">No recent possible duplicates were flagged.</p> : null}
      {permitted && flags.length > 0 ? (
        <ul className="space-y-3">
          {flags.map((flag) => (
            <li key={flag.id} className="rounded-xl border border-hairline bg-white p-4">
              <p className="text-sm font-semibold text-ink">Flagged {new Date(flag.flaggedAt).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" })}</p>
              <p className="mt-1 text-sm text-ink-soft">Possible match for manual follow-up. No account connection or record merge happens from this view.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <RecordSummary patient={flag.existingPatient} />
                <RecordSummary patient={flag.otherPatient} />
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
