import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pager } from "../../components/common/Pager.jsx";
import { ConfirmDialog } from "../../components/common/ConfirmDialog.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { usePwaOfflineStatus } from "../../hooks/usePwaOfflineStatus.js";
import { getApiError } from "../../services/api.js";
import { getPwaPendingReports, isPwaOfflineMode } from "../../services/pwaOffline/index.js";
import { formatLongDate } from "../../utils/date.js";
import { getReportDateRange } from "../../utils/reportPeriod.js";
import {
  archiveReport,
  deleteReport,
  downloadReport,
  generateReport,
  getReportsPage,
  restoreReport,
} from "../../services/operationsService.js";

const reportTypeOptions = [
  { label: "Appointments", value: "APPOINTMENTS" },
  { label: "Queue", value: "QUEUE" },
  { label: "Payments", value: "PAYMENTS" },
  { label: "Doctor schedules", value: "DOCTOR_SCHEDULES" },
  { label: "Completed patient visits", value: "PATIENT_VISITS" },
];

const emptyForm = {
  type: "APPOINTMENTS",
  format: "XLSX",
  dateFrom: "",
  dateTo: "",
  channel: "ALL",
};

function reportLabel(report) {
  return report.fileName || `${reportTypeOptions.find((option) => option.value === report.type)?.label ?? "Report"} (${new Date(report.createdAt).toLocaleString()})`;
}

function canSelectReport(report, view) {
  return report.status !== "GENERATING" && Boolean(report.archivedAt) === (view === "ARCHIVED");
}

