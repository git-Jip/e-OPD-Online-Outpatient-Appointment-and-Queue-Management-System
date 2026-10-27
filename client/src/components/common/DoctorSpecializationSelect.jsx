import { useEffect, useId, useState } from "react";
import { getDoctorSpecializationCatalog } from "../../services/doctorSpecializationService.js";
import { SearchableSelect } from "./SearchableSelect.jsx";

function ManageButton({ onClick, label, disabled }) {
  return <button type="button" onClick={onClick} aria-label={label} title={label} disabled={disabled}
    className="-my-1 inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-accent-200 bg-accent-50 px-2.5 py-1 text-xs font-semibold text-accent-800 transition hover:border-accent-300 hover:bg-accent-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">
    <svg aria-hidden="true" className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <path d="M3 5h5m4 0h5M3 10h9m4 0h1M3 15h1m4 0h9" />
      <circle cx="10" cy="5" r="2" /><circle cx="14" cy="10" r="2" /><circle cx="6" cy="15" r="2" />
    </svg>
    Manage
  </button>;
}

export function DoctorSpecializationSelect({ value = "", subSpecialization = "", onSubSpecializationChange, className = "aesthetic-input mt-1", refreshKey = 0, onManage, id, ...props }) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const childId = `${selectId}-sub`;
  const [specializations, setSpecializations] = useState([]);
  const [subSpecializations, setSubSpecializations] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    getDoctorSpecializationCatalog().then((catalog) => {
      if (active) { setSpecializations(catalog.specializations); setSubSpecializations(catalog.subSpecializations); setError(false); setLoading(false); }
    }).catch(() => {
      if (active) { setError(true); setLoading(false); }
    });
    return () => { active = false; };
  }, [refreshKey, retry]);
  const children = subSpecializations[value] ?? [];
  return (<>
    <div className="min-w-0 text-sm font-medium text-ink">
      <div className="flex min-h-5 items-center justify-between gap-2 text-xs font-semibold">
        <label htmlFor={selectId} className="text-sm font-medium text-ink">Specialization</label>
        {onManage ? <ManageButton onClick={onManage} label="Manage specializations" disabled={props.disabled} /> : null}
      </div>
      <SearchableSelect id={selectId} name="specialization" value={value} className={className} {...props}
        onChange={(event) => {
          props.onChange?.(event);
          if (event.target.value !== value) onSubSpecializationChange?.({ target: { name: "subSpecialization", value: "" } });
        }}
        onFocus={(event) => { setRetry((count) => count + 1); props.onFocus?.(event); }}>
        <option value="">{loading ? "Loading specializations..." : "Select specialization"}</option>
        {value && !specializations.includes(value) ? (
          <option value={value} disabled>{value} (current)</option>
        ) : null}
        {specializations.map((specialization) => (
          <option key={specialization} value={specialization}>{specialization}</option>
        ))}
      </SearchableSelect>
      {error ? <p role="alert" className="mt-1 text-sm text-danger-700">Could not load specializations. <button type="button" onClick={() => setRetry((count) => count + 1)} className="underline">Try again</button></p> : null}
      {!loading && !error && !specializations.length ? <p className="mt-1 text-sm text-ink-soft">No specializations are available.</p> : null}
    </div>
    {onSubSpecializationChange && (children.length > 0 || subSpecialization) ? (
      <div className="min-w-0 text-sm font-medium text-ink">
        <label htmlFor={childId} className="block min-h-5">Sub-specialization</label>
        <SearchableSelect id={childId} name="subSpecialization" value={subSpecialization} className={className}
          disabled={props.disabled} onChange={onSubSpecializationChange}>
          <option value="">Select sub-specialization (optional)</option>
          {subSpecialization && !children.includes(subSpecialization) ? (
            <option value={subSpecialization} disabled>{subSpecialization} (current)</option>
          ) : null}
          {children.map((child) => <option key={child} value={child}>{child}</option>)}
        </SearchableSelect>
      </div>
    ) : null}
  </>);
}
