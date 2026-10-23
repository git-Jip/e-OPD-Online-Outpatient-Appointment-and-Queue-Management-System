import { DiagnosisInput } from "../components/common/DiagnosisInput.jsx";

export function ClinicalVisit({ entry, roleCode, locked, onCommand, draft, onDraftChange }) {
  if (!["DOCTOR", "DOCTOR_SECRETARY"].includes(roleCode)) return null;
  const edit = draft.clinicalById?.[entry.id];
  const change = value => onDraftChange(current => ({ ...current, clinicalById: { ...current.clinicalById, [entry.id]: value } }));
  const changed = edit && (edit.expectedDiagnosisVersion !== entry.diagnosisVersion || edit.expectedEntryVersion !== entry.version);
  const saved = edit && entry.diagnosisVersion !== edit.expectedDiagnosisVersion && entry.diagnosis === edit.text.trim();
  const serving = entry.status === "SERVING";
  return <div className="mt-3 space-y-2 text-sm">
    {entry.diagnosis ? <div className="rounded-lg border border-hairline bg-canvas-soft p-3">
      <p className="whitespace-pre-wrap break-words">Diagnosis: {entry.diagnosis}</p>
      <p className="mt-1 text-xs text-ink-soft">{entry.diagnosisSource === "LOCAL" ? "Saved on the clinic server" : "Prepared cloud record"}
        {entry.diagnosisSavedAt ? ` · ${new Date(entry.diagnosisSavedAt).toLocaleTimeString()}` : ""}</p>
    </div> : serving ? <p>The doctor must save a diagnosis before completion.</p> : null}
    {entry.completionPendingCloud ? <p className="text-ink-soft">Completed locally, awaiting cloud application.</p> : null}
    {roleCode === "DOCTOR" && serving ? edit ? <div className="space-y-3 rounded-xl border border-success-100 bg-success-50 p-4">
      <p className="font-semibold">Record diagnosis</p>
      <p>{saved ? "This diagnosis is saved on the clinic server." : "Unsaved changes stay on this screen until the server confirms the save."}</p>
      {changed && !saved ? <p role="status">The saved visit or diagnosis changed. Your text is retained. Review the latest record before editing again.</p> : null}
      <DiagnosisInput value={edit.text} onChange={event => change({ ...edit, text: event.target.value })} disabled={locked || changed} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="primary-action px-4 py-2 disabled:opacity-50" disabled={locked || changed || edit.text.trim().length < 3}
          onClick={() => onCommand({ action: "SAVE_DIAGNOSIS", visitId: entry.appointmentId, expectedEntryVersion: edit.expectedEntryVersion,
            expectedDiagnosisVersion: edit.expectedDiagnosisVersion, diagnosis: edit.text.trim() })}>Save diagnosis</button>
        <button type="button" disabled={locked} className="quiet-action px-4 py-2" onClick={() => change(null)}>Close diagnosis editor</button>
      </div>
    </div> : <button type="button" className="quiet-action px-3 py-2 disabled:opacity-50" disabled={locked}
      onClick={() => change({ text: entry.diagnosis ?? "", expectedEntryVersion: entry.version, expectedDiagnosisVersion: entry.diagnosisVersion })}>
      {entry.diagnosis ? "Edit diagnosis" : "Record diagnosis"}</button> : null}
    {roleCode === "DOCTOR_SECRETARY" && serving ? <button type="button" className="primary-action px-4 py-2 disabled:opacity-50"
      disabled={locked || !entry.diagnosis?.trim()} onClick={() => onCommand({ action: "COMPLETE_VISIT", entryId: entry.id,
        expectedEntryVersion: entry.version, expectedDiagnosisVersion: entry.diagnosisVersion })}>Complete visit</button> : null}
    {edit && !serving && !saved ? <p>Your unsaved diagnosis text is retained. This visit is no longer serving, so it cannot be saved.</p> : null}
  </div>;
}
