import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getPublicFeedback } from "../../services/feedbackService.js";
import { FeedbackStars } from "./FeedbackStars.jsx";
import { Pager } from "../common/Pager.jsx";
import "./public-feedback.css";

function FeedbackPresentation({ result, loading, error, onRetry, preview, pagination }) {
  const count = result?.summary.count ?? 0;
  const Heading = preview ? "h2" : "h1";

  return (
    <div className={`landing-feedback-preview${preview ? "" : " public-feedback-full"}`}>
      <div className="landing-feedback-header">
        <div>
          <p className="public-feedback-eyebrow">{preview ? "FROM OUR PATIENTS" : "e-OPD BOOKING EXPERIENCE"}</p>
          <Heading>{preview ? "e-OPD booking experience" : "Patient feedback"}</Heading>
          <p className="landing-feedback-description">
            These ratings cover the online booking process. Patients can leave feedback after completing and settling their visits.
          </p>
        </div>
        {preview && <Link to="/feedback" className="landing-feedback-link">
          View all feedback
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 10h11m-4-4 4 4-4 4" />
          </svg>
        </Link>}
      </div>

      {loading ? (
        <p role="status" className="landing-feedback-state">Loading patient feedback…</p>
      ) : error ? (
        <div role="alert" className="landing-feedback-state">
          <p>{error}</p>
          <button type="button" onClick={onRetry}>Retry</button>
        </div>
      ) : count ? (
        <>
          <div className="landing-feedback-content">
            <div className="landing-feedback-score">
              <p className="landing-feedback-score-label">Average booking rating</p>
              <p className="landing-feedback-score-value">
                {result.summary.average.toFixed(1)} <span>out of 5</span>
              </p>
              <p className="landing-feedback-count">
                {count} published {count === 1 ? "review" : "reviews"}
              </p>
            </div>
            {!preview && (
              <div className="feedback-distribution">
                <h2>Rating breakdown</h2>
                {result.summary.distribution.map(({ rating, count: ratingCount }) => (
                  <div className="feedback-distribution-row" key={rating}>
                    <span>{rating} {rating === 1 ? "star" : "stars"}</span>
                    <meter min={0} max={count} value={ratingCount} aria-label={`${rating} ${rating === 1 ? "star" : "stars"}: ${ratingCount} reviews`} />
                    <span>{ratingCount}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="landing-feedback-reviews">
              {result.reviews.map((review) => (
                <article key={review.id} className="landing-feedback-review">
                  <FeedbackStars value={review.rating} />
                  {review.comment ? (
                    <p className="landing-feedback-comment">{review.comment}</p>
                  ) : (
                    <p className="landing-feedback-rating-only">{preview ? "Rating only" : "A rating was provided without a comment."}</p>
                  )}
                  <div className="landing-feedback-review-meta">
                    <span>Verified patient</span>
                    <p>{review.submittedMonth}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
          <p className="landing-feedback-note">
            The rating is based on published reviews. Comments are checked for privacy, abuse, and spam.
            Newest submissions appear first.
          </p>
          {pagination}
        </>
      ) : (
        <p className="landing-feedback-state">No patient feedback has been published yet.</p>
      )}
    </div>
  );
}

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

  return (
    <FeedbackPresentation
      result={result}
      loading={loading}
      error={error}
      onRetry={() => { setLoading(true); void load(); }}
      preview={preview}
      pagination={!preview && result && (result.total > 5 || page > 1) ? (
        <Pager
          page={page}
          pageCount={Math.max(1, Math.ceil(result.total / 5))}
          hasPrevious={page > 1}
          hasNext={page * 5 < result.total}
          onPrevious={() => setPage(page - 1)}
          onNext={() => setPage(page + 1)}
          itemName="published feedback"
          className="mt-5"
        />
      ) : null}
    />
  );
}
