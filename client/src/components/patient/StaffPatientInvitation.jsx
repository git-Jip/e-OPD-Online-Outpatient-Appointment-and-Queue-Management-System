import { useRef, useState } from "react";
import { getApiError } from "../../services/api.js";
import { resendPatientInvitation } from "../../services/staffService.js";
import { FormField } from "../common/FormField.jsx";

export function StaffPatientInvitation({ patientId, canResend = false, canRestoreEmail = false }) {
  const pending = useRef(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [identityChecked, setIdentityChecked] = useState(false);
  const [emailSaved, setEmailSaved] = useState(false);
  const needsEmail = canRestoreEmail && !emailSaved;
  const validEmail = email.trim().length <= 255 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  async function resend() {
    if (pending.current || (!canResend && !canRestoreEmail && !emailSaved) ||
        (needsEmail && (!validEmail || !identityChecked))) return;
    pending.current = true;
    setSending(true);
    setNotice("");
    setError("");
    try {
      const result = await resendPatientInvitation(patientId, needsEmail
        ? { email: email.trim(), physicalIdChecked: true, emailConfirmed: true } : {});
      setEmailSaved(true);
      setNotice(result.message);
    } catch (requestError) {
      if (requestError.response?.data?.details?.code === "INVITATION_EMAIL_SAVED") setEmailSaved(true);
      setError(getApiError(requestError));
    } finally {
      pending.current = false;
      setSending(false);
    }
  }

  return (
    <section className="mt-6 rounded-xl border border-hairline bg-canvas-soft p-4" aria-label="Patient account invitation">
      <h3 className="font-semibold text-ink">Account invitation</h3>
      <p className="mt-1 text-sm text-ink-soft">
        {needsEmail
          ? "The email for this older invitation wasn’t saved. Check the patient’s ID and confirm their email to send it again."
          : canResend || emailSaved
          ? "If the invitation expired or was missed, send a new one to the email provided during registration."
          : "This invitation is no longer available. The patient may already have an online account."}
      </p>
      {needsEmail ? (
        <div className="mt-4 space-y-3">
          <FormField label="Patient email" name={`invitation-email-${patientId}`} type="email" maxLength={255}
            autoComplete="off" value={email} disabled={sending} onChange={(event) => setEmail(event.target.value)} />
          <label className="flex items-start gap-2 text-sm text-ink">
            <input type="checkbox" className="mt-1" checked={identityChecked} disabled={sending}
              onChange={(event) => setIdentityChecked(event.target.checked)} />
            <span>I checked the patient’s ID and confirmed this email with them.</span>
          </label>
        </div>
      ) : null}
      {canResend || canRestoreEmail || emailSaved ? (
        <button type="button" onClick={resend} disabled={sending || (needsEmail && (!validEmail || !identityChecked))} className="btn-primary mt-4">
          {sending ? "Sending invitation..." : "Resend invitation"}
        </button>
      ) : null}
      {notice ? <p role="status" className="mt-3 text-sm text-brand-900">{notice}</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm text-red-700">{error}</p> : null}
    </section>
  );
}
