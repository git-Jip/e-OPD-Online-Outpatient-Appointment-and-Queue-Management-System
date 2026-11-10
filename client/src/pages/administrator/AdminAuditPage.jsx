import { useCallback, useEffect, useRef, useState } from "react";
import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { Pager } from "../../components/common/Pager.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getAuditTrail } from "../../services/adminService.js";
import { getApiError } from "../../services/api.js";
import { getHospitalDateText } from "../../utils/date.js";
import { auditActionLabel, auditCategories, auditOutcomes } from "../../../../shared/audit.js";

const initialFilters = { period: "ALL", action: "", entityType: "", category: "", outcome: "", actorRole: "", dateFrom: "", dateTo: "" };
const outcomeLabels = { SUCCESS: "Successful", FAILED: "Failed", DENIED: "Denied", UNKNOWN: "Not recorded" };
const roleLabels = { ADMIN: "Administrator", DOCTOR: "Doctor", DOCTOR_SECRETARY: "Secretary", OPD_STAFF: "OPD staff", PATIENT: "Patient" };

function Filter({ label, name, value, onChange, children }) {
  return <label className="min-w-0 text-sm font-medium text-ink">{label}
    <SearchableSelect name={name} value={value} onChange={onChange} className="aesthetic-input mt-1 w-full">{children}</SearchableSelect>
  </label>;
}

