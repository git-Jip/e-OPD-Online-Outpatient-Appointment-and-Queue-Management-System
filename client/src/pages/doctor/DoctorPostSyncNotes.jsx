import { useCallback, useEffect, useRef, useState } from "react";
import { offlineService } from "../../services/offlineService.js";
import { getApiError } from "../../services/api.js";

const localClinicDate = (iso) => new Date(Date.parse(iso) + 28_800_000).toISOString().slice(0, 10);

export function DoctorPostSyncNotes() {
  const [histories, setHistories] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [consultedLocal, setConsultedLocal] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [retryPending, setRetryPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const submissionRef = useRef(crypto.randomUUID());
  const selected = histories.find((history) => history.historyId === selectedId);

  const refresh = useCallback(async () => {
    const rows = await offlineService.diagnosisHistories();
    setHistories(rows);
    setError("");
  }, []);
  useEffect(() => {
    let active = true;
    offlineService.diagnosisHistories().then((rows) => { if (active) setHistories(rows); })
      .catch(() => { if (active) setError("Pending offline histories could not be loaded. Retry while online."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  function choose(historyId) {
    setSelectedId(historyId); setDiagnosis(""); setConsultedLocal("");
    setNotice(""); setError(""); setRetryPending(false); submissionRef.current = crypto.randomUUID();
  }

  async function save(event) {
    event.preventDefault();
    if (!selected || saving) return;
    const cleaned = diagnosis.trim();
    if (cleaned.length < 3 || cleaned.length > 1000 || !consultedLocal) {
      setError("Enter a 3–1000 character diagnosis and the consultation time from your manual notes."); return;
    }
    const consultedAt = new Date(`${consultedLocal}:00.000+08:00`);
    if (Number.isNaN(consultedAt.getTime()) || localClinicDate(consultedAt.toISOString()) !== selected.clinicDate) {
      setError("The consultation time must be on the identified clinic date in Manila time."); return;
    }
    setSaving(true); setError(""); setNotice("");
    try {
      const result = await offlineService.saveHistoryDiagnosis(selected.historyId, {
        submissionId: submissionRef.current, diagnosis: cleaned, consultedAt: consultedAt.toISOString(),
      });
      setNotice(result.reevaluationPending
        ? "Doctor note saved with its original time and author. Retry the same submission to resume server reconciliation."
        : "Doctor note saved with its original time and author. Official completion still waits for reconciliation.");
      if (result.reevaluationPending) setRetryPending(true);
      else {
        setRetryPending(false); setSelectedId(""); setDiagnosis(""); setConsultedLocal("");
        submissionRef.current = crypto.randomUUID();
      }
      refresh().catch(() => {});
    } catch (failure) { setError(getApiError(failure)); }
    finally { setSaving(false); }
  }

  return <section className="surface-card mt-5 space-y-4 p-5" aria-labelledby="post-sync-notes-title">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 id="post-sync-notes-title" className="text-lg font-semibold">Post-sync consultation notes</h2>
        <p className="mt-1 text-sm text-ink-soft">Document an identified visit first captured on the Secretary’s offline device. Use your manual consultation notes; this does not complete the official visit.</p></div>
      <button type="button" className="quiet-action rounded-lg px-3 py-2" onClick={() => refresh().catch(() => setError("Pending histories could not be refreshed."))}>Refresh histories</button>
    </div>
    {loading && <p className="text-sm text-ink-soft">Loading identified histories…</p>}
    {error && <p role="alert" className="rounded-lg border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
    {notice && <p role="status" className="rounded-lg border border-pending-200 bg-pending-50 p-3 text-sm text-pending-800">{notice}</p>}
    {!loading && histories.length === 0 && <p className="text-sm text-ink-soft">No identified secretary-created visits await your note.</p>}
    <label htmlFor="post-sync-history" className="block text-sm font-medium">Identified pending visit</label>
    <select id="post-sync-history" className="aesthetic-input w-full" value={selectedId} onChange={(event) => choose(event.target.value)}>
      <option value="">Choose a pending history</option>
      {histories.map((history) => <option key={history.historyId} value={history.historyId} disabled={history.needsAttention}>
        {history.patientName} · {history.clinicDate} · {history.provisionalLabel}{history.needsAttention ? " · Needs review" : ""}
      </option>)}
    </select>
    {selected && <form onSubmit={save} className="space-y-3 rounded-lg border border-hairline p-4">
      <p className="text-sm text-ink-soft">Patient ID {selected.patientId} · Secretary’s local finish {new Date(selected.finishedAt).toLocaleString()} · {selected.noteCount} saved doctor note{selected.noteCount === 1 ? "" : "s"}</p>
      {selected.noteCount > 0 && <p className="rounded-lg border border-pending-200 bg-pending-50 p-3 text-sm text-pending-800">Another submission preserves the earlier note and requires clinical review before an official result is chosen.</p>}
      <label htmlFor="post-sync-consulted" className="block text-sm font-medium">Actual consultation time from your notes (Manila time)</label>
      <input id="post-sync-consulted" type="datetime-local" className="aesthetic-input w-full" value={consultedLocal}
        onChange={(event) => { setConsultedLocal(event.target.value); submissionRef.current = crypto.randomUUID(); }} disabled={retryPending} required />
      <label htmlFor="post-sync-diagnosis" className="block text-sm font-medium">Diagnosis</label>
      <textarea id="post-sync-diagnosis" className="aesthetic-input min-h-28 w-full" maxLength={1000} value={diagnosis}
        onChange={(event) => { setDiagnosis(event.target.value); submissionRef.current = crypto.randomUUID(); }} disabled={retryPending} required />
      <button type="submit" disabled={saving} className="primary-action rounded-lg px-4 py-2">{saving ? "Saving note…" : retryPending ? "Retry reconciliation" : "Save identified doctor note"}</button>
    </form>}
  </section>;
}
