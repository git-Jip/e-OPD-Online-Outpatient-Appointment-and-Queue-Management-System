import { useCallback, useEffect, useRef, useState } from "react";
import { Pager } from "../common/Pager.jsx";
import { StatusBadge } from "../common/StatusBadge.jsx";
import { LineIcon } from "../navigation/LineIcon.jsx";
import { AppointmentPatientButton } from "../patient/AppointmentPatientDialog.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import { getDoctorAppointments } from "../../services/doctorModuleService.js";
import { formatLongDate, getHospitalDateText } from "../../utils/date.js";

const pageSize = 10;

export function QueueHistory({ onOpenPatient }) {
  const [query, setQuery] = useState({ search: "", date: "", page: 1 });
  const [day, setDay] = useState({ visitDate: null, previousVisitDate: null, nextVisitDate: null });
  const [records, setRecords] = useState([]);
  const [pageInfo, setPageInfo] = useState({ page: 1, pageCount: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestRef = useRef(0);
  const defaultDateRef = useRef(null);

  const updateQuery = useCallback((changes) => {
    requestRef.current += 1;
    if (changes.date === "") defaultDateRef.current = null;
    setLoading(true);
    setError("");
    setQuery((current) => ({ ...current, page: 1, ...changes }));
  }, []);

  const loadHistory = useCallback(async () => {
    const requestId = ++requestRef.current;
    const date = query.date || defaultDateRef.current;
    try {
      const result = await getDoctorAppointments({
        view: "QUEUE_HISTORY_DAY", page: query.page, pageSize,
        ...(date ? { date } : {}),
        ...(query.search.trim() ? { search: query.search.trim() } : {}),
      });
      if (requestId !== requestRef.current) return;
      // Keep the initially resolved day selected while searching, paging and refreshing.
      if (!date) defaultDateRef.current = result.visitDate;
      const lastPage = Math.max(1, result.pageInfo.pageCount);
      if (query.page > lastPage) {
        updateQuery({ page: lastPage });
        return;
      }
      setDay({ visitDate: result.visitDate, previousVisitDate: result.previousVisitDate, nextVisitDate: result.nextVisitDate });
      setRecords(result.appointments);
      setPageInfo({ ...result.pageInfo, pageCount: lastPage });
      setError("");
    } catch (requestError) {
      if (requestId === requestRef.current) setError(getApiError(requestError));
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [query, updateQuery]);

  useEffect(() => {
    const initialTimer = window.setTimeout(loadHistory, 250);
    const timer = window.setInterval(loadHistory, 30000);
    return () => { requestRef.current += 1; window.clearTimeout(initialTimer); window.clearInterval(timer); };
  }, [loadHistory]);
  useRealtimeRefresh(loadHistory);

  const hasSearch = Boolean(query.search.trim());

  return (
    <section aria-label="Queue history" className="overflow-hidden rounded-xl border border-hairline bg-white">
      <div className="flex flex-col gap-4 border-b border-hairline p-5 sm:flex-row sm:items-end sm:justify-between sm:px-6">
        <div className="min-w-0 sm:w-72">
          <label htmlFor="queue-history-date" className="text-xs font-medium text-ink-soft">Visit date</label>
          <div className="mt-1.5 flex items-center gap-2">
            <button type="button" aria-label="Previous visit day" title="Previous visit day" disabled={Boolean(error) || !day.previousVisitDate} onClick={() => { if (!loading) updateQuery({ date: day.previousVisitDate }); }} className="quiet-action grid h-10 w-10 shrink-0 place-items-center p-0 disabled:cursor-not-allowed disabled:opacity-40">
              <LineIcon name="chevronLeft" className="h-4 w-4" />
            </button>
            <input id="queue-history-date" type="date" value={query.date || day.visitDate || ""} max={getHospitalDateText()} onChange={(event) => updateQuery({ date: event.target.value })} className="aesthetic-input min-w-0 w-full py-2.5 text-sm" />
            <button type="button" aria-label="Next visit day" title="Next visit day" disabled={Boolean(error) || !day.nextVisitDate} onClick={() => { if (!loading) updateQuery({ date: day.nextVisitDate }); }} className="quiet-action grid h-10 w-10 shrink-0 place-items-center p-0 disabled:cursor-not-allowed disabled:opacity-40">
              <LineIcon name="chevronRight" className="h-4 w-4" />
            </button>
          </div>
        </div>
        <label className="block w-full sm:max-w-sm">
          <span className="text-xs font-medium text-ink-soft">Patient</span>
          <span className="relative mt-1.5 block">
            <LineIcon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" />
            <input type="search" value={query.search} maxLength={100} placeholder="Search patient name" onChange={(event) => updateQuery({ search: event.target.value })} className="aesthetic-input w-full py-2.5 pl-10 text-sm" />
          </span>
        </label>
      </div>
      {error ? <div role="alert" className="m-5 rounded-lg border border-danger-200 bg-danger-50 p-4 text-sm text-danger-700">
        <p>{error}</p>
        <button type="button" onClick={() => { setLoading(true); loadHistory(); }} className="mt-2 font-semibold underline underline-offset-4">Try again</button>
      </div> : null}
      <div aria-busy={loading}>
        {!loading && !error && day.visitDate ? <h2 className="border-b border-hairline px-5 py-4 text-base font-semibold text-ink sm:px-6">{formatLongDate(day.visitDate)}</h2> : null}
        {loading ? <p role="status" className="px-6 py-16 text-center text-sm text-ink-soft">Loading queue history...</p> : error ? null : records.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-16 text-center">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-canvas-soft text-ink-soft"><LineIcon name="queue" className="h-6 w-6" /></span>
            <h2 className="mt-4 text-base font-semibold text-ink">{hasSearch ? "No matching queue visits" : day.visitDate ? "No queue visits on this date" : "No queue history yet"}</h2>
            <p className="mt-2 max-w-sm text-sm leading-6 text-ink-soft">{hasSearch ? "Try another patient name or visit date." : day.visitDate ? "Choose another visit date to see its history." : "Completed, cancelled, and missed clinic visits will appear here."}</p>
            {hasSearch ? <button type="button" onClick={() => updateQuery({ search: "" })} className="mt-4 text-sm font-semibold text-brand-800 underline underline-offset-4">Clear search</button> : null}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Past clinic queue visits</caption>
                <thead className="border-b border-hairline bg-canvas-soft/60 text-xs font-medium text-ink-soft">
                  <tr><th scope="col" className="whitespace-nowrap px-5 py-3 font-medium sm:px-6">Queue no.</th><th scope="col" className="px-4 py-3 font-medium">Patient</th><th scope="col" className="px-5 py-3 font-medium sm:px-6">Status</th></tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {records.map((record) => <tr key={record.id} className="align-top">
                    <td className="px-5 py-5 font-semibold tabular-nums text-ink sm:px-6">{record.queue?.queueNumber ?? "—"}</td>
                    <th scope="row" className="min-w-44 px-4 py-5 font-normal">
                      <AppointmentPatientButton appointment={record} onOpen={onOpenPatient} />
                      {record.patient.contactNumber ? <span className="mt-1 block text-xs text-ink-soft">{record.patient.contactNumber}</span> : null}
                      {record.reasonForVisit ? <span className="mt-2 block break-words text-xs leading-5 text-ink-soft">{record.reasonForVisit}</span> : null}
                    </th>
                    <td className="px-5 py-5 sm:px-6"><StatusBadge kind="appointment" status={record.status} className="whitespace-nowrap normal-case" /></td>
                  </tr>)}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
      <Pager page={pageInfo.page} pageCount={pageInfo.pageCount} hasPrevious={!error && pageInfo.page > 1} hasNext={!error && pageInfo.page < pageInfo.pageCount} onPrevious={() => { if (!loading) updateQuery({ page: pageInfo.page - 1 }); }} onNext={() => { if (!loading) updateQuery({ page: pageInfo.page + 1 }); }} itemName="queue history" className="border-t border-hairline px-5 py-4 sm:px-6" />
    </section>
  );
}
