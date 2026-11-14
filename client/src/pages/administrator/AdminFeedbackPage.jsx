import { useCallback, useEffect, useRef, useState } from "react";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { Pager } from "../../components/common/Pager.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { FeedbackStars } from "../../components/feedback/FeedbackStars.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getAdminFeedback, moderatePatientFeedback } from "../../services/feedbackService.js";
import { getApiError } from "../../services/api.js";

const states = { PENDING_REVIEW: "Pending review", REVIEWED_PRIVATE: "Reviewed privately", PUBLISHED: "Published", HIDDEN: "Hidden" };
const date = value => new Date(value).toLocaleDateString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric" });

export function AdminFeedbackPage() {
  const [filters, setFilters] = useState({ status: "", rating: "", bookingPath: "", dateFrom: "", dateTo: "" });
  const [query, setQuery] = useState({ page: 1 });
  const [result, setResult] = useState(null);
  const [selected, setSelected] = useState(null);
  const [status, setStatus] = useState("REVIEWED_PRIVATE");
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const requestRef = useRef(0);
  const actionRef = useRef(false);
  const load = useCallback(async () => {
    const request = ++requestRef.current;
    try {
      const data = await getAdminFeedback(query);
      if (request === requestRef.current) setResult(data);
    } catch (requestError) { if (request === requestRef.current) setError(getApiError(requestError)); }
    finally { if (request === requestRef.current) setLoading(false); }
  }, [query]);
  useEffect(() => { setLoading(true); void load(); }, [load]);
  useRealtimeRefresh(load);

  function open(row) {
    setSelected(row);
    setStatus(row.status === "PENDING_REVIEW" ? "REVIEWED_PRIVATE" : row.status);
    setNote(row.moderationNote ?? "");
    setChecked(false);
    setConflict(false);
    setError("");
    setMessage("");
  }
  async function reloadSelected() {
    if (actionRef.current) return;
    actionRef.current = true;
    setBusy(true);
    try {
      const data = await getAdminFeedback({ id: selected.id });
      if (!data.feedback[0]) throw new Error("Feedback is unavailable.");
      setSelected(data.feedback[0]);
      setConflict(false);
      setChecked(false);
      setError("");
    } catch (requestError) { setError(getApiError(requestError)); }
    finally { actionRef.current = false; setBusy(false); }
  }
  async function save(event) {
    event.preventDefault();
    if (actionRef.current) return;
    actionRef.current = true;
    setBusy(true);
    setError("");
    try {
      await moderatePatientFeedback(selected.id, { status, moderationNote: note, revision: selected.revision });
      setSelected(null);
      setMessage("Feedback review saved.");
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
      setConflict(requestError.response?.status === 409);
    } finally { actionRef.current = false; setBusy(false); }
  }

  return <section>
    <PageHeader icon="clipboard" eyebrow="Administrator" title="Patient feedback" description="Review patient experiences with e-OPD online booking." />
    {error && !selected ? <div role="alert" className="status-error">{error}</div> : null}
    {message ? <div role="status" className="status-success">{message}</div> : null}
    <div className="mt-6 grid gap-3 sm:grid-cols-3">
      {[['Responses', result?.summary.count ?? 0], ['Internal average', result?.summary.average == null ? '—' : `${result.summary.average} / 5`], ['Pending review', result?.summary.states.PENDING_REVIEW ?? 0]].map(([label, value]) =>
        <div key={label} className="rounded-xl border border-hairline bg-white p-5"><p className="text-sm text-ink-soft">{label}</p><p className="mt-2 text-2xl font-semibold text-ink">{value}</p></div>)}
    </div>
    <p className="mt-2 text-xs text-ink-soft">Statistics reflect the current filters and include private responses.</p>
    <form onSubmit={event => { event.preventDefault(); setError(""); setQuery({ ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)), page: 1 }); }}
      className="mt-5 grid gap-3 rounded-xl border border-hairline bg-white p-4 sm:grid-cols-2 xl:grid-cols-6">
      <label className="text-sm">Review state<select className="aesthetic-input mt-1 w-full" value={filters.status} onChange={e => setFilters({ ...filters, status: e.target.value })}><option value="">All states</option>{Object.entries(states).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="text-sm">Rating<select className="aesthetic-input mt-1 w-full" value={filters.rating} onChange={e => setFilters({ ...filters, rating: e.target.value })}><option value="">All ratings</option>{[5, 4, 3, 2, 1].map(n => <option key={n} value={n}>{n} stars</option>)}</select></label>
      <label className="text-sm">Booking method<select className="aesthetic-input mt-1 w-full" value={filters.bookingPath} onChange={e => setFilters({ ...filters, bookingPath: e.target.value })}><option value="">Both methods</option><option value="APPOINTMENT">By appointment</option><option value="SCHEDULE">By schedule</option></select></label>
      <label className="text-sm">From<input className="aesthetic-input mt-1 w-full" type="date" value={filters.dateFrom} max={filters.dateTo || undefined} onChange={e => setFilters({ ...filters, dateFrom: e.target.value })} /></label>
      <label className="text-sm">Through<input className="aesthetic-input mt-1 w-full" type="date" value={filters.dateTo} min={filters.dateFrom || undefined} onChange={e => setFilters({ ...filters, dateTo: e.target.value })} /></label>
      <button className="primary-action self-end" type="submit">Apply filters</button>
    </form>
    <div className="mt-5 overflow-hidden rounded-xl border border-hairline bg-white">
      <div className="hidden grid-cols-[9rem_minmax(0,1fr)_8rem_12rem_5rem] gap-4 border-b border-hairline p-4 text-xs font-semibold text-ink-soft lg:grid"><span>Submitted</span><span>Patient</span><span>Rating</span><span>Review state</span><span>Action</span></div>
      {loading ? <p className="p-8 text-center text-ink-soft">Loading feedback...</p> : !result?.feedback.length ? <p className="p-8 text-center text-ink-soft">No feedback matches these filters.</p> : result.feedback.map(row => <article key={row.id} className="grid items-center gap-4 border-b border-hairline p-4 lg:grid-cols-[9rem_minmax(0,1fr)_8rem_12rem_5rem]">
        <p className="text-sm text-ink-soft">{date(row.createdAt)}</p>
        <div className="min-w-0"><p className="break-words font-semibold text-ink">{[row.patient.firstName, row.patient.middleName, row.patient.lastName, row.patient.suffix].filter(Boolean).join(" ")}</p><p className="mt-1 text-xs text-ink-soft">{row.appointment.bookingPath === "SCHEDULE" ? "By schedule" : "By appointment"}</p></div>
        <FeedbackStars value={row.rating} /><StatusBadge kind="feedback" status={row.status} />
        <button type="button" className="quiet-action" onClick={() => open(row)}>Review</button>
      </article>)}
      <Pager page={query.page} pageCount={Math.max(1, Math.ceil((result?.total ?? 0) / 10))} hasPrevious={!loading && query.page > 1} hasNext={!loading && query.page * 10 < (result?.total ?? 0)}
        onPrevious={() => setQuery({ ...query, page: query.page - 1 })} onNext={() => setQuery({ ...query, page: query.page + 1 })} itemName="patient feedback" className="p-4" />
    </div>
    <FormDialog open={Boolean(selected)} title="Review patient feedback" onClose={() => { if (!busy) { setSelected(null); setError(""); } }} closeDisabled={busy} scrollBody>
      {selected ? <form onSubmit={save}>
        {error ? <p role="alert" className="mb-4 text-sm text-danger-700">{error}</p> : null}
        <FeedbackStars value={selected.rating} />
        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-ink">{selected.comment || "No comment provided."}</p>
        <p className="mt-3 text-xs text-ink-soft">Visit: {date(selected.appointment.appointmentDate)} · {selected.appointment.bookingPath === "SCHEDULE" ? "By schedule" : "By appointment"}</p>
        {selected.reviewedAt ? <p className="mt-2 text-xs text-ink-soft">Last reviewed {date(selected.reviewedAt)} by {selected.reviewedBy?.email || "administrator"}.</p> : null}
        <label className="mt-5 block text-sm font-semibold">Review decision<select aria-label="Review decision" value={status} onChange={e => { setStatus(e.target.value); setChecked(false); }} disabled={busy} className="aesthetic-input mt-2 w-full">
          <option value="REVIEWED_PRIVATE">Reviewed privately</option><option value="PUBLISHED">Publish</option><option value="HIDDEN">Hide from public view</option>
        </select></label>
        <label className="mt-4 block text-sm font-semibold">Internal note (optional)
          <textarea value={note} onChange={e => setNote(e.target.value)} maxLength={1000} rows={3} disabled={busy} className="aesthetic-input mt-2 w-full" /></label>
        <p className="mt-2 text-xs leading-5 text-ink-soft">Use moderation for privacy, abuse, or spam. A low rating is not a reason to withhold feedback. Original patient comments cannot be edited.</p>
        {status === "PUBLISHED" ? <label className="mt-4 flex items-start gap-3 text-sm leading-6"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} required disabled={busy} className="mt-1" />I checked this feedback for personal or medical information and it is suitable for public display.</label> : null}
        <div className="mt-5 flex flex-wrap justify-end gap-3">{conflict ? <button type="button" onClick={reloadSelected} disabled={busy} className="quiet-action">Reload current status</button> : null}
          <button type="submit" className="primary-action disabled:opacity-50" disabled={busy || conflict || (status === "PUBLISHED" && !checked)}>{busy ? "Saving..." : "Save review"}</button></div>
      </form> : null}
    </FormDialog>
  </section>;
}
