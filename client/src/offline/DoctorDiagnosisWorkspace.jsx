import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { eligibleDoctorVisits, saveDoctorDiagnosisDraft, validateDoctorDiagnosis } from "./doctor/diagnosisDraft.js";

const statusLabel = (row) => {
  switch (row.acknowledgement?.state) {
    case "APPLIED": return "Applied to official visit";
    case "RESOLVED": return "Reviewed and resolved";
    case "NEEDS_REVIEW": return "Needs attention";
    case "RECEIVED": return "Received by server · awaiting clinical reconciliation";
    case "WAITING_DEPENDENCY": return "Received by server · waiting for queue history";
    default: return "Pending sync on this device";
  }
};

export function DoctorDiagnosisWorkspace({ session, snapshot, syncRefreshKey }) {
  const [appointmentId, setAppointmentId] = useState("");
  const [text, setText] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const errorRef = useRef(null);
  const busyRef = useRef(false);
  const visits = useMemo(() => eligibleDoctorVisits(snapshot, session), [snapshot, session]);
  const patients = useMemo(() => new Map(snapshot.sections.patients.map((patient) => [patient.id, patient])), [snapshot]);
  const selected = visits.find((visit) => visit.id === appointmentId);

  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  const refresh = useCallback(async () => {
    const saved = await session.syncRecords();
    setRows(saved.filter((row) => row.action.kind === "diagnosis.draft")
      .sort((a, b) => b.action.capturedAt.localeCompare(a.action.capturedAt)));
  }, [session]);
  useEffect(() => {
    let active = true;
    session.syncRecords().then((saved) => {
      if (active) setRows(saved.filter((row) => row.action.kind === "diagnosis.draft")
        .sort((a, b) => b.action.capturedAt.localeCompare(a.action.capturedAt)));
    }).catch(() => { if (active) setError("Saved diagnosis drafts could not be opened. Their encrypted copies remain on this device."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [session, syncRefreshKey]);

  function choose(id) {
    setAppointmentId(id);
    setText("");
    setConfirmed(false);
    setError("");
    setNotice("");
  }

  async function save(event) {
    event.preventDefault();
    if (busyRef.current) return;
    setError(""); setNotice("");
    if (!confirmed || !selected) { setError("Select the exact prepared visit and confirm that you saw this patient."); return; }
    try { validateDoctorDiagnosis(text); }
    catch (failure) { setError(failure.message); return; }
    busyRef.current = true; setSaving(true);
    try {
      const saved = await saveDoctorDiagnosisDraft(session, snapshot, appointmentId, text);
      setRows((current) => [{ action: { actionId: saved.actionId, kind: "diagnosis.draft", capturedAt: saved.capturedAt,
        payload: { appointmentId, diagnosis: text.trim() } }, acknowledgement: null }, ...current]);
      setText(""); setConfirmed(false);
      setNotice("Diagnosis draft saved on this device. Official diagnosis and completion wait for server review.");
      refresh().catch(() => {});
    } catch {
      setError("Diagnosis draft was not saved. Your text remains in the form; check access and device storage, then try again.");
    } finally { busyRef.current = false; setSaving(false); }
  }

  return <section className="space-y-5 rounded-xl border border-hairline bg-white p-5" aria-labelledby="offline-doctor-diagnosis-title">
    <div>
      <h2 id="offline-doctor-diagnosis-title" className="text-lg font-semibold">Doctor diagnosis drafts</h2>
      <p className="mt-2 text-sm text-ink-soft">Prepared {new Date(snapshot.manifest.generatedAt).toLocaleString()} · This device only · Access ends {new Date(session.expiresAt).toLocaleString()}</p>
      <p className="mt-2 rounded-lg border border-pending-200 bg-pending-50 p-3 text-sm text-pending-800">Select the exact prepared appointment after seeing the patient and confirming it through the clinic’s manual handoff. A visit created only on the Secretary’s disconnected device cannot appear here; keep manual notes and document that identified visit after it syncs.</p>
    </div>
    {error && <p role="alert" tabIndex={-1} ref={errorRef} className="rounded-lg border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
    {notice && <p role="status" className="rounded-lg border border-pending-200 bg-pending-50 p-3 text-sm text-pending-800">{notice}</p>}
    <div>
      <h3 className="font-semibold">Prepared visits</h3>
      {visits.length === 0 && <p className="mt-2 text-sm text-ink-soft">No eligible prepared appointments are on this device.</p>}
      <ul aria-label="Prepared doctor visits" className="mt-3 space-y-3">{visits.map((visit) => <li key={visit.id} className="rounded-lg border border-hairline p-3">
        <p className="font-medium">{patients.get(visit.patientId)?.name ?? "Prepared patient"}</p>
        <p className="mt-1 text-sm text-ink-soft">{visit.startTime} · {visit.status.replaceAll("_", " ")} · Visit {visit.id}</p>
        {visit.currentDiagnosis && <p className="mt-1 text-sm">Current saved diagnosis: {visit.currentDiagnosis}</p>}
      </li>)}</ul>
    </div>
    <form onSubmit={save} className="space-y-4 rounded-lg border border-hairline p-4">
      <label htmlFor="offline-diagnosis-appointment" className="block text-sm font-medium">Prepared appointment</label>
      <select id="offline-diagnosis-appointment" className="aesthetic-input w-full" value={appointmentId} onChange={(event) => choose(event.target.value)} required>
        <option value="">Choose the exact prepared appointment</option>
        {visits.map((visit) => <option key={visit.id} value={visit.id}>{patients.get(visit.patientId)?.name ?? "Prepared patient"} · {visit.startTime} · {visit.status.replaceAll("_", " ")}</option>)}
      </select>
      {selected && <p className="text-sm text-ink-soft">Visit ID {selected.id} · Concern: {selected.reasonForVisit || "Not recorded"} · Prepared diagnosis: {selected.currentDiagnosis || "None"}</p>}
      <label htmlFor="offline-diagnosis-text" className="block text-sm font-medium">Diagnosis draft</label>
      <textarea id="offline-diagnosis-text" className="aesthetic-input min-h-28 w-full" value={text} onChange={(event) => setText(event.target.value)} maxLength={1000} required disabled={!selected || saving} />
      <p className="text-xs text-ink-soft">3–1000 characters. A changed saved note becomes a new attributed draft; the earlier version stays in the encrypted record.</p>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} disabled={!selected || saving} />I saw this patient for the selected visit and confirmed the identity through our manual clinic handoff.</label>
      <button type="submit" className="primary-action rounded-lg px-4 py-2" disabled={!selected || !confirmed || saving}>{saving ? "Saving securely…" : "Save diagnosis draft"}</button>
    </form>
    <div>
      <h3 className="font-semibold">Saved drafts</h3>
      {loading && <p className="mt-2 text-sm text-ink-soft">Loading saved drafts…</p>}
      {!loading && rows.length === 0 && <p className="mt-2 text-sm text-ink-soft">No diagnosis drafts saved on this device.</p>}
      <ul aria-label="Saved diagnosis drafts" className="mt-3 space-y-3">{rows.map((row) => <li key={row.action.actionId} className="rounded-lg border border-hairline p-3">
        <p className="font-medium">{patients.get(visits.find((visit) => visit.id === row.action.payload.appointmentId)?.patientId)?.name ?? "Prepared appointment"}</p>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm">{row.action.payload.diagnosis}</p>
        <p className="mt-1 text-sm text-pending-800">{statusLabel(row)}</p>
        <p className="mt-1 text-xs text-ink-soft">Saved {new Date(row.action.capturedAt).toLocaleString()} · Action {row.action.actionId}</p>
      </li>)}</ul>
    </div>
  </section>;
}
