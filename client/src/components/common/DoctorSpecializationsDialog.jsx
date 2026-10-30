import { useEffect, useState } from "react";
import { FormDialog } from "./FormDialog.jsx";
import { SearchableSelect } from "./SearchableSelect.jsx";
import { getDoctorSpecializationCatalog, addDoctorSpecialization, removeDoctorSpecialization, addDoctorSubSpecialization, removeDoctorSubSpecialization } from "../../services/doctorSpecializationService.js";
import { getSensitiveActionError, useReverifiedAction } from "../../hooks/useReverifiedAction.js";

export function DoctorSpecializationsDialog({ onClose, onChanged, initialSpecialization = "" }) {
  const [catalog, setCatalog] = useState({ specializations: [], subSpecializations: {} });
  const [mode, setMode] = useState("specializations");
  const [parent, setParent] = useState(initialSpecialization);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const add = useReverifiedAction(addDoctorSpecialization);
  const remove = useReverifiedAction(removeDoctorSpecialization);
  const addChild = useReverifiedAction(addDoctorSubSpecialization);
  const removeChild = useReverifiedAction(removeDoctorSubSpecialization);
  const isChild = mode === "sub-specializations";
  const items = isChild ? catalog.subSpecializations[parent] ?? [] : catalog.specializations;
  useEffect(() => {
    let active = true;
    getDoctorSpecializationCatalog().then((options) => {
      if (active) {
        setCatalog(options);
        setParent(options.specializations.includes(initialSpecialization) ? initialSpecialization : options.specializations[0] ?? "");
        setLoading(false);
      }
    }).catch((requestError) => {
      if (active) { setError(getSensitiveActionError(requestError)); setLoading(false); }
    });
    return () => { active = false; };
  }, [initialSpecialization]);

  async function change(action, value, adding = false) {
    setBusy(true);
    setError("");
    try {
      const options = isChild ? await action(parent, value) : await action(value);
      setCatalog(options);
      setParent((current) => options.specializations.includes(current) ? current : options.specializations[0] ?? "");
      if (adding) setName("");
      onChanged(options);
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally { setBusy(false); }
  }

  return <FormDialog open title="Manage specializations"
    description="Add or remove options. Existing doctor profiles keep their saved specialization."
    onClose={() => { if (!busy) onClose(); }} scrollBody>
    <div className="mb-5 flex gap-1 rounded-xl bg-canvas-soft p-1" aria-label="Catalog section">
      {[['specializations', 'Specializations'], ['sub-specializations', 'Sub-specializations']].map(([key, label]) => (
        <button key={key} type="button" aria-pressed={mode === key} data-view-tab disabled={busy}
          className={`min-w-0 flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition ${mode === key ? 'bg-white text-accent-800 shadow-sm' : 'text-ink-soft hover:text-ink'}`}
          onClick={() => { setMode(key); setName(""); setError(""); }}>{label}</button>
      ))}
    </div>
    {error ? <p role="alert" className="mb-4 text-sm text-danger-700">{error}</p> : null}
    {isChild ? <label className="mb-4 block text-sm font-medium">Specialization
      <SearchableSelect className="aesthetic-input mt-1" value={parent} disabled={busy || loading} onChange={(event) => { setParent(event.target.value); setName(""); setError(""); }}>
        {!catalog.specializations.length ? <option value="">Add a specialization first</option> : null}
        {catalog.specializations.map((item) => <option key={item} value={item}>{item}</option>)}
      </SearchableSelect>
    </label> : null}
    <form className="flex items-end gap-3" onSubmit={(event) => { event.preventDefault(); void change(isChild ? addChild : add, name, true); }}>
      <label className="min-w-0 grow text-sm font-medium">{isChild ? "New sub-specialization" : "New specialization"}
        <input className="aesthetic-input mt-1" value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={150} required disabled={busy || loading || (isChild && !parent)} />
      </label>
      <button type="submit" className="primary-action shrink-0" disabled={busy || loading || name.trim().length < 2 || (isChild && !parent)}>Add</button>
    </form>
    {loading ? <p role="status" className="mt-4">Loading specializations...</p> : <ul className="mt-5 divide-y divide-hairline">
      {items.map((item) => <li className="flex items-center justify-between gap-3 py-3" key={item}>
        <span className="min-w-0 break-words">{item}</span>
        <button type="button" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-hairline font-semibold text-danger-700 hover:bg-danger-50 disabled:opacity-50" aria-label={`Remove ${item}`} title={`Remove ${item}`} disabled={busy} onClick={() => { void change(isChild ? removeChild : remove, item); }}>X</button>
      </li>)}
    </ul>}
    {!loading && !items.length ? <p className="mt-4 text-sm text-ink-soft">{isChild ? "No sub-specializations for this specialty yet." : "No specializations yet. Add one above."}</p> : null}
  </FormDialog>;
}
