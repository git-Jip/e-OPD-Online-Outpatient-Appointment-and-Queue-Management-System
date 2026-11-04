import { useEffect, useRef, useState } from "react";
import { usePwaOfflineStatus } from "../../hooks/usePwaOfflineStatus.js";
import { isPwaConnectionAvailable } from "../../services/pwaActivity.js";
import { discardPwaOfflineConflicts, getPwaOfflineReviewCopy } from "../../services/pwaOffline/index.js";
import { ConfirmDialog } from "./ConfirmDialog.jsx";

export function PwaOfflineStatus() {
  const status = usePwaOfflineStatus();
  const [open, setOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef(null);
  useEffect(() => {
    const close = (event) => {
      if (event.type === "keydown" ? event.key === "Escape" : !ref.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  const offline = !isPwaConnectionAvailable();
  const conflicts = status.conflicts ?? [];
  const hasConflicts = conflicts.length > 0;
  const label = offline ? "Offline" : status.syncing ? "Syncing…" :
    hasConflicts ? "Review saved changes" : status.pendingCount ? "Changes saved on device" :
      status.error ? "Offline access unavailable" : "";
  if (!label) return null;
  async function exportChanges() {
    try {
      const data = await getPwaOfflineReviewCopy();
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const link = document.createElement("a"); link.href = url; link.download = `eopdSavedChanges-${new Date().toISOString().slice(0, 10)}.json`;
      link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) { setError(failure.message); }
  }
  async function resolveChanges() {
    setBusy(true); setError("");
    try { await discardPwaOfflineConflicts(); setConfirmDiscard(false); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <><div ref={ref} className="relative">
    <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
      className="quiet-action flex min-h-10 min-w-0 max-w-32 items-center gap-2 px-3 text-xs sm:max-w-52 sm:text-sm">
      <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${offline || hasConflicts ? "bg-pending-600" : "bg-success-600"}`} />
      <span className="truncate">{label}</span>
    </button>
    {open ? <section aria-label="Offline and synchronization status"
      className="fixed inset-x-4 top-24 z-50 rounded-xl border border-hairline bg-white p-4 shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-80">
      <p className="font-semibold text-ink">{label}</p>
      <p className="mt-2 text-sm leading-6 text-ink-soft">{offline
        ? "Changes stay on this device and are sent when the connection returns. Other devices will catch up after reconnecting."
        : "Your saved changes will be sent automatically."}</p>
      {status.expiresAt ? <p className="mt-2 text-xs text-ink-soft">Offline access until {new Date(status.expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.</p> : null}
      {status.pendingCount > 0 ? <p role="status" className="mt-3 text-sm">{status.pendingCount} saved change{status.pendingCount === 1 ? "" : "s"} awaiting synchronization.</p> : null}
      {hasConflicts ? <ul className="mt-3 max-h-52 space-y-3 overflow-y-auto text-sm text-danger-700">
        {conflicts.map((item, index) => <li key={item.id ?? index}>{item.message ?? item.error?.message ?? "This saved change needs review because the shared record has changed."}</li>)}
      </ul> : null}
      {status.error ? <p role="alert" className="mt-3 text-sm text-danger-700">{typeof status.error === "string" ? status.error : "Offline data could not be prepared on this device."}</p> : null}
      {hasConflicts ? <div className="mt-4 space-y-3 border-t border-hairline pt-3 text-sm">
        <p className="text-ink-soft">Download a copy to review these changes with the clinic. This file contains private patient information.</p>
        <button type="button" className="quiet-action" onClick={exportChanges}>Download saved changes</button>
        {!offline ? <button type="button" disabled={status.syncing} className="quiet-action" onClick={() => { setError(""); setConfirmDiscard(true); }}>Keep hospital records and clear rejected changes</button> : null}
      </div> : null}
      {error && !confirmDiscard ? <p role="alert" className="mt-3 text-sm text-danger-700">{error}</p> : null}
    </section> : null}
  </div><ConfirmDialog open={confirmDiscard} title="Clear rejected changes?"
    description="These changes and any related changes will not be applied. The current hospital records will be reloaded. Download a copy first if you need to enter corrected information afterward. Other successfully synchronized work is kept."
    confirmLabel="Keep hospital records" tone="danger" busy={busy} error={error}
    onConfirm={resolveChanges} onCancel={() => { if (!busy) setConfirmDiscard(false); }} /></>;
}