function filterDateRange({ period, dateFrom, dateTo }) {
  if (period === "CUSTOM") return { dateFrom, dateTo };
  const daysBeforeToday = { TODAY: 0, LAST_7_DAYS: 6, LAST_30_DAYS: 29 }[period];
  if (daysBeforeToday === undefined) return {};
  const today = getHospitalDateText();
  const start = new Date(`${today}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - daysBeforeToday);
  return { dateFrom: start.toISOString().slice(0, 10), dateTo: today };
}

export function AdminAuditPage() {
  const [logs, setLogs] = useState([]);
  const [filterOptions, setFilterOptions] = useState({ actions: [], entityTypes: [] });
  const [filters, setFilters] = useState(initialFilters);
  const [pagination, setPagination] = useState({ filters: {}, cursor: null, history: [] });
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState("");
  const requestRef = useRef(0);
  const moreFilterCount = [filters.action, filters.entityType, filters.actorRole].filter(Boolean).length;

  const loadLogs = useCallback(async (activePage, { silent = false } = {}) => {
    const request = ++requestRef.current;
    if (!silent) setLoading(true);
    setError("");
    try {
      const query = Object.fromEntries(Object.entries(activePage.filters).filter(([, value]) => value !== ""));
      const result = await getAuditTrail({ ...query, limit: 20, exact: "true", ...(activePage.cursor ? { cursor: activePage.cursor } : {}) });
      if (request !== requestRef.current) return;
      setLogs(result.auditTrails);
      setLoadFailed(false);
      setNextCursor(result.nextCursor ?? null);
      setFilterOptions(result.filters ?? { actions: [], entityTypes: [] });
    } catch (requestError) {
      if (request === requestRef.current) {
        setError(getApiError(requestError));
        setLogs([]);
        setNextCursor(null);
        setLoadFailed(true);
      }
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    loadLogs(pagination);
    return () => { requestRef.current += 1; };
  }, [loadLogs, pagination]);
  useRealtimeRefresh(() => loadLogs(pagination, { silent: true }));

  function updateFilter(event) {
    const { name, value } = event.target;
    setFilters(current => ({ ...current, [name]: value }));
  }
  function submitFilters(event) {
    event.preventDefault();
    setLoading(true);
    setNextCursor(null);
    setPagination({ filters: {
      action: filters.action, entityType: filters.entityType, category: filters.category,
      outcome: filters.outcome, actorRole: filters.actorRole, ...filterDateRange(filters),
    }, cursor: null, history: [] });
  }
  function previousPage() {
    if (loading || !pagination.history.length) return;
    setLoading(true);
    setPagination(current => ({ ...current, cursor: current.history.at(-1), history: current.history.slice(0, -1) }));
  }
  function nextPage() {
    if (loading || !nextCursor) return;
    setLoading(true);
    setPagination(current => ({ ...current, cursor: nextCursor, history: [...current.history, current.cursor] }));
  }

  return <section className="min-w-0">
    <PageHeader icon="clipboard" eyebrow="Administration" title="Audit trail"
      description="Review who acted, what changed, and whether the action succeeded." />
    {error ? <div role="alert" className="status-error">{error}</div> : null}
    <form onSubmit={submitFilters} className="mt-6 rounded-2xl border border-hairline bg-white p-4">
      <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
        <Filter label="Period" name="period" value={filters.period} onChange={updateFilter}>
          <option value="ALL">All dates</option>
          <option value="TODAY">Today</option>
          <option value="LAST_7_DAYS">Last 7 days</option>
          <option value="LAST_30_DAYS">Last 30 days</option>
          <option value="CUSTOM">Custom range</option>
        </Filter>
        <Filter label="Area" name="category" value={filters.category} onChange={updateFilter}>
          <option value="">All areas</option>{auditCategories.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </Filter>
        <Filter label="Result" name="outcome" value={filters.outcome} onChange={updateFilter}>
          <option value="">All results</option>{auditOutcomes.map(value => <option key={value} value={value}>{outcomeLabels[value]}</option>)}
        </Filter>
        <button disabled={loading} className="primary-action disabled:opacity-50">Apply</button>
      </div>
      {filters.period === "CUSTOM" ? <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
        <label className="min-w-0 text-sm font-medium text-ink">Date from<input name="dateFrom" type="date" required value={filters.dateFrom} onChange={updateFilter} max={filters.dateTo || undefined} className="aesthetic-input mt-1 w-full min-w-0" /></label>
        <label className="min-w-0 text-sm font-medium text-ink">Date to<input name="dateTo" type="date" required value={filters.dateTo} onChange={updateFilter} min={filters.dateFrom || undefined} className="aesthetic-input mt-1 w-full min-w-0" /></label>
      </div> : null}
      <details className="mt-4 border-t border-hairline pt-3">
        <summary className="w-fit cursor-pointer text-sm font-medium text-ink">More filters{moreFilterCount ? ` (${moreFilterCount})` : ""}</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Filter label="Action" name="action" value={filters.action} onChange={updateFilter}>
            <option value="">All actions</option>{filterOptions.actions.map(action => <option key={action} value={action}>{auditActionLabel(action)}</option>)}
          </Filter>
          <Filter label="Record type" name="entityType" value={filters.entityType} onChange={updateFilter}>
            <option value="">All record types</option>{filterOptions.entityTypes.map(type => <option key={type} value={type}>{auditActionLabel(type)}</option>)}
          </Filter>
          <Filter label="Role at action" name="actorRole" value={filters.actorRole} onChange={updateFilter}>
            <option value="">All roles</option>{Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Filter>
        </div>
      </details>
    </form>

    <div aria-live="polite" aria-busy={loading} className="mt-5 grid gap-3">
      {loading ? <div className="section-card text-ink-soft">Loading audit records...</div>
        : loadFailed ? <div className="section-card text-ink-soft">
          <p>Audit records could not be loaded.</p>
          <button type="button" onClick={() => loadLogs(pagination)} className="quiet-action mt-3" aria-label="Retry loading audit records">Retry</button>
        </div>
        : !logs.length ? <div className="rounded-2xl border border-dashed border-hairline bg-white p-8 text-center text-ink-soft">No audit records match these filters.</div>
          : logs.map(log => <article key={log.id} className="min-w-0 rounded-xl border border-hairline bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="break-words font-semibold text-ink">{auditActionLabel(log.action)}</h2>
                <p className="mt-1 break-words text-sm text-ink-soft">{log.actorLabel ?? log.actor?.name ?? "System / unidentified actor"}</p>
                <p className="mt-1 text-xs text-ink-soft">{log.actorRole ? roleLabels[log.actorRole] ?? log.actorRole : log.actor ? "Role not recorded" : "System / role not recorded"}</p>
              </div>
              <div className="text-right text-sm text-ink-soft">
                <StatusBadge kind="audit" status={log.outcome} label={outcomeLabels[log.outcome] ?? outcomeLabels.UNKNOWN} className="normal-case" />
                <p className="mt-2">{new Date(log.createdAt).toLocaleString("en-PH", { timeZone: "Asia/Manila" })}</p>
              </div>
            </div>
            <p className="mt-3 break-all text-sm text-ink-soft">{auditActionLabel(log.entityType)}{log.entityId ? " · " + log.entityId : ""}</p>
            {log.reason ? <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink">Reason: {log.reason}</p> : null}
            {log.changedFields?.length ? <p className="mt-2 break-words text-xs text-ink-soft">Changed fields: {log.changedFields.join(", ")}</p> : null}
            <details className="mt-3 rounded-lg bg-canvas-soft p-3 text-xs">
              <summary className="cursor-pointer font-semibold text-ink">View recorded details</summary>
              <dl className="mt-3 grid gap-2 text-ink-soft sm:grid-cols-2">
                <div><dt>Actor ID</dt><dd className="break-all">{log.actor?.id ?? "Not recorded"}</dd></div>
                <div><dt>Request ID</dt><dd className="break-all">{log.requestId ?? "Not recorded"}</dd></div>
                <div><dt>IP address</dt><dd className="break-all">{log.ipAddress ?? "Not recorded"}</dd></div>
                <div><dt>Browser / client</dt><dd className="break-all">{log.userAgent ?? "Not recorded"}</dd></div>
              </dl>
              {log.oldValues || log.newValues ? <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words text-ink-soft">{JSON.stringify({ before: log.oldValues, after: log.newValues }, null, 2)}</pre> : null}
            </details>
          </article>)}
    </div>
    <div className="mt-5 border-t border-hairline pt-4">
      <p className="mb-3 text-sm text-ink-soft">{loading ? "Loading entries" : loadFailed ? "Entries unavailable" : logs.length + (logs.length === 1 ? " entry" : " entries") + " on this page"}</p>
      <Pager page={pagination.history.length + 1} itemName="audit entries" hasPrevious={!loading && pagination.history.length > 0}
        hasNext={!loading && Boolean(nextCursor)} onPrevious={previousPage} onNext={nextPage} />
    </div>
  </section>;
}
