import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PasswordField } from "../../components/common/PasswordField.jsx";
import { getApiError } from "../../services/api.js";
import { resetPassword } from "../../services/authService.js";

const initialForm = {
  password: "",
  confirmPassword: "",
};

function validatePassword(password) {
  if (password.length < 8) {
    return "Password must contain at least 8 characters.";
  }
  if (!/[a-z]/.test(password)) {
    return "Password must contain a lowercase letter.";
  }
  if (!/[A-Z]/.test(password)) {
    return "Password must contain an uppercase letter.";
  }
  if (!/[0-9]/.test(password)) {
    return "Password must contain a number.";
  }
  return "";
}

function validateResetForm(form) {
  const errors = {};
  const passwordError = validatePassword(form.password);

  if (passwordError) {
    errors.password = passwordError;
  }

  if (!form.confirmPassword) {
    errors.confirmPassword = "Confirm your new password.";
  } else if (form.confirmPassword !== form.password) {
    errors.confirmPassword = "Passwords do not match.";
  }

  return errors;
}

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const [form, setForm] = useState(initialForm);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const token = searchParams.get("token") ?? "";

  function updateField(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
    setError("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = validateResetForm(form);
    setErrors(nextErrors);
    setError("");
    setMessage("");

    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setSubmitting(true);

    try {
      const result = await resetPassword({ token, password: form.password });
      setMessage(result.message);
      setForm(initialForm);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <p className="text-sm font-black uppercase tracking-[0.22em] text-brand-deep-600">
        Password reset
      </p>
      <h1 className="mt-3 text-4xl font-black tracking-tight text-ink">
        Create a new password
      </h1>
      <p className="mt-3 leading-7 text-slate-600">
        Choose a strong password you haven’t used before. After this, your old
        sessions will be signed out.
      </p>

      {!token ? (
        <div className="status-error">
          This reset link is missing a token. Please request a new password reset.
        </div>
      ) : null}
      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      {!message ? (
        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          <PasswordField
            label="New password"
            name="password"
            autoComplete="new-password"
            error={errors.password}
            required
            minLength={8}
            value={form.password}
            onChange={updateField}
            visible={showPassword}
            onToggleVisibility={() => setShowPassword((current) => !current)}
          />
          <PasswordField
            label="Confirm password"
            name="confirmPassword"
            autoComplete="new-password"
            error={errors.confirmPassword}
            required
            minLength={8}
            value={form.confirmPassword}
            onChange={updateField}
            visible={showConfirmPassword}
            onToggleVisibility={() => setShowConfirmPassword((current) => !current)}
          />
          <div className="rounded-2xl border border-white/75 bg-white/70 p-4 text-sm leading-6 text-slate-600 shadow-sm shadow-brand-deep-950/5 backdrop-blur">
            <p className="font-black text-slate-800">Password must include:</p>
            <ul className="mt-2 list-inside list-disc">
              <li>At least 8 characters</li>
              <li>One uppercase and one lowercase letter</li>
              <li>One number</li>
            </ul>
          </div>
          <button disabled={!token || submitting} className="primary-action w-full">
            {submitting ? `Updating${"\u2026"}` : "Update password"}
          </button>
        </form>
      ) : (
        <Link to="/login" className="primary-action mt-6 block text-center">
          Return to sign in
        </Link>
      )}

      {!message ? (
        <Link
          to="/login"
          className="mt-6 block text-center text-sm font-black text-brand-deep-600 hover:text-brand-deep-700 hover:underline"
        >
          Back to sign in
        </Link>
      ) : null}
    </>
  );
}
