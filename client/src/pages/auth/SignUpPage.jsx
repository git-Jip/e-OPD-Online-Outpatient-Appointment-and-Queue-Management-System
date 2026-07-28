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
import { getLocalDateText } from "../../utils/date.js";
import { getRoleDashboardPath } from "../../utils/auth.js";
import { isClerkConfigured } from "../../config/clerk.js";

const today = getLocalDateText();
const contactNumberPattern = /^\+?[0-9]{10,15}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const passwordRules = [
  {
    label: "8 or more characters",
    test: (password) => password.length >= 8,
  },
  {
    label: "One uppercase letter",
    test: (password) => /[A-Z]/.test(password),
  },
  {
    label: "One lowercase letter",
    test: (password) => /[a-z]/.test(password),
  },
  {
    label: "One number",
    test: (password) => /[0-9]/.test(password),
  },
];
const initialForm = {
  firstName: "",
  middleName: "",
  lastName: "",
  suffix: "",
  contactNumber: "",
  addressLine: "",
  city: "",
  province: "",
  postalCode: "",
  dateOfBirth: "",
  isExistingHospitalPatient: false,
  hospitalPatientNumber: "",
  lastHospitalVisitDate: "",
  previousHospitalContactNumber: "",
  email: "",
  password: "",
  termsAccepted: false,
};

function validateOptionalLength(value, maxLength, fieldName) {
  return value.trim().length > maxLength
    ? `${fieldName} must contain ${maxLength} characters or fewer.`
    : undefined;
}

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
  return undefined;
}

function PasswordChecklist({ password }) {
  return (
    <div className="mt-3 grid gap-2 rounded-2xl border border-white/75 bg-white/65 p-3 text-xs shadow-sm shadow-blue-950/5 backdrop-blur">
      {passwordRules.map((rule) => {
        const passed = rule.test(password);

        return (
          <div
            key={rule.label}
            className={`flex items-center gap-2 font-bold ${
              passed ? "text-emerald-700" : "text-slate-500"
            }`}
          >
            <span
              className={`grid h-5 w-5 place-items-center rounded-full text-[0.65rem] ${
                passed
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-slate-100 text-slate-400"
              }`}
            >
              {passed ? "✓" : "•"}
            </span>
            {rule.label}
          </div>
        );
      })}
    </div>
  );
}

function LoadingAuthState() {
  return (
    <div
      aria-label="Preparing secure session"
      className="space-y-5"
      role="status"
    >
      <div className="h-4 w-32 animate-pulse rounded-full bg-cyan-100" />
      <div className="space-y-3">
        <div className="h-10 w-3/4 animate-pulse rounded-2xl bg-slate-100" />
        <div className="h-4 w-full animate-pulse rounded-full bg-slate-100" />
        <div className="h-4 w-5/6 animate-pulse rounded-full bg-slate-100" />
      </div>
      <div className="h-12 w-full animate-pulse rounded-2xl bg-blue-100" />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="h-12 animate-pulse rounded-2xl bg-slate-100" />
        <div className="h-12 animate-pulse rounded-2xl bg-slate-100" />
        <div className="h-12 animate-pulse rounded-2xl bg-slate-100" />
        <div className="h-12 animate-pulse rounded-2xl bg-slate-100" />
      </div>
    </div>
  );
}

