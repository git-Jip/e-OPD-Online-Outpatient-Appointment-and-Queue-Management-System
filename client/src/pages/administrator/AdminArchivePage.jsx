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
import { Pager } from "../../components/common/Pager.jsx";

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
  const [selectedIds, setSelectedIds] = useState([]);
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
  const selectedArchives = restorable.filter((archive) =>
    selectedIds.includes(archive.id),
  );
  const allRestorableChosen =
    restorable.length > 0 &&
    restorable.every((archive) => selectedIds.includes(archive.id));

  async function restoreSelected() {
    if (selectedArchives.length === 0) return;

    setMessage("");
    setError("");

    const restored = [];
    const refusals = [];

    for (const archive of selectedArchives) {
      setRestoringId(archive.id);

      try {
        await restoreWithVerification(archive.id);
        restored.push(archive);
      } catch (requestError) {
        const name = archive.snapshot?.name ?? archive.entityId;
        refusals.push(`${name}: ${getSensitiveActionError(requestError)}`);
      }
    }

    setRestoringId("");

    if (restored.length > 0) {
      setSelectedIds([]);
      setMessage(
        restored.length === 1
          ? "1 record was restored."
          : `${restored.length} records were restored.`,
      );
      await loadArchives();
    }

    if (refusals.length > 0) {
      setError(refusals.join(" "));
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

      <div className="mt-6 overflow-hidden rounded-2xl border border-hairline bg-white">
        {!loading && restorable.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-canvas-soft/70 px-5 py-3">
            <label className="flex items-center gap-3 text-sm font-medium text-ink-soft">
              <input
                type="checkbox"
                checked={allRestorableChosen}
                onChange={() =>
                  setSelectedIds(
                    allRestorableChosen
                      ? []
                      : restorable.map((archive) => archive.id),
                  )
                }
                className="h-4 w-4 accent-[var(--color-accent-cta)]"
              />
              {selectedIds.length > 0
                ? `${selectedIds.length} selected`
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
                /* The hover title carries what the card used to spell out on
                   its own lines: who restored it, and when. */
                title={
                  archive.restoredAt
                    ? `Restored by ${archive.restoredBy} on ${new Date(archive.restoredAt).toLocaleString()}`
                    : undefined
                }
                className="grid items-center gap-2 px-5 py-3 text-sm lg:grid-cols-[2rem_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.1fr)_7rem] lg:gap-4"
              >
                <div className="flex items-center">
                  {archive.restoredAt ? (
                    <span className="block h-4 w-4" />
                  ) : (
                    <input
                      type="checkbox"
                      aria-label={`Select ${archive.snapshot?.name ?? archive.entityId}`}
                      checked={selectedIds.includes(archive.id)}
                      disabled={restoringId === archive.id}
                      onChange={() =>
                        setSelectedIds((current) =>
                          current.includes(archive.id)
                            ? current.filter((id) => id !== archive.id)
                            : [...current, archive.id],
                        )
                      }
                      className="h-4 w-4 accent-[var(--color-accent-cta)]"
                    />
                  )}
                </div>

                <div className="min-w-0">
                  <p className="truncate font-semibold text-ink">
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

                <p className="truncate text-ink-soft">
                  {archive.reason ?? "No reason recorded"}
                </p>

                <p className="truncate text-xs text-ink-soft">
                  {archive.archivedBy} ·{" "}
                  {new Date(archive.archivedAt).toLocaleDateString()}
                </p>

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
      <Pager
        className="mt-5"
        itemName="archives"
        page={cursorHistory.length + 1}
        hasPrevious={!loading && cursorHistory.length > 0}
        hasNext={!loading && Boolean(nextCursor)}
        onPrevious={() => {
          setCursor(cursorHistory.at(-1) ?? null);
          setCursorHistory((history) => history.slice(0, -1));
        }}
        onNext={() => {
          setCursorHistory((history) => [...history, cursor]);
          setCursor(nextCursor);
        }}
      />
    </section>
  );
}
