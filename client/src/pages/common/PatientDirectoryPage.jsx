import { useCallback, useEffect, useRef, useState } from "react";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { Pager } from "../../components/common/Pager.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { api, getApiError } from "../../services/api.js";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { ConfirmDialog } from "../../components/common/ConfirmDialog.jsx";
import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { PatientRecordModal } from "../../components/patient/PatientRecordModal.jsx";
import { PatientPrintActions } from "../../components/patient/PatientPrintActions.jsx";
import { PatientNameItem, PatientDirectoryTableRow } from "../../components/patient/PatientDirectoryRow.jsx";

const archiveReason = "Archived from the patient directory.";

export function PatientDirectoryPage({
  eyebrow = "Patient directory",
  title,
  subtitle,
  mode,
  loadPatients,
  loadDoctors,
  showVisitHistory = false,
  /* A role that may not archive simply never passes these, so the controls
     are absent from the DOM rather than rendered and disabled. */
  archivePatient,
  restorePatient,
  renderAccountConnection,
  renderAttendance,
}) {
  const canArchive = Boolean(archivePatient && restorePatient);
  // An unavailable role action must never announce a success.
  const unavailable = async () => {
    throw new Error("This action is not available for your role.");
  };
  const runArchive = archivePatient ?? unavailable;
  const runRestore = restorePatient ?? unavailable;
  const [patients, setPatients] = useState([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageCursors, setPageCursors] = useState([null]);
  const [nextCursor, setNextCursor] = useState(null);
  const [selectedPatients, setSelectedPatients] = useState(() => new Map());
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [doctorId, setDoctorId] = useState("");
  const [doctors, setDoctors] = useState([]);
  const [loadingDoctors, setLoadingDoctors] = useState(Boolean(loadDoctors));
  const [doctorError, setDoctorError] = useState("");
  const isCompactHeader = mode === "secretary" || mode === "doctor" || mode === "staff";
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [error, setError] = useState("");
  const [view, setView] = useState("ACTIVE");
  const [message, setMessage] = useState("");
  const [archiveTargets, setArchiveTargets] = useState([]);
  const [restoreTargets, setRestoreTargets] = useState([]);
  /* Held here, not in the page-level `error`.
     `.status-error` is a z-50 toast pinned top-right; the dialog overlay is
     z-[85]. A refusal routed to the toast renders UNDER the scrim, away from
     the control that caused it, and disappears after 5.5s -- and a repeated
     identical failure never re-animates, so the second attempt says nothing at
     all. The reason the archive was refused belongs beside the button that
     tried it. */
  const [archiveError, setArchiveError] = useState("");
  const [workingPatientId, setWorkingPatientId] = useState("");
  const activeRef = useRef(false);
  const requestRef = useRef(0);
  const pageSelectionRef = useRef(null);

  const refreshPatients = useCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    setError("");

    try {
      const nextPatients = await loadPatients({
        ...(submittedSearch ? { search: submittedSearch } : {}),
        ...(doctorId ? { doctorId } : {}),
        view,
        pageSize: 10,
        ...(pageCursors[pageIndex] ? { cursor: pageCursors[pageIndex] } : {}),
      });
      if (!activeRef.current || request !== requestRef.current) return;
      if (!nextPatients.patients.length && pageIndex > 0) {
        setPatients([]);
        setSelectedPatient(null);
        setNextCursor(null);
        setPageIndex(pageIndex - 1);
        return;
      }
      setPatients(nextPatients.patients);
      setNextCursor(nextPatients.pageInfo.nextCursor);
      setSelectedPatient((current) =>
        current
          ? nextPatients.patients.find((patient) => patient.id === current.id) ?? null
          : null,
      );
      setLastUpdated(new Date());
    } catch (requestError) {
      if (activeRef.current && request === requestRef.current) {
        if (requestError.response?.status === 400 && pageIndex > 0) {
          setPatients([]);
          setSelectedPatient(null);
          setNextCursor(null);
          setPageIndex(0);
          setPageCursors([null]);
        } else {
          setError(getApiError(requestError));
        }
      }
    } finally {
      if (activeRef.current && request === requestRef.current) setLoading(false);
    }
  }, [loadPatients, submittedSearch, doctorId, view, pageIndex, pageCursors]);

  useEffect(() => {
    if (!loadDoctors) return;
    let active = true;
    loadDoctors()
      .then((items) => { if (active) setDoctors(items); })
      .catch(() => { if (active) setDoctorError("The doctor filter is unavailable. You can still search all patients."); })
      .finally(() => { if (active) setLoadingDoctors(false); });
    return () => { active = false; };
  }, [loadDoctors]);

  const resetPagesAndSelection = useCallback(() => {
    setPageIndex(0);
    setPageCursors([null]);
    setNextCursor(null);
    setSelectedPatients(new Map());
  }, []);

  useEffect(() => {
    const next = search.trim();
    if (!isCompactHeader || next === submittedSearch) return;
    const timer = window.setTimeout(() => {
      requestRef.current += 1;
      setPatients([]);
      setSelectedPatient(null);
      setLoading(true);
      resetPagesAndSelection();
      setSubmittedSearch(next);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [isCompactHeader, search, submittedSearch, resetPagesAndSelection]);

  function nextPage() {
    if (!nextCursor) return;
    requestRef.current += 1;
    setPatients([]);
    setSelectedPatient(null);
    setLoading(true);
    setPageCursors((current) => [...current.slice(0, pageIndex + 1), nextCursor]);
    setPageIndex((current) => current + 1);
  }

  function previousPage() {
    if (pageIndex === 0) return;
    requestRef.current += 1;
    setPatients([]);
    setSelectedPatient(null);
    setLoading(true);
    setPageIndex((current) => current - 1);
  }

  function toggleSelection(patient) {
    setSelectedPatients((current) => {
      const updated = new Map(current);
      if (updated.has(patient.id)) updated.delete(patient.id);
      else updated.set(patient.id, patient);
      return updated;
    });
  }

  const pageAllSelected = patients.length > 0 && patients.every((patient) => selectedPatients.has(patient.id));
  const pagePartSelected = !pageAllSelected && patients.some((patient) => selectedPatients.has(patient.id));

  useEffect(() => {
    if (pageSelectionRef.current) pageSelectionRef.current.indeterminate = pagePartSelected;
  }, [pagePartSelected, loading, view]);

  function togglePageSelection() {
    setSelectedPatients((current) => {
      const updated = new Map(current);
      for (const patient of patients) {
        if (pageAllSelected) updated.delete(patient.id);
        else updated.set(patient.id, patient);
      }
      return updated;
    });
  }

  async function refreshAfterAccountConnection() {
    setMessage("The patient account was connected.");
    await refreshPatients();
  }

  useEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
      requestRef.current += 1;
    };
  }, []);

  useEffect(() => {
    refreshPatients();
  }, [refreshPatients]);

  useRealtimeRefresh(refreshPatients);

  useEffect(() => {
    function refreshWhenVisible() {
      if (document.visibilityState === "visible") {
        refreshPatients();
      }
    }

    window.addEventListener("focus", refreshPatients);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      window.removeEventListener("focus", refreshPatients);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [refreshPatients]);

  function submitSearch(event) {
    event.preventDefault();
    const next = search.trim();
    if (next === submittedSearch) {
      refreshPatients();
      return;
    }
    requestRef.current += 1;
    setPatients([]);
    setSelectedPatient(null);
    setLoading(true);
    resetPagesAndSelection();
    setSubmittedSearch(next);
  }

  /* The server owns every guard. The client only reads the code it sends
     back, so the two cannot drift into disagreeing about who may be hidden. */
  function describeArchiveFailure(requestError) {
    const code = requestError?.response?.data?.details?.code;

    if (code === "PATIENT_ARCHIVE_ACTIVE_VISIT") {
      return "This patient has a visit in progress today. Finish or cancel it first.";
    }

    if (code === "PATIENT_ARCHIVE_UNPAID_BILL") {
      return "This patient still has an unpaid bill. Settle or cancel it first.";
    }

    return getApiError(requestError);
  }

  function changeView(nextView) {
    if (nextView === view) return;
    requestRef.current += 1;
    setPatients([]);
    setLoading(true);
    resetPagesAndSelection();
    setView(nextView);
    // The open record may not exist in the view being switched to.
    setSelectedPatient(null);
    setMessage("");
    setError("");
    setArchiveError("");
    setArchiveTargets([]);
    setRestoreTargets([]);
  }

  /* One door into the dialog. A refusal belongs to the patient it was about;
     leaving it set would show "...has an unpaid bill" over the next patient. */
  function openArchiveDialog(patient) {
    setArchiveTargets(Array.isArray(patient) ? patient : [patient]);
    setArchiveError("");
  }

  async function confirmArchive(event) {
    event.preventDefault();
    const targets = archiveTargets;
    if (!targets.length) return;

    setArchiveError("");
    setMessage("");

    const archived = [];
    const refused = [];
    const failures = [];
    for (const target of targets) {
      setWorkingPatientId(target.id);
      try {
        await runArchive(target.id, archiveReason);
        archived.push(target);
      } catch (requestError) {
        refused.push(target);
        failures.push(`${target.name}: ${describeArchiveFailure(requestError)}`);
      }
    }
    if (targets.length > 1 && refused.length) {
      try {
        await api.post("/notifications/admin-events/bulk-archive-failure", {
          selectedCount: targets.length,
          failureCount: refused.length,
        });
      } catch {
        failures.push("Administrators could not be notified of the bulk archive failure.");
      }
    }
    setWorkingPatientId("");
    setArchiveTargets(refused);
    setArchiveError(failures.join(" "));
    if (archived.length) {
      setSelectedPatients((current) => {
        const updated = new Map(current);
        for (const patient of archived) updated.delete(patient.id);
        return updated;
      });
      setMessage(archived.length === 1 ? `${archived[0].name} was archived.` : `${archived.length} patients were archived.`);
      await refreshPatients();
    }
  }

  async function restoreSelected() {
    if (!restoreTargets.length) return;
    setError("");
    setMessage("");
    const restored = [];
    const failures = [];
    for (const patient of restoreTargets) {
      setWorkingPatientId(patient.id);
      try {
        await runRestore(patient.id);
        restored.push(patient);
      } catch (requestError) {
        failures.push(`${patient.name}: ${getApiError(requestError)}`);
      }
    }
    setWorkingPatientId("");
    setRestoreTargets([]);
    setSelectedPatients((current) => {
      const updated = new Map(current);
      for (const patient of restored) updated.delete(patient.id);
      return updated;
    });
    if (restored.length) {
      setMessage(restored.length === 1 ? `${restored[0].name} was restored.` : `${restored.length} patients were restored.`);
      await refreshPatients();
    }
    if (failures.length) setError(failures.join(" "));
  }

  const searchForm = (
    <form onSubmit={submitSearch} className={isCompactHeader ? `flex w-full min-w-0 gap-2 xl:max-w-2xl ${mode === "staff" ? "flex-wrap justify-end sm:flex-nowrap xl:min-w-96 xl:flex-1" : ""}` : "flex w-full flex-col gap-2 sm:flex-row"}>
      <div className={`relative min-w-0 flex-1 ${mode === "staff" ? "basis-full sm:basis-0" : ""}`}>
        {isCompactHeader ? (
          <svg aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" viewBox="0 0 24 24" fill="none">
            <circle cx="10.5" cy="10.5" r="6.5" stroke="currentColor" strokeWidth="1.8" />
            <path d="m16 16 4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        ) : null}
        <input
          aria-label="Search patients"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className={`aesthetic-input w-full min-w-0 pr-12 ${isCompactHeader ? "pl-10" : ""}`}
          placeholder={isCompactHeader ? "Search name, phone, or email" : "Search by name, contact number, or email"}
        />
        {search || submittedSearch ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setSearch("");
              if (submittedSearch) {
                requestRef.current += 1;
                setPatients([]);
                setSelectedPatient(null);
                setLoading(true);
                resetPagesAndSelection();
                setSubmittedSearch("");
              }
            }}
            className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-ink-soft transition hover:bg-canvas-muted hover:text-ink-soft"
          >
            <svg
              aria-hidden="true"
              className="h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
            >
              <path
                d="M6 6l12 12M18 6 6 18"
                stroke="currentColor"
                strokeLinecap="round"
                strokeWidth="2"
              />
            </svg>
          </button>
        ) : null}
      </div>
      {!isCompactHeader ? <button type="submit" className="primary-action px-6">Search</button> : null}
      {isCompactHeader && canArchive ? (
        <button type="button" aria-label={view === "ARCHIVED" ? "Restore selected" : "Archive"} className="quiet-action inline-flex shrink-0 items-center justify-center gap-2 px-3 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-50" disabled={loading || !selectedPatients.size || Boolean(workingPatientId)} onClick={() => view === "ARCHIVED" ? setRestoreTargets([...selectedPatients.values()]) : openArchiveDialog([...selectedPatients.values()])}>
          <LineIcon name="archive" className="h-4 w-4" />
          <span className="sm:hidden">{view === "ARCHIVED" ? "Restore" : "Archive"}</span>
          <span className="hidden sm:inline">{view === "ARCHIVED" ? "Restore selected" : "Archive"}</span>
        </button>
      ) : null}
      {mode === "staff" ? (
        <button type="button" onClick={refreshPatients} disabled={loading} aria-label="Refresh" title="Refresh patients" className="quiet-action grid h-11 w-11 shrink-0 place-items-center p-0 disabled:opacity-50">
          <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6v5h-5M4 18v-5h5M18.2 9A7 7 0 0 0 6.3 6.8M5.8 15a7 7 0 0 0 11.9 2.2" /></svg>
        </button>
      ) : null}
    </form>
  );

  const refreshButton = (
    <button
      type="button"
      onClick={refreshPatients}
      disabled={loading}
      className="quiet-action px-4 py-2 text-sm disabled:opacity-50"
    >
      {loading ? "Refreshing..." : "Refresh"}
    </button>
  );

  const updatedText = lastUpdated
    ? `Updated ${lastUpdated.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })}`
    : "Waiting for first update";

  const recordCountText = loading
    ? "Loading patients..."
    : view === "ARCHIVED"
      ? `${patients.length} archived patients on this page`
      : `${patients.length} patient records on this page`;

  const viewFilter = (
    <div className={isCompactHeader ? "flex w-fit shrink-0 gap-1 rounded-xl bg-canvas-soft p-1" : "flex flex-wrap gap-2"} role="group" aria-label="Patient view">
      {[
        { label: "Active", value: "ACTIVE" },
        { label: "Archived", value: "ARCHIVED" },
      ].map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={view === option.value}
          data-view-tab
          onClick={() => changeView(option.value)}
          className={isCompactHeader
            ? `rounded-lg px-4 py-2.5 text-sm font-medium transition ${view === option.value ? "bg-white text-brand-900 shadow-sm" : "text-ink-soft hover:text-ink"}`
            : `rounded-full border px-4 py-2 text-sm font-semibold transition ${view === option.value ? "border-accent-cta bg-accent-cta text-white" : "border-hairline bg-white text-ink-soft hover:bg-canvas-soft"}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );

  return (
    <section>
      <PageHeader
        icon="users"
        eyebrow={isCompactHeader ? "Patient directory" : eyebrow}
        title={title}
        description={subtitle}
        actions={<PatientPrintActions
          key={`${mode}/${view}/${doctorId}/${submittedSearch}`}
          loadPatients={loadPatients}
          filters={{ view, ...(submittedSearch ? { search: submittedSearch } : {}), ...(doctorId ? { doctorId } : {}) }}
          scope={mode === "staff" ? doctorId ? doctors.find(doctor => doctor.id === doctorId)?.name ?? "Selected doctor" : "All OPD doctors" : mode === "secretary" ? "Assigned doctor's patients - completed consultations" : "Your patients - completed consultations"}
          disabled={!patients.length || search.trim() !== submittedSearch || Boolean(workingPatientId)}
        />}
        className={isCompactHeader ? "mb-8" : ""}
      />

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      {isCompactHeader ? null : (
        <>
          <div className="mt-6 space-y-3 rounded-xl border border-brand-100 bg-white p-4">
            {searchForm}
            {viewFilter}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-ink-soft">{recordCountText}</p>
              <p className="mt-1 text-xs text-ink-soft">{updatedText}</p>
            </div>
            {refreshButton}
          </div>
        </>
      )}

      <div className="mt-4 overflow-hidden rounded-xl border border-hairline bg-white">
        {isCompactHeader ? (
          <div className={`flex flex-col gap-4 border-b border-hairline p-5 sm:px-6 xl:flex-row xl:items-center xl:justify-between ${loadDoctors ? "xl:flex-wrap" : ""}`}>
            <div className="flex w-full min-w-0 flex-col gap-3 sm:flex-row sm:items-center xl:w-auto">
              {viewFilter}
              {loadDoctors ? (
                <SearchableSelect aria-label="Doctor" value={doctorId} disabled={loadingDoctors || Boolean(doctorError)} onChange={(event) => {
                  requestRef.current += 1;
                  setPatients([]);
                  setSelectedPatient(null);
                  setLoading(true);
                  resetPagesAndSelection();
                  setDoctorId(event.target.value);
                }} className="aesthetic-input w-full sm:w-52">
                  <option value="">{loadingDoctors ? "Loading doctors..." : "All doctors"}</option>
                  {doctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
                </SearchableSelect>
              ) : null}
            </div>
            {searchForm}
          </div>
        ) : null}
        {doctorError ? <p role="alert" className="border-b border-hairline px-6 py-3 text-sm text-ink-soft">{doctorError}</p> : null}
        {!isCompactHeader && canArchive && patients.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-canvas-soft/70 px-5 py-3">
            <label className="flex items-center gap-3 text-sm font-medium text-ink-soft">
              <input type="checkbox" checked={pageAllSelected} onChange={togglePageSelection} disabled={loading || Boolean(workingPatientId)} className="h-4 w-4 accent-[var(--color-accent-cta)]" />
              {selectedPatients.size ? `${selectedPatients.size} selected` : `Select patients to ${view === "ARCHIVED" ? "restore" : "archive"}`}
            </label>
            <button type="button" className="primary-action px-4 py-2 text-sm disabled:opacity-50" disabled={loading || !selectedPatients.size || Boolean(workingPatientId)} onClick={() => view === "ARCHIVED" ? setRestoreTargets([...selectedPatients.values()]) : openArchiveDialog([...selectedPatients.values()])}>
              {view === "ARCHIVED" ? "Restore" : "Archive"} ({selectedPatients.size})
            </button>
          </div>
        ) : null}
        {isCompactHeader ? (
          <div role="table" aria-label="Patient records" aria-busy={loading}>
            <div role="rowgroup">
              <div role="row" className={`grid items-center gap-4 bg-canvas-soft/70 px-5 py-3 text-xs font-medium text-ink-soft sm:px-6 ${canArchive ? "grid-cols-[1.125rem_minmax(0,1fr)] xl:grid-cols-[1.125rem_minmax(0,1.4fr)_minmax(0,1fr)_7rem_9rem]" : "grid-cols-1 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_7rem_9rem]"}`}>
                {canArchive ? <div role="columnheader"><input ref={pageSelectionRef} type="checkbox" aria-label="Select all patients on this page" checked={pageAllSelected} onChange={togglePageSelection} disabled={loading || !patients.length || Boolean(workingPatientId)} className="h-4 w-4 accent-[var(--color-brand-700)]" /></div> : null}
                <div role="columnheader">Patient</div>
                <div role="columnheader" className="sr-only xl:not-sr-only">Contact</div>
                <div role="columnheader" className="sr-only xl:not-sr-only">{mode === "staff" ? "OPD visits" : "Completed visits"}</div>
                <div role="columnheader" className="sr-only xl:not-sr-only">{view === "ARCHIVED" ? "Archived on" : "Latest visit"}</div>
              </div>
            </div>
            <div role="rowgroup">
              {loading ? (
                <div role="row"><div role="cell" className="px-6 py-12 text-center text-sm text-ink-soft">Loading patient records...</div></div>
              ) : !patients.length ? (
                <div role="row"><div role="cell" className="flex flex-col items-center px-6 py-12 text-center">
                  <span className="grid h-12 w-12 place-items-center rounded-2xl bg-canvas-soft text-ink-soft"><LineIcon name="users" className="h-6 w-6" /></span>
                  <p className="mt-4 text-sm font-medium text-ink">{submittedSearch || doctorId ? "No matching patients" : view === "ARCHIVED" ? "No archived patient records" : mode === "staff" ? "No patient records yet" : "No completed consultations yet"}</p>
                  <p className="mt-2 max-w-sm text-sm leading-6 text-ink-soft">{doctorId ? "Try another search or choose All doctors." : submittedSearch ? "Try another name, phone number, or email." : view === "ARCHIVED" ? "Archived patient records will appear here." : mode === "staff" ? "Patients will appear here after registration." : "Patient records will appear after a completed consultation."}</p>
                </div></div>
              ) : patients.map((patient) => (
                <PatientDirectoryTableRow key={patient.id} patient={patient} mode={mode} archived={view === "ARCHIVED"} isSelected={selectedPatients.has(patient.id)} onClick={() => setSelectedPatient(patient)} leading={canArchive ? <input type="checkbox" aria-label={`Select ${patient.name}`} checked={selectedPatients.has(patient.id)} disabled={loading || Boolean(workingPatientId)} onChange={() => toggleSelection(patient)} className="h-4 w-4 accent-[var(--color-brand-700)]" /> : null} />
              ))}
            </div>
          </div>
        ) : !loading && patients.length === 0 ? (
          <div className="p-8 text-center text-ink-soft">
            {view === "ARCHIVED"
              ? "No archived patients."
              : "No patients match this view."}
          </div>
        ) : (
          patients.map((patient) => (
            <PatientNameItem
              key={patient.id}
              patient={patient}
              isSelected={selectedPatient?.id === patient.id}
              onClick={() => setSelectedPatient(patient)}
              leading={canArchive ? (
                <input type="checkbox" aria-label={`Select ${patient.name}`} checked={selectedPatients.has(patient.id)} disabled={loading || Boolean(workingPatientId)} onChange={() => toggleSelection(patient)} className="h-4 w-4 accent-[var(--color-accent-cta)]" />
              ) : null}
              action={
                canArchive ? (
                  <button
                    type="button"
                    disabled={workingPatientId === patient.id}
                    aria-label={`${
                      view === "ARCHIVED" ? "Restore" : "Archive"
                    } ${patient.name}`}
                    onClick={() =>
                      view === "ARCHIVED"
                        ? setRestoreTargets([patient])
                        : openArchiveDialog(patient)
                    }
                    className="shrink-0 rounded-lg border border-hairline bg-white px-3 py-2 text-sm font-semibold text-ink-soft transition hover:bg-canvas-soft disabled:opacity-60"
                  >
                    {view === "ARCHIVED" ? "Restore" : "Archive"}
                  </button>
                ) : null
              }
            />
          ))
        )}
        {!loading && (pageIndex > 0 || nextCursor) ? (
          <Pager
            className="border-t border-hairline px-5 py-3"
            itemName="patient records"
            page={pageIndex + 1}
            hasPrevious={pageIndex > 0}
            hasNext={Boolean(nextCursor)}
            onPrevious={previousPage}
            onNext={nextPage}
          />
        ) : null}
      </div>

      <FormDialog
        open={archiveTargets.length > 0}
        onClose={() => {
          setArchiveTargets([]);
          setArchiveError("");
        }}
        title={archiveTargets.length === 1 ? `Are you sure you want to archive ${archiveTargets[0].name}?` : `Are you sure you want to archive these ${archiveTargets.length} patients?`}
        description="They leave the patient directory. Their record, visits and bills are untouched, and you can restore them from the Archived view."
      >
        <form onSubmit={confirmArchive} className="space-y-4">
          {archiveError ? (
            <p
              role="alert"
              className="rounded-lg border border-danger-200 bg-danger-50 px-3 py-2 text-sm font-semibold text-danger-700"
            >
              {archiveError}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setArchiveTargets([]);
                setArchiveError("");
              }}
              className="rounded-lg border border-hairline bg-white px-4 py-2.5 text-sm font-semibold text-ink-soft hover:bg-canvas-soft"
            >
              Cancel
            </button>
            <button
              disabled={Boolean(workingPatientId)}
              className="primary-action rounded-lg px-5 py-2.5 text-sm disabled:opacity-60"
            >
              {archiveTargets.length === 1 ? "Archive patient" : `Archive ${archiveTargets.length} patients`}
            </button>
          </div>
        </form>
      </FormDialog>

      <ConfirmDialog
        open={restoreTargets.length > 0}
        onConfirm={restoreSelected}
        onCancel={() => {
          if (!workingPatientId) setRestoreTargets([]);
        }}
        title={restoreTargets.length === 1
          ? `Are you sure you want to restore ${restoreTargets[0].name}?`
          : `Are you sure you want to restore these ${restoreTargets.length} patients?`}
        description="They will appear in the active patient directory again."
        confirmLabel={restoreTargets.length === 1 ? "Restore patient" : `Restore ${restoreTargets.length} patients`}
        busy={Boolean(workingPatientId)}
      />

      <PatientRecordModal
        patient={selectedPatient}
        mode={mode}
        showVisitHistory={showVisitHistory}
        accountConnection={selectedPatient && renderAccountConnection
          ? renderAccountConnection(selectedPatient, view, refreshAfterAccountConnection)
          : null}
        attendance={selectedPatient && renderAttendance ? renderAttendance(selectedPatient) : null}
        onClose={() => setSelectedPatient(null)}
      />
    </section>
  );
}
