import { useEffect, useRef, useState } from "react";
import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { Pager } from "../../components/common/Pager.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { usePwaOfflineStatus } from "../../hooks/usePwaOfflineStatus.js";
import { isPwaOfflineMode } from "../../services/pwaOffline/index.js";
import { getApiError } from "../../services/api.js";
import { downloadReportPreview, generateReport } from "../../services/operationsService.js";
import { formatLongDate } from "../../utils/date.js";
import { getReportDateRange } from "../../utils/reportPeriod.js";
import { money } from "../../utils/money.js";

const reportTypeOptions = [
  { label: "Appointments", value: "APPOINTMENTS" },
  { label: "Queue", value: "QUEUE" },
  { label: "Payments", value: "PAYMENTS" },
  { label: "Doctor schedules", value: "DOCTOR_SCHEDULES" },
];
const pageSize = 25;
const reportLabel = type => reportTypeOptions.find(option => option.value === type)?.label ?? "Report";
const displayCell = (header, value) => ["due", "paid"].includes(header.key) ? money(Number(value)) : value ?? "—";
const rangeLabel = report => {
  if (report.type === "DOCTOR_SCHEDULES") return "Weekly schedules";
  const { dateFrom, dateTo } = report.filters;
  if (dateFrom && dateTo) return `${dateFrom} to ${dateTo}`;
  if (dateFrom) return `From ${dateFrom}`;
  if (dateTo) return `Up to ${dateTo}`;
  return "All dates";
};

