import { useCallback, useEffect, useRef, useState } from "react";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { Pager } from "../../components/common/Pager.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import {
  getSensitiveActionError,
  useReverifiedAction,
} from "../../hooks/useReverifiedAction.js";
import { PatientRecordModal } from "../../components/patient/PatientRecordModal.jsx";
import { PatientNameItem } from "../../components/patient/PatientDirectoryRow.jsx";

export function PatientDirectoryPage({
  headerClassName = "shared-hero-card",
  eyebrow = "Patient directory",
  title,
  subtitle,
  mode,
  loadPatients,
  showVisitHistory = false,
  /* A role that may not archive simply never passes these, so the controls
     are absent from the DOM rather than rendered and disabled. */
  archivePatient,
  restorePatient,
  renderAccountConnection,
}) {
  const canArchive = Boolean(archivePatient && restorePatient);
  // Hooks are unconditional; the no-op keeps that true for the doctor view.
  /* Hooks must run unconditionally, so a role without these callbacks still
     needs something to wrap. It throws rather than resolving: if it ever did
     become reachable, resolving would announce a success that never happened. */
  const unavailable = async () => {
    throw new Error("This action is not available for your role.");
  };
  const runArchive = useReverifiedAction(archivePatient ?? unavailable);
  const runRestore = useReverifiedAction(restorePatient ?? unavailable);
  const [patients, setPatients] = useState([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageCursors, setPageCursors] = useState([null]);
  const [nextCursor, setNextCursor] = useState(null);
  const [selectedPatients, setSelectedPatients] = useState(() => new Map());
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const isCompactHeader = mode === "secretary";
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [error, setError] = useState("");
  const [view, setView] = useState("ACTIVE");
  const [message, setMessage] = useState("");
  const [archiveTargets, setArchiveTargets] = useState([]);
  /* Held here, not in the page-level `error`.
     `.status-error` is a z-50 toast pinned top-right; the dialog overlay is
     z-[85]. A refusal routed to the toast renders UNDER the scrim, away from
     the control that caused it, and disappears after 5.5s -- and a repeated
     identical failure never re-animates, so the second attempt says nothing at
     all. The reason the archive was refused belongs beside the button that
     tried it. */
  const [archiveError, setArchiveError] = useState("");
  const [archiveReason, setArchiveReason] = useState("");
  const [workingPatientId, setWorkingPatientId] = useState("");
  const activeRef = useRef(false);
  const requestRef = useRef(0);

  const refreshPatients = useCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    setError("");

    try {
      const nextPatients = await loadPatients({
        ...(submittedSearch ? { search: submittedSearch } : {}),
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
  }, [loadPatients, submittedSearch, view, pageIndex, pageCursors]);

  function resetPagesAndSelection() {
    setPageIndex(0);
    setPageCursors([null]);
    setNextCursor(null);
    setSelectedPatients(new Map());
  }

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

    return getSensitiveActionError(requestError);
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
  }

  /* One door into the dialog. A refusal belongs to the patient it was about;
     leaving it set would show "...has an unpaid bill" over the next patient. */
  function openArchiveDialog(patient) {
    setArchiveTargets(Array.isArray(patient) ? patient : [patient]);
    setArchiveReason("");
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
        await runArchive(target.id, archiveReason.trim());
        archived.push(target);
      } catch (requestError) {
        refused.push(target);
        failures.push(`${target.name}: ${describeArchiveFailure(requestError)}`);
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
      if (!refused.length) setArchiveReason("");
      setMessage(archived.length === 1 ? `${archived[0].name} was archived.` : `${archived.length} patients were archived.`);
      await refreshPatients();
    }
  }

  async function restoreSelected() {
    const restored = [];
    const failures = [];
    for (const patient of selectedPatients.values()) {
      setWorkingPatientId(patient.id);
      try {
        await runRestore(patient.id);
        restored.push(patient);
      } catch (requestError) {
        failures.push(`${patient.name}: ${getSensitiveActionError(requestError)}`);
      }
    }
    setWorkingPatientId("");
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

  async function restore(patient) {
    setWorkingPatientId(patient.id);
    setError("");
    setMessage("");

    try {
      await runRestore(patient.id);
      setMessage(`${patient.name} was restored.`);
      await refreshPatients();
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setWorkingPatientId("");
    }
  }

  const searchForm = (
    <form onSubmit={submitSearch} className="flex w-full flex-col gap-3 sm:flex-row">
      <div className="relative min-w-0 flex-1">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="aesthetic-input w-full pr-12"
          placeholder="Search by name, contact number, or email"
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
      <button type="submit" className="primary-action px-6">
        Search
      </button>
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
    <div className="flex flex-wrap gap-2" role="group" aria-label="Patient view">
      {[
        { label: "Active", value: "ACTIVE" },
        { label: "Archived", value: "ARCHIVED" },
      ].map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={view === option.value}
          onClick={() => changeView(option.value)}
          className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
            view === option.value
              ? "border-accent-cta bg-accent-cta text-white"
              : "border-hairline bg-white text-ink-soft hover:bg-canvas-soft"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );

  return (
    <section>
      {isCompactHeader ? (
        <PageHeader
          title={title}
          description={subtitle}
          actions={refreshButton}
          filters={
            <div className="flex w-full flex-col gap-3">
              {searchForm}
              {viewFilter}
            </div>
          }
          meta={
            <>
              <span>{recordCountText}</span>
              <span aria-hidden="true">·</span>
              <span>{updatedText}</span>
            </>
          }
        />
      ) : (
        <div className={headerClassName}>
          <p className="text-sm font-semibold text-(--hero-eyebrow)">
            {eyebrow}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">
            {title}
          </h1>
          <p className="mt-2 max-w-3xl text-(--hero-body)">{subtitle}</p>
        </div>
      )}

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
        {canArchive && patients.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-canvas-soft/70 px-5 py-3">
            <label className="flex items-center gap-3 text-sm font-medium text-ink-soft">
              <input type="checkbox" checked={pageAllSelected} onChange={togglePageSelection} disabled={loading || Boolean(workingPatientId)} className="h-4 w-4 accent-[var(--color-accent-cta)]" />
              {selectedPatients.size ? `${selectedPatients.size} selected` : `Select patients to ${view === "ARCHIVED" ? "restore" : "archive"}`}
            </label>
            <button type="button" className="primary-action px-4 py-2 text-sm disabled:opacity-50" disabled={loading || !selectedPatients.size || Boolean(workingPatientId)} onClick={() => view === "ARCHIVED" ? restoreSelected() : openArchiveDialog([...selectedPatients.values()])}>
              {view === "ARCHIVED" ? "Restore" : "Archive"} ({selectedPatients.size})
            </button>
          </div>
        ) : null}
        {!loading && patients.length === 0 ? (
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
                        ? restore(patient)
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
          setArchiveReason("");
          setArchiveError("");
        }}
        title={archiveTargets.length === 1 ? `Archive ${archiveTargets[0].name}` : `Archive ${archiveTargets.length} patients`}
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
          <div>
            <label
              htmlFor="archive-reason"
              className="text-sm font-semibold text-ink"
            >
              Reason
            </label>
            <textarea
              id="archive-reason"
              required
              minLength={3}
              maxLength={500}
              rows={3}
              value={archiveReason}
              onChange={(event) => setArchiveReason(event.target.value)}
              className="mt-2 w-full rounded-lg border border-hairline px-3 py-2 text-sm"
              placeholder="Why is this patient being archived?"
            />
            <p className="mt-1 text-xs text-ink-soft">
              Recorded with your name so the next person knows why.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setArchiveTargets([]);
                setArchiveReason("");
                setArchiveError("");
              }}
              className="rounded-lg border border-hairline bg-white px-4 py-2.5 text-sm font-semibold text-ink-soft hover:bg-canvas-soft"
            >
              Cancel
            </button>
            <button
              disabled={
                archiveReason.trim().length < 3 ||
                Boolean(workingPatientId)
              }
              className="primary-action rounded-lg px-5 py-2.5 text-sm disabled:opacity-60"
            >
              {archiveTargets.length === 1 ? "Archive patient" : `Archive ${archiveTargets.length} patients`}
            </button>
          </div>
        </form>
      </FormDialog>

      <PatientRecordModal
        patient={selectedPatient}
        mode={mode}
        showVisitHistory={showVisitHistory}
        accountConnection={selectedPatient && renderAccountConnection
          ? renderAccountConnection(selectedPatient, view, refreshAfterAccountConnection)
          : null}
        onClose={() => setSelectedPatient(null)}
      />
    </section>
  );
}
