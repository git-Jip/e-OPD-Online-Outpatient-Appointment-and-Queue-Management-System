import { useCallback, useEffect, useState } from "react";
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
  const [cursor, setCursor] = useState(null);
  const [cursorHistory, setCursorHistory] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [restoringId, setRestoringId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadArchives = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const page = await getArchives(cursor);
      setArchives(page.archives);
      setNextCursor(page.nextCursor);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [cursor]);

  useEffect(() => {
    loadArchives();
  }, [loadArchives]);

  useRealtimeRefresh(loadArchives);

  async function restore(archiveId) {
    setRestoringId(archiveId);
    setMessage("");
    setError("");
    try {
      await restoreWithVerification(archiveId);
      setMessage("Archive restored.");
      await loadArchives();
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setRestoringId("");
    }
  }

  return (
    <section>
      <div className="admin-hero-card">
        <p className="text-sm font-semibold text-(--hero-eyebrow)">
          Administration
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Archive management
        </h1>
        <p className="mt-2 text-(--hero-body)">
          Review archived user accounts and patient records, and restore them
          when appropriate.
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
          <div className="rounded-2xl border border-hairline bg-white p-6 text-ink-soft">
            Loading archives...
          </div>
        ) : null}
        {!loading && archives.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-hairline bg-white p-8 text-center text-ink-soft">
            Nothing is archived.
          </div>
        ) : null}
        {!loading
          ? archives.map((archive) => (
              <article
                key={archive.id}
                className="rounded-2xl border border-hairline bg-white p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-lg font-semibold text-ink-soft">
                      {archive.snapshot?.name ?? archive.entityId}
                    </p>
                    {/* The list holds more than user accounts. A patient
                        archive carries a contact number and date of birth
                        instead of an email and a role, so reading the user
                        fields here printed "undefined · undefined". */}
                    <p className="text-sm text-ink-soft">
                      {archive.entityType === "PATIENT"
                        ? ["Patient", archive.snapshot?.contactNumber]
                            .filter(Boolean)
                            .join(" · ")
                        : [
                            archive.snapshot?.email,
                            archive.snapshot?.role?.replaceAll("_", " "),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                    </p>
                    <p className="mt-2 text-sm text-ink-soft">
                      Reason: {archive.reason ?? "No reason recorded"}
                    </p>
                    <p className="mt-1 text-xs text-ink-soft">
                      Archived by {archive.archivedBy} on{" "}
                      {new Date(archive.archivedAt).toLocaleString()}
                    </p>
                    {archive.restoredAt ? (
                      <p className="mt-1 text-xs text-ink-soft">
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
                      className="rounded-full bg-accent-cta px-4 py-2 font-semibold text-white disabled:opacity-50"
                    >
                      {restoringId === archive.id
                        ? "Restoring..."
                        : "Restore"}
                    </button>
                  )}
                </div>
              </article>
            ))
          : null}
      </div>
      <div className="mt-5 flex items-center justify-between gap-3">
        <button
          type="button"
          className="quiet-action"
          disabled={loading || cursorHistory.length === 0}
          onClick={() => {
            setCursor(cursorHistory.at(-1) ?? null);
            setCursorHistory((history) => history.slice(0, -1));
          }}
        >
          Previous archives
        </button>
        <span className="text-sm text-ink-soft">
          Page {cursorHistory.length + 1}
        </span>
        <button
          type="button"
          className="quiet-action"
          disabled={loading || !nextCursor}
          onClick={() => {
            setCursorHistory((history) => [...history, cursor]);
            setCursor(nextCursor);
          }}
        >
          Next archives
        </button>
      </div>
    </section>
  );
}
