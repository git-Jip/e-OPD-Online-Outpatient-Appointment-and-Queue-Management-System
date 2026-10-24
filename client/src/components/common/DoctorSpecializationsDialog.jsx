import { useEffect, useState } from "react";
import { FormDialog } from "./FormDialog.jsx";
import { getDoctorSpecializations, addDoctorSpecialization, removeDoctorSpecialization } from "../../services/doctorSpecializationService.js";
import { getSensitiveActionError, useReverifiedAction } from "../../hooks/useReverifiedAction.js";

export function DoctorSpecializationsDialog({ onClose, onChanged }) {
  const [specializations, setSpecializations] = useState([]);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const add = useReverifiedAction(addDoctorSpecialization);
  const remove = useReverifiedAction(removeDoctorSpecialization);
  useEffect(() => {
    let active = true;
    getDoctorSpecializations().then((options) => {
      if (active) { setSpecializations(options); setLoading(false); }
    }).catch((requestError) => {
      if (active) { setError(getSensitiveActionError(requestError)); setLoading(false); }
    });
    return () => { active = false; };
  }, []);

  async function change(action, value) {
    setBusy(true);
    setError("");
    try {
      const options = await action(value);
      setSpecializations(options);
      if (action === add) setName("");
      onChanged(options);
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally { setBusy(false); }
  }

  return <FormDialog open title="Manage specializations"
    description="Add or remove options. Existing doctor profiles keep their saved specialization."
    onClose={() => { if (!busy) onClose(); }} scrollBody>
    {error ? <p role="alert" className="mb-4 text-sm text-danger-700">{error}</p> : null}
    <form className="flex items-end gap-3" onSubmit={(event) => { event.preventDefault(); void change(add, name); }}>
      <label className="grow text-sm font-medium">New specialization
        <input className="aesthetic-input mt-1" value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={150} required disabled={busy || loading} />
      </label>
      <button type="submit" className="primary-action" disabled={busy || loading || name.trim().length < 2}>Add</button>
    </form>
    {loading ? <p role="status" className="mt-4">Loading specializations...</p> : <ul className="mt-5 divide-y divide-hairline">
      {specializations.map((item) => <li className="flex items-center justify-between gap-3 py-3" key={item}>
        <span className="min-w-0 break-words">{item}</span>
        <button type="button" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-hairline font-semibold text-danger-700 hover:bg-danger-50 disabled:opacity-50" aria-label={`Remove ${item}`} title={`Remove ${item}`} disabled={busy} onClick={() => { void change(remove, item); }}>X</button>
      </li>)}
    </ul>}
    {!loading && !specializations.length ? <p className="mt-4 text-sm text-ink-soft">No specializations yet. Add one above.</p> : null}
  </FormDialog>;
}
