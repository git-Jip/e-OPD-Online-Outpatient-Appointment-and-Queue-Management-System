import { useId, useState } from "react";
import { displayCertificateDate } from "./medicalCertificateUtils.js";

export function CertificatePatientField({ patient, patients, loading, error, pagination, page,
  onPageChange, onSearch, onSelect, disabled, readOnly }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState(null);
  const activeIndex = patients.findIndex((item) => item.id === activeId);
  const active = patients[activeIndex >= 0 ? activeIndex : 0];
  const expanded = open && !readOnly && !disabled;

  function begin() {
    if (readOnly || disabled) return;
    setQuery(""); setActiveId(null); onSearch(""); setOpen(true);
  }
  function choose(item) {
    if (!item || loading || disabled || readOnly) return;
    setOpen(false); onSelect(item);
  }
  function keyDown(event) {
    if (readOnly || disabled) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) { begin(); return; }
      if (loading || !patients.length) return;
      const direction = event.key === "ArrowDown" ? 1 : -1;
      const index = activeIndex < 0 ? (direction > 0 ? 0 : patients.length - 1)
        : (activeIndex + direction + patients.length) % patients.length;
      setActiveId(patients[index].id);
      document.getElementById(`${id}-${patients[index].id}`)?.scrollIntoView({ block: "nearest" });
    } else if (open && event.key === "Enter") {
      event.preventDefault(); choose(active);
    } else if (open && event.key === "Escape") {
      event.preventDefault(); event.stopPropagation(); setOpen(false);
    } else if (event.key === "Tab") setOpen(false);
  }

  return <div className="relative min-w-0" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <label htmlFor={id} className="block text-sm font-medium text-ink">Patient name</label>
    <input id={id} type="text" role="combobox" autoComplete="off" maxLength={100}
      value={expanded ? query : patient?.name ?? ""} disabled={disabled} readOnly={readOnly}
      aria-autocomplete="list" aria-expanded={expanded} aria-controls={expanded ? `${id}-patients` : undefined}
      aria-activedescendant={expanded && !loading && active ? `${id}-${active.id}` : undefined}
      aria-describedby={`${id}-hint`} placeholder="Type the patient's name and choose a match"
      onFocus={begin} onClick={() => { if (!open) begin(); }} onKeyDown={keyDown}
      onChange={(event) => { setQuery(event.target.value); setActiveId(null); onSearch(event.target.value); setOpen(true); }}
      className="aesthetic-input mt-1.5 w-full min-w-0 rounded-lg text-sm disabled:bg-canvas-soft disabled:opacity-70 read-only:bg-canvas-soft/60" />
    <p id={`${id}-hint`} className="mt-2 text-xs leading-5 text-ink-soft">
      {patient ? <>Selected: <span className="font-medium text-ink">{patient.name}</span> · Born {displayCertificateDate(patient.dateOfBirth)}{readOnly ? ". Start a new certificate to choose another patient." : ""}</>
        : "Select a hospital record to link this certificate to the correct patient."}
    </p>
    {expanded ? <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border border-hairline bg-white shadow-xl">
      <div id={`${id}-patients`} role="listbox" aria-label="Matching patients" aria-busy={loading} className="max-h-56 overflow-y-auto overscroll-contain p-1.5">
        {loading ? <p role="status" className="px-3 py-4 text-sm text-ink-soft">Finding patients...</p>
          : error ? <p role="alert" className="px-3 py-4 text-sm text-red-800">{error}</p>
            : patients.length ? patients.map((item) => <div id={`${id}-${item.id}`} key={item.id} role="option"
              aria-selected={patient?.id === item.id} onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveId(item.id)} onClick={() => choose(item)}
              className={`cursor-pointer rounded-lg px-3 py-3 text-sm ${item.id === active?.id ? "bg-brand-50 text-brand-900" : "text-ink hover:bg-canvas-soft"}`}>
              <span className="block break-words font-semibold">{item.name}</span>
              <span className="mt-1 block text-xs text-ink-soft">Born {displayCertificateDate(item.dateOfBirth)}{item.hasOnlineAccount === false ? " · Collect at hospital" : ""}</span>
            </div>) : <p role="status" className="px-3 py-4 text-sm text-ink-soft">No registered patients match this name.</p>}
      </div>
      {pagination?.totalPages > 1 ? <div className="flex items-center justify-between gap-2 border-t border-hairline px-3 py-2 text-xs text-ink-soft">
        <button type="button" disabled={loading || page <= 1} onMouseDown={(event) => event.preventDefault()} onClick={() => { setActiveId(null); onPageChange(page - 1); }} className="rounded-md px-2 py-1.5 font-semibold text-brand-800 disabled:opacity-40">Previous patients</button>
        <span>Page {page} of {pagination.totalPages}</span>
        <button type="button" disabled={loading || page >= pagination.totalPages} onMouseDown={(event) => event.preventDefault()} onClick={() => { setActiveId(null); onPageChange(page + 1); }} className="rounded-md px-2 py-1.5 font-semibold text-brand-800 disabled:opacity-40">Next patients</button>
      </div> : null}
    </div> : null}
  </div>;
}
