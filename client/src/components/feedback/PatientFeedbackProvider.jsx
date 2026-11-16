import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { PatientFeedbackContext } from "../../contexts/PatientFeedbackContext.js";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { connectionRestoredEvent, isPwaConnectionAvailable } from "../../services/pwaActivity.js";
import { getApiError } from "../../services/api.js";
import { getPatientFeedback, submitPatientFeedback, dismissPatientFeedback } from "../../services/feedbackService.js";
import { FormDialog } from "../common/FormDialog.jsx";
import FeedbackRating from "../ui/rating-group.tsx";

function PatientFeedbackSession({ children }) {
  const [information, setInformation] = useState(null);
  const [visit, setVisit] = useState(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const requestRef = useRef(0);
  const actionRef = useRef(false);
  const openRef = useRef(false);
  const mountedRef = useRef(true);
  const failedDismissalRef = useRef(null);

  const load = useCallback(async () => {
    if (!isPwaConnectionAvailable() || actionRef.current) return;
    const requestId = ++requestRef.current;
    try {
      // Retry a dismissal if the connection failed without losing the dialog draft.
      if (failedDismissalRef.current) {
        try { await dismissPatientFeedback(failedDismissalRef.current); }
        catch (requestError) {
          if (![404, 409].includes(requestError.response?.status)) throw requestError;
        }
        failedDismissalRef.current = null;
      }
      const result = await getPatientFeedback();
      if (!mountedRef.current || requestId !== requestRef.current) return;
      setInformation(result);
      if (result.submitted && openRef.current) {
        openRef.current = false;
        setVisit(null);
        setMessage("Your feedback has already been received. Thank you.");
      }
    } catch { /* Eligibility is optional and must not interrupt appointments or payments. */ }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    window.addEventListener(connectionRestoredEvent, refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      mountedRef.current = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(connectionRestoredEvent, refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);
  useRealtimeRefresh(load);

  function openFeedback(target) {
    if (openRef.current || actionRef.current) return;
    openRef.current = true;
    setVisit(target);
    setError("");
    setMessage("");
  }

  useEffect(() => {
    if (!information?.invitation || information.submitted || visit) return;
    const timer = window.setInterval(() => {
      if (!isPwaConnectionAvailable() || document.visibilityState !== "visible" || openRef.current || failedDismissalRef.current) return;
      if (document.querySelector('[role="dialog"], [aria-modal="true"], [role="menu"]')) return;
      // An idle filter or profile form must not suppress an invitation forever.
      // Defer while the patient is actually working in a field or form.
      if (document.activeElement?.matches('input, textarea, select, [contenteditable="true"]') ||
          document.activeElement?.closest("form")) return;
      openFeedback(information.invitation);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [information, visit]);

  async function dismiss() {
    if (actionRef.current || !visit) return;
    actionRef.current = true;
    requestRef.current++;
    setBusy(true);
    try {
      await dismissPatientFeedback(visit.id);
      if (!mountedRef.current) return;
      setInformation(current => ({ ...current, invitation: null }));
      openRef.current = false;
      setVisit(null);
      setError("");
      setRating(0);
      setComment("");
    } catch {
      // Close remains available offline; synchronize the choice before checking again.
      failedDismissalRef.current = visit.id;
      openRef.current = false;
      if (mountedRef.current) {
        setVisit(null);
        setInformation(current => ({ ...current, invitation: null }));
        setMessage("Feedback closed. Reconnect to save your Later choice.");
      }
    } finally { actionRef.current = false; if (mountedRef.current) setBusy(false); }
  }

  async function submit(event) {
    event.preventDefault();
    if (actionRef.current || !visit || !rating) return;
    actionRef.current = true;
    requestRef.current++;
    setBusy(true);
    setError("");
    try {
      const result = await submitPatientFeedback({ appointmentId: visit.id, rating, comment });
      if (!mountedRef.current) return;
      setInformation({ ...result, eligibleVisits: [], invitation: null });
      openRef.current = false;
      setVisit(null);
      setMessage("Thank you. Your feedback has been sent to the administrator.");
    } catch (requestError) {
      if (mountedRef.current) setError(getApiError(requestError));
    } finally { actionRef.current = false; if (mountedRef.current) setBusy(false); }
  }

  return <PatientFeedbackContext.Provider value={{ information, openFeedback }}>
    {children}
    {message ? <div role="status" className="status-success">{message}</div> : null}
    {error && !visit ? <div role="alert" className="status-error">{error}</div> : null}
    <FormDialog open={Boolean(visit)} title="How was your experience booking your visit through e-OPD?"
      description="Your feedback helps us improve online booking. You only need to submit it once."
      onClose={dismiss} closeDisabled={busy} scrollBody>
      <form onSubmit={submit}>
        {error ? <p role="alert" className="mb-4 text-sm text-danger-700">{error}</p> : null}
        <FeedbackRating value={rating} onChange={setRating} disabled={busy} />
        <label className="mt-5 block text-sm font-semibold text-ink">Comment (optional)
          <textarea value={comment} onChange={event => setComment(event.target.value)} maxLength={1000} disabled={busy}
            rows={4} className="aesthetic-input mt-2 w-full" aria-describedby="feedback-comment-help" />
        </label>
        <p id="feedback-comment-help" className="mt-2 text-xs leading-5 text-ink-soft">Avoid medical details, contact information, and other people’s names. {comment.length}/1,000 characters.</p>
        <p className="mt-4 text-xs leading-5 text-ink-soft">Submitted feedback is reviewed by the administrator and may be published without your name. <Link to="/privacy" className="font-semibold underline">Privacy Notice</Link></p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button type="button" onClick={dismiss} disabled={busy} className="quiet-action">Later</button>
          <button type="submit" disabled={busy || !rating} className="primary-action disabled:opacity-50">{busy ? "Saving..." : "Submit feedback"}</button>
        </div>
      </form>
    </FormDialog>
  </PatientFeedbackContext.Provider>;
}

export function PatientFeedbackProvider({ children }) {
  const { user } = useAuth();
  return user?.role === "PATIENT" ? <PatientFeedbackSession key={user.id}>{children}</PatientFeedbackSession> : children;
}
