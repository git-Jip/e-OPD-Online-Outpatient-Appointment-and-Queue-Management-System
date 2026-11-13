import { useCallback, useEffect, useId, useRef, useState } from "react";
import { normalizeConcernLabel } from "../../../../shared/patientConcerns.js";
import { ConfirmDialog } from "../../components/common/ConfirmDialog.jsx";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import {
  getManagedConcerns, removeManagedConcern, saveManagedConcern,
} from "../../services/doctorConcernService.js";

const primaryButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-60";
const dialogWidth = "max-w-lg";

export function SecretaryPatientConcerns({ open, onClose }) {
  const [concerns, setConcerns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");
  const [editor, setEditor] = useState(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);
  const [removalError, setRemovalError] = useState("");
  const sequenceRef = useRef(0);
  const savingRef = useRef(false);
  const removeButtonRef = useRef(null);
  const formId = useId();

  const loadConcerns = useCallback(async () => {
    if (!open) return;
    const sequence = ++sequenceRef.current;
    try {
      const rows = await getManagedConcerns();
      if (sequence !== sequenceRef.current) return;
      setConcerns(rows);
      setLoadError("");
    } catch (error) {
      if (sequence === sequenceRef.current) setLoadError(getApiError(error));
    } finally {
      if (sequence === sequenceRef.current) setLoading(false);
    }
  }, [open]);

  useEffect(() => {
    if (open) {
      setLoading(true);
      setLoadError("");
      void loadConcerns();
    }
    return () => { sequenceRef.current += 1; };
  }, [open, loadConcerns]);
  useRealtimeRefresh(loadConcerns);

  function openEditor(concern = { id: "", label: "" }) {
    setEditor({ id: concern.id, label: concern.label, savedLabel: concern.label });
    setFormError("");
    setMessage("");
  }

  function closeEditor() {
    if (savingRef.current) return;
    setEditor(null);
    setFormError("");
  }

  async function saveConcern(event) {
    event.preventDefault();
    if (savingRef.current) return;
    const label = normalizeConcernLabel(editor.label);
    if (!label || label.length > 100) {
      setFormError("Enter a concern name of up to 100 characters.");
      return;
    }
    if (label.toLowerCase() === "other concern") {
      setFormError("Other concern is already available to every patient.");
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setFormError("");
    try {
      const result = await saveManagedConcern(editor.id, label);
      setEditor(null);
      setMessage(result.offlinePending
        ? "Concern saved on this device. It will synchronize when you reconnect."
        : editor.id ? "Concern updated." : "Concern added.");
      await loadConcerns();
    } catch (error) {
      setFormError(getApiError(error));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function removeConcern() {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setRemovalError("");
    try {
      const result = await removeManagedConcern(editor.id);
      setConfirmingRemoval(false);
      setEditor(null);
      setMessage(result.offlinePending
        ? "Concern removed on this device. It will synchronize when you reconnect."
        : "Concern removed.");
      await loadConcerns();
    } catch (error) {
      setRemovalError(getApiError(error));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function cancelRemoval() {
    if (savingRef.current) return;
    setConfirmingRemoval(false);
    window.requestAnimationFrame(() => removeButtonRef.current?.focus());
  }

  return (
    <>
      {open && message ? <div role="status" className="status-success z-[95]">{message}</div> : null}
      <FormDialog
        open={open && !editor}
        onClose={onClose}
        title="Patient concerns"
        description="Choices shown when patients book with your doctor."
        maxWidthClassName={dialogWidth}
        scrollBody
      >
        <div className="mb-4 flex justify-end">
          <button type="button" onClick={() => openEditor()} className={primaryButton}>
            <LineIcon name="plus" className="h-4 w-4" />
            Add concern
          </button>
        </div>
        {loadError ? (
          <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 text-sm text-danger-700">
            <p>{loadError}</p>
            <button type="button" onClick={loadConcerns} className="font-semibold underline">Retry</button>
          </div>
        ) : null}
        {loading ? (
          <p role="status" className="py-8 text-center text-sm text-ink-soft">Loading concerns…</p>
        ) : concerns.length ? (
          <>
            <ul aria-label="Patient concern choices" className="divide-y divide-hairline overflow-hidden rounded-xl border border-hairline">
              {concerns.map((concern) => (
                <li key={concern.id}>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => openEditor(concern)}
                    className="flex min-h-14 w-full items-center justify-between gap-4 px-4 py-3 text-left text-sm transition hover:bg-canvas-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600"
                  >
                    <span className="font-medium text-ink [overflow-wrap:anywhere]">{concern.label}</span>
                    <LineIcon name="chevronRight" className="h-4 w-4 shrink-0 text-ink-soft" />
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-ink-soft">Other concern is always available to patients.</p>
          </>
        ) : !loadError ? (
          <div className="rounded-xl border border-dashed border-hairline bg-canvas-soft px-4 py-8 text-center">
            <p className="text-sm font-medium text-ink">No concerns added yet</p>
            <p className="mt-2 text-sm text-ink-soft">Patients can describe an Other concern.</p>
          </div>
        ) : null}
      </FormDialog>

      <FormDialog
        open={open && Boolean(editor) && !confirmingRemoval}
        onClose={closeEditor}
        closeDisabled={saving}
        title={editor?.id ? "Edit concern" : "Add concern"}
        maxWidthClassName={dialogWidth}
        scrollBody
        footer={(
          <div className="flex items-center justify-between gap-3">
            {editor?.id ? (
              <button
                ref={removeButtonRef}
                type="button"
                onClick={() => { setRemovalError(""); setConfirmingRemoval(true); }}
                disabled={saving}
                className="min-h-11 rounded-lg px-2 py-2 text-sm font-semibold text-danger-700 transition hover:bg-danger-50 disabled:opacity-60"
              >
                Remove
              </button>
            ) : null}
            <button type="submit" form={formId} disabled={saving} className={`ml-auto ${primaryButton}`}>
              {saving ? "Saving…" : editor?.id ? "Save changes" : "Add concern"}
            </button>
          </div>
        )}
      >
        {editor ? (
          <form id={formId} onSubmit={saveConcern}>
            <label className="block text-sm font-semibold text-ink">
              Concern name
              <input
                required
                maxLength={100}
                value={editor.label}
                onChange={(event) => { setEditor((current) => ({ ...current, label: event.target.value })); setFormError(""); }}
                disabled={saving}
                className="aesthetic-input mt-2 font-normal focus:border-brand-600 focus:ring-brand-100 disabled:opacity-60"
              />
            </label>
            {formError ? <p role="alert" className="mt-3 text-sm text-danger-700">{formError}</p> : null}
          </form>
        ) : null}
      </FormDialog>

      <ConfirmDialog
        open={open && confirmingRemoval}
        title={<span className="[overflow-wrap:anywhere]">Remove {editor?.savedLabel}?</span>}
        description="This choice will be removed from future bookings."
        confirmLabel="Remove concern"
        tone="danger"
        busy={saving}
        error={removalError}
        onConfirm={removeConcern}
        onCancel={cancelRemoval}
      />
    </>
  );
}
