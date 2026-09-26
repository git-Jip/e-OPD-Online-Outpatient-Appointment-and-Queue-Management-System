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
      setLogs(await getAuditTrail({ ...cleanFilters, limit: 100 }));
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
      <div className="module-hero-card">
        <p className="text-xs font-black uppercase tracking-[0.2em] text-brand-300">
          Administration
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-white">
          Audit trail
        </h1>
        <p className="mt-2 text-slate-300">
          Review traceable system actions, responsible users, and affected records.
        </p>
      </div>

      {error ? (
        <div className="status-error">{error}</div>
      ) : null}

      <form
        onSubmit={submitFilters}
        className="mt-6 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-[1fr_1fr_auto]"
      >
        <input
          name="action"
          placeholder="Filter action"
          value={filters.action}
          onChange={updateFilter}
          className="rounded-xl border border-slate-300 px-3 py-2"
        />
        <input
          name="entityType"
          placeholder="Filter entity type"
          value={filters.entityType}
          onChange={updateFilter}
          className="rounded-xl border border-slate-300 px-3 py-2"
        />
        <button className="rounded-xl bg-brand-700 px-4 py-2 font-semibold text-white">
          Apply filters
        </button>
      </form>

      <div className="mt-5 grid gap-3">
        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-slate-500">
            Loading audit records...
          </div>
        ) : null}
        {!loading && logs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
            No audit records match these filters.
          </div>
        ) : null}
        {!loading
          ? logs.map((log) => (
              <article
                key={log.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-bold text-ink-soft">
                      {log.action.replaceAll("_", " ")}
                    </p>
                    <p className="text-sm text-slate-500">
                      {log.actor?.name ?? "System"} ·{" "}
                      {log.actor?.email ?? "No account"}
                    </p>
                  </div>
                  <div className="text-right text-sm text-slate-500">
                    <p>{new Date(log.createdAt).toLocaleString()}</p>
                    <p>
                      {log.entityType}
                      {log.entityId ? ` · ${log.entityId}` : ""}
                    </p>
                  </div>
                </div>
                {log.oldValues || log.newValues ? (
                  <details className="mt-3 rounded-xl bg-slate-50 p-3 text-xs">
                    <summary className="cursor-pointer font-semibold text-slate-700">
                      View recorded changes
                    </summary>
                    <pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-slate-600">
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
