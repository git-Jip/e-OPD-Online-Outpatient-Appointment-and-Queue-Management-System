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
  /* Restore is the same action on every row, so it is one button over the
     ticked ones instead of a button repeated down the page. */
  const [selectedArchives, setSelectedArchives] = useState([]);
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

  const restorable = archives.filter((archive) => !archive.restoredAt);
  const selectedIds = new Set(selectedArchives.map((archive) => archive.id));
  const allRestorableChosen =
    restorable.length > 0 &&
    restorable.every((archive) => selectedIds.has(archive.id));

  async function restoreSelected() {
    if (selectedArchives.length === 0 || restoringId) return;
    if (!window.confirm(`Restore ${selectedArchives.length} selected record${selectedArchives.length === 1 ? "" : "s"}?`)) return;

    setMessage("");
    setError("");

    const restored = [];
    const refusals = [];
    let cancelled = false;

    for (const archive of selectedArchives) {
      setRestoringId(archive.id);

      try {
        await restoreWithVerification(archive.id);
        restored.push(archive);
      } catch (requestError) {
        const name = archive.snapshot?.name ?? archive.entityId;
        const reason = getSensitiveActionError(requestError);
        refusals.push(`${name}: ${reason}`);
        if (reason.startsWith("Verification was cancelled")) {
          cancelled = true;
          break;
        }
      }
    }

    if (restored.length > 0) {
      const restoredIds = new Set(restored.map((archive) => archive.id));
      setSelectedArchives((current) =>
        current.filter((archive) => !restoredIds.has(archive.id)),
      );
      setMessage(
        restored.length === 1
          ? "1 record was restored."
          : `${restored.length} records were restored.`,
      );
      await loadArchives();
    }

    if (refusals.length > 0) {
      setError(`${refusals.join(" ")}${cancelled ? " Remaining records were not restored." : ""}`);
    }
    setRestoringId("");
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

      <div className="mt-6 overflow-hidden rounded-2xl border border-hairline bg-white">
        {!loading && restorable.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-canvas-soft/70 px-5 py-3">
            <label className="flex items-center gap-3 text-sm font-medium text-ink-soft">
              <input
                type="checkbox"
                checked={allRestorableChosen}
                disabled={Boolean(restoringId)}
                onChange={() => setSelectedArchives((current) => {
                  const pageIds = new Set(restorable.map((archive) => archive.id));
                  return allRestorableChosen
                    ? current.filter((archive) => !pageIds.has(archive.id))
                    : [
                        ...current,
                        ...restorable.filter((archive) => !selectedIds.has(archive.id)),
                      ];
                })}
                className="h-4 w-4 accent-[var(--color-accent-cta)]"
              />
              {selectedArchives.length > 0
                ? `${selectedArchives.length} selected across pages`
                : "Select records to restore"}
            </label>
            <button
              type="button"
              disabled={selectedArchives.length === 0 || Boolean(restoringId)}
              onClick={restoreSelected}
              className="inline-flex h-9 items-center rounded-full bg-accent-cta px-4 text-sm font-semibold text-white disabled:opacity-50"
            >
              {restoringId ? "Restoring..." : "Restore"}
              {selectedArchives.length > 0 && !restoringId
                ? ` (${selectedArchives.length})`
                : ""}
            </button>
          </div>
        ) : null}

        <div className="hidden grid-cols-[2rem_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.1fr)_7rem] gap-4 border-b border-hairline bg-canvas-soft/80 px-5 py-2.5 text-xs font-medium text-ink-soft lg:grid">
          <span />
          <span>Record</span>
          <span>Reason</span>
          <span>Archived</span>
          <span className="text-right">State</span>
        </div>

        {loading ? (
          <p className="px-5 py-6 text-sm text-ink-soft">Loading archives...</p>
        ) : null}
        {!loading && archives.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-ink-soft">
            Nothing is archived.
          </p>
        ) : null}
        <div className="divide-y divide-hairline">
        {!loading
          ? archives.map((archive) => (
              <div
                key={archive.id}
                className="grid items-center gap-2 px-5 py-3 text-sm lg:grid-cols-[2rem_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.1fr)_7rem] lg:gap-4"
              >
                <div className="flex items-center">
                  {archive.restoredAt ? (
                    <span className="block h-4 w-4" />
                  ) : (
                    <input
                      type="checkbox"
                      aria-label={`Select ${archive.snapshot?.name ?? archive.entityId}`}
                      checked={selectedIds.has(archive.id)}
                      disabled={Boolean(restoringId)}
                      onChange={() => setSelectedArchives((current) =>
                        selectedIds.has(archive.id)
                          ? current.filter((selected) => selected.id !== archive.id)
                          : [...current, archive],
                      )}
                      className="h-4 w-4 accent-[var(--color-accent-cta)]"
                    />
                  )}
                </div>

                <div className="min-w-0">
                  <p className="font-semibold text-ink">
                    {archive.snapshot?.name ?? archive.entityId}
                  </p>
                  {/* The list holds more than user accounts. A patient
                      archive carries a contact number and date of birth
                      instead of an email and a role, so reading the user
                      fields here printed "undefined · undefined". */}
                  <p className="truncate text-xs text-ink-soft">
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
                </div>

                <p className="break-words text-ink-soft">
                  {archive.reason ?? "No reason recorded"}
                </p>

                <div className="text-xs text-ink-soft">
                  <p>Archived by {archive.archivedBy} · {new Date(archive.archivedAt).toLocaleDateString()}</p>
                  {archive.restoredAt ? (
                    <p>Restored by {archive.restoredBy ?? "Unknown"} · {new Date(archive.restoredAt).toLocaleDateString()}</p>
                  ) : null}
                </div>

                <span className="lg:justify-self-end">
                  {archive.restoredAt ? (
                    <span className="rounded-full bg-success-50 px-3 py-1 text-xs font-semibold text-success-700">
                      RESTORED
                    </span>
                  ) : (
                    <span className="rounded-full bg-canvas-muted px-3 py-1 text-xs font-semibold text-ink-soft">
                      ARCHIVED
                    </span>
                  )}
                </span>
              </div>
            ))
          : null}
        </div>
      </div>
      <div className="mt-5 flex items-center justify-between gap-3">
        <button
          type="button"
          className="quiet-action"
          disabled={loading || Boolean(restoringId) || cursorHistory.length === 0}
          onClick={() => {
            setCursor(cursorHistory.at(-1) ?? null);
            setCursorHistory((history) => history.slice(0, -1));
          }}
        >
          Previous archives
        </button>
        <span className="text-sm text-ink-soft">Page {cursorHistory.length + 1}</span>
        <button
          type="button"
          className="quiet-action"
          disabled={loading || Boolean(restoringId) || !nextCursor}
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
