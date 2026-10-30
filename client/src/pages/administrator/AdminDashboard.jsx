import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getAuditTrail, getBackups, getManagedUsers } from "../../services/adminService.js";

const roleLabels = {
  PATIENT: "Patient", DOCTOR: "Doctor", DOCTOR_SECRETARY: "Secretary",
  OPD_STAFF: "OPD staff", ADMIN: "Administrator",
};
const successfulBackupStates = new Set(["COMPLETED", "RESTORED"]);
const dateFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Singapore", weekday: "long", month: "long", day: "numeric",
});
const hourFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Singapore", hour: "numeric", hourCycle: "h23",
});
const eventDateFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Singapore", month: "short", day: "numeric", year: "numeric",
  hour: "numeric", minute: "2-digit",
});

function words(value) {
  return String(value ?? "").replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll("_", " ").toLowerCase().replace(/^./, (letter) => letter.toUpperCase());
}

function eventDate(value) {
  if (!value) return "Date not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date not recorded" : eventDateFormatter.format(date);
}

function settled(result) {
  return result.status === "fulfilled"
    ? { value: result.value, failed: false }
    : { value: null, failed: true };
}

function totalCount(source) {
  const total = source?.value?.pageInfo?.total;
  return Number.isSafeInteger(total) && total >= 0 ? total : null;
}

function Metric({ label, value, icon, loading }) {
  return (
    <div className="min-w-0 rounded-2xl border border-hairline bg-white p-4 sm:p-5">
      <dt className="flex items-start justify-between gap-2 text-sm text-ink-soft">
        <span>{label}</span>
        <LineIcon name={icon} className="h-4 w-4 shrink-0 text-brand-700" />
      </dt>
      <dd className="mt-4 text-3xl font-semibold tracking-tight text-ink tabular-nums">
        {loading ? (
          <>
            <span aria-hidden="true" className="block h-9 w-12 animate-pulse rounded-lg bg-canvas-muted motion-reduce:animate-none" />
            <span className="sr-only">Loading</span>
          </>
        ) : value === null ? "—" : value.toLocaleString("en-PH")}
      </dd>
    </div>
  );
}

function EmptyState({ icon, title, detail }) {
  return (
    <div className="flex flex-col items-center px-5 py-8 text-center">
      <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-canvas-muted text-ink-soft"><LineIcon name={icon} /></span>
      <p className="text-sm font-semibold text-ink">{title}</p>
      <p className="mt-1 max-w-sm text-sm leading-6 text-ink-soft">{detail}</p>
    </div>
  );
}

function RecentActivity({ logs, loading }) {
  return (
    <section aria-labelledby="admin-activity-heading" className="min-w-0 overflow-hidden rounded-2xl border border-hairline bg-white">
      <div className="flex items-start gap-3 border-b border-hairline p-5 sm:px-6">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><LineIcon name="clipboard" /></span>
        <div>
          <h2 id="admin-activity-heading" className="text-lg font-semibold tracking-tight text-ink">Recent activity</h2>
          <p className="mt-1 text-sm text-ink-soft">Latest recorded actions across e-OPD.</p>
        </div>
      </div>
      {logs === null ? (
        <EmptyState icon="clipboard" title={loading ? "Loading activity…" : "Activity unavailable"} detail={loading ? "Getting the latest recorded actions." : "We’ll try again automatically."} />
      ) : logs.length ? (
        <ol aria-label="Recent audit activity" className="divide-y divide-hairline px-5 sm:px-6">
          {logs.slice(0, 5).map((log) => (
            <li key={log.id} className="flex items-start gap-3 py-5">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-canvas-soft text-ink-soft"><LineIcon name="document" className="h-4 w-4" /></span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold break-words text-ink">{words(log.action) || "Recorded action"}</p>
                <p className="mt-1 text-sm leading-6 break-words text-ink-soft">{log.actor?.name || "System"}{log.entityType ? ` · ${words(log.entityType)}` : ""}</p>
                <time className="mt-1 block text-xs leading-5 text-ink-soft" dateTime={log.createdAt}>{eventDate(log.createdAt)}</time>
              </div>
            </li>
          ))}
        </ol>
      ) : <EmptyState icon="clipboard" title="No recent activity" detail="Recorded system actions will appear here." />}
      <Link to="/admin/audit-trail" className="flex min-h-14 items-center justify-between gap-3 border-t border-hairline px-5 py-4 text-sm font-semibold text-brand-800 transition hover:bg-canvas-soft sm:px-6">
        View audit trail<span aria-hidden="true">→</span>
      </Link>
    </section>
  );
}

