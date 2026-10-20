import { createPortal } from "react-dom";
import { Link } from "react-router-dom";

const titles = {
  checking: "Checking connection",
  "checking-auth": "Checking your e-OPD account",
  signin: "Sign in to sync",
  mfa: "Verify before syncing",
  "wrong-account": "Use the original account",
  "authority-changed": "Needs attention",
  syncing: "Syncing saved work",
  pending: "Pending sync",
  synced: "Synced",
  idle: "No pending work",
  offline: "Waiting for connection",
  "grant-expired": "Online access needed",
  "another-tab-syncing": "Syncing in another tab",
  unconfigured: "Sign in unavailable",
  attention: "Needs attention",
};

const reasonText = {
  OFFLINE_APPLICATION_NOT_ENABLED: "The server has received this action, but its clinic workflow is not enabled yet.",
  OFFLINE_APPLICATION_PENDING: "The server has received this action and is checking whether it can be applied.",
  OFFLINE_APPLICATION_REVIEW_REQUIRED: "An authorized clinic role needs to review this action.",
  OFFLINE_DEPENDENCY_SET_TOO_LARGE: "This group of related actions needs an authorized clinic review.",
  OFFLINE_LOCAL_DEPENDENCY: "This action will be sent after its related saved action has a server receipt.",
};

function describeReason(reason) {
  return reasonText[reason.code] ?? `Waiting for ${reason.code.toLowerCase().replaceAll("_", " ")}.`;
}

export function OfflineSyncStatus({ status = "idle", pendingCount = 0, waitingCount = 0,
  needsAttention = 0, waitingReasons = [], attentionReasons = [], lastSuccessfulCheck = null, detail = "",
  storageBestEffort = false, children }) {
  const title = titles[status] ?? "Pending sync";
  const tone = (status === "synced" || status === "idle") && !storageBestEffort ? "status-success"
    : status === "authority-changed" || status === "wrong-account" || status === "unconfigured" ? "status-error"
      : storageBestEffort || status === "attention" || needsAttention || status === "pending" || status === "grant-expired"
        || status === "signin" || status === "mfa" ? "status-warning" : "status-info";
  const notificationKey = [status, pendingCount, waitingCount, needsAttention,
    ...waitingReasons.map((reason) => `${reason.code}:${reason.count}`),
    ...attentionReasons.map((reason) => `${reason.code}:${reason.count}`)].join("|");
  if (typeof document === "undefined") return null;
  return createPortal(<section key={notificationKey} aria-live="polite"
    className={`${tone} offline-status-toast ${needsAttention ? "offline-sync-toast-attention" : ""}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="font-semibold">{title}{pendingCount > 0 ? ` · ${pendingCount} saved` : ""}</p>
      {lastSuccessfulCheck && <p className="text-xs">Last API check {new Date(lastSuccessfulCheck).toLocaleTimeString()}</p>}
    </div>
    {waitingCount > 0 && <p className="mt-1">{waitingCount} saved action(s) are waiting on a server receipt, related work or final application.</p>}
    {needsAttention > 0 && <p className="mt-1">{needsAttention} action(s) need an authorized person to review them.</p>}
    {[...waitingReasons, ...attentionReasons].map((reason) => <p className="mt-1" key={reason.code}>{reason.count} · {describeReason(reason)}</p>)}
    {detail && <p className="mt-1">{detail}</p>}
    {storageBestEffort && <p className="mt-1">Browser storage may clear unsynced work. Keep this app open and confirm sync after reconnecting.</p>}
    {status === "offline" && <p className="mt-1">The app will check again automatically when the clinic connection returns.</p>}
    {needsAttention > 0 && <Link to="/offline/review" className="mt-2 inline-block underline">Review saved work</Link>}
    {children}
  </section>, document.body);
}