export function StaffReportsPage() {
  usePwaOfflineStatus();
  const offline = isPwaOfflineMode();
  const [form, setForm] = useState({ type: "APPOINTMENTS", dateFrom: "", dateTo: "", channel: "ALL" });
  const [period, setPeriod] = useState("ALL");
  const [report, setReport] = useState(null);
  const [page, setPage] = useState(1);
  const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState("");
  const [error, setError] = useState("");
  const active = useRef(false);
  const busy = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const locked = generating || Boolean(exporting);
  const selectedRange = getReportDateRange(period, form);

  function updateForm(name, value) {
    setForm(current => ({ ...current, [name]: value }));
    setReport(null);
    setPage(1);
    setError("");
  }

  async function submitReport(event) {
    event.preventDefault();
    if (busy.current || offline) return;
    busy.current = true;
    setGenerating(true);
    setReport(null);
    setError("");
    try {
      const range = form.type === "DOCTOR_SCHEDULES" ? {} : getReportDateRange(period, form);
      const result = await generateReport({ type: form.type, ...range,
        ...(form.type === "PAYMENTS" ? { channel: form.channel } : {}) });
      if (active.current) { setReport(result); setPage(1); }
    } catch (requestError) {
      if (active.current) setError(getApiError(requestError));
    } finally {
      busy.current = false;
      if (active.current) setGenerating(false);
    }
  }

  async function exportReport(format) {
    if (!report || offline || busy.current) return;
    busy.current = true;
    setExporting(format);
    setError("");
    try { await downloadReportPreview(report, format); }
    catch (requestError) { if (active.current) setError(getApiError(requestError)); }
    finally { busy.current = false; if (active.current) setExporting(""); }
  }

  const visibleRows = report?.rows.slice((page - 1) * pageSize, page * pageSize) ?? [];
  const pageCount = report ? Math.max(1, Math.ceil(report.rows.length / pageSize)) : 1;

  return (
    <section className="min-w-0 space-y-6">
      <header className="flex items-start gap-4">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-brand-100 bg-brand-50 text-brand-800"><LineIcon name="chart" /></span>
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-widest text-brand-800">OPD reporting</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-ink">Reports</h1>
          <p className="mt-2 text-sm leading-6 text-ink-soft">Preview OPD records, then download the report as PDF or Excel.</p>
        </div>
      </header>
      {error ? <div className="status-error" role="alert">{error}</div> : null}
      {offline ? <p className="rounded-xl border border-hairline bg-canvas-soft p-4 text-sm text-ink-soft">Connect to the internet to generate and download reports.</p> : null}
      <form onSubmit={submitReport} className="rounded-2xl border border-hairline bg-white p-5">
        <fieldset disabled={locked} className="min-w-0">
          <div className={`grid gap-4 ${form.type === "PAYMENTS" ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2"}`}>
            <label className="text-sm font-medium text-ink">
              Report type
              <SearchableSelect value={form.type} disabled={locked} onChange={event => updateForm("type", event.target.value)} className="aesthetic-input mt-1">
                {reportTypeOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </SearchableSelect>
            </label>
            {form.type === "PAYMENTS" ? <label className="text-sm font-medium text-ink">
              Payment method
              <SearchableSelect aria-label="Payment method" disabled={locked} value={form.channel} onChange={event => updateForm("channel", event.target.value)} className="aesthetic-input mt-1">
                <option value="ALL">All payment methods</option><option value="CASH">Cash</option><option value="ONLINE">Online</option>
              </SearchableSelect>
            </label> : null}
            {form.type === "DOCTOR_SCHEDULES" ? <p className="self-end text-sm leading-6 text-ink-soft">Doctor schedules repeat each week, so dates do not apply to this report.</p> : <label className="text-sm font-medium text-ink">
              Time period
              <SearchableSelect disabled={locked} value={period} onChange={event => { setPeriod(event.target.value); setReport(null); setPage(1); setError(""); }} className="aesthetic-input mt-1">
                <option value="ALL">All dates</option><option value="THIS_DAY">This day</option><option value="THIS_WEEK">This week</option><option value="THIS_MONTH">This month</option><option value="CUSTOM">Custom range</option>
              </SearchableSelect>
            </label>}
          </div>
          {form.type !== "DOCTOR_SCHEDULES" && period === "CUSTOM" ? <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium text-ink">Date from<input type="date" required max={form.dateTo || undefined} value={form.dateFrom} onChange={event => updateForm("dateFrom", event.target.value)} className="aesthetic-input mt-1" /></label>
            <label className="text-sm font-medium text-ink">Date to<input type="date" required min={form.dateFrom || undefined} value={form.dateTo} onChange={event => updateForm("dateTo", event.target.value)} className="aesthetic-input mt-1" /></label>
          </div> : null}
          {form.type === "PAYMENTS" ? <p className="mt-3 text-sm leading-6 text-ink-soft">Payment reports use the record creation date and include unpaid balances and medical requests.</p> : null}
          {form.type !== "DOCTOR_SCHEDULES" && selectedRange.dateFrom && selectedRange.dateTo ? <p className="mt-3 text-sm text-ink-soft">Report covers {formatLongDate(selectedRange.dateFrom)} through {formatLongDate(selectedRange.dateTo)}.</p> : null}
          <button disabled={locked || offline} className="mt-5 rounded-xl bg-brand-800 px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-900 disabled:cursor-not-allowed disabled:opacity-60">{generating ? "Generating..." : "Generate report"}</button>
        </fieldset>
      </form>

      {report ? <section className="min-w-0 overflow-hidden rounded-2xl border border-hairline bg-white" aria-label="Report preview">
        <div className="flex flex-col gap-4 border-b border-hairline p-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-800">Report preview</p>
            <h2 className="mt-1 text-xl font-semibold text-ink">{reportLabel(report.type)} report</h2>
            <p className="mt-1 text-sm leading-6 text-ink-soft">{report.rows.length} {report.rows.length === 1 ? "record" : "records"} · {rangeLabel(report)}</p>
            {report.type === "PAYMENTS" ? <p className="mt-1 text-xs leading-5 text-ink-soft">{({ ALL: "All payment methods", CASH: "Cash payments", ONLINE: "Online payments" })[report.filters.channel]}</p> : null}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button type="button" disabled={locked || offline} onClick={() => exportReport("PDF")} className="quiet-action px-4 py-2.5 text-sm">{exporting === "PDF" ? "Downloading..." : "Download PDF"}</button>
            <button type="button" disabled={locked || offline} onClick={() => exportReport("XLSX")} className="rounded-full bg-brand-800 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-900 disabled:cursor-not-allowed disabled:opacity-60">{exporting === "XLSX" ? "Downloading..." : "Download XLSX"}</button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[52rem] text-left text-sm" aria-label={`${reportLabel(report.type)} report data`}>
            <thead className="bg-canvas-soft text-xs text-ink-soft"><tr>{report.headers.map(header => <th key={header.key} scope="col" className={`whitespace-nowrap border-b border-hairline px-5 py-3 font-semibold ${header.align === "right" ? "text-right" : "text-left"}`}>{header.label}</th>)}</tr></thead>
            <tbody className="divide-y divide-hairline">{visibleRows.length ? visibleRows.map((row, index) => <tr key={index} className="hover:bg-canvas-soft/60">{report.headers.map(header => <td key={header.key} className={`px-5 py-3.5 text-ink ${header.align === "right" ? "text-right tabular-nums" : ""}`}>{displayCell(header, row[header.key])}</td>)}</tr>) : <tr><td colSpan={report.headers.length} className="px-5 py-10 text-center text-ink-soft">No records match these filters.</td></tr>}</tbody>
            <tfoot className="border-t border-hairline bg-brand-50/50 font-semibold text-ink"><tr>{report.headers.map((header, index) => <td key={header.key} className={`px-5 py-4 ${header.align === "right" ? "text-right tabular-nums" : ""}`}>{index === 0 ? report.summary.label : report.summary.values?.[header.key] !== undefined ? displayCell(header, report.summary.values[header.key]) : ""}</td>)}</tr></tfoot>
          </table>
        </div>
        <div className="space-y-3 border-t border-hairline px-5 py-4">
          <p className="text-xs leading-5 text-ink-soft">{report.rows.length ? `Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, report.rows.length)} of ${report.rows.length} records. ` : ""}Downloads include every record in this preview. Generate again to refresh the data.</p>
          {pageCount > 1 ? <Pager page={page} pageCount={pageCount} hasPrevious={page > 1} hasNext={page < pageCount} onPrevious={() => setPage(current => current - 1)} onNext={() => setPage(current => current + 1)} itemName="report rows" /> : null}
        </div>
      </section> : <div className="rounded-2xl border border-dashed border-hairline bg-canvas-soft/50 px-5 py-12 text-center" aria-live="polite">
        <p className="font-semibold text-ink">{generating ? "Preparing your report..." : "Your report will appear here"}</p>
        <p className="mt-2 text-sm leading-6 text-ink-soft">{generating ? "Getting the records for your selected filters." : "Choose a report type and time period, then select Generate report."}</p>
      </div>}
    </section>
  );
}
