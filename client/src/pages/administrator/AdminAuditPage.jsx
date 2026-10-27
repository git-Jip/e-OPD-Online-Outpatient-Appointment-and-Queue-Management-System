import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getAuditTrail } from "../../services/adminService.js";
import { getApiError } from "../../services/api.js";

const initialFilters = {
  action: "",
  entityType: "",
};

export function AdminAuditPage() {
  const [logs, setLogs] = useState([]);
  /* The values the two dropdowns offer, taken from the records themselves, so
     an action nobody has performed is never listed. */
  const [filterOptions, setFilterOptions] = useState({
    actions: [],
    entityTypes: [],
  });
  const [filters, setFilters] = useState(initialFilters);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const appliedFilters = useRef(initialFilters);

  const loadLogs = useCallback(async (activeFilters) => {
    appliedFilters.current = activeFilters;
    setLoading(true);
    setError("");
    try {
      const cleanFilters = Object.fromEntries(
        Object.entries(activeFilters).filter(([, value]) => value),
      );
      const page = await getAuditTrail({ ...cleanFilters, exact: "true", limit: 100 });
      setLogs(page.auditTrails);
      setFilterOptions(page.filters ?? { actions: [], entityTypes: [] });
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLogs(initialFilters);
  }, [loadLogs]);

  useRealtimeRefresh(() => loadLogs(appliedFilters.current));

  function updateFilter(event) {
    const { name, value } = event.target;
    setFilters((current) => ({
      ...current,
      [name]: value,
    }));
  }

  async function submitFilters(event) {
    event.preventDefault();
    await loadLogs(filters);
  }

  return (
    <section>
      <div className="admin-hero-card">
        <p className="text-sm font-semibold text-(--hero-eyebrow)">
          Administration
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Audit trail
        </h1>
        <p className="mt-2 text-(--hero-body)">
          Review traceable system actions, responsible users, and affected records.
        </p>
      </div>

      {error ? (
        <div className="status-error">{error}</div>
      ) : null}

      <form
        onSubmit={submitFilters}
        className="mt-6 grid items-end gap-3 rounded-2xl border border-hairline bg-white p-4 sm:grid-cols-[1fr_1fr_auto]"
      >
        <label className="text-sm font-medium text-ink">
          Action
          <SearchableSelect
            name="action"
            value={filters.action}
            onChange={updateFilter}
            className="mt-1 w-full rounded-xl border border-hairline px-3 py-2"
          >
            <option value="">All actions</option>
            {filterOptions.actions.map((action) => (
              <option key={action} value={action}>
                {action.replaceAll("_", " ")}
              </option>
            ))}
          </SearchableSelect>
        </label>
        <label className="text-sm font-medium text-ink">
          Record type
          <SearchableSelect
            name="entityType"
            value={filters.entityType}
            onChange={updateFilter}
            className="mt-1 w-full rounded-xl border border-hairline px-3 py-2"
          >
            <option value="">All record types</option>
            {filterOptions.entityTypes.map((entityType) => (
              <option key={entityType} value={entityType}>
                {entityType.replaceAll("_", " ")}
              </option>
            ))}
          </SearchableSelect>
        </label>
        <button className="h-[2.625rem] rounded-full bg-accent-cta px-4 font-semibold text-white">
          Apply filters
        </button>
      </form>

      {logs.length === 100 ? (
        <p className="mt-3 text-sm text-ink-soft">
          Showing the latest 100 matching records.
        </p>
      ) : null}

      <div className="mt-5 grid gap-3">
        {loading ? (
          <div className="rounded-2xl border border-hairline bg-white p-6 text-ink-soft">
            Loading audit records...
          </div>
        ) : null}
        {!loading && logs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-hairline bg-white p-8 text-center text-ink-soft">
            No audit records match these filters.
          </div>
        ) : null}
        {!loading
          ? logs.map((log) => (
              <article
                key={log.id}
                className="rounded-2xl border border-hairline bg-white p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-ink-soft">
                      {log.action.replaceAll("_", " ")}
                    </p>
                    <p className="text-sm text-ink-soft">
                      {log.actor?.name ?? "System"} ·{" "}
                      {log.actor?.email ?? "No account"}
                    </p>
                  </div>
                  <div className="text-right text-sm text-ink-soft">
                    <p>{new Date(log.createdAt).toLocaleString()}</p>
                    <p>
                      {log.entityType}
                      {log.entityId ? ` · ${log.entityId}` : ""}
                    </p>
                  </div>
                </div>
                {log.oldValues || log.newValues ? (
                  <details className="mt-3 rounded-xl bg-canvas-soft p-3 text-xs">
                    <summary className="cursor-pointer font-semibold text-ink">
                      View recorded changes
                    </summary>
                    <pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-ink-soft">
                      {JSON.stringify(
                        {
                          before: log.oldValues,
                          after: log.newValues,
                        },
                        null,
                        2,
                      )}
                    </pre>
                  </details>
                ) : null}
              </article>
            ))
          : null}
      </div>
    </section>
  );
}
