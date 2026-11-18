import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getSensitiveActionError, useReverifiedAction } from "../../hooks/useReverifiedAction.js";
import {
  createHospitalBackup, getHospitalBackups, getHospitalBackupRetention,
  retryHospitalBackup, testHospitalRestore,
  restoreHospitalProduction, decideHospitalRecovery,
} from "../../services/adminService.js";
import { getApiError } from "../../services/api.js";
import { ConfirmDialog } from "../common/ConfirmDialog.jsx";
import { Pager } from "../common/Pager.jsx";
import { HospitalRecoveryReview } from "./HospitalRecoveryReview.jsx";

const restoreTestsPageSize = 5;

function dateText(value) {
  return value ? new Date(value).toLocaleString() : "—";
}

function sizeText(value) {
  if (value == null) return "—";
  const bytes = Number(value);
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + " KB";
  if (bytes < 1024 ** 3) return (bytes / 1024 ** 2).toFixed(1) + " MB";
  return (bytes / 1024 ** 3).toFixed(1) + " GB";
}

function testText(test) {
  if (!test) return "Not tested";
  if (test.successful === true) return "Passed";
  return test.successful === false ? "Failed" : "Unfinished";
}

function CopyStatus({ verifiedAt, prunedAt, available, failure, unavailable = false, unchecked = false }) {
  const label = prunedAt ? "Retired" : unavailable ? "Unavailable" : failure ? "Needs attention" : unchecked ? "Not checked here" : verifiedAt ? "Verified" : available ? "Available" : "Pending";
  const color = failure || unavailable ? "text-danger-700" : verifiedAt && !prunedAt && !unchecked ? "text-brand-800" : "text-ink-soft";
  return <div className={color}>
    <span className="font-semibold">{label}</span>
    {verifiedAt ? <span className="mt-1 block text-xs font-normal text-ink-soft">{unchecked ? "Last verified " : ""}{dateText(verifiedAt)}</span> : null}
  </div>;
}

const failureMessages = {
  SNAPSHOT_CAPTURE: "Snapshot creation failed. Check the database connection and required source files.",
  LOCAL_COPY: "The local copy failed. Check the external drive and its free space.",
  OFFSITE_COPY: "The B2 copy failed. Check storage access and connectivity.",
  B2_REQUEST_FAILED: "B2 rejected a request. Check the credentials and connection.",
  B2_KEY_SCOPE: "The B2 key needs access to the configured bucket and backup prefix.",
  B2_RETENTION_CONFIG: "Expired B2 copies need separate retention credentials.",
  B2_INTEGRITY: "A B2 file failed its integrity check.",
  B2_PROTECTION: "The B2 copy needs complete seven-day compliance Object Lock protection.",
  LOCAL_RETENTION: "Local retention cleanup needs attention.",
  OFFSITE_RETENTION: "B2 retention cleanup needs attention.",
  SPOOL_CLEANUP: "Temporary backup storage could not be cleaned up.",
  LOCAL_USAGE: "Local storage usage could not be measured.",
  OFFSITE_USAGE: "B2 storage usage could not be measured.",
};