function validateSignUpForm(form) {
  const errors = {};
  const dateOfBirth = form.dateOfBirth ? new Date(form.dateOfBirth) : null;

  if (form.firstName.trim().length < 2) {
    errors.firstName = "First name must contain at least 2 characters.";
  } else {
    errors.firstName = validateOptionalLength(form.firstName, 100, "First name");
  }

  errors.middleName = validateOptionalLength(form.middleName, 100, "Middle name");

  if (form.lastName.trim().length < 2) {
    errors.lastName = "Last name must contain at least 2 characters.";
  } else {
    errors.lastName = validateOptionalLength(form.lastName, 100, "Last name");
  }

  errors.suffix = validateOptionalLength(form.suffix, 20, "Suffix");

  if (!contactNumberPattern.test(form.contactNumber.trim())) {
    errors.contactNumber = "Enter a valid 10 to 15 digit contact number.";
  }

  if (!dateOfBirth || Number.isNaN(dateOfBirth.getTime())) {
    errors.dateOfBirth = "Date of birth is required.";
  } else if (dateOfBirth >= new Date()) {
    errors.dateOfBirth = "Date of birth must be in the past.";
  }

  if (form.addressLine.trim().length < 5) {
    errors.addressLine = "Address must contain at least 5 characters.";
  } else {
    errors.addressLine = validateOptionalLength(form.addressLine, 255, "Address");
  }

  errors.city = validateOptionalLength(form.city, 100, "City / Municipality");
  errors.province = validateOptionalLength(form.province, 100, "Province");
  errors.postalCode = validateOptionalLength(form.postalCode, 20, "Postal code");

  if (form.isExistingHospitalPatient) {
    errors.hospitalPatientNumber = validateOptionalLength(
      form.hospitalPatientNumber,
      50,
      "Hospital patient number",
    );

    if (
      form.previousHospitalContactNumber.trim() &&
      !contactNumberPattern.test(form.previousHospitalContactNumber.trim())
    ) {
      errors.previousHospitalContactNumber =
        "Enter a valid 10 to 15 digit contact number.";
    }

    if (form.lastHospitalVisitDate) {
      const lastVisitDate = new Date(form.lastHospitalVisitDate);

      if (Number.isNaN(lastVisitDate.getTime())) {
        errors.lastHospitalVisitDate = "Enter a valid last visit date.";
      } else if (lastVisitDate >= new Date()) {
        errors.lastHospitalVisitDate = "Last visit date must be in the past.";
      }
    }
  }

  if (!emailPattern.test(form.email.trim())) {
    errors.email = "Enter a valid email address.";
  }

  errors.password = validatePassword(form.password);

  if (!form.termsAccepted) {
    errors.termsAccepted = "You must accept the terms and conditions.";
  }

  return Object.fromEntries(
    Object.entries(errors).filter(([, message]) => Boolean(message)),
  );
}