function BackupOverview({ backups, loading }) {
  const recent = backups ? [...backups].sort((left, right) => right.createdAt.localeCompare(left.createdAt) || String(right.id).localeCompare(String(left.id))) : [];
  const latest = recent[0];
  const completed = recent.filter((backup) => successfulBackupStates.has(backup.status)).sort((left, right) =>
    (right.completedAt ?? right.createdAt).localeCompare(left.completedAt ?? left.createdAt))[0];

  return (
    <section aria-labelledby="admin-backups-heading" className="min-w-0 overflow-hidden rounded-2xl border border-hairline bg-white">
      <div className="border-b border-hairline p-5">
        <h2 id="admin-backups-heading" className="text-lg font-semibold tracking-tight text-ink">Backup overview</h2>
        <p className="mt-1 text-sm leading-6 text-ink-soft">Most recent recorded backup attempt.</p>
      </div>
      {backups === null ? (
        <EmptyState icon="archive" title={loading ? "Loading backups…" : "Backup information unavailable"} detail={loading ? "Getting backup records." : "We’ll try again automatically."} />
      ) : latest ? (
        <div className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-semibold text-ink">Latest attempt</span>
            <StatusBadge kind="backup" status={latest.status} label={words(latest.status)} />
          </div>
          <time className="mt-2 block text-sm leading-6 text-ink-soft" dateTime={latest.createdAt}>{eventDate(latest.createdAt)}</time>
          <div className="mt-4 rounded-xl border border-hairline bg-canvas-soft p-4">
            <p className="text-xs font-semibold text-ink-soft">Last completed</p>
            {completed ? (
              <time className="mt-1 block text-sm leading-6 text-ink" dateTime={completed.completedAt ?? completed.createdAt}>{eventDate(completed.completedAt ?? completed.createdAt)}</time>
            ) : <p className="mt-1 text-sm leading-6 text-ink-soft">No completed backup in recent records</p>}
          </div>
          <p className="mt-3 text-xs leading-5 text-ink-soft">Review backup history and restore options in Backups.</p>
        </div>
      ) : <EmptyState icon="archive" title="No backup records" detail="Create and manage backups from the Backups page." />}
      <Link to="/admin/backups" className="flex min-h-14 items-center justify-between gap-3 border-t border-hairline px-5 py-4 text-sm font-semibold text-brand-800 transition hover:bg-canvas-soft">
        View backups<span aria-hidden="true">→</span>
      </Link>
    </section>
  );
}

function RecentAccounts({ users, loading }) {
  return (
    <section aria-labelledby="admin-accounts-heading" className="min-w-0 overflow-hidden rounded-2xl border border-hairline bg-white">
      <div className="border-b border-hairline p-5">
        <h2 id="admin-accounts-heading" className="text-lg font-semibold tracking-tight text-ink">Recent accounts</h2>
        <p className="mt-1 text-sm leading-6 text-ink-soft">Latest accounts added to e-OPD.</p>
      </div>
      {users === null ? (
        <EmptyState icon="users" title={loading ? "Loading accounts…" : "Accounts unavailable"} detail={loading ? "Getting recently added accounts." : "We’ll try again automatically."} />
      ) : users.length ? (
        <ul aria-label="Recently added accounts" className="divide-y divide-hairline px-5">
          {users.slice(0, 5).map((person) => (
            <li key={person.id} className="py-4">
              <div className="flex items-start justify-between gap-3">
                <p className="min-w-0 flex-1 text-sm font-semibold break-words text-ink">{person.name}</p>
                <StatusBadge kind="account" status={person.status} label={words(person.status)} />
              </div>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-1 text-xs leading-5 text-ink-soft">
                <span>{roleLabels[person.role] ?? words(person.role)}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={person.createdAt}>{eventDate(person.createdAt)}</time>
              </p>
            </li>
          ))}
        </ul>
      ) : <EmptyState icon="users" title="No accounts found" detail="Newly created accounts will appear here." />}
      <Link to="/admin/users" className="flex min-h-14 items-center justify-between gap-3 border-t border-hairline px-5 py-4 text-sm font-semibold text-brand-800 transition hover:bg-canvas-soft">
        View users<span aria-hidden="true">→</span>
      </Link>
    </section>
  );
}

