import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { FormField } from "../../components/common/FormField.jsx";
import { PasswordField } from "../../components/common/PasswordField.jsx";
import {
  ClerkGoogleAuthButton,
  ClerkSessionBridge,
} from "../../components/common/ClerkGoogleAuth.jsx";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { getApiError } from "../../services/api.js";
import { getRoleDashboardPath } from "../../utils/auth.js";
import { isClerkConfigured } from "../../config/clerk.js";

const initialForm = { email: "", password: "" };

function LoadingAuthState() {
  return (
    <div aria-label="Preparing secure session" className="space-y-5" role="status">
      <div className="h-4 w-32 animate-pulse rounded-full bg-cyan-100" />
      <div className="space-y-3">
        <div className="h-10 w-3/4 animate-pulse rounded-xl bg-slate-100" />
        <div className="h-4 w-full animate-pulse rounded-full bg-slate-100" />
        <div className="h-4 w-5/6 animate-pulse rounded-full bg-slate-100" />
      </div>
      <div className="h-12 w-full animate-pulse rounded-xl bg-blue-100" />
      <div className="h-12 w-full animate-pulse rounded-xl bg-slate-100" />
      <div className="h-12 w-full animate-pulse rounded-xl bg-slate-100" />
    </div>
  );
}

function validateLoginForm(form) {
  const errors = {};

  if (!form.email.trim()) {
    errors.email = "Email address is required.";
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
    errors.email = "Enter a valid email address.";
  }

  if (!form.password) {
    errors.password = "Password is required.";
  }

  return errors;
}

export function LoginPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { loading, login, user } = useAuth();
  const [form, setForm] = useState(initialForm);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(location.state?.notice ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (!loading && user) {
      navigate(getRoleDashboardPath(user.role), { replace: true });
    }
  }, [loading, navigate, user]);

  function updateField(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
    setError("");
    setNotice("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = validateLoginForm(form);
    setErrors(nextErrors);
    setError("");
    setNotice("");

    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setSubmitting(true);

    try {
      const result = await login({
        email: form.email.trim(),
        password: form.password,
      });
      navigate(result.redirectPath, { replace: true });
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading || user) {
    return <LoadingAuthState />;
  }

  return (
    <>
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-950/5">
        <p className="text-sm font-black uppercase tracking-[0.2em] text-cyan-700">
          Secure portal
        </p>
        <h1 className="mt-3 text-4xl font-black tracking-tight text-slate-950">
          Welcome back
        </h1>
        <p className="mt-3 leading-7 text-slate-600">
          Sign in to access appointments, queues, notifications, and hospital
          dashboards.
        </p>
      </div>

      {isClerkConfigured ? (
        <ClerkSessionBridge onError={setError} onStatus={setNotice} />
      ) : null}

      {error ? <div className="status-error mt-5">{error}</div> : null}
      {notice ? (
        <div className="mt-5 rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm font-bold text-blue-800">
          {notice}
        </div>
      ) : null}

      <div className="mt-6">
        <ClerkGoogleAuthButton
          onError={setError}
          onStatus={setNotice}
          onUnavailable={() =>
            setNotice(
              "Clerk is not configured yet. Add your Clerk keys, then this Google sign-in button will open Clerk.",
            )
          }
        />
        <div className="mt-5 flex items-center gap-3 text-xs font-black uppercase tracking-[0.2em] text-slate-400">
          <span className="h-px flex-1 bg-slate-200" />
          or continue with email
          <span className="h-px flex-1 bg-slate-200" />
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-950/5" noValidate>
        <FormField
          label="Email address"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          error={errors.email}
          required
          value={form.email}
          onChange={updateField}
        />
        <PasswordField
          label="Password"
          name="password"
          autoComplete="current-password"
          placeholder="Enter your password"
          error={errors.password}
          required
          value={form.password}
          onChange={updateField}
          visible={showPassword}
          onToggleVisibility={() => setShowPassword((current) => !current)}
        />
        <div className="flex justify-end">
          <Link
            to="/forgot-password"
            className="text-sm font-bold text-cyan-700 hover:text-cyan-900 hover:underline"
          >
            Forgot password?
          </Link>
        </div>
        <button disabled={submitting} className="primary-action w-full">
          {submitting ? "Signing in..." : "Sign in"}
        </button>
      </form>

      <div className="mt-5 grid gap-3 text-xs text-slate-500 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm shadow-slate-950/5">
          <span className="font-black text-slate-700">Role-aware access</span>
          <p className="mt-1">You will be sent to the correct dashboard after login.</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm shadow-slate-950/5">
          <span className="font-black text-slate-700">Protected session</span>
          <p className="mt-1">Inactive accounts stay blocked until approved.</p>
        </div>
      </div>

      <p className="mt-6 text-center text-sm text-slate-600">
        New patient?{" "}
        <Link to="/signup" className="font-black text-cyan-700 hover:text-cyan-900 hover:underline">
          Create an account
        </Link>
      </p>
    </>
  );
}
