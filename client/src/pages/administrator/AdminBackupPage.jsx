import { useEffect, useState } from "react";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import {
  getSensitiveActionError,
  useReverifiedAction,
} from "../../hooks/useReverifiedAction.js";
import {
  createBackup,
  downloadBackup,
  getBackups,
  getOffsiteBackupStatus,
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
  const [backups, setBackups] = useState([]);
  const [offsiteStatus, setOffsiteStatus] = useState(null);
  const [offsiteError, setOffsiteError] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [restoringId, setRestoringId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function loadBackups() {
    setLoading(true);
    setError("");
    try {
      setBackups(await getBackups());
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBackups();
    getOffsiteBackupStatus()
      .then(setOffsiteStatus)
      .catch(() => setOffsiteError("Unable to check the offsite backup status."));
  }, []);

  useRealtimeRefresh(loadBackups);

  async function makeBackup() {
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
    }
  }

  async function download(record) {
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
    }
  }

  return (
    <section>
      <div className="admin-hero-card flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-(--hero-eyebrow)">
            Administration
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Backups</h1>
          <p className="mt-2 max-w-3xl text-(--hero-body)">
            Create encrypted PostgreSQL backups containing the complete
            database. Keep the encryption key safe; a backup cannot be restored
            without it.
          </p>
        </div>
        <button
          type="button"
          disabled={creating}
          onClick={makeBackup}
          className="primary-action disabled:opacity-50"
        >
          {creating ? "Creating backup..." : "Create backup"}
        </button>
      </div>

      {message ? (
        <div className="status-success">{message}</div>
      ) : null}
      {error ? (
        <div className="status-error">{error}</div>
      ) : null}

      <div className="mt-5 rounded-2xl border border-hairline bg-white p-4 text-sm">
        <h2 className="font-semibold text-ink">Daily offsite backup</h2>
        {offsiteError ? <p className="mt-2 text-danger-600">{offsiteError}</p> : null}
        {!offsiteError && !offsiteStatus ? (
          <p className="mt-2 text-ink-soft">Checking backup status...</p>
        ) : null}
        {offsiteStatus ? (
          <p className="mt-2 text-ink-soft">
            {offsiteStatus.enabled
              ? offsiteStatus.healthy
                ? `Current. Last completed ${new Date(offsiteStatus.completedAt).toLocaleString()}.`
                : "No recent completed offsite backup. Check the server logs and Backblaze storage cap."
              : "Offsite backup is not enabled."}
            {offsiteStatus.running ? " A backup is running now." : ""}
            {offsiteStatus.lastFailureCategory
              ? ` Last attempt failed (${offsiteStatus.lastFailureCategory}).`
              : ""}
          </p>
        ) : null}
      </div>

      <div className="mt-5 rounded-xl border border-pending-200 bg-pending-50 p-3 text-sm text-pending-800">
        Restoring replaces the current database. Create a fresh backup first
        and restore only during a maintenance window.
      </div>

      <div className="mt-6 overflow-x-auto rounded-2xl border border-hairline bg-white">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-canvas-soft text-ink-soft">
            <tr>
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
                <td className="px-4 py-6 text-ink-soft" colSpan="5">
                  Loading backups...
                </td>
              </tr>
            ) : null}
            {!loading && backups.length === 0 ? (
              <tr>
                <td className="px-4 py-6 text-ink-soft" colSpan="5">
                  No backups have been created.
                </td>
              </tr>
            ) : null}
            {!loading
              ? backups.map((backup) => (
                  <tr key={backup.id} className="border-t border-hairline">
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
                            onClick={() => download(backup)}
                            className="font-semibold text-brand-700 hover:underline"
                          >
                            Download
                          </button>
                          <button
                            type="button"
                            disabled={restoringId === backup.id}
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
    </section>
  );
}
