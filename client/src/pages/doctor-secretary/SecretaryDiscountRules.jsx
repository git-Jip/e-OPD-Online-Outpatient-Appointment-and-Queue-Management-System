import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ConfirmDialog } from "../../components/common/ConfirmDialog.jsx";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import {
  getManagedDoctorDiscountRules,
  removeManagedDoctorDiscountRule,
  saveManagedDoctorDiscountRule,
} from "../../services/doctorDiscountRuleService.js";
import { money } from "../../utils/money.js";

const emptyForm = { id: "", name: "", valueType: "PERCENTAGE", value: "" };
const percent = new Intl.NumberFormat("en-PH", { style: "percent", maximumFractionDigits: 2 });
const primaryButtonClass = "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-60";
const inputClass = "aesthetic-input mt-1 focus:border-brand-600 focus:ring-brand-100";

export function SecretaryDiscountRules() {
  const [rules, setRules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");
  const [editor, setEditor] = useState(null);
  const [editorError, setEditorError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);
  const [removalError, setRemovalError] = useState("");
  const [removing, setRemoving] = useState(false);
  const loadSequence = useRef(0);
  const addButtonRef = useRef(null);
  const removeButtonRef = useRef(null);
  const formId = useId();

  const loadRules = useCallback(async () => {
    const sequence = ++loadSequence.current;
    try {
      const discountRules = await getManagedDoctorDiscountRules();
      if (sequence !== loadSequence.current) return;
      setRules(discountRules);
      setLoadError("");
    } catch (error) {
      if (sequence === loadSequence.current) setLoadError(getApiError(error));
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRules();
    return () => { loadSequence.current += 1; };
  }, [loadRules]);
  useRealtimeRefresh(loadRules);

  function openEditor(rule = emptyForm) {
    setMessage("");
    setEditorError("");
    setEditor({
      id: rule.id,
      name: rule.name,
      savedName: rule.name,
      valueType: rule.valueType,
      value: String(rule.value),
    });
  }

  function updateEditor(event) {
    const { name, value } = event.target;
    setEditor((current) => ({ ...current, [name]: value }));
  }

  async function saveRule(event) {
    event.preventDefault();
    const name = editor.name.trim();
    if (!name) {
      setEditorError("Enter a discount name.");
      return;
    }

    setSaving(true);
    setEditorError("");
    try {
      await saveManagedDoctorDiscountRule(editor.id, {
        name,
        valueType: editor.valueType,
        value: Number(editor.value),
      });
      setEditor(null);
      setMessage(editor.id ? "Discount updated." : "Discount added.");
      await loadRules();
    } catch (error) {
      setEditorError(getApiError(error));
    } finally {
      setSaving(false);
    }
  }

  function askToRemove() {
    setRemovalError("");
    setConfirmingRemoval(true);
  }

  function cancelRemoval() {
    if (removing) return;
    setConfirmingRemoval(false);
    window.requestAnimationFrame(() => removeButtonRef.current?.focus());
  }

  async function removeRule() {
    if (!confirmingRemoval || removing) return;
    setRemoving(true);
    setRemovalError("");
    try {
      await removeManagedDoctorDiscountRule(editor.id);
      setConfirmingRemoval(false);
      setEditor(null);
      setMessage("Discount removed.");
      await loadRules();
      addButtonRef.current?.focus();
    } catch (error) {
      setRemovalError(getApiError(error));
    } finally {
      setRemoving(false);
    }
  }

  const percentage = editor?.valueType === "PERCENTAGE";

  return (
    <section className="surface-card min-w-0 overflow-hidden" aria-labelledby="secretary-discounts-heading">
      {message ? <div role="status" className="status-success">{message}</div> : null}
      <div className="flex flex-col items-start gap-4 border-b border-hairline px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div>
          <h2 id="secretary-discounts-heading" className="text-lg font-semibold tracking-tight text-ink">
            Discount categories
          </h2>
          <p className="mt-1 text-sm leading-6 text-ink-soft">
            Available in Payments when preparing charges.
          </p>
        </div>
        <button
          ref={addButtonRef}
          type="button"
          onClick={() => openEditor()}
          className={primaryButtonClass}
        >
          <LineIcon name="plus" className="h-4 w-4" />
          Add discount
        </button>
      </div>

      {loadError ? (
        <div className="flex flex-wrap items-center gap-3 border-b border-hairline px-5 py-4 sm:px-6">
          <p role="alert" className="text-sm text-danger-700">{loadError}</p>
          <button type="button" onClick={loadRules} className="quiet-action px-4 py-2">
            Retry
          </button>
        </div>
      ) : null}
      {loading ? (
        <p role="status" className="px-5 py-10 text-center text-sm text-ink-soft">Loading discounts…</p>
      ) : rules.length > 0 ? (
        <ul aria-label="Saved discounts" className="divide-y divide-hairline">
          {rules.map((rule) => (
            <li key={rule.id}>
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => openEditor(rule)}
                className="grid min-h-14 w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 px-5 py-3 text-left text-sm transition hover:bg-canvas-soft focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-inset sm:gap-5 sm:px-6"
              >
                <span className="font-semibold text-ink [overflow-wrap:anywhere]">{rule.name}</span>
                <span className="font-semibold text-ink tabular-nums">
                  {rule.valueType === "PERCENTAGE" ? percent.format(Number(rule.value) / 100) : money(rule.value)}
                </span>
                <LineIcon name="chevronRight" className="h-4 w-4 text-ink-soft" />
              </button>
            </li>
          ))}
        </ul>
      ) : !loadError ? (
        <p className="bg-canvas-soft/50 px-5 py-12 text-center text-sm font-medium text-ink-soft">
          No discount categories yet.
        </p>
      ) : null}

      <FormDialog
        open={Boolean(editor) && !confirmingRemoval}
        title={editor?.id ? "Edit discount" : "Add discount"}
        onClose={() => setEditor(null)}
        closeDisabled={saving}
        maxWidthClassName="max-w-[calc(100%_-_2rem)] sm:max-w-md"
        scrollBody
        footer={(
          <div className="flex flex-wrap items-center justify-between gap-2">
            {editor?.id ? (
              <button
                ref={removeButtonRef}
                type="button"
                aria-label="Remove discount"
                disabled={saving}
                onClick={askToRemove}
                className="min-h-11 rounded-lg px-2 py-2 text-sm font-semibold text-danger-700 transition hover:bg-danger-50 disabled:opacity-60"
              >
                Remove
              </button>
            ) : null}
            <div className="ml-auto flex flex-wrap justify-end gap-2">
              <button type="button" disabled={saving} onClick={() => setEditor(null)} className="quiet-action px-4 py-2.5 disabled:opacity-60">
                Cancel
              </button>
              <button type="submit" form={formId} disabled={saving} className={primaryButtonClass}>
                {saving ? "Saving…" : editor?.id ? "Save changes" : "Add discount"}
              </button>
            </div>
          </div>
        )}
      >
        {editor ? (
          <form id={formId} onSubmit={saveRule}>
            <fieldset disabled={saving} className="grid min-w-0 gap-4 sm:grid-cols-2">
              <label className="text-sm font-semibold text-ink sm:col-span-2">
                Discount name
                <input
                  className={inputClass}
                  name="name"
                  placeholder="e.g., Senior Citizen"
                  required
                  maxLength={150}
                  value={editor.name}
                  onChange={updateEditor}
                />
              </label>
              <label className="text-sm font-semibold text-ink">
                Discount type
                <SearchableSelect name="valueType" value={editor.valueType} onChange={updateEditor} className={inputClass}>
                  <option value="PERCENTAGE">Percentage</option>
                  <option value="FIXED_AMOUNT">Fixed amount</option>
                </SearchableSelect>
              </label>
              <label className="text-sm font-semibold text-ink">
                {percentage ? "Percentage (%)" : "Amount (PHP)"}
                <input
                  className={inputClass}
                  name="value"
                  type="number"
                  inputMode="decimal"
                  required
                  min="0.01"
                  max={percentage ? 100 : 1_000_000}
                  step="0.01"
                  value={editor.value}
                  onChange={updateEditor}
                />
              </label>
            </fieldset>
            {editorError ? <p role="alert" className="mt-4 text-sm text-danger-700">{editorError}</p> : null}
          </form>
        ) : null}
      </FormDialog>

      <ConfirmDialog
        open={confirmingRemoval}
        title={<span className="[overflow-wrap:anywhere]">Remove {editor?.savedName ?? "discount"}?</span>}
        description="This discount will disappear from the choices in Prepare charges."
        confirmLabel="Remove discount"
        tone="danger"
        busy={removing}
        error={removalError}
        onConfirm={removeRule}
        onCancel={cancelRemoval}
      />
    </section>
  );
}
