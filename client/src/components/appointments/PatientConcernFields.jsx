import { useEffect, useId, useRef } from "react";
import { concernText } from "../../../../shared/patientConcerns.js";

export function PatientConcernFields({
  label = "Patient concern",
  options,
  status,
  selections,
  otherSelected,
  otherConcern,
  disabled,
  error,
  onRetry,
  onSelectionChange,
  onOtherToggle,
  onOtherChange,
}) {
  const fieldId = useId();
  const errorRef = useRef(null);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  const outdated = selections.filter((selected) =>
    !options.some((option) => option.id === selected.id && option.updatedAt === selected.updatedAt),
  );
  const length = concernText(selections, otherSelected ? otherConcern : "").length;
  const choiceClass = (checked) => `flex min-h-12 min-w-0 cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 text-sm transition focus-within:ring-2 focus-within:ring-brand-500 ${checked ? "border-brand-600 bg-brand-50" : "border-hairline bg-white hover:border-brand-300"}`;
  const checkboxClass = "mt-0.5 h-4 w-4 shrink-0 accent-brand-700";

  return (
    <fieldset disabled={disabled} aria-describedby={`${fieldId}-hint${error ? ` ${fieldId}-error` : ""}`} className="min-w-0">
      <legend className="text-sm font-semibold text-ink">{label}</legend>
      <p id={`${fieldId}-hint`} className="mt-1 text-xs leading-5 text-ink-soft">Select all that apply.</p>

      {status === "loading" ? (
        <p role="status" className="mt-3 text-sm text-ink-soft">Loading concern choices…</p>
      ) : status === "error" ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-soft">
          <p>Concern choices could not load. You can describe your concern below.</p>
          <button type="button" onClick={onRetry} className="font-semibold text-brand-800 underline">Retry</button>
        </div>
      ) : null}

      {outdated.length > 0 && status === "ready" ? (
        <div className="mt-3 rounded-xl border border-pending-200 bg-pending-50 p-3">
          <p role="status" className="text-sm leading-5 text-pending-900">Some selected choices changed. Clear the earlier choice or select its updated wording below.</p>
          <div className="mt-2 grid gap-2">
            {outdated.map((selected) => (
              <label key={selected.id} className="flex cursor-pointer items-start gap-3 text-sm text-ink">
                <input type="checkbox" checked onChange={() => onSelectionChange(selected, false)} className={checkboxClass} />
                <span className="min-w-0 break-words">
                  {selected.label}{" "}
                  <span className="ml-2 text-xs text-ink-soft">{options.some((option) => option.id === selected.id) ? "Earlier wording" : "No longer available"}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
      ) : null}

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {options.map((option) => {
          const checked = selections.some((selected) => selected.id === option.id && selected.updatedAt === option.updatedAt);
          return (
            <label key={option.id} className={choiceClass(checked)}>
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled || status === "loading"}
                onChange={(event) => onSelectionChange(option, event.target.checked)}
                className={checkboxClass}
              />
              <span className="min-w-0 break-words leading-5 text-ink">{option.label}</span>
            </label>
          );
        })}
        <label className={choiceClass(otherSelected)}>
          <input type="checkbox" checked={otherSelected} onChange={(event) => onOtherToggle(event.target.checked)} className={checkboxClass} />
          <span className="leading-5 text-ink">Other concern</span>
        </label>
      </div>

      {otherSelected ? (
        <div className="mt-4">
          <label htmlFor={`${fieldId}-other`} className="block text-sm font-medium text-ink">Describe your concern</label>
          <textarea
            id={`${fieldId}-other`}
            required
            rows={3}
            maxLength={500}
            value={otherConcern}
            onChange={(event) => onOtherChange(event.target.value)}
            className="aesthetic-input mt-2 resize-y text-sm"
          />
        </div>
      ) : null}
      {length > 400 ? <p className={`mt-2 text-right text-xs ${length > 500 ? "text-danger-700" : "text-ink-soft"}`}>{length}/500 characters</p> : null}
      {error ? <p id={`${fieldId}-error`} ref={errorRef} tabIndex={-1} role="alert" className="mt-2 text-sm text-danger-700">{error}</p> : null}
    </fieldset>
  );
}