export function StaffReportsPage() {
  const { syncing } = usePwaOfflineStatus();
  const offline = isPwaOfflineMode();
  const pendingReports = getPwaPendingReports();
  const [reports, setReports] = useState([]);
  const [view, setView] = useState("ACTIVE");
  const [listFilters, setListFilters] = useState({ type: "ALL", format: "ALL" });
  const [cursor, setCursor] = useState(null);
  const [cursorHistory, setCursorHistory] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const requestId = useRef(0);
  const activeRef = useRef(false);
  const refreshRef = useRef(null);
  const pageSelectionRef = useRef(null);
  const mutationBusyRef = useRef(false);
  const [selectedReports, setSelectedReports] = useState(() => new Map());
  const [dialog, setDialog] = useState(null);
  const [mutationBusy, setMutationBusy] = useState(false);
  const [mutationError, setMutationError] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [period, setPeriod] = useState("ALL");
  const [generating, setGenerating] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadReports = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    try {
      const page = await getReportsPage({
        view,
        ...(listFilters.type !== "ALL" ? { type: listFilters.type } : {}),
        ...(listFilters.format !== "ALL" ? { format: listFilters.format } : {}),
        ...(cursor ? { cursor } : {}),
        limit: 10,
      });
      if (!activeRef.current || currentRequest !== requestId.current) return;
      if (!page.reports.length && cursor !== null) {
        setReports([]);
        setNextCursor(null);
        setSelectedReports(new Map());
        setCursor(cursorHistory.at(-1) ?? null);
        setCursorHistory((history) => history.slice(0, -1));
        return [];
      }
      setReports(page.reports);
      setNextCursor(page.nextCursor);
      const available = new Map(page.reports.filter((report) => canSelectReport(report, view)).map((report) => [report.id, report]));
      setSelectedReports((current) => new Map([...current.keys()].filter((id) => available.has(id)).map((id) => [id, available.get(id)])));
      if (!mutationBusyRef.current) {
        setDialog((current) => {
          if (!current) return null;
          const targets = current.targets.filter((report) => available.has(report.id)).map((report) => available.get(report.id));
          return targets.length ? { ...current, targets } : null;
        });
      }
      setError("");
      return page.reports;
    } catch (requestError) {
      if (activeRef.current && currentRequest === requestId.current) {
        if (requestError.response?.status === 400 && cursor !== null) {
          setReports([]);
          setNextCursor(null);
          setSelectedReports(new Map());
          setCursor(null);
          setCursorHistory([]);
          return [];
        }
        setError(getApiError(requestError));
      }
    } finally {
      if (activeRef.current && currentRequest === requestId.current) setLoading(false);
    }
  }, [cursor, cursorHistory, listFilters.format, listFilters.type, view]);

  refreshRef.current = loadReports;

  function clearListForChange() {
    requestId.current += 1;
    setReports([]);
    setNextCursor(null);
    setLoading(true);
    setSelectedReports(new Map());
    setDialog(null);
    setMutationError("");
    setError("");
  }

  function changeListFilter(name, value) {
    if (mutationBusyRef.current || listFilters[name] === value) return;
    clearListForChange();
    setListFilters((current) => ({ ...current, [name]: value }));
    setCursor(null);
    setCursorHistory([]);
  }

  function changeView(nextView) {
    if (mutationBusyRef.current || nextView === view) return;
    clearListForChange();
    setView(nextView);
    setCursor(null);
    setCursorHistory([]);
    setMessage("");
  }

  useEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
      requestId.current += 1;
    };
  }, []);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  useRealtimeRefresh(loadReports);

  const selectableReports = reports.filter((report) => canSelectReport(report, view));
  const pageAllSelected = selectableReports.length > 0 && selectableReports.every((report) => selectedReports.has(report.id));
  const pagePartSelected = !pageAllSelected && selectableReports.some((report) => selectedReports.has(report.id));

  useEffect(() => {
    if (pageSelectionRef.current) pageSelectionRef.current.indeterminate = pagePartSelected;
  }, [pagePartSelected, loading, view]);

  function toggleSelection(report) {
    if (loading || mutationBusyRef.current || !canSelectReport(report, view)) return;
    setSelectedReports((current) => {
      const updated = new Map(current);
      if (updated.has(report.id)) updated.delete(report.id);
      else updated.set(report.id, report);
      return updated;
    });
  }

  function togglePageSelection() {
    if (loading || mutationBusyRef.current) return;
    setSelectedReports(pageAllSelected ? new Map() : new Map(selectableReports.map((report) => [report.id, report])));
  }

  function openDialog(action) {
    if (loading || generating || mutationBusyRef.current || !selectedReports.size) return;
    setMutationError("");
    setDialog({ action, targets: [...selectedReports.values()] });
  }

  async function confirmMutation() {
    if (!dialog?.targets.length || loading || generating || mutationBusyRef.current) return;
    mutationBusyRef.current = true;
    setMutationBusy(true);
    setMutationError("");
    setMessage("");
    const { action, targets } = dialog;
    const mutate = action === "archive" ? archiveReport : action === "restore" ? restoreReport : deleteReport;
    const succeeded = [];
    const failed = [];
    const failures = [];
    try {
      for (const report of targets) {
        try {
          await mutate(report.id);
          succeeded.push(report);
        } catch (requestError) {
          failed.push(report);
          failures.push(`${reportLabel(report)}: ${getApiError(requestError)}`);
        }
      }
      if (!activeRef.current) return;
      setSelectedReports(new Map(failed.map((report) => [report.id, report])));
      const result = action === "archive" ? "archived" : action === "restore" ? "restored" : "deleted";
      const successMessage = succeeded.length ? `${succeeded.length === 1 ? "1 report was" : `${succeeded.length} reports were`} ${result}.` : "";
      if (successMessage) setMessage(successMessage);
      const refreshed = await refreshRef.current();
      if (!activeRef.current) return;
      const remaining = refreshed
        ? failed.filter((report) => refreshed.some((item) => item.id === report.id && canSelectReport(item, view)))
        : failed;
      setDialog(remaining.length ? { action, targets: remaining } : null);
      setMutationError(failures.length ? [successMessage, ...failures].filter(Boolean).join("\n") : "");
      if (failures.length && !remaining.length) setError(failures.join(" "));
    } finally {
      mutationBusyRef.current = false;
      if (activeRef.current) setMutationBusy(false);
    }
  }

  async function submitReport(event) {
    event.preventDefault();
    if (generating || mutationBusyRef.current) return;
    setGenerating(true);
    setError("");
    setMessage("");
    try {
      const dateRange =
        form.type === "DOCTOR_SCHEDULES"
          ? { dateFrom: "", dateTo: "" }
          : getReportDateRange(period, form);
      const report = await generateReport({ ...form, ...dateRange, channel: form.type === "PAYMENTS" ? form.channel : undefined });
      if (!activeRef.current) return;
      if (report.offlinePending) {
        setMessage("Report request saved on this device.");
        return;
      }
      setMessage("Report generated successfully.");
      clearListForChange();
      setView("ACTIVE");
      setCursor(null);
      setCursorHistory([]);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      if (activeRef.current) setGenerating(false);
    }
  }

  async function download(report) {
    try {
      await downloadReport(report);
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  const selectedRange = getReportDateRange(period, form);

  return (
    <section className="min-w-0">
      <header className="flex items-start gap-4">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-brand-100 bg-brand-50 text-brand-800">
          <LineIcon name="chart" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-widest text-brand-800">OPD reporting</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-ink">Reports</h1>
          <p className="mt-2 text-sm leading-6 text-ink-soft">Create and download OPD reports as Excel or PDF files.</p>
        </div>
      </header>
      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <form onSubmit={submitReport} className="mt-6 rounded-2xl border border-hairline bg-white p-5">
        <div className={`grid gap-4 sm:grid-cols-2 ${form.type === "PAYMENTS" ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
          <label className="text-sm font-medium text-ink">
            Report type
            <SearchableSelect value={form.type} onChange={(event) => setForm((current) => ({ ...current, type: event.target.value }))} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2">
              <option value="APPOINTMENTS">Appointments</option>
              <option value="QUEUE">Queue</option>
              <option value="PAYMENTS">Payments</option>
              <option value="DOCTOR_SCHEDULES">Doctor schedules</option>
              <option value="PATIENT_VISITS">Completed patient visits</option>
            </SearchableSelect>
          </label>
          <label className="text-sm font-medium text-ink">
            Format
            <SearchableSelect value={form.format} onChange={(event) => setForm((current) => ({ ...current, format: event.target.value }))} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2">
              <option value="XLSX">Excel (.xlsx)</option>
              <option value="PDF">PDF (printable)</option>
            </SearchableSelect>
          </label>
          {form.type === "PAYMENTS" ? (
            <label className="text-sm font-medium text-ink">
              Payment method
              <SearchableSelect
                aria-label="Payment method"
                value={form.channel}
                onChange={(event) => setForm((current) => ({ ...current, channel: event.target.value }))}
                className="mt-1 w-full rounded-xl border border-hairline px-3 py-2"
              >
                <option value="ALL">All payment methods</option>
                <option value="CASH">Cash</option>
                <option value="ONLINE">Online</option>
              </SearchableSelect>
            </label>
          ) : null}
          {form.type === "DOCTOR_SCHEDULES" ? (
            <p className="self-end text-sm text-ink-soft">
              Doctor schedules repeat each week, so dates do not apply to this report.
            </p>
          ) : (
            <label className="text-sm font-medium text-ink">
              Time period
              <SearchableSelect
                value={period}
                onChange={(event) => setPeriod(event.target.value)}
                className="mt-1 w-full rounded-xl border border-hairline px-3 py-2"
              >
                <option value="ALL">All dates</option>
                <option value="THIS_DAY">This day</option>
                <option value="THIS_WEEK">This week</option>
                <option value="THIS_MONTH">This month</option>
                <option value="CUSTOM">Custom range</option>
              </SearchableSelect>
            </label>
          )}
        </div>
        {form.type !== "DOCTOR_SCHEDULES" && period === "CUSTOM" ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-sm font-medium text-ink">
              Date from
              <input
                type="date"
                required
                max={form.dateTo || undefined}
                value={form.dateFrom}
                onChange={(event) =>
                  setForm((current) => ({ ...current, dateFrom: event.target.value }))
                }
                className="mt-1 w-full rounded-xl border border-hairline px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium text-ink">
              Date to
              <input
                type="date"
                required
                min={form.dateFrom || undefined}
                value={form.dateTo}
                onChange={(event) =>
                  setForm((current) => ({ ...current, dateTo: event.target.value }))
                }
                className="mt-1 w-full rounded-xl border border-hairline px-3 py-2"
              />
            </label>
          </div>
        ) : null}
        {form.type === "PAYMENTS" ? (
          <p className="mt-3 text-sm text-ink-soft">
            Payment reports use the date each record was created, including unpaid balances and medical requests.
          </p>
        ) : null}
        {form.type !== "DOCTOR_SCHEDULES" &&
        selectedRange.dateFrom &&
        selectedRange.dateTo ? (
          <p className="mt-3 text-sm text-ink-soft" aria-live="polite">
            Report covers {formatLongDate(selectedRange.dateFrom)} through{" "}
            {formatLongDate(selectedRange.dateTo)}.
          </p>
        ) : null}
        <button disabled={generating || mutationBusy} className="mt-5 rounded-xl bg-brand-700 px-4 py-2 font-semibold text-white disabled:opacity-50">
          {offline ? (generating ? "Saving..." : "Save report request") : (generating ? "Generating..." : "Generate report")}
        </button>
      </form>

      {pendingReports.length ? (
        <section className="mt-6 rounded-xl border border-hairline bg-white p-5" aria-label="Saved report requests">
          <h2 className="font-semibold text-ink">Saved report requests</h2>
          <p className="mt-1 text-sm text-ink-soft">Reports are generated automatically when the app reconnects.</p>
          <ul className="mt-3 divide-y divide-hairline">
            {pendingReports.map((report) => (
              <li key={report.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-sm">
                <span className="font-medium text-ink">
                  {reportTypeOptions.find((option) => option.value === report.type)?.label ?? "Report"} · {report.format === "XLSX" ? "Excel" : "PDF"}
                  {report.dateFrom && report.dateTo ? ` · ${formatLongDate(report.dateFrom)} – ${formatLongDate(report.dateTo)}` : ""}
                  {report.type === "PAYMENTS" && report.channel !== "ALL" ? ` · ${report.channel === "CASH" ? "Cash" : "Online"}` : ""}
                </span>
                <span className={report.state === "CONFLICT" ? "text-red-700" : "text-ink-soft"}>
                  {report.state === "CONFLICT"
                    ? report.error || "Needs review"
                    : syncing ? "Synchronizing" : offline ? "Waiting for connection" : "Waiting to sync"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="mt-6 overflow-hidden rounded-xl border border-hairline bg-white">
        <div className="flex flex-col gap-4 border-b border-hairline p-5 sm:px-6 xl:flex-row xl:flex-wrap xl:items-center xl:justify-between">
          <div className="flex w-fit shrink-0 gap-1 rounded-xl bg-canvas-soft p-1" role="group" aria-label="Report view">
            {[
              { label: "Active", value: "ACTIVE" },
              { label: "Archived", value: "ARCHIVED" },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={view === option.value}
                data-view-tab
                disabled={mutationBusy}
                onClick={() => changeView(option.value)}
                className={`rounded-lg px-4 py-2.5 text-sm font-medium transition disabled:opacity-50 ${view === option.value ? "bg-white text-brand-900 shadow-sm" : "text-ink-soft hover:text-ink"}`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <div className="flex min-w-0 flex-wrap items-end gap-3">
            <label className="min-w-0 flex-1 text-sm font-medium text-ink sm:flex-none">
              Filter by type
              <SearchableSelect
                value={listFilters.type}
                disabled={mutationBusy}
                onChange={(event) => changeListFilter("type", event.target.value)}
                className="aesthetic-input mt-1 w-full sm:w-52"
              >
                <option value="ALL">All types</option>
                {reportTypeOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </SearchableSelect>
            </label>
            <label className="min-w-0 flex-1 text-sm font-medium text-ink sm:flex-none">
              Filter by format
              <SearchableSelect
                value={listFilters.format}
                disabled={mutationBusy}
                onChange={(event) => changeListFilter("format", event.target.value)}
                className="aesthetic-input mt-1 w-full sm:w-40"
              >
                <option value="ALL">All formats</option>
                <option value="XLSX">Excel (.xlsx)</option>
                <option value="PDF">PDF</option>
              </SearchableSelect>
            </label>
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <button
                type="button"
                aria-label={view === "ARCHIVED" ? "Restore selected" : "Archive"}
                className="quiet-action inline-flex shrink-0 items-center justify-center gap-2 px-3 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-50"
                disabled={loading || generating || mutationBusy || !selectedReports.size}
                onClick={() => openDialog(view === "ARCHIVED" ? "restore" : "archive")}
              >
                <LineIcon name="archive" className="h-4 w-4" />
                <span className="sm:hidden">{view === "ARCHIVED" ? "Restore" : "Archive"}</span>
                <span className="hidden sm:inline">{view === "ARCHIVED" ? "Restore selected" : "Archive"}</span>
              </button>
              <button
                type="button"
                className="quiet-action inline-flex shrink-0 items-center justify-center gap-2 px-3 py-2.5 text-sm text-danger-700 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={loading || generating || mutationBusy || !selectedReports.size}
                onClick={() => openDialog("delete")}
              >
                <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M9 3h6l1 4H8l1-4ZM6 7l1 14h10l1-14M10 11v6M14 11v6" /></svg>
                Delete
              </button>
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table aria-label="Generated reports" aria-busy={loading} className="min-w-full text-left text-sm">
            <thead className="bg-canvas-soft/70">
              <tr>
                <th className="w-10 px-4 py-3">
                  <input
                    ref={pageSelectionRef}
                    type="checkbox"
                    aria-label="Select all reports on this page"
                    checked={pageAllSelected}
                    onChange={togglePageSelection}
                    disabled={loading || mutationBusy || !selectableReports.length}
                    className="h-4 w-4 accent-[var(--color-brand-700)]"
                  />
                </th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Format</th>
                <th className="px-4 py-3">Created</th>
                {view === "ARCHIVED" ? <th className="px-4 py-3">Archived on</th> : null}
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">File</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr className="border-t border-hairline">
                  <td className="px-4 py-6 text-center text-ink-soft" colSpan={view === "ARCHIVED" ? 7 : 6}>Loading reports...</td>
                </tr>
              ) : reports.length === 0 ? (
                <tr className="border-t border-hairline">
                  <td className="px-4 py-6 text-center text-ink-soft" colSpan={view === "ARCHIVED" ? 7 : 6}>
                    {error
                      ? "Reports could not be loaded. Try refreshing the page."
                      : listFilters.type === "ALL" && listFilters.format === "ALL"
                      ? view === "ARCHIVED" ? "No archived reports." : "No reports generated yet."
                      : "No reports match this filter."}
                  </td>
                </tr>
              ) : null}
              {!loading ? reports.map((report) => (
                <tr key={report.id} className={`border-t border-hairline transition ${selectedReports.has(report.id) ? "bg-brand-50/60" : "hover:bg-canvas-soft/60"}`}>
                  <td className="px-4 py-3">
                    {canSelectReport(report, view) ? (
                      <input
                        type="checkbox"
                        aria-label={`Select ${reportLabel(report)}`}
                        checked={selectedReports.has(report.id)}
                        disabled={loading || mutationBusy}
                        onChange={() => toggleSelection(report)}
                        className="h-4 w-4 accent-[var(--color-brand-700)]"
                      />
                    ) : null}
                  </td>
                  <td className="px-4 py-3 font-medium">
                    {report.type.replaceAll("_", " ")}
                    {report.type === "PAYMENTS" && ["CASH", "ONLINE"].includes(report.filters?.channel) ? (
                      <p className="mt-1 text-xs font-normal text-ink-soft">
                        {report.filters.channel === "CASH" ? "Cash only" : "Online only"}
                      </p>
                    ) : null}
                  </td>
                  {/* Plain text, not a badge: statusTone is the vocabulary for
                      status, and a file format is not one. */}
                  <td className="px-4 py-3 text-ink-soft">{report.format}</td>
                  <td className="px-4 py-3 text-ink-soft">{new Date(report.createdAt).toLocaleString()}</td>
                  {view === "ARCHIVED" ? <td className="px-4 py-3 text-ink-soft">{report.archivedAt ? new Date(report.archivedAt).toLocaleString() : "-"}</td> : null}
                  <td className="px-4 py-3">{report.status}</td>
                  <td className="px-4 py-3">
                    {report.status === "READY" ? (
                      <button type="button" onClick={() => download(report)} className="font-semibold text-brand-700 hover:underline">Download {report.format}</button>
                    ) : <span className="text-danger-600">{report.errorMessage ?? "-"}</span>}
                  </td>
                </tr>
              )) : null}
            </tbody>
          </table>
        </div>
        <div className="border-t border-hairline px-5 py-3 sm:px-6">
          <p className="mb-3 text-sm font-medium text-ink-soft">
            {loading ? "Loading reports" : `${reports.length} ${view === "ARCHIVED" ? "archived" : "generated"} reports on this page`}
          </p>
          <Pager
            page={cursorHistory.length + 1}
            hasPrevious={cursorHistory.length > 0 && !loading && !mutationBusy}
            hasNext={Boolean(nextCursor) && !loading && !mutationBusy}
            onPrevious={() => {
              if (loading || mutationBusyRef.current || !cursorHistory.length) return;
              clearListForChange();
              const history = cursorHistory.slice(0, -1);
              setCursor(cursorHistory.at(-1) ?? null);
              setCursorHistory(history);
            }}
            onNext={() => {
              if (loading || mutationBusyRef.current || !nextCursor) return;
              clearListForChange();
              setCursorHistory((history) => [...history, cursor]);
              setCursor(nextCursor);
            }}
            itemName="reports"
          />
        </div>
      </div>
      <ConfirmDialog
        open={Boolean(dialog)}
        title={dialog ? `${dialog.action === "archive" ? "Archive" : dialog.action === "restore" ? "Restore" : "Delete"} ${dialog.targets.length === 1 ? "report" : `these ${dialog.targets.length} reports`}?` : ""}
        description={dialog?.action === "delete"
          ? "Permanently delete the selected generated report copies? This cannot be undone. Patient records and billing data will remain."
          : dialog?.action === "restore"
            ? "The selected reports will appear in the Active view again."
            : "The selected reports will move to the Archived view. You can restore or download them there."}
        confirmLabel={dialog ? `${dialog.action === "archive" ? "Archive" : dialog.action === "restore" ? "Restore" : "Delete"} ${dialog.targets.length === 1 ? "report" : `${dialog.targets.length} reports`}` : "Confirm"}
        tone={dialog?.action === "delete" ? "danger" : "default"}
        busy={mutationBusy || loading}
        error={mutationError ? (
          <span
            role="region"
            aria-label="Report action errors"
            tabIndex={0}
            className="block max-h-[min(32vh,12rem)] overflow-y-auto overscroll-contain whitespace-pre-line [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
          >
            {mutationError}
          </span>
        ) : ""}
        onConfirm={confirmMutation}
        onCancel={() => {
          if (mutationBusyRef.current || loading) return;
          setDialog(null);
          setMutationError("");
        }}
      />
    </section>
  );
}
