import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getPublicFeedback } from "../../services/feedbackService.js";
import { FeedbackStars } from "./FeedbackStars.jsx";
import { Pager } from "../common/Pager.jsx";

export function PublicFeedback({ preview = false }) {
  const [result, setResult] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestRef = useRef(0);
  const load = useCallback(async () => {
    const request = ++requestRef.current;
    try {
      const data = await getPublicFeedback({ page, pageSize: preview ? 3 : 5 });
      if (request === requestRef.current) { setResult(data); setError(""); }
    } catch {
      if (request === requestRef.current) {
        setResult(null);
        setError("Patient feedback could not be loaded. Please try again.");
      }
    } finally { if (request === requestRef.current) setLoading(false); }
  }, [page, preview]);
  useEffect(() => {
    setLoading(true);
    void load();
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [load]);

  return <div>
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div><h2 className="text-2xl font-semibold tracking-tight text-ink">e-OPD booking experience</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-soft">Feedback from patients after a completed, fully settled online visit. Ratings describe online booking, rather than medical care.</p></div>
      {preview ? <Link to="/feedback" className="quiet-action">View all feedback</Link> : null}
    </div>
    {error ? <div role="alert" className="mt-5 rounded-xl border border-hairline p-5 text-sm text-ink-soft">{error} <button type="button" onClick={load} className="font-semibold text-brand-800 underline">Retry</button></div> : null}
    {loading ? <p className="py-8 text-sm text-ink-soft">Loading patient feedback...</p> : result?.summary.count ? <>
      <div className="mt-6 flex flex-wrap gap-8 rounded-xl border border-hairline bg-white p-5">
        <div><p className="text-3xl font-semibold text-ink">{result.summary.average.toFixed(1)} <span className="text-base text-ink-soft">/ 5</span></p>
          <p className="mt-2 text-sm text-ink-soft">{result.summary.count} published {result.summary.count === 1 ? "review" : "reviews"}</p></div>
        {!preview ? <div className="min-w-40 flex-1 space-y-1">{result.summary.distribution.map(item => <div key={item.rating} className="flex items-center gap-3 text-xs text-ink-soft"><span className="w-12 shrink-0">{item.rating} stars</span><meter min={0} max={result.summary.count} value={item.count} aria-label={`${item.rating} stars: ${item.count} reviews`} className="h-3 w-full max-w-xs" /><span>{item.count}</span></div>)}</div> : null}
      </div>
      <p className="mt-3 text-xs leading-5 text-ink-soft">Average and counts include only published reviews. Comments are reviewed for privacy, abuse, and spam. Newest submissions appear first.</p>
      <div className={`mt-5 grid gap-4 ${preview ? "md:grid-cols-3" : ""}`}>
        {result.reviews.map(review => <article key={review.id} className="min-w-0 rounded-xl border border-hairline bg-white p-5">
          <FeedbackStars value={review.rating} />
          <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-ink">{review.comment || "A rating was provided without a comment."}</p>
          <p className="mt-4 text-xs font-semibold text-ink-soft">Verified patient · {review.submittedMonth}</p>
        </article>)}
      </div>
      {!preview ? <Pager page={page} pageCount={Math.max(1, Math.ceil(result.total / 5))} hasPrevious={page > 1} hasNext={page * 5 < result.total}
        onPrevious={() => setPage(page - 1)} onNext={() => setPage(page + 1)} itemName="published feedback" className="mt-5" /> : null}
    </> : !error ? <p className="mt-6 rounded-xl border border-hairline bg-white p-6 text-sm text-ink-soft">No patient feedback has been published yet.</p> : null}
  </div>;
}
