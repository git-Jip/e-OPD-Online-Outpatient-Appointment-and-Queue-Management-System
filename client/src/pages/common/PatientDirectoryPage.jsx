import { useCallback, useEffect, useRef, useState } from "react";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { Pager } from "../../components/common/Pager.jsx";
import { getApiError } from "../../services/api.js";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import {
  getSensitiveActionError,
  useReverifiedAction,
} from "../../hooks/useReverifiedAction.js";
import { PatientRecordModal } from "../../components/patient/PatientRecordModal.jsx";
import { PatientNameItem } from "../../components/patient/PatientDirectoryRow.jsx";

/* The directory is read a screenful at a time, so the list is paged. */
const patientsPerPage = 10;

/* The archive endpoint records a reason with the staff member's name, and the
 * dialog only asks for confirmation, so the origin of the action is what gets
 * written down. */
const archiveReason = "Archived from the patient directory.";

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
  const [patientPage, setPatientPage] = useState(1);
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const isCompactHeader = mode === "secretary";
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [error, setError] = useState("");
  const [view, setView] = useState("ACTIVE");
  const [message, setMessage] = useState("");
  /* The rows ticked for the bulk action, kept as ids so a refresh that
     replaces the patient objects does not drop the selection. */
  const [selectedIds, setSelectedIds] = useState([]);
  /* The patients the open dialog is about. Empty means the dialog is closed. */
  const [archiveTargets, setArchiveTargets] = useState([]);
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

  const refreshPatients = useCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    setError("");

    try {
      const nextPatients = await loadPatients({
        ...(submittedSearch ? { search: submittedSearch } : {}),
        view,
      });
      if (!activeRef.current || request !== requestRef.current) return;
      setPatients(nextPatients);
      setSelectedPatient((current) =>
        current
          ? nextPatients.find((patient) => patient.id === current.id) ?? null
          : null,
      );
      setLastUpdated(new Date());
    } catch (requestError) {
      if (activeRef.current && request === requestRef.current) setError(getApiError(requestError));
    } finally {
      if (activeRef.current && request === requestRef.current) setLoading(false);
    }
  }, [loadPatients, submittedSearch, view]);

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

  const patientPageCount = Math.max(
    1,
    Math.ceil(patients.length / patientsPerPage),
  );
  /* A search or a view change can shorten the list under the open page, so the
   * shown page is clamped instead of landing on nothing. */
  const currentPatientPage = Math.min(patientPage, patientPageCount);
  const pagedPatients = patients.slice(
    (currentPatientPage - 1) * patientsPerPage,
    currentPatientPage * patientsPerPage,
  );

  useEffect(() => {
    setPatientPage(1);
    setSelectedIds([]);
  }, [submittedSearch, view]);

  const selectedPatients = patients.filter((patient) =>
    selectedIds.includes(patient.id),
  );
  const pageIsAllSelected =
    pagedPatients.length > 0 &&
    pagedPatients.every((patient) => selectedIds.includes(patient.id));

  function toggleSelection(patientId) {
    setSelectedIds((current) =>
      current.includes(patientId)
        ? current.filter((id) => id !== patientId)
        : [...current, patientId],
    );
  }

  function togglePageSelection() {
    const pageIds = pagedPatients.map((patient) => patient.id);

    setSelectedIds((current) =>
      pageIsAllSelected
        ? current.filter((id) => !pageIds.includes(id))
        : [...new Set([...current, ...pageIds])],
    );
  }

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
    setView(nextView);
    // The open record may not exist in the view being switched to.
    setSelectedPatient(null);
    setMessage("");
    setError("");
    setArchiveError("");
  }

  /* One door into the dialog. A refusal belongs to the patient it was about;
     leaving it set would show "...has an unpaid bill" over the next patient. */
  function openArchiveDialog(targets) {
    setArchiveTargets(targets);
    setArchiveError("");
  }

  /* One patient or twenty, archiving runs one at a time: a patient with an
     active visit or an unpaid bill is refused on their own, and the rest of
     the selection should not be held back by them. */
  async function confirmArchive(event) {
    event.preventDefault();
    if (archiveTargets.length === 0) return;

    setArchiveError("");
    setMessage("");

    const archived = [];
    const refused = [];
    const refusals = [];

    for (const target of archiveTargets) {
      setWorkingPatientId(target.id);

      try {
        await runArchive(target.id, archiveReason);
        archived.push(target);
      } catch (requestError) {
        refused.push(target);
        refusals.push(`${target.name}: ${describeArchiveFailure(requestError)}`);
      }
    }

    setWorkingPatientId("");

    if (archived.length > 0) {
      const archivedIds = archived.map((patient) => patient.id);
      setSelectedIds((current) =>
        current.filter((id) => !archivedIds.includes(id)),
      );
      setMessage(
        archived.length === 1
          ? `${archived[0].name} was archived.`
          : `${archived.length} patients were archived.`,
      );
      await refreshPatients();
    }

    if (refused.length > 0) {
      // Dialog stays open, as FormDialog documents, holding only the refusals.
      setArchiveTargets(refused);
      setArchiveError(refusals.join(" "));
      return;
    }

    setArchiveTargets([]);
  }

  async function restoreSelected() {
    if (selectedPatients.length === 0) return;

    setError("");
    setMessage("");

    const restored = [];
    const refusals = [];

    for (const patient of selectedPatients) {
      setWorkingPatientId(patient.id);

      try {
        await runRestore(patient.id);
        restored.push(patient);
      } catch (requestError) {
        refusals.push(
          `${patient.name}: ${getSensitiveActionError(requestError)}`,
        );
      }
    }

    setWorkingPatientId("");

    if (restored.length > 0) {
      const restoredIds = restored.map((patient) => patient.id);
      setSelectedIds((current) =>
        current.filter((id) => !restoredIds.includes(id)),
      );
      setMessage(
        restored.length === 1
          ? `${restored[0].name} was restored.`
          : `${restored.length} patients were restored.`,
      );
      await refreshPatients();
    }

    if (refusals.length > 0) {
      setError(refusals.join(" "));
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

  const isWorking = Boolean(workingPatientId);
  /* The directory refreshes itself on focus, on realtime events and after
     every action, so the header carries the bulk action instead. A role that
     cannot archive keeps the manual refresh, since it has nothing to put
     there. */
  const headerAction = canArchive ? (
    <button
      type="button"
      disabled={selectedIds.length === 0 || isWorking || loading}
      onClick={() =>
        view === "ARCHIVED"
          ? restoreSelected()
          : openArchiveDialog(selectedPatients)
      }
      className="primary-action px-4 py-2 text-sm disabled:opacity-50"
    >
      {view === "ARCHIVED" ? "Restore" : "Archive"}
      {selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}
    </button>
  ) : (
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
      ? `${patients.length} archived patients`
      : `${patients.length} patient records`;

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
          actions={headerAction}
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
            {headerAction}
          </div>
        </>
      )}

      <div className="mt-4 overflow-hidden rounded-xl border border-hairline bg-white">
        {canArchive && pagedPatients.length > 0 ? (
          <label className="flex items-center gap-3 border-b border-hairline bg-canvas-soft/70 px-5 py-2.5 text-sm font-medium text-ink-soft">
            <input
              type="checkbox"
              checked={pageIsAllSelected}
              onChange={togglePageSelection}
              className="h-4 w-4 accent-[var(--color-accent-cta)]"
            />
            {selectedIds.length > 0
              ? `${selectedIds.length} selected`
              : `Select patients to ${view === "ARCHIVED" ? "restore" : "archive"}`}
          </label>
        ) : null}
        {!loading && patients.length === 0 ? (
          <div className="p-8 text-center text-ink-soft">
            {view === "ARCHIVED"
              ? "No archived patients."
              : "No patients match this view."}
          </div>
        ) : (
          pagedPatients.map((patient) => (
            <PatientNameItem
              key={patient.id}
              patient={patient}
              isSelected={selectedPatient?.id === patient.id}
              onClick={() => setSelectedPatient(patient)}
              leading={
                canArchive ? (
                  <input
                    type="checkbox"
                    aria-label={`Select ${patient.name}`}
                    checked={selectedIds.includes(patient.id)}
                    disabled={workingPatientId === patient.id}
                    onChange={() => toggleSelection(patient.id)}
                    className="h-4 w-4 accent-[var(--color-accent-cta)]"
                  />
                ) : null
              }
            />
          ))
        )}

        {!loading && patients.length > patientsPerPage ? (
          <Pager
            className="border-t border-hairline px-5 py-3"
            itemName="patient records"
            page={currentPatientPage}
            pageCount={patientPageCount}
            hasPrevious={currentPatientPage > 1}
            hasNext={currentPatientPage < patientPageCount}
            onPrevious={() => setPatientPage(currentPatientPage - 1)}
            onNext={() => setPatientPage(currentPatientPage + 1)}
          />
        ) : null}
      </div>

      <FormDialog
        open={archiveTargets.length > 0}
        onClose={() => {
          setArchiveTargets([]);
          setArchiveError("");
        }}
        title={
          archiveTargets.length === 1
            ? `Archive ${archiveTargets[0].name}`
            : `Archive ${archiveTargets.length} patients`
        }
        description="They leave the patient directory. Their records, visits and bills are untouched, and you can restore them from the Archived view."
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
              disabled={isWorking}
              className="primary-action rounded-lg px-5 py-2.5 text-sm disabled:opacity-60"
            >
              {archiveTargets.length === 1
                ? "Archive patient"
                : `Archive ${archiveTargets.length} patients`}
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