export function HospitalBackupPanel({ disabled = false, onBusyChange }) {
  const create = useReverifiedAction(createHospitalBackup);
  const retry = useReverifiedAction(retryHospitalBackup);
  const rehearse = useReverifiedAction(testHospitalRestore);
  const restore = useReverifiedAction(restoreHospitalProduction);
  const decide = useReverifiedAction(decideHospitalRecovery);
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [restoreTestsPage, setRestoreTestsPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [expanded, setExpanded] = useState("");
  const [testSource, setTestSource] = useState("local");
  const [restoreTarget, setRestoreTarget] = useState(null);
  const [confirmation, setConfirmation] = useState("");
  const [locks, setLocks] = useState({});
  const [checkingLock, setCheckingLock] = useState("");
  const requested = useRef("");
  const detailsRef = useRef(null);
  const submittingRef = useRef(false);
  const requestSequence = useRef(0);
  const busy = disabled || submitting || Boolean(data?.operation) || Boolean(data?.recovery?.active);

  const load = useCallback(async () => {
    const sequence = ++requestSequence.current;
    setLoading(true);
    try {
      const next = await getHospitalBackups(page);
      if (sequence !== requestSequence.current) return;
      setData(next);
      setRestoreTestsPage(current => Math.min(current,
        Math.max(1, Math.ceil((next.rehearsals?.length ?? 0) / restoreTestsPageSize))));
      setError("");
      if (requested.current && next.lastOperation?.id === requested.current && !next.operation) {
        setMessage(next.lastOperation.successful ? "Operation completed. Review the updated copy and restore-test results." : "");
        if (!next.lastOperation.successful) setError(next.lastOperation.error || "The operation needs attention. Review its results below.");
        requested.current = "";
      }
    } catch (failure) {
      if (sequence === requestSequence.current) setError(getApiError(failure));
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    void load();
    return () => { requestSequence.current++; };
  }, [load]);
  useRealtimeRefresh(load);
  useEffect(() => {
    if (!data?.operation && !data?.recovery?.active) return undefined;
    const timer = setInterval(() => void load(), 2500);
    return () => clearInterval(timer);
  }, [data?.operation, data?.recovery?.active, load]);
  useEffect(() => {
    onBusyChange?.(submitting || Boolean(data?.operation) || Boolean(data?.recovery?.active));
  }, [submitting, data?.operation, data?.recovery?.active, onBusyChange]);

  useEffect(() => {
    if (expanded) detailsRef.current?.scrollIntoView({ block: "nearest" });
  }, [expanded]);

  async function start(kind, snapshot) {
    if (busy || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setMessage("");
    setError("");
    try {
      let operation;
      if (kind === "create") operation = await create();
      else if (kind === "retry") operation = await retry(snapshot.snapshotId);
      else if (kind === "restore") operation = await restore(snapshot.snapshotId, testSource, confirmation);
      else operation = await rehearse(snapshot.snapshotId, testSource);
      requested.current = operation.id;
      if (kind === "create") setPage(1);
      if (kind === "rehearse") setRestoreTestsPage(1);
      setData(current => ({ ...current, operation }));
      setRestoreTarget(null);
      await load();
    } catch (failure) {
      setError(getSensitiveActionError(failure));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function recoveryDecision(decision, acknowledged) {
    if (submittingRef.current || data?.operation) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const recovery = await decide(data.recovery.restoreId, decision, acknowledged);
      setData(current => ({ ...current, recovery }));
      setError("");
      await load();
    } catch (failure) {
      setError(getSensitiveActionError(failure));
      throw failure;
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function checkLock(snapshotId) {
    setCheckingLock(snapshotId);
    setError("");
    try {
      const details = await getHospitalBackupRetention(snapshotId);
      setLocks(current => ({ ...current, [snapshotId]: details }));
    } catch (failure) {
      setError(getApiError(failure));
    } finally {
      setCheckingLock("");
    }
  }

  function openDetails(snapshot) {
    setExpanded(current => current === snapshot.snapshotId ? "" : snapshot.snapshotId);
    setTestSource(snapshot.localAvailable ? "local" : "b2");
  }

  const snapshots = data?.snapshots ?? [];
  const restoreTests = data?.rehearsals ?? [];
  const restoreTestsPageCount = Math.max(1, Math.ceil(restoreTests.length / restoreTestsPageSize));
  const restoreTestsOffset = (restoreTestsPage - 1) * restoreTestsPageSize;
  const visibleRestoreTests = restoreTests.slice(restoreTestsOffset, restoreTestsOffset + restoreTestsPageSize);
  const usage = snapshots.find(snapshot => snapshot.localStoredBytes != null || snapshot.offsiteStoredBytes != null);
  const localAvailabilityChecked = data?.localAvailabilityChecked ?? Boolean(data?.configured);
  const managedOnHospitalPc = data?.managedByHospitalWorker && !data.configured;

  const snapshot = snapshots.find(item => item.snapshotId === expanded);
  const lock = locks[expanded];
  const test = snapshot?.latestTest;
  const canTest = data?.configured && snapshot && (testSource === "local" ? snapshot.localAvailable : snapshot.offsiteVerifiedAt && !snapshot.offsitePrunedAt);

  return <section className="mt-6 min-w-0" aria-label="Complete hospital backups" aria-busy={loading}>
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-ink">Complete backups</h2>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-ink-soft">Database records, medical documents, retained certificates, priority files, and doctor photos.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void load()} disabled={loading}
          className="quiet-action px-4 py-2.5 text-sm disabled:opacity-50">Refresh</button>
        <button type="button" onClick={() => void start("create")} disabled={busy || !data?.configured}
          className="primary-action px-4 py-2.5 text-sm disabled:opacity-50">Create backup</button>
      </div>
    </div>
    {error ? <p role="alert" className="mt-4 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-800">{error}</p> : null}
    {message ? <p role="status" className="mt-4 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900">{message}</p> : null}
    <HospitalRecoveryReview recovery={data?.recovery} busy={submitting || Boolean(data?.operation)} onDecision={recoveryDecision} />
    {data?.operation ? <p role="status" className="mt-4 rounded-xl border border-brand-200 bg-brand-50 p-3 text-sm text-brand-900">
      {data.operation.kind === "restore" ? "Hospital recovery running" : data.operation.kind === "rehearse" ? "Restore test running" : "Backup running"} · Started {dateText(data.operation.startedAt)}. Results refresh automatically.
    </p> : null}
    {data ? <div className="mt-4 rounded-xl border border-hairline bg-canvas-soft px-4 py-3 text-sm leading-6 text-ink-soft">
      <p><span className="font-semibold text-ink">Schedule</span> {managedOnHospitalPc ? "Managed on hospital PC · current status not reported here" : data.schedulingEnabled ? "Every 30 minutes" : (data.configured ? "Disabled · manual backups available" : "Setup required")}</p>
      <p><span className="font-semibold text-ink">Retention</span> Every copy for 7 days · Daily copies for 30 days · Monthly copies for 3 months.</p>
      {data.configured && !data.retentionConfigured ? <p className="text-pending-800">B2 cleanup needs a separate retention key.</p> : null}
      {managedOnHospitalPc ? <p>The hospital PC manages the external drive and backup schedule. This page shows recorded results and cannot check whether that drive is currently connected.</p> : !data.configured ? <p className="text-danger-700">Complete backups need a protected backup configuration on the local hospital server.</p> : null}
      {usage ? <p>Recorded storage usage · Local {sizeText(usage.localStoredBytes)} · B2 {sizeText(usage.offsiteStoredBytes)}</p> : null}
      {data.issues?.map(issue => <p key={issue} className="text-danger-700">{issue}</p>)}
    </div> : null}
    <div className="mt-4 overflow-x-auto rounded-2xl border border-hairline bg-white">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-canvas-soft text-ink-soft"><tr>
          {["Captured", "Size", "Local drive", "Backblaze B2", "Latest restore test", "Actions"].map(label =>
            <th key={label} className={"px-4 py-3 font-medium " + (label === "Actions" ? "sticky right-0 z-10 bg-canvas-soft" : "")}>{label}</th>)}
        </tr></thead>
        <tbody>
          {!data && loading ? <tr><td colSpan="6" className="px-4 py-6 text-ink-soft">Loading complete backups…</td></tr> : null}
          {data && !snapshots.length ? <tr><td colSpan="6" className="px-4 py-6 text-ink-soft">No complete snapshots are registered.</td></tr> : null}
          {snapshots.map(snapshot => {
            const latestTest = snapshot.latestTest;
            return <Fragment key={snapshot.snapshotId}>
              <tr className={"border-t border-hairline " + (data.operation?.snapshotId === snapshot.snapshotId ? "bg-brand-50/60" : "")}>
                <td className="px-4 py-4 align-top text-ink">{dateText(snapshot.capturedAt || snapshot.scheduledAt)}</td>
                <td className="px-4 py-4 align-top text-ink-soft">{sizeText(snapshot.snapshotBytes)}</td>
                <td className="px-4 py-4 align-top"><CopyStatus verifiedAt={snapshot.localVerifiedAt} prunedAt={snapshot.localPrunedAt} available={snapshot.localAvailable} failure={snapshot.localFailure} unchecked={!localAvailabilityChecked && !snapshot.localAvailable} unavailable={localAvailabilityChecked && !snapshot.localAvailable && Boolean(snapshot.localVerifiedAt) && !snapshot.localPrunedAt} /></td>
                <td className="px-4 py-4 align-top"><CopyStatus verifiedAt={snapshot.offsiteVerifiedAt} prunedAt={snapshot.offsitePrunedAt} failure={snapshot.offsiteFailure} /></td>
                <td className="px-4 py-4 align-top">
                  <span className={latestTest?.successful ? "font-semibold text-brand-800" : latestTest?.successful === false ? "font-semibold text-danger-700" : "text-ink-soft"}>{testText(latestTest)}</span>
                  {latestTest ? <span className="mt-1 block text-xs text-ink-soft">{latestTest.source === "b2" ? "B2" : "Local"} · {dateText(latestTest.completedAt || latestTest.startedAt)}</span> : null}
                </td>
                <td className="sticky right-0 z-10 bg-white px-4 py-4 align-top"><div className="flex flex-wrap gap-3">
                  <button type="button" onClick={() => openDetails(snapshot)} aria-expanded={expanded === snapshot.snapshotId} aria-controls="hospital-snapshot-details"
                    className="font-semibold text-brand-700 hover:underline">{expanded === snapshot.snapshotId ? "Close details" : "Details"}</button>
                  {snapshot.canRetry ? <button type="button" onClick={() => void start("retry", snapshot)} disabled={busy || !data.configured}
                    className="font-semibold text-brand-700 hover:underline disabled:opacity-50">Retry</button> : null}
                </div></td>
              </tr>

            </Fragment>;
          })}
        </tbody>
      </table>
    </div>
    {data?.pagination ? <nav aria-label="Complete backup pages" className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm">
      <p className="text-ink-soft">Page {data.pagination.page} of {data.pagination.totalPages} · {data.pagination.total} {data.pagination.total === 1 ? "snapshot" : "snapshots"} · {data.pagination.pageSize} per page</p>
      <div className="flex gap-2">
        <button type="button" disabled={loading || data.pagination.page <= 1} className="quiet-action px-3 py-2 disabled:opacity-50"
          onClick={() => { setExpanded(""); setPage(data.pagination.page - 1); }}>Previous</button>
        <button type="button" disabled={loading || data.pagination.page >= data.pagination.totalPages} className="quiet-action px-3 py-2 disabled:opacity-50"
          onClick={() => { setExpanded(""); setPage(data.pagination.page + 1); }}>Next</button>
      </div>
    </nav> : null}
    {snapshot ? <section ref={detailsRef} id="hospital-snapshot-details" aria-label="Snapshot details" className="mt-4 rounded-2xl border border-hairline bg-canvas-soft p-4">

                <div className="grid gap-5 lg:grid-cols-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Snapshot</p>
                    <p className="mt-1 break-all font-mono text-xs text-ink">{snapshot.snapshotId}</p>
                    <p className="mt-2 text-sm text-ink-soft">Last attempt {dateText(snapshot.lastAttemptAt)} · Attempts {snapshot.attemptCount ?? 0}</p>
                    {snapshot.retryAt ? <p className="mt-1 text-sm text-ink-soft">Scheduled retry {dateText(snapshot.retryAt)}</p> : null}
                    {(snapshot.failures ?? []).map(failure => <p key={failure} className="mt-2 text-sm text-danger-700">
                      {failure.split(",").map(code => failureMessages[code] || "Review the backup service logs for " + code + ".").join(" ")}
                    </p>)}
                    <div className="mt-4 flex flex-wrap items-center gap-3">
                      <p className="text-sm font-medium text-ink">B2 Object Lock</p>
                      <button type="button" onClick={() => void checkLock(snapshot.snapshotId)} disabled={busy || Boolean(checkingLock) || !data.configured}
                        className="text-sm font-semibold text-brand-700 hover:underline disabled:opacity-50">{checkingLock === snapshot.snapshotId ? "Checking…" : "Check protection"}</button>
                    </div>
                    <p className="mt-1 text-sm text-ink-soft">
                      {!lock ? "Protection has not been checked." : lock.state === "LOCKED" ? (lock.legalHold ? "Legal hold is active." : "Locked until " + dateText(lock.lockedUntil)) :
                        lock.state === "UNLOCKED" ? "No active Object Lock retention." : lock.state === "MISSING" ? "The B2 snapshot was not found." : "The key cannot read Object Lock metadata."}
                    </p>
                    {lock ? <p className="mt-1 text-xs text-ink-soft">Checked {dateText(lock.checkedAt)}</p> : null}
                    {lock?.state === "LOCKED" && lock.metadataComplete === false ? <p className="mt-1 text-xs text-ink-soft">Some file protection metadata is unavailable.</p> : null}
                    {lock?.uploadedFiles > 0 && lock.fullyProtected === false ? <p className="mt-1 text-xs text-danger-700">{lock.protectedFiles} of {lock.uploadedFiles} files have verified compliance protection. This copy is not fully protected.</p> : null}
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-ink" htmlFor="hospital-test-copy">Backup copy</label>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <select id="hospital-test-copy" value={testSource} onChange={event => setTestSource(event.target.value)} disabled={busy}
                        className="rounded-xl border border-hairline bg-white px-3 py-2.5 text-sm">
                        <option value="local" disabled={!snapshot.localAvailable}>Local drive</option>
                        <option value="b2" disabled={!snapshot.offsiteVerifiedAt || Boolean(snapshot.offsitePrunedAt)}>Backblaze B2</option>
                      </select>
                      <button type="button" onClick={() => void start("rehearse", snapshot)} disabled={busy || !canTest}
                        className="primary-action px-4 py-2.5 text-sm disabled:opacity-50">Test restore</button>
                    </div>
                    <p className="mt-2 text-xs leading-5 text-ink-soft">Tests use a temporary database and files, with new photo keys in the configured R2 bucket. Test data is removed after verification.</p>
                    {test ? <div className="mt-3 text-sm text-ink-soft">
                      <p>Last test {testText(test).toLowerCase()} · {test.durationMs == null ? "Duration pending" : (test.durationMs / 1000).toFixed(1) + " seconds"}</p>
                      {test.checks?.documents ? <p>{test.checks.documents.files} files · {test.checks.documents.references} document references · {test.checks.doctorPictures ?? 0} doctor {test.checks.doctorPictures === 1 ? "photo" : "photos"}</p> : null}
                      {test.errors?.length ? <p className="mt-1 text-danger-700">Test errors · {test.errors.join(", ")}</p> : null}
                    </div> : null}
                    <div className="mt-4 flex flex-wrap items-center gap-3">
                      <button type="button" disabled={busy || !canTest || !data.rehearsals?.some(row => row.snapshotId === snapshot.snapshotId && row.source === testSource && row.successful)}
                        onClick={() => { setConfirmation(""); setRestoreTarget(snapshot); }}
                        aria-describedby="production-restore-setup" className="quiet-action px-4 py-2.5 text-sm disabled:opacity-50">Restore to production</button>
                      <p id="production-restore-setup" className="text-xs text-ink-soft">Requires a successful test of the selected copy. Recovery pauses hospital activity and creates a safety database copy.</p>
                    </div>
                  </div>
                </div>

    </section> : null}
    {restoreTests.length ? <details className="mt-4 rounded-xl border border-hairline bg-white">
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-ink">Recent restore tests</summary>
      <div className="overflow-x-auto border-t border-hairline"><table className="min-w-full text-left text-sm">
        <thead className="bg-canvas-soft text-ink-soft"><tr>{["Started", "Copy", "Result", "Duration", "Errors"].map(label => <th key={label} className="px-4 py-3 font-medium">{label}</th>)}</tr></thead>
        <tbody>{visibleRestoreTests.map(test => <tr key={test.rehearsalId} className="border-t border-hairline">
          <td className="px-4 py-3">{dateText(test.startedAt)}</td><td className="px-4 py-3">{test.source === "b2" ? "B2" : "Local drive"}</td>
          <td className="px-4 py-3">{testText(test)}</td><td className="px-4 py-3">{test.durationMs == null ? "—" : (test.durationMs / 1000).toFixed(1) + " s"}</td>
          <td className="px-4 py-3 text-danger-700">{test.errors?.join(", ") || "—"}</td>
        </tr>)}</tbody>
      </table></div>
      {restoreTestsPageCount > 1 ? <nav aria-label="Restore test pages" className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline px-4 py-3">
        <p aria-live="polite" className="text-sm text-ink-soft">Showing {restoreTestsOffset + 1}–{Math.min(restoreTestsOffset + restoreTestsPageSize, restoreTests.length)} of {restoreTests.length} tests</p>
        <Pager page={restoreTestsPage} pageCount={restoreTestsPageCount} itemName="restore tests"
          hasPrevious={restoreTestsPage > 1} hasNext={restoreTestsPage < restoreTestsPageCount}
          onPrevious={() => setRestoreTestsPage(current => Math.max(1, current - 1))}
          onNext={() => setRestoreTestsPage(current => Math.min(restoreTestsPageCount, current + 1))} />
      </nav> : null}
    </details> : null}
    <ConfirmDialog open={Boolean(restoreTarget)} title="Restore hospital system" tone="danger" busy={submitting}
      description="This replaces the hospital database and recovers the selected documents and photos. Current files are retained for rollback. Everyone must sign in again. An administrator must review the recovery before reopening."
      confirmLabel="Begin hospital recovery" confirmDisabled={confirmation !== restoreTarget?.snapshotId || busy}
      onCancel={() => { if (!submitting) setRestoreTarget(null); }}
      onConfirm={() => void start("restore", restoreTarget)} error={error}>
      <p className="mb-3 text-sm text-ink-soft">Selected copy: {testSource === "b2" ? "Backblaze B2" : "Local drive"}</p>
      <label className="block text-sm font-medium text-ink" htmlFor="restore-snapshot-confirmation">Type this snapshot identifier</label>
      <p className="my-2 break-all text-sm text-ink">{restoreTarget?.snapshotId}</p>
      <input id="restore-snapshot-confirmation" className="w-full rounded-xl border border-hairline px-3 py-2.5 text-sm"
        value={confirmation} onChange={event => setConfirmation(event.target.value)} autoComplete="off" disabled={submitting} />
    </ConfirmDialog>
  </section>;
}
