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
      setMessage("CSV report generated successfully.");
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
      <div className="module-hero-card">
        <p className="text-xs font-black uppercase tracking-[0.2em] text-brand-300">
          OPD staff
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-white">
          Reports
        </h1>
        <p className="mt-2 text-slate-300">
          Generate downloadable CSV reports for OPD operations.
        </p>
      </div>
      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <form onSubmit={submitReport} className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="text-sm font-medium text-slate-700">
            Report type
            <select value={form.type} onChange={(event) => setForm((current) => ({ ...current, type: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2">
              <option value="APPOINTMENTS">Appointments</option>
              <option value="QUEUE">Queue</option>
              <option value="PAYMENTS">Payments</option>
              <option value="DOCTOR_SCHEDULES">Doctor schedules</option>
              <option value="PATIENT_VISITS">Completed patient visits</option>
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            Date from
            <input type="date" value={form.dateFrom} onChange={(event) => setForm((current) => ({ ...current, dateFrom: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Date to
            <input type="date" value={form.dateTo} onChange={(event) => setForm((current) => ({ ...current, dateTo: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
          </label>
        </div>
        <button disabled={generating} className="mt-5 rounded-xl bg-brand-700 px-4 py-2 font-semibold text-white disabled:opacity-50">
          {generating ? "Generating..." : "Generate CSV"}
        </button>
      </form>

      <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Created</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">File</th>
            </tr>
          </thead>
          <tbody>
            {reports.map((report) => (
              <tr key={report.id} className="border-t border-slate-200">
                <td className="px-4 py-3 font-medium">{report.type.replaceAll("_", " ")}</td>
                <td className="px-4 py-3 text-slate-600">{new Date(report.createdAt).toLocaleString()}</td>
                <td className="px-4 py-3">{report.status}</td>
                <td className="px-4 py-3">
                  {report.status === "READY" ? (
                    <button type="button" onClick={() => download(report)} className="font-semibold text-brand-700 hover:underline">Download CSV</button>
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
