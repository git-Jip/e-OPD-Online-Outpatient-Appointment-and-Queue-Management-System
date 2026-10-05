import { useState } from "react";
import { Link } from "react-router-dom";
import { FormField } from "../../components/common/FormField.jsx";
import { getApiError } from "../../services/api.js";
import { requestPasswordReset } from "../../services/authService.js";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function maskEmail(email) {
  const [name, domain] = email.split("@");

  if (!name || !domain) {
    return email;
  }

  const visibleName = name.length <= 2 ? name[0] : name.slice(0, 2);
  return `${visibleName}${"*".repeat(Math.max(name.length - visibleName.length, 3))}@${domain}`;
}

function validateEmail(email) {
  if (!email.trim()) {
    return "Email address is required.";
  }

  if (!emailPattern.test(email.trim())) {
    return "Enter a valid email address.";
  }

  return "";
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [message, setMessage] = useState("");
  const [resetUrl, setResetUrl] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [step, setStep] = useState("find");

  async function handleSubmit(event) {
    event.preventDefault();
    const nextEmailError = validateEmail(email);
    setEmailError(nextEmailError);
    setError("");
    setMessage("");
    setResetUrl("");

    if (nextEmailError) {
      return;
    }

    setSubmitting(true);

    try {
      const result = await requestPasswordReset(email.trim());
      setMessage(result.message);
      setStep("sent");

      if (result.resetToken) {
        setResetUrl(`/reset-password?token=${result.resetToken}`);
      }
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <p className="text-sm font-semibold text-accent-700">
        Account recovery
      </p>
      <h1 className="mt-3 text-4xl font-semibold tracking-tight text-ink">
        Find your account
      </h1>
      <p className="mt-3 leading-7 text-ink-soft">
        Enter the email address connected to your e-OPD account. We will help
        you create a new password.
      </p>

      <div className="mt-6 rounded-xl border border-hairline bg-white p-4">
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-cta text-sm font-semibold text-white">
            {step === "find" ? "1" : "OK"}
          </span>
          <div>
            <p className="font-semibold text-ink">
              {step === "find" ? "Search by email" : "Recovery request created"}
            </p>
            <p className="mt-1 text-sm leading-6 text-ink-soft">
              {step === "find"
                ? "We keep this private and do not reveal whether an account exists."
                : `If ${maskEmail(email.trim())} is registered, reset instructions are ready.`}
            </p>
          </div>
        </div>
      </div>

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      {step === "find" ? (
        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          <FormField
            label="Email address"
            name="email"
            type="email"
            autoComplete="email"
            error={emailError}
            required
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setEmailError("");
              setError("");
            }}
          />
          <button disabled={submitting} className="primary-action w-full">
            {submitting ? "Searching..." : "Continue"}
          </button>
        </form>
      ) : (
        <div className="mt-6 space-y-3">
          {resetUrl ? (
            <Link to={resetUrl} className="primary-action block w-full text-center">
              Continue to reset password
            </Link>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setStep("find");
              setMessage("");
              setResetUrl("");
            }}
            className="quiet-action w-full py-3"
          >
            Try another email
          </button>
        </div>
      )}

      <Link
        to="/login"
        className="mt-6 block text-center text-sm font-semibold text-accent-700 hover:text-accent-800 hover:underline"
      >
        Back to sign in
      </Link>
    </>
  );
}