export function AdminDashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const loadingRef = useRef(false);

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      // Paginated totals count every account; unpaged user lists are capped.
      const results = await Promise.allSettled([
        getManagedUsers({ page: 1, pageSize: 5 }),
        getManagedUsers({ page: 1, pageSize: 1, status: "ACTIVE" }),
        getManagedUsers({ page: 1, pageSize: 1, status: "SUSPENDED" }),
        getManagedUsers({ page: 1, pageSize: 1, status: "ARCHIVED" }),
        getAuditTrail({ limit: 5 }),
        getBackups(),
      ]);
      const [accounts, active, suspended, archived, audit, backups] = results.map(settled);
      setData({ accounts, active, suspended, archived, audit, backups, now: new Date() });
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, []);

  useRealtimeRefresh(load);
  useEffect(() => {
    load();
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    const timer = window.setInterval(refreshWhenVisible, 60000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [load]);

  const now = data?.now ?? new Date();
  const hour = Number(hourFormatter.format(now));
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const firstName = user?.firstName || user?.displayName?.split(/\s+/)[0];
  const hasFailure = data && [data.accounts, data.active, data.suspended, data.archived, data.audit, data.backups].some((source) => source.failed);
  const logs = data?.audit.failed === false ? [...data.audit.value.auditTrails].sort((left, right) => right.createdAt.localeCompare(left.createdAt) || String(right.id).localeCompare(String(left.id))) : null;
  const users = data?.accounts.failed === false ? data.accounts.value.users : null;
  const backups = data?.backups.failed === false ? data.backups.value : null;

  return (
    <div className="min-w-0 space-y-5 sm:space-y-6">
      <header className="rounded-3xl border border-hairline bg-card p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="font-semibold text-accent-700">Administrator workspace</span>
          <span className="text-ink-soft">{dateFormatter.format(now)}</span>
        </div>
        <div className="mt-3 flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight break-words text-ink sm:text-3xl">{firstName ? `${greeting}, ${firstName}.` : "Administrator dashboard"}</h1>
            <p className="mt-2 text-sm leading-6 text-ink-soft">Accounts, recent activity, and administration in one place.</p>
          </div>
          <Link to="/admin/users" className="primary-action inline-flex min-h-11 shrink-0 items-center gap-3 self-start text-sm xl:self-auto">
            Manage users<span aria-hidden="true">→</span>
          </Link>
        </div>
      </header>
      {hasFailure ? <p role="alert" className="rounded-xl border border-pending-200 bg-pending-50 px-4 py-3 text-sm leading-6 text-pending-900">Some dashboard details are temporarily unavailable. We’ll try again automatically.</p> : null}
      <dl aria-label="Administrator account overview" className="grid grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-4">
        <Metric label="Total accounts" value={totalCount(data?.accounts)} icon="users" loading={loading} />
        <Metric label="Active accounts" value={totalCount(data?.active)} icon="user" loading={loading} />
        <Metric label="Suspended accounts" value={totalCount(data?.suspended)} icon="shield" loading={loading} />
        <Metric label="Archived accounts" value={totalCount(data?.archived)} icon="folder" loading={loading} />
      </dl>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] xl:gap-6">
        <div className="min-w-0 xl:col-start-1 xl:row-start-1 xl:row-span-2"><RecentActivity logs={logs} loading={loading} /></div>
        <div className="min-w-0 xl:col-start-2 xl:row-start-1"><BackupOverview backups={backups} loading={loading} /></div>
        <div className="min-w-0 xl:col-start-2 xl:row-start-2 xl:row-span-2"><RecentAccounts users={users} loading={loading} /></div>
        <section aria-labelledby="admin-tools-heading" className="overflow-hidden rounded-2xl border border-hairline bg-white xl:col-start-1 xl:row-start-3">
          <h2 id="admin-tools-heading" className="px-5 pt-5 text-sm font-semibold text-ink">Administration tools</h2>
          <div className="mt-2 divide-y divide-hairline px-5">
            {[
              { title: "Access privileges", detail: "Review access for each system role", icon: "shield", to: "/admin/privileges" },
              { title: "Archives", detail: "Review and restore archived records", icon: "folder", to: "/admin/archives" },
            ].map((tool) => (
              <Link key={tool.to} to={tool.to} aria-label={tool.title} className="flex min-h-20 items-center gap-3 py-4 transition hover:text-brand-800">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-canvas-soft text-brand-700"><LineIcon name={tool.icon} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink">{tool.title}</p>
                  <p className="mt-1 text-xs leading-5 text-ink-soft">{tool.detail}</p>
                </div>
                <span aria-hidden="true" className="text-brand-700">→</span>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
