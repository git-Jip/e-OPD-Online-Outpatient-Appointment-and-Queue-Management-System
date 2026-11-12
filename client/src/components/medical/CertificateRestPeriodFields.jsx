export function CertificateRestPeriodFields({ value, startDate, onChange, disabled }) {
  function changeType(type) {
    onChange(type === "DURATION" ? { type, count: 1, unit: "DAY" }
      : type === "DATE_RANGE" ? { type, from: startDate, to: "" } : null);
  }

  const inputClass = "aesthetic-input mt-1.5 min-w-0 w-full rounded-lg text-sm font-normal disabled:bg-canvas-soft disabled:opacity-80";

  return <fieldset disabled={disabled} className="min-w-0 space-y-4">
    <label className="block text-sm font-medium text-ink">Recommended rest
      <select value={value?.type ?? "NONE"} onChange={(event) => changeType(event.target.value)} className={inputClass}>
        <option value="NONE">Not included</option>
        <option value="DURATION">Duration</option>
        <option value="DATE_RANGE">From / To dates</option>
      </select>
    </label>
    {value?.type === "DURATION" ? <div className="grid min-w-0 gap-4 sm:grid-cols-2">
      <label className="block min-w-0 text-sm font-medium text-ink">Rest duration
        <input type="number" min="1" step="1" value={value.count} onChange={(event) => onChange({ ...value, count: event.target.value === "" ? "" : event.target.valueAsNumber })} className={inputClass} />
      </label>
      <label className="block min-w-0 text-sm font-medium text-ink">Rest unit
        <select value={value.unit} onChange={(event) => onChange({ ...value, unit: event.target.value })} className={inputClass}>
          <option value="DAY">Days</option><option value="WEEK">Weeks</option><option value="MONTH">Months</option>
        </select>
      </label>
    </div> : null}
    {value?.type === "DATE_RANGE" ? <div className="grid min-w-0 gap-4 sm:grid-cols-2">
      <label className="block min-w-0 text-sm font-medium text-ink">Rest Start
        <input type="date" value={startDate ?? ""} readOnly className={`${inputClass} read-only:bg-canvas-soft/60`} />
      </label>
      <label className="block min-w-0 text-sm font-medium text-ink">Rest End
        <input type="date" min={startDate} value={value.to} onChange={(event) => onChange({ ...value, from: startDate, to: event.target.value })} className={inputClass} />
      </label>
    </div> : null}
  </fieldset>;
}
