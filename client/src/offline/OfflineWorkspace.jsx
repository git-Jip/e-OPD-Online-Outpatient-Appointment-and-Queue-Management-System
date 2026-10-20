import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { onVaultLock } from "./vaultLock.js";
import { useOfflineSyncReachability } from "./useOfflineSync.js";
import { OfflineSyncStatus } from "./OfflineSyncStatus.jsx";
import { StaffRegistrationWorkspace } from "./StaffRegistrationWorkspace.jsx";
import { SecretaryQueueWorkspace } from "./SecretaryQueueWorkspace.jsx";
import { DoctorDiagnosisWorkspace } from "./DoctorDiagnosisWorkspace.jsx";
import { OfflineRoleDashboard } from "./OfflineRoleDashboard.jsx";

const OfflineOnlineSyncBridge = lazy(() => import("./OfflineOnlineSyncBridge.jsx").then((module) => ({ default: module.OfflineOnlineSyncBridge })));

export function OfflineWorkspace({ session, snapshot, onLock, roleDashboard = false, onResumeOnline }) {
  const [pendingCount, setPendingCount] = useState(null);
  const [latestSync, setLatestSync] = useState(null);
  const [captureRevision, setCaptureRevision] = useState(0);
  const reachability = useOfflineSyncReachability();
  const updateSyncStatus = useCallback((status) => {
    setLatestSync(status);
    if (Number.isInteger(status.pendingCount)) setPendingCount(status.pendingCount);
  }, []);
  const localCaptureSaved = useCallback(() => {
    session.syncRecords().then((rows) => setPendingCount(rows.filter((row) =>
      !["APPLIED", "RESOLVED"].includes(row.acknowledgement?.state)).length)).catch(onLock);
    setCaptureRevision((revision) => revision + 1);
  }, [session, onLock]);
  const role = snapshot.manifest.identity.role;
  const patients = new Map((snapshot.sections.patients ?? []).map((p) => [p.id, p]));
  useEffect(() => {
    let active = true;
    session.syncRecords().then((rows) => { if (active) setPendingCount(rows.filter((row) => !["APPLIED", "RESOLVED"].includes(row.acknowledgement?.state)).length); }).catch(onLock);
    window.addEventListener("pagehide", onLock);
    const timer = setInterval(() => { session.checkAccess().catch(onLock); }, 15_000);
    const expiry = setTimeout(onLock, Math.max(0, Math.min(2_147_483_647, Date.parse(session.expiresAt) - Date.now())));
    const unsubscribe = onVaultLock(() => { active = false; setPendingCount(null); });
    return () => { active = false; clearTimeout(expiry); clearInterval(timer); unsubscribe();
      window.removeEventListener("pagehide", onLock); };
  }, [session, snapshot, onLock]);
  useEffect(() => {
    if (roleDashboard && reachability.reachable && latestSync?.status === "synced") onResumeOnline?.();
  }, [roleDashboard, reachability.reachable, latestSync?.status, onResumeOnline]);
  const syncUi = reachability.reachable
    ? <Suspense fallback={<OfflineSyncStatus status="checking" pendingCount={pendingCount ?? 0} lastSuccessfulCheck={reachability.lastSuccessfulCheck} />}>
      <OfflineOnlineSyncBridge session={session} reachability={reachability} onStatus={updateSyncStatus}
        initialPendingCount={pendingCount ?? 0} captureRevision={captureRevision} />
    </Suspense>
    : <OfflineSyncStatus status="offline" pendingCount={pendingCount ?? 0}
      lastSuccessfulCheck={reachability.lastSuccessfulCheck}
      detail={latestSync?.status === "synced" ? "All saved work has reached its final server state." : ""} />;
  if (roleDashboard && session.accessStyle === "open-session") {
    return <OfflineRoleDashboard session={session} snapshot={snapshot} syncUi={syncUi}
      onCaptureSaved={localCaptureSaved} syncStatus={latestSync} />;
  }
  return <main className="min-h-[100svh] bg-canvas-soft p-4 text-ink sm:p-8">
    <section className="mx-auto max-w-5xl space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="font-semibold text-pending-800">◷ Offline · This device only</p><h1 className="text-2xl font-semibold">Prepared clinic workspace</h1></div>
        <button onClick={onLock} type="button" className="quiet-action rounded-lg px-4 py-3">Lock workspace</button>
      </header>
      <p className="text-sm text-ink-soft">Prepared {new Date(snapshot.manifest.generatedAt).toLocaleString()}. Access ends {new Date(session.expiresAt).toLocaleString()}. This is a saved view; changes on other devices will appear after reconnection.</p>
      <p className="rounded-xl border border-pending-200 bg-pending-50 p-4 text-sm text-pending-800">⚠ {role === "OPD_STAFF"
        ? "Registration drafts can be saved on this device. Queue changes, diagnosis entry and cash collection are not enabled on this build."
        : role === "DOCTOR_SECRETARY"
          ? "Local queue turns, provisional consultation bills and onsite cash evidence can be saved on this device. Official consultation completion and payment posting wait for server checks."
          : role === "DOCTOR" ? "Diagnosis drafts for prepared appointments can be saved on this device. Official diagnosis and completion wait for server reconciliation."
            : "Offline clinic work is unavailable for this role."}</p>
      {syncUi}
      {role === "OPD_STAFF" ? <StaffRegistrationWorkspace session={session} snapshot={snapshot} syncRefreshKey={latestSync} />
        : role === "DOCTOR_SECRETARY" ? <SecretaryQueueWorkspace session={session} snapshot={snapshot} syncRefreshKey={latestSync} onCaptureSaved={localCaptureSaved} />
        : role === "DOCTOR" ? <DoctorDiagnosisWorkspace session={session} snapshot={snapshot} syncRefreshKey={latestSync} />
        : <section className="rounded-xl border border-hairline bg-white p-5"><h2 className="font-semibold">Prepared patients and visits</h2>
          <ul className="mt-3 space-y-3">{snapshot.sections.visits.map((v) => <li key={v.id} className="rounded-lg border border-hairline p-3">
            <p className="font-semibold">{patients.get(v.patientId)?.name ?? "Prepared patient"}</p>
            <p className="text-sm text-ink-soft">{v.startTime} · {v.status.replaceAll("_", " ")}</p>
            {role === "DOCTOR" && v.currentDiagnosis && <p className="mt-2 text-sm">Current saved diagnosis: {v.currentDiagnosis}</p>}
          </li>)}</ul></section>}
      <div id="offline-online-sync-bridge" />
      <a className="block font-semibold text-brand-800 underline" href={`/offline/prepare?drain=${encodeURIComponent(session.partition)}`}>Sign in online for pending work</a>
    </section>
  </main>;
}
