import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pager } from "../../components/common/Pager.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import { formatLongDate, getLocalDateText } from "../../utils/date.js";
import { getReportDateRange } from "../../utils/reportPeriod.js";
import {
  downloadReport,
  generateReport,
  getReportsPage,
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
  format: "CSV",
  dateFrom: "",
  dateTo: "",
};

export function StaffReportsPage() {
  const [reports, setReports] = useState([]);
  const [listFilters, setListFilters] = useState({ type: "ALL", format: "ALL" });
  const [cursor, setCursor] = useState(null);
  const [cursorHistory, setCursorHistory] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const requestId = useRef(0);
  const [form, setForm] = useState(emptyForm);
  const [period, setPeriod] = useState("ALL");
  const [day, setDay] = useState(() => getLocalDateText());
  const [month, setMonth] = useState(() => getLocalDateText().slice(0, 7));
  const [generating, setGenerating] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadReports = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    try {
      const page = await getReportsPage({
        ...(listFilters.type !== "ALL" ? { type: listFilters.type } : {}),
        ...(listFilters.format !== "ALL" ? { format: listFilters.format } : {}),
        ...(cursor ? { cursor } : {}),
        limit: 10,
      });
      if (currentRequest !== requestId.current) return;
      setReports(page.reports);
      setNextCursor(page.nextCursor);
      setError("");
    } catch (requestError) {
      if (currentRequest === requestId.current) {
        setReports([]);
        setNextCursor(null);
        setError(getApiError(requestError));
      }
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [cursor, listFilters.format, listFilters.type]);

  function changeListFilter(name, value) {
    setListFilters((current) => ({ ...current, [name]: value }));
    setCursor(null);
    setCursorHistory([]);
  }

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  useRealtimeRefresh(loadReports);

  async function submitReport(event) {
    event.preventDefault();
    setGenerating(true);
    setError("");
    try {
      const dateRange =
        form.type === "DOCTOR_SCHEDULES"
          ? { dateFrom: "", dateTo: "" }
          : getReportDateRange(period, { day, month, ...form });
      await generateReport({ ...form, ...dateRange });
      setMessage("Report generated successfully.");
      setCursor(null);
      setCursorHistory([]);
      if (cursor === null) await loadReports();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setGenerating(false);
    }
  }

  async function download(report) {
    try {
      await downloadReport(report);
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  const selectedRange = getReportDateRange(period, { day, month, ...form });

  return (
    <section>
      <div className="staff-hero-card">
        <p className="text-sm font-semibold text-(--hero-eyebrow)">
          OPD staff
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Reports
        </h1>
        <p className="mt-2 text-(--hero-body)">
          Generate downloadable reports for OPD operations, as a spreadsheet
          file or as a printable PDF.
        </p>
      </div>
      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <form onSubmit={submitReport} className="mt-6 rounded-2xl border border-hairline bg-white p-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
              <option value="CSV">CSV (spreadsheet)</option>
              <option value="PDF">PDF (printable)</option>
            </SearchableSelect>
          </label>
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
                <option value="DAILY">Daily (one day)</option>
                <option value="WEEKLY">Weekly (Monday–Sunday)</option>
                <option value="MONTHLY">Monthly</option>
                <option value="CUSTOM">Custom range</option>
              </SearchableSelect>
            </label>
          )}
        </div>
        {form.type !== "DOCTOR_SCHEDULES" && period !== "ALL" ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {period === "DAILY" || period === "WEEKLY" ? (
              <label className="text-sm font-medium text-ink">
                {period === "DAILY" ? "Day" : "Week containing"}
                <input
                  type="date"
                  required
                  value={day}
                  onChange={(event) => setDay(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-hairline px-3 py-2"
                />
              </label>
            ) : null}
            {period === "MONTHLY" ? (
              <label className="text-sm font-medium text-ink">
                Month
                <input
                  type="month"
                  required
                  value={month}
                  onChange={(event) => setMonth(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-hairline px-3 py-2"
                />
              </label>
            ) : null}
            {period === "CUSTOM" ? (
              <>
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
              </>
            ) : null}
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
        <button disabled={generating} className="mt-5 rounded-xl bg-brand-700 px-4 py-2 font-semibold text-white disabled:opacity-50">
          {generating ? "Generating..." : "Generate report"}
        </button>
      </form>

      <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap gap-3">
          <label className="text-sm font-medium text-ink">
            Filter by type
            <SearchableSelect
              value={listFilters.type}
              onChange={(event) => changeListFilter("type", event.target.value)}
              className="mt-1 block rounded-xl border border-hairline px-3 py-2"
            >
              <option value="ALL">All types</option>
              {reportTypeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </SearchableSelect>
          </label>
          <label className="text-sm font-medium text-ink">
            Filter by format
            <SearchableSelect
              value={listFilters.format}
              onChange={(event) => changeListFilter("format", event.target.value)}
              className="mt-1 block rounded-xl border border-hairline px-3 py-2"
            >
              <option value="ALL">All formats</option>
              <option value="CSV">CSV</option>
              <option value="PDF">PDF</option>
            </SearchableSelect>
          </label>
        </div>
        <p className="text-sm font-medium text-ink-soft">
          {loading ? "Loading reports" : `Showing ${reports.length} generated reports on page ${cursorHistory.length + 1}`}
        </p>
      </div>

      <div className="mt-3 overflow-x-auto rounded-2xl border border-hairline bg-white">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-canvas-soft">
            <tr>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Format</th>
              <th className="px-4 py-3">Created</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">File</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr className="border-t border-hairline">
                <td className="px-4 py-6 text-center text-ink-soft" colSpan={5}>Loading reports...</td>
              </tr>
            ) : reports.length === 0 ? (
              <tr className="border-t border-hairline">
                <td className="px-4 py-6 text-center text-ink-soft" colSpan={5}>
                  {error
                    ? "Reports could not be loaded. Try refreshing the page."
                    : listFilters.type === "ALL" && listFilters.format === "ALL"
                    ? "No reports generated yet."
                    : "No reports match this filter."}
                </td>
              </tr>
            ) : null}
            {!loading ? reports.map((report) => (
              <tr key={report.id} className="border-t border-hairline">
                <td className="px-4 py-3 font-medium">{report.type.replaceAll("_", " ")}</td>
                {/* Plain text, not a badge: statusTone is the vocabulary for
                    status, and a file format is not one. */}
                <td className="px-4 py-3 text-ink-soft">{report.format}</td>
                <td className="px-4 py-3 text-ink-soft">{new Date(report.createdAt).toLocaleString()}</td>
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
      <Pager
        className="mt-4"
        page={cursorHistory.length + 1}
        hasPrevious={cursorHistory.length > 0 && !loading}
        hasNext={Boolean(nextCursor) && !loading}
        onPrevious={() => {
          const history = cursorHistory.slice(0, -1);
          setCursor(cursorHistory.at(-1) ?? null);
          setCursorHistory(history);
        }}
        onNext={() => {
          setCursorHistory((history) => [...history, cursor]);
          setCursor(nextCursor);
        }}
        itemName="reports"
      />
    </section>
  );
}
