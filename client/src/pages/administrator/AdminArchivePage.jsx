import { useEffect, useState } from "react";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import {
  getSensitiveActionError,
  useReverifiedAction,
} from "../../hooks/useReverifiedAction.js";
import {
  getArchives,
  restoreArchive,
} from "../../services/adminService.js";
import { getApiError } from "../../services/api.js";

export function AdminArchivePage() {
  const restoreWithVerification = useReverifiedAction(restoreArchive);
  const [archives, setArchives] = useState([]);
  const [loading, setLoading] = useState(true);
  const [restoringId, setRestoringId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function loadArchives() {
    setLoading(true);
    setError("");
    try {
      setArchives(await getArchives());
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadArchives();
  }, []);

  useRealtimeRefresh(loadArchives);

  async function restore(archiveId) {
    setRestoringId(archiveId);
    setMessage("");
    setError("");
    try {
      await restoreWithVerification(archiveId);
      setMessage("User account restored to its previous status.");
      await loadArchives();
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setRestoringId("");
    }
  }

  return (
    <section>
      <div className="module-hero-card">
        <p className="text-xs font-black uppercase tracking-[0.2em] text-brand-300">
          Administration
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-white">
          Archive management
        </h1>
        <p className="mt-2 text-slate-300">
          Review archived user accounts and restore them when appropriate.
        </p>
      </div>

      {message ? (
        <div className="status-success">{message}</div>
      ) : null}
      {error ? (
        <div className="status-error">{error}</div>
      ) : null}

      <div className="mt-6 grid gap-4">
        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-slate-500">
            Loading archived accounts...
          </div>
        ) : null}
        {!loading && archives.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
            No archived user accounts.
          </div>
        ) : null}
        {!loading
          ? archives.map((archive) => (
              <article
                key={archive.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-lg font-bold text-ink-soft">
                      {archive.snapshot?.name ?? archive.entityId}
                    </p>
                    <p className="text-sm text-slate-500">
                      {archive.snapshot?.email} ·{" "}
                      {archive.snapshot?.role?.replaceAll("_", " ")}
                    </p>
                    <p className="mt-2 text-sm text-slate-600">
                      Reason: {archive.reason ?? "No reason recorded"}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Archived by {archive.archivedBy} on{" "}
                      {new Date(archive.archivedAt).toLocaleString()}
                    </p>
                    {archive.restoredAt ? (
                      <p className="mt-1 text-xs text-slate-500">
                        Restored by {archive.restoredBy} on{" "}
                        {new Date(archive.restoredAt).toLocaleString()}
                      </p>
                    ) : null}
                  </div>
                  {archive.restoredAt ? (
                    <span className="rounded-full bg-success-50 px-3 py-1 text-sm font-semibold text-success-700">
                      RESTORED
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={restoringId === archive.id}
                      onClick={() => restore(archive.id)}
                      className="rounded-xl bg-brand-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
                    >
                      {restoringId === archive.id
                        ? "Restoring..."
                        : "Restore account"}
                    </button>
                  )}
                </div>
              </article>
            ))
          : null}
      </div>
    </section>
  );
}
