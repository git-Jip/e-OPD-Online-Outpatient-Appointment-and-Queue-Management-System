import { usePwaOfflineStatus } from "../../hooks/usePwaOfflineStatus.js";
import { isPwaConnectionAvailable } from "../../services/pwaActivity.js";

export function PwaOfflineStatus() {
  const status = usePwaOfflineStatus();
  const offline = !isPwaConnectionAvailable();
  const hasConflicts = (status.conflicts?.length ?? 0) > 0;
  const label = offline ? "Offline" : status.syncing ? "Syncing…" :
    hasConflicts ? "Sync needs attention" : status.pendingCount ? "Changes saved on device" :
      status.error ? "Offline access unavailable" : "";
  if (!label) return null;
  const description = hasConflicts
    ? "Some saved changes could not be synchronized. They remain on this device; hospital records have not been overwritten."
    : offline ? "Changes stay on this device and are sent when the connection returns."
      : status.pendingCount ? `${status.pendingCount} saved change${status.pendingCount === 1 ? "" : "s"} awaiting synchronization.`
        : label;
  return <span role="status" aria-live="polite" aria-atomic="true" title={description}
    className="flex min-h-10 min-w-0 max-w-32 items-center gap-2 rounded-full border border-hairline px-3 text-xs sm:max-w-52 sm:text-sm">
    <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${offline || hasConflicts || status.error ? "bg-pending-600" : "bg-success-600"}`} />
    <span className="truncate">{label}</span>
  </span>;
}
