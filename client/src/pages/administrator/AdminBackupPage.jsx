import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "../../components/common/ConfirmDialog.jsx";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import {
  getSensitiveActionError,
  useReverifiedAction,
} from "../../hooks/useReverifiedAction.js";
import {
  createBackup,
  deleteBackups,
  downloadBackup,
  getBackups,
  restoreDatabaseBackup,
} from "../../services/adminService.js";
import { getApiError } from "../../services/api.js";

function formatBytes(value) {
  if (!value) {
    return "-";
  }

  const bytes = Number(value);
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function AdminBackupPage() {
  const createWithVerification = useReverifiedAction(createBackup);
  const downloadWithVerification = useReverifiedAction(downloadBackup);
  const restoreWithVerification = useReverifiedAction(restoreDatabaseBackup);
  const deleteWithVerification = useReverifiedAction(deleteBackups);
  const [backups, setBackups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [restoringId, setRestoringId] = useState("");
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [deleteTargets, setDeleteTargets] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  const requestRef = useRef(0);
  const busy = creating || Boolean(restoringId) || deleting;
  const selectableBackups = backups.filter(backup => ["COMPLETED", "RESTORED", "FAILED"].includes(backup.status));
  const allSelected = selectableBackups.length > 0 && selectableBackups.every(backup => selectedIds.has(backup.id));

  const loadBackups = useCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    setError("");
    try {
      const records = await getBackups();
      if (request !== requestRef.current) return;
      setBackups(records);
      setSelectedIds(current => new Set(records.filter(backup => current.has(backup.id) &&
        ["COMPLETED", "RESTORED", "FAILED"].includes(backup.status)).map(backup => backup.id)));
    } catch (requestError) {
      if (request === requestRef.current) setError(getApiError(requestError));
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBackups();
    return () => { requestRef.current += 1; };
  }, [loadBackups]);

  useRealtimeRefresh(() => { if (!busyRef.current) loadBackups(); });

  async function makeBackup() {
    if (busyRef.current) return;
    busyRef.current = true;
    setCreating(true);
    setMessage("");
    setError("");
    try {
      await createWithVerification();
      setMessage("Application-data backup created successfully.");
      await loadBackups();
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setCreating(false);
      busyRef.current = false;
    }
  }

  async function download(record) {
    if (busyRef.current) return;
    setError("");
    try {
      const { blob, fileName } = await downloadWithVerification(record);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    }
  }

  async function restore(record) {
    if (busyRef.current) return;
    const confirmation = window.prompt(
      "This replaces the current database with the selected backup. Type RESTORE E-OPD DATABASE to continue:",
    );
    if (confirmation !== "RESTORE E-OPD DATABASE") {
      if (confirmation !== null) {
        setError("Restore cancelled because the confirmation text did not match.");
      }
      return;
    }

    setRestoringId(record.id);
    busyRef.current = true;
    setMessage("");
    setError("");
    try {
      await restoreWithVerification(record.id, confirmation);
      setMessage(
        "Database restored successfully. Sign in again if your session changed.",
      );
      await loadBackups();
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setRestoringId("");
      busyRef.current = false;
    }
  }

  function toggleSelection(id) {
    setSelectedIds(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function deleteSelected() {
    if (!deleteTargets?.length || busyRef.current) return;
    busyRef.current = true;
    requestRef.current += 1;
    setDeleting(true);
    setDeleteError("");
    setMessage("");
    setError("");
    try {
      const result = await deleteWithVerification(deleteTargets);
      const deleted = new Set(result.deletedIds);
      setBackups(current => current.filter(backup => !deleted.has(backup.id)));
      setSelectedIds(current => new Set([...current].filter(id => !deleted.has(id))));
      await loadBackups();
      setDeleteTargets(null);
      if (result.deletedIds.length) setMessage(`${result.deletedIds.length} ${result.deletedIds.length === 1 ? "backup deleted" : "backups deleted"}.`);
      if (result.failures.length) setError(`${result.failures.length} ${result.failures.length === 1 ? "backup could" : "backups could"} not be deleted. ${result.failures[0].message}`);
    } catch (requestError) {
      setDeleteError(getSensitiveActionError(requestError));
    } finally {
      setDeleting(false);
      busyRef.current = false;
    }
  }

  return (
    <section className="min-w-0">
      <PageHeader
        icon="download"
        eyebrow="Administration"
        title="Backups"
        description="Create encrypted PostgreSQL backups containing the complete database. Keep the encryption key safe; a backup cannot be restored without it."
        actions={
          <button
            type="button"
            disabled={loading || busy}
            onClick={makeBackup}
            className="primary-action disabled:opacity-50"
          >
            {creating ? "Creating backup..." : "Create backup"}
          </button>
        }
      />

      {message ? (
        <div className="status-success">{message}</div>
      ) : null}
      {error ? (
        <div className="status-error">{error}</div>
      ) : null}

      <div className="mt-5 rounded-xl border border-pending-200 bg-pending-50 p-3 text-sm text-pending-800">
        Restoring replaces the current database. Create a fresh backup first
        and restore only during a maintenance window.
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <p className="text-sm text-ink-soft" aria-live="polite">{selectedIds.size} selected</p>
        <button type="button" disabled={loading || busy || !selectedIds.size}
          onClick={() => { setDeleteError(""); setDeleteTargets([...selectedIds]); }}
          className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-2.5 text-sm font-semibold text-danger-700 hover:bg-danger-100 disabled:opacity-50">
          Delete selected
        </button>
      </div>

      <div className="mt-6 overflow-x-auto rounded-2xl border border-hairline bg-white">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-canvas-soft text-ink-soft">
            <tr>
              <th className="px-4 py-3">
                <input type="checkbox" aria-label="Select all deletable backups" checked={allSelected}
                  ref={element => { if (element) element.indeterminate = selectedIds.size > 0 && !allSelected; }}
                  disabled={loading || busy || !selectableBackups.length}
                  onChange={() => setSelectedIds(allSelected ? new Set() : new Set(selectableBackups.map(backup => backup.id)))}
                  className="h-4 w-4 accent-[var(--color-brand-700)]" />
              </th>
              <th className="px-4 py-3">Backup file</th>
              <th className="px-4 py-3">Created</th>
              <th className="px-4 py-3">Size</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Action</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td className="px-4 py-6 text-ink-soft" colSpan="6">
                  Loading backups...
                </td>
              </tr>
            ) : null}
            {!loading && backups.length === 0 ? (
              <tr>
                <td className="px-4 py-6 text-ink-soft" colSpan="6">
                  No backups have been created.
                </td>
              </tr>
            ) : null}
            {!loading
              ? backups.map((backup) => (
                  <tr key={backup.id} className={`border-t border-hairline ${selectedIds.has(backup.id) ? "bg-brand-50/60" : ""}`}>
                    <td className="px-4 py-3">
                      <input type="checkbox" aria-label={`Select ${backup.fileName}`} checked={selectedIds.has(backup.id)}
                        disabled={loading || busy || !["COMPLETED", "RESTORED", "FAILED"].includes(backup.status)}
                        onChange={() => toggleSelection(backup.id)} className="h-4 w-4 accent-[var(--color-brand-700)]" />
                    </td>
                    <td className="px-4 py-3 font-medium text-ink-soft">
                      {backup.fileName}
                    </td>
                    <td className="px-4 py-3 text-ink-soft">
                      {new Date(backup.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-ink-soft">
                      {formatBytes(backup.fileSize)}
                    </td>
                    <td className="px-4 py-3">{backup.status}</td>
                    <td className="px-4 py-3">
                      {["COMPLETED", "RESTORED"].includes(backup.status) ? (
                        <div className="flex gap-3">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => download(backup)}
                            className="font-semibold text-brand-700 hover:underline"
                          >
                            Download
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => restore(backup)}
                            className="font-semibold text-danger-600 hover:underline disabled:opacity-50"
                          >
                            {restoringId === backup.id
                              ? "Restoring..."
                              : "Restore"}
                          </button>
                        </div>
                      ) : (
                        <span className="text-danger-600">
                          {backup.errorMessage ?? "-"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              : null}
          </tbody>
        </table>
      </div>
      <ConfirmDialog open={Boolean(deleteTargets)} title="Delete selected backups?"
        description={`Permanently delete ${deleteTargets?.length ?? 0} selected ${deleteTargets?.length === 1 ? "backup" : "backups"} and their files? This cannot be undone. Your current database will stay unchanged.`}
        confirmLabel="Delete backups" tone="danger" busy={deleting} error={deleteError}
        onConfirm={deleteSelected} onCancel={() => { if (!deleting) { setDeleteTargets(null); setDeleteError(""); } }} />
    </section>
  );
}
