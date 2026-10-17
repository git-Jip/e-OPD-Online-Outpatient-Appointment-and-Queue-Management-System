import { useEffect, useState } from "react";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import {
  downloadReport,
  generateReport,
  getReports,
} from "../../services/operationsService.js";

const emptyForm = {
  type: "APPOINTMENTS",
  format: "CSV",
  dateFrom: "",
  dateTo: "",
};

export function StaffReportsPage() {
  const [reports, setReports] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [generating, setGenerating] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function loadReports() {
    try {
      setReports(await getReports());
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  useEffect(() => {
    loadReports();
  }, []);

  useRealtimeRefresh(loadReports);

  async function submitReport(event) {
    event.preventDefault();
    setGenerating(true);
    setError("");
    try {
      await generateReport(form);
      setMessage("Report generated successfully.");
      await loadReports();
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
          Generate downloadable CSV or printable PDF reports for OPD operations.
        </p>
      </div>
      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <form onSubmit={submitReport} className="mt-6 rounded-2xl border border-hairline bg-white p-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm font-medium text-ink">
            Report type
            <select value={form.type} onChange={(event) => setForm((current) => ({ ...current, type: event.target.value }))} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2">
              <option value="APPOINTMENTS">Appointments</option>
              <option value="QUEUE">Queue</option>
              <option value="PAYMENTS">Payments</option>
              <option value="DOCTOR_SCHEDULES">Doctor schedules</option>
              <option value="PATIENT_VISITS">Completed patient visits</option>
            </select>
          </label>
          <label className="text-sm font-medium text-ink">
            Format
            <select value={form.format} onChange={(event) => setForm((current) => ({ ...current, format: event.target.value }))} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2">
              <option value="CSV">CSV (spreadsheet)</option>
              <option value="PDF">PDF (printable)</option>
            </select>
          </label>
          <label className="text-sm font-medium text-ink">
            Date from
            <input type="date" value={form.dateFrom} onChange={(event) => setForm((current) => ({ ...current, dateFrom: event.target.value }))} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2" />
          </label>
          <label className="text-sm font-medium text-ink">
            Date to
            <input type="date" value={form.dateTo} onChange={(event) => setForm((current) => ({ ...current, dateTo: event.target.value }))} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2" />
          </label>
        </div>
        <button disabled={generating} className="mt-5 rounded-xl bg-brand-700 px-4 py-2 font-semibold text-white disabled:opacity-50">
          {generating ? "Generating..." : "Generate report"}
        </button>
      </form>

      <div className="mt-6 overflow-x-auto rounded-2xl border border-hairline bg-white">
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
            {reports.map((report) => (
              <tr key={report.id} className="border-t border-hairline">
                <td className="px-4 py-3 font-medium">{report.type.replaceAll("_", " ")}</td>
                <td className="px-4 py-3 text-ink-soft">{report.format}</td>
                <td className="px-4 py-3 text-ink-soft">{new Date(report.createdAt).toLocaleString()}</td>
                <td className="px-4 py-3">{report.status}</td>
                <td className="px-4 py-3">
                  {report.status === "READY" ? (
                    <button type="button" onClick={() => download(report)} className="font-semibold text-brand-700 hover:underline">Download {report.format}</button>
                  ) : <span className="text-danger-600">{report.errorMessage ?? "-"}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