export function SignUpPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { loading, signup, user } = useAuth();
  const [form, setForm] = useState(initialForm);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(location.state?.notice ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [patientRegistrationType, setPatientRegistrationType] = useState("");
  const [samePreviousContactNumber, setSamePreviousContactNumber] =
    useState(false);
  const isPatientRegistrationPage = location.pathname === "/signup/patient";
  const hasSelectedPatientType = patientRegistrationType !== "";

  useEffect(() => {
    if (!loading && user) {
      navigate(getRoleDashboardPath(user.role), { replace: true });
    }
  }, [loading, navigate, user]);

  function updateField(event) {
    const { name, value, type, checked } = event.target;
    setForm((current) => ({
      ...current,
      [name]: type === "checkbox" ? checked : value,
      ...(name === "contactNumber" && samePreviousContactNumber
        ? { previousHospitalContactNumber: value }
        : {}),
    }));
    setErrors((current) => ({
      ...current,
      [name]: undefined,
      ...(name === "contactNumber" && samePreviousContactNumber
        ? { previousHospitalContactNumber: undefined }
        : {}),
    }));
    setError("");
    setNotice("");
  }

  function updateSamePreviousContactNumber(checked) {
    setSamePreviousContactNumber(checked);
    setForm((current) => ({
      ...current,
      previousHospitalContactNumber: checked
        ? current.contactNumber
        : current.previousHospitalContactNumber,
    }));
    setErrors((current) => ({
      ...current,
      previousHospitalContactNumber: undefined,
    }));
    setError("");
    setNotice("");
  }

  function updateExistingHospitalPatient(value) {
    setPatientRegistrationType(value ? "old" : "new");
    setForm((current) => ({
      ...current,
      isExistingHospitalPatient: value,
      ...(value
        ? {}
        : {
            hospitalPatientNumber: "",
            lastHospitalVisitDate: "",
            previousHospitalContactNumber: "",
          }),
    }));
    if (!value) {
      setSamePreviousContactNumber(false);
    }
    setErrors((current) => ({
      ...current,
      hospitalPatientNumber: undefined,
      lastHospitalVisitDate: undefined,
      previousHospitalContactNumber: undefined,
    }));
    setError("");
    setNotice("");
  }

  function clearPatientRegistrationType() {
    setPatientRegistrationType("");
    setSamePreviousContactNumber(false);
    setForm((current) => ({
      ...current,
      isExistingHospitalPatient: false,
      hospitalPatientNumber: "",
      lastHospitalVisitDate: "",
      previousHospitalContactNumber: "",
    }));
    setErrors((current) => ({
      ...current,
      hospitalPatientNumber: undefined,
      lastHospitalVisitDate: undefined,
      previousHospitalContactNumber: undefined,
    }));
    setError("");
    setNotice("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = validateSignUpForm(form);
    setErrors(nextErrors);
    setError("");
    setNotice("");

    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setSubmitting(true);

    try {
      const result = await signup({
        ...form,
        firstName: form.firstName.trim(),
        middleName: form.middleName.trim(),
        lastName: form.lastName.trim(),
        suffix: form.suffix.trim(),
        contactNumber: form.contactNumber.trim(),
        addressLine: form.addressLine.trim(),
        city: form.city.trim(),
        province: form.province.trim(),
        postalCode: form.postalCode.trim(),
        isExistingHospitalPatient: form.isExistingHospitalPatient,
        hospitalPatientNumber: form.isExistingHospitalPatient
          ? form.hospitalPatientNumber.trim()
          : "",
        lastHospitalVisitDate: form.isExistingHospitalPatient
          ? form.lastHospitalVisitDate
          : "",
        previousHospitalContactNumber: form.isExistingHospitalPatient
          ? form.previousHospitalContactNumber.trim()
          : "",
        email: form.email.trim(),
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
      <div className="rounded-[1.75rem] border border-white/75 bg-white/65 p-5 shadow-xl shadow-blue-950/5 backdrop-blur">
        <p className="text-sm font-black uppercase tracking-[0.22em] text-blue-600">
          Patient access
        </p>
        <h1 className="mt-3 text-4xl font-black tracking-tight text-slate-950">
          {isPatientRegistrationPage && hasSelectedPatientType
            ? "Patient registration form"
            : "Patient registration"}
        </h1>
        <p className="mt-3 leading-7 text-slate-600">
          {isPatientRegistrationPage
            ? hasSelectedPatientType
              ? "Complete your patient information before booking and tracking an OPD appointment."
              : "Tell us first if you are a new or old hospital patient."
            : "Choose how you want to create your patient account."}
        </p>
      </div>

      {isClerkConfigured ? (
        <ClerkSessionBridge onError={setError} onStatus={setNotice} />
      ) : null}

      {error ? (
        <div className="status-error mt-5">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div className="mt-5 rounded-2xl border border-blue-100 bg-blue-50/90 p-3 text-sm font-bold text-blue-800">
          {notice}
        </div>
      ) : null}

      {!isPatientRegistrationPage ? (
      <div className="mt-6">
        <ClerkGoogleAuthButton
          mode="sign-up"
          onError={setError}
          onStatus={setNotice}
          onUnavailable={() =>
            setNotice(
              "Clerk is not configured yet. Add your Clerk keys, then this Google signup button will open Clerk.",
            )
          }
        />
        <div className="mt-5 flex items-center gap-3 text-xs font-black uppercase tracking-[0.2em] text-slate-400">
          <span className="h-px flex-1 bg-slate-200" />
          or
          <span className="h-px flex-1 bg-slate-200" />
        </div>
      </div>
      ) : null}

      {!isPatientRegistrationPage ? (
        <Link
          to="/signup/patient"
          className="mt-5 flex w-full items-center justify-center rounded-2xl border border-slate-200 bg-white px-5 py-3.5 text-center font-black text-slate-800 shadow-sm shadow-blue-950/5 transition hover:-translate-y-0.5 hover:border-cyan-300 hover:bg-cyan-50/70 hover:text-blue-700 hover:shadow-lg hover:shadow-blue-700/10"
        >
          Register with email
        </Link>
      ) : null}

      {isPatientRegistrationPage && !hasSelectedPatientType ? (
        <section className="mt-5 rounded-[1.75rem] border border-white/75 bg-white/70 p-5 shadow-xl shadow-blue-950/5 backdrop-blur">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-xl font-black tracking-tight text-slate-950">
                Have you visited this hospital before?
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                This helps the hospital match your online account with the right patient record.
              </p>
            </div>
            <Link to="/signup" className="quiet-action shrink-0 px-3 py-2 text-xs">
              Back
            </Link>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => updateExistingHospitalPatient(false)}
              className="rounded-2xl border border-cyan-100 bg-gradient-to-br from-white to-cyan-50/80 p-5 text-left shadow-sm shadow-blue-950/5 transition hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-lg hover:shadow-blue-700/10"
            >
              <span className="block font-black text-slate-950">
                New patient
              </span>
              <span className="mt-2 block text-sm leading-6 text-slate-500">
                I have not visited this hospital before.
              </span>
            </button>
            <button
              type="button"
              onClick={() => updateExistingHospitalPatient(true)}
              className="rounded-2xl border border-blue-100 bg-gradient-to-br from-white to-blue-50/80 p-5 text-left shadow-sm shadow-blue-950/5 transition hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-lg hover:shadow-blue-700/10"
            >
              <span className="block font-black text-slate-950">
                Old patient
              </span>
              <span className="mt-2 block text-sm leading-6 text-slate-500">
                I already have a hospital record here.
              </span>
            </button>
          </div>
        </section>
      ) : null}

      {isPatientRegistrationPage && hasSelectedPatientType ? (
        <div className="mt-5 flex items-center justify-between gap-3">
          <p className="text-sm font-bold text-slate-600">
            {form.isExistingHospitalPatient
              ? "Old patient registration"
              : "New patient registration"}
          </p>
          <button
            type="button"
            onClick={clearPatientRegistrationType}
            className="quiet-action px-3 py-2 text-xs"
          >
            Change
          </button>
        </div>
      ) : null}

      {isPatientRegistrationPage && hasSelectedPatientType ? (
        <form onSubmit={handleSubmit} className="mt-5 space-y-5" noValidate>
          <section className="relative overflow-hidden rounded-[1.75rem] border border-white/75 bg-white/70 p-5 shadow-xl shadow-blue-950/5 backdrop-blur">
          <div className="pointer-events-none absolute -right-14 -top-16 h-44 w-44 rounded-full bg-cyan-300/20 blur-3xl" />
          <div className="relative mb-5">
            <div className="flex items-center gap-3">
              <span className="grid h-9 w-9 place-items-center rounded-2xl bg-gradient-to-br from-cyan-500 to-blue-700 text-sm font-black text-white shadow-lg shadow-blue-600/20">
                1
              </span>
              <h2 className="text-lg font-black tracking-tight text-slate-950">
                Patient information
              </h2>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              Basic details used for appointment records and hospital verification.
            </p>
          </div>

          <div className="relative grid gap-4 sm:grid-cols-2">
            <FormField
              label="First name"
              name="firstName"
              autoComplete="given-name"
              placeholder="Juan"
              error={errors.firstName}
              required
              value={form.firstName}
              onChange={updateField}
            />
            <FormField
              label="Middle name"
              name="middleName"
              autoComplete="additional-name"
              placeholder="Optional"
              error={errors.middleName}
              value={form.middleName}
              onChange={updateField}
            />
            <FormField
              label="Last name"
              name="lastName"
              autoComplete="family-name"
              placeholder="Dela Cruz"
              error={errors.lastName}
              required
              value={form.lastName}
              onChange={updateField}
            />
            <FormField
              label="Suffix"
              name="suffix"
              autoComplete="honorific-suffix"
              placeholder="Jr., III, etc."
              error={errors.suffix}
              value={form.suffix}
              onChange={updateField}
            />
            <FormField
              label="Contact number"
              name="contactNumber"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="09171234567"
              error={errors.contactNumber}
              required
              value={form.contactNumber}
              onChange={updateField}
            />
            <FormField
              label="Date of birth"
              name="dateOfBirth"
              type="date"
              autoComplete="bday"
              max={today}
              error={errors.dateOfBirth}
              required
              value={form.dateOfBirth}
              onChange={updateField}
            />
            <FormField
              label="Address"
              name="addressLine"
              autoComplete="street-address"
              placeholder="House no., street, barangay"
              error={errors.addressLine}
              required
              value={form.addressLine}
              onChange={updateField}
              className="sm:col-span-2"
            />
            <FormField
              label="City / Municipality"
              name="city"
              autoComplete="address-level2"
              placeholder="Balayan"
              error={errors.city}
              value={form.city}
              onChange={updateField}
            />
            <FormField
              label="Province"
              name="province"
              autoComplete="address-level1"
              placeholder="Batangas"
              error={errors.province}
              value={form.province}
              onChange={updateField}
            />
            <FormField
              label="Postal code"
              name="postalCode"
              inputMode="numeric"
              autoComplete="postal-code"
              placeholder="4213"
              error={errors.postalCode}
              value={form.postalCode}
              onChange={updateField}
            />
          </div>

          {form.isExistingHospitalPatient ? (
            <div className="relative mt-5 rounded-2xl border border-cyan-100 bg-cyan-50/60 p-4">
              <h3 className="text-sm font-black text-slate-950">
                Existing hospital record
              </h3>
              <p className="mt-1 text-sm leading-6 text-slate-500">
                These optional details help staff match your online account to past hospital records.
              </p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <FormField
                  label="Hospital patient number"
                  name="hospitalPatientNumber"
                  autoComplete="off"
                  placeholder="If known"
                  error={errors.hospitalPatientNumber}
                  value={form.hospitalPatientNumber}
                  onChange={updateField}
                />
                <FormField
                  label="Last visit date"
                  name="lastHospitalVisitDate"
                  type="date"
                  max={today}
                  error={errors.lastHospitalVisitDate}
                  value={form.lastHospitalVisitDate}
                  onChange={updateField}
                />
                <FormField
                  label="Previous contact number"
                  name="previousHospitalContactNumber"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="If different"
                  error={errors.previousHospitalContactNumber}
                  value={form.previousHospitalContactNumber}
                  onChange={updateField}
                  disabled={samePreviousContactNumber}
                  className="sm:col-span-2"
                />
                <label className="-mt-2 flex items-center gap-3 rounded-2xl border border-white/80 bg-white/70 px-4 py-3 text-sm font-bold text-slate-700 shadow-sm shadow-blue-950/5 sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={samePreviousContactNumber}
                    onChange={(event) =>
                      updateSamePreviousContactNumber(event.target.checked)
                    }
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>Same as current contact number</span>
                </label>
              </div>
            </div>
          ) : null}
          </section>

          <section className="relative overflow-hidden rounded-[1.75rem] border border-cyan-100/80 bg-gradient-to-br from-cyan-50/75 to-blue-50/75 p-5 shadow-xl shadow-blue-950/5 backdrop-blur">
          <div className="pointer-events-none absolute -right-14 -top-16 h-44 w-44 rounded-full bg-blue-400/15 blur-3xl" />
          <div className="relative mb-5">
            <div className="flex items-center gap-3">
              <span className="grid h-9 w-9 place-items-center rounded-2xl bg-gradient-to-br from-cyan-500 to-blue-700 text-sm font-black text-white shadow-lg shadow-blue-600/20">
                2
              </span>
              <h2 className="text-lg font-black tracking-tight text-slate-950">
                Account access
              </h2>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              Use these credentials when signing in with email and password.
            </p>
          </div>

          <div className="relative grid gap-4">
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
            <div>
              <PasswordField
                label="Password"
                name="password"
                autoComplete="new-password"
                placeholder="Create a strong password"
                error={errors.password}
                required
                minLength={8}
                value={form.password}
                onChange={updateField}
                visible={showPassword}
                onToggleVisibility={() => setShowPassword((current) => !current)}
              />
              <PasswordChecklist password={form.password} />
            </div>
          </div>
          </section>

          <label className="flex gap-3 rounded-2xl border border-white/75 bg-white/70 p-4 text-sm text-slate-700 shadow-sm shadow-blue-950/5 backdrop-blur">
          <input
            name="termsAccepted"
            type="checkbox"
            checked={form.termsAccepted}
            onChange={updateField}
            required
            aria-describedby={errors.termsAccepted ? "termsAccepted-error" : undefined}
            aria-invalid={errors.termsAccepted ? "true" : undefined}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            I accept the e-OPD terms and conditions and consent to account data
            processing.
          </span>
          </label>
          {errors.termsAccepted ? (
            <p
              id="termsAccepted-error"
              className="-mt-3 text-sm text-red-600"
            >
              {errors.termsAccepted}
            </p>
          ) : null}

          <button
            disabled={submitting}
            className="primary-action w-full"
          >
            {submitting ? `Creating account${"\u2026"}` : "Create patient account"}
          </button>
        </form>
      ) : null}

      <p className="mt-6 text-center text-sm text-slate-600">
        Already registered?{" "}
        <Link to="/login" className="font-black text-blue-600 hover:text-blue-700 hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}
