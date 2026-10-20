import { lazy, Suspense } from "react";
import { Link } from "react-router-dom";

const OfflineOnlineSyncBridge = lazy(() => import("./OfflineOnlineSyncBridge.jsx")
  .then((module) => ({ default: module.OfflineOnlineSyncBridge })));

const primaryPage = {
  OPD_STAFF: { to: "/staff/walk-ins", label: "Walk-ins" },
  DOCTOR_SECRETARY: { to: "/secretary/queue", label: "Queue" },
  DOCTOR: { to: "/doctor/appointments", label: "Appointments" },
};

export function OfflineDashboardSync({ session, reachability, onStatus, captureRevision, storageBestEffort = false }) {
  if (!session) return null;
  return <Suspense fallback={null}>
    <OfflineOnlineSyncBridge session={session} reachability={reachability}
      onStatus={onStatus} captureRevision={captureRevision} manageApiToken={false}
      storageBestEffort={storageBestEffort} />
  </Suspense>;
}

export function OfflineDashboardNotice({ role, pathname, session, snapshot, syncStatus,
  pageReadOnly = false, pageHidden = false }) {
  const action = primaryPage[role];
  const ready = Boolean(session && snapshot);
  const message = pageHidden ? "Clinic access expired. Reconnect to continue."
    : !ready ? "This page is read-only. Reconnect to prepare offline work."
      : pageReadOnly ? "This page is read-only. Prepared actions remain available in their modules."
        : "Prepared actions are available on this device during the clinic access window.";
  return <section id="offline-status" role="status" className="status-warning offline-status-toast">
    <p>Clinic connection unavailable</p>
    <p className="mt-1 font-normal">{message}</p>
    {syncStatus?.status === "attention" && <p className="mt-1 font-normal">Saved work needs review after reconnecting.</p>}
    {ready && action && pathname !== action.to && <Link className="mt-1 inline-block underline" to={action.to}>Open {action.label}</Link>}
  </section>;
}
