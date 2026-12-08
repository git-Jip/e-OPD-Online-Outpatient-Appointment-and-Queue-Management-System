import { useEffect, useRef, useState } from "react";
import { FormDialog } from "../common/FormDialog.jsx";
import { usePwaOfflineStatus } from "../../hooks/usePwaOfflineStatus.js";
import { isPwaConnectionAvailable } from "../../services/pwaActivity.js";
import { isPwaOfflineMode } from "../../services/pwaOffline/index.js";
import { getApiError } from "../../services/api.js";
import { updateSecretaryPriorityInterval } from "../../services/doctorModuleService.js";
import { MAX_PRIORITY_INTERVAL, MIN_PRIORITY_INTERVAL, priorityIntervalOf } from "../../../../shared/queueOrder.js";

export function QueuePrioritySettings({ priorityInterval, disabled, onSaved }) {
  usePwaOfflineStatus();
  const interval = priorityIntervalOf(priorityInterval);
  const offline = isPwaOfflineMode() || !isPwaConnectionAvailable();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [expected, setExpected] = useState(interval);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  const busy = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);

  async function save(event) {
    event.preventDefault();
    if (busy.current || offline) return;
    busy.current = true;
    setSaving(true); setError("");
    try {
      const result = await updateSecretaryPriorityInterval(Number(draft), expected);
      if (active.current) { setOpen(false); await onSaved(result); }
    } catch (requestError) { if (active.current) setError(getApiError(requestError)); }
    finally { busy.current = false; if (active.current) setSaving(false); }
  }

  return <>
    <button type="button" onClick={() => { setDraft(String(interval)); setExpected(interval); setError(""); setOpen(true); }}
      disabled={disabled || offline || saving} title={offline ? "Connect to change priority settings." : "Change priority settings for your assigned doctor"}
      className="quiet-action inline-flex items-center gap-2 px-4 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-50">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4"><path d="M4 7h7m4 0h5M4 17h3m4 0h9" /><circle cx="13" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg>
      Queue settings
      <span className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-800">Every {interval}</span>
    </button>
    <FormDialog open={open} onClose={() => { if (!saving) setOpen(false); }} closeDisabled={saving} title="Priority queue settings"
      description="Choose how often an approved priority patient takes a place in your assigned doctor's by-schedule line.">
      <form onSubmit={save} className="space-y-5">
        <label className="block text-sm font-medium text-ink">Priority interval
          <div className="mt-2 flex items-center gap-3"><span className="text-ink-soft">Every</span>
            <input aria-label="Priority interval" type="number" min={MIN_PRIORITY_INTERVAL} max={MAX_PRIORITY_INTERVAL} step="1" required disabled={saving}
              value={draft} onChange={event => setDraft(event.target.value)} className="aesthetic-input w-24" />
            <span className="text-ink-soft">patients</span></div>
        </label>
        <p className="rounded-xl border border-brand-100 bg-brand-50 p-3 text-sm leading-6 text-brand-900">
          {Number.isInteger(Number(draft)) && Number(draft) >= MIN_PRIORITY_INTERVAL && Number(draft) <= MAX_PRIORITY_INTERVAL
            ? `One priority patient after ${Number(draft) - 1} regular ${Number(draft) === 2 ? "patient" : "patients"}.` : "Enter a whole number from 2 to 100."}
        </p>
        <p className="text-sm leading-6 text-ink-soft">Saving updates waiting by-schedule patients now and sets the interval for future queues. Serving or called patients and booked appointment order stay in place. The default is every 3 patients.</p>
        {error ? <p role="alert" className="text-sm leading-6 text-danger-700">{error}</p> : null}
        {offline ? <p role="alert" className="text-sm text-ink-soft">Connect to save priority settings.</p> : null}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={saving} onClick={() => setOpen(false)} className="quiet-action px-4 py-2.5 text-sm">Cancel</button>
          <button disabled={saving || offline} className="rounded-xl bg-brand-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-900 disabled:opacity-50">{saving ? "Saving..." : "Save changes"}</button>
        </div>
      </form>
    </FormDialog>
  </>;
}
