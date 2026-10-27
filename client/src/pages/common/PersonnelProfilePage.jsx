import { useCallback, useEffect, useRef, useState } from "react";
import { FormField } from "../../components/common/FormField.jsx";
import { DoctorSpecializationSelect } from "../../components/common/DoctorSpecializationSelect.jsx";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getSensitiveActionError, useReverifiedAction } from "../../hooks/useReverifiedAction.js";
import { getApiError } from "../../services/api.js";
import { getPersonnelFieldError, personnelFieldRules } from "../../../../shared/personnelValidation.js";

function ReadOnlyInfo({ label, value }) {
  return (
    <div className="rounded-xl border border-hairline bg-canvas-soft px-4 py-3">
      <p className="text-sm font-medium text-ink-soft">
        {label}
      </p>
      <p className="mt-1 truncate text-sm font-semibold text-ink">
        {value || "Not assigned"}
      </p>
    </div>
  );
}

function ProfileLoading({ roleLabel, headerClassName }) {
  return (
    <section className="mx-auto max-w-5xl">
      <div className={headerClassName}>
        <p className="font-semibold">Loading profile...</p>
        <p className="mt-1 text-sm text-(--hero-body)">
          Please wait while we get your {roleLabel.toLowerCase()} details.
        </p>
      </div>
    </section>
  );
}

function buildPayload(profile) {
  const sharedFields = {
    firstName: profile.firstName ?? "",
    middleName: profile.middleName ?? "",
    lastName: profile.lastName ?? "",
    suffix: profile.suffix ?? "",
    email: profile.email ?? "",
    contactNumber: profile.contactNumber ?? "",
  };

  if (profile.role === "DOCTOR") {
    return {
      ...sharedFields,
      specialization: profile.specialization ?? "",
      subSpecialization: profile.subSpecialization ?? "",
      roomNumber: profile.roomNumber ?? "",
      secretaryName: profile.secretaryName ?? "",
      secretaryContactNumber: profile.secretaryContactNumber ?? "",
      bio: profile.bio ?? "",
      isAcceptingAppointments: Boolean(profile.isAcceptingAppointments),
    };
  }

  return {
    ...sharedFields,
    position: profile.position ?? "",
  };
}

export function PersonnelProfilePage({
  roleLabel,
  loadProfile,
  saveProfile,
  headerClassName = "shared-hero-card",
}) {
  const { refreshUser } = useAuth();
  const saveProfileWithVerification = useReverifiedAction(saveProfile);
  const [profile, setProfile] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState({});
  const dirtyRef = useRef(false);

  const refreshProfile = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError("");

    try {
      const nextProfile = await loadProfile();

      if (!nextProfile) {
        setError("Profile could not be loaded. Please try again.");
        return;
      }

      if (silent && dirtyRef.current) return;

      setProfile(nextProfile);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [loadProfile]);

  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  useRealtimeRefresh(() => {
    if (!dirtyRef.current) refreshProfile({ silent: true });
  });

  function updateField(event) {
    dirtyRef.current = true;
    const { checked, name, type, value } = event.target;
    setProfile((current) => ({
      ...current,
      [name]: type === "checkbox" ? checked : value,
    }));
  }

  function validationProps(name, required = false) {
    return {
      maxLength: personnelFieldRules[name]?.maximum,
      onBlur: () => setTouched((current) => ({ ...current, [name]: true })),
      error: touched[name] ? getPersonnelFieldError(name, profile?.[name], required) : "",
    };
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;
    const payload = buildPayload(profile);
    const requiredFields = new Set(["firstName", "lastName", "email", "contactNumber", ...(profile.role === "DOCTOR" ? [] : ["position"])]);
    const fields = Object.keys(payload).filter((name) => personnelFieldRules[name]);
    const firstInvalid = fields.find((name) => getPersonnelFieldError(name, payload[name], requiredFields.has(name)));
    setTouched(Object.fromEntries(fields.map((name) => [name, true])));
    setMessage("");
    if (firstInvalid) {
      event.currentTarget.elements.namedItem(firstInvalid)?.focus();
      return;
    }
    if (!event.currentTarget.reportValidity()) return;
    setSaving(true);
    setError("");
    setMessage("");

    try {
      const nextProfile = await saveProfileWithVerification(payload);
      setProfile(nextProfile);
      setTouched({});
      dirtyRef.current = false;
      await refreshUser();
      setMessage("Profile updated successfully.");
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <ProfileLoading roleLabel={roleLabel} headerClassName={headerClassName} />
    );
  }

  return (
    <section className="mx-auto grid max-w-6xl gap-6 xl:grid-cols-[0.85fr_1.4fr]">
      <aside className="section-card self-start">
        <div className="flex items-start gap-4">
          <div className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-accent-cta text-xl font-semibold text-white">
            {`${profile?.firstName?.charAt(0) ?? ""}${profile?.lastName?.charAt(0) ?? ""}`.toUpperCase() ||
              "PR"}
          </div>
          <div className="min-w-0">
            <p className="soft-pill inline-block">{roleLabel}</p>
            <h2 className="mt-4 text-2xl font-semibold tracking-tight text-ink">
              {[profile?.firstName, profile?.lastName].filter(Boolean).join(" ") ||
                "Personnel profile"}
            </h2>
            <p className="mt-2 break-words text-sm font-semibold text-ink-soft">
              {profile?.email}
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-3">
          {profile?.role === "DOCTOR" ? (
            <>
              <ReadOnlyInfo label="License number" value={profile.licenseNumber} />
              <ReadOnlyInfo label="Specialization" value={profile.specialization} />
              {profile.subSpecialization ? <ReadOnlyInfo label="Sub-specialization" value={profile.subSpecialization} /> : null}
              <ReadOnlyInfo label="Room" value={profile.roomNumber} />
            </>
          ) : (
            <>
              <ReadOnlyInfo label="Employee number" value={profile?.employeeNumber} />
              <ReadOnlyInfo label="Position" value={profile?.position} />
            </>
          )}

          {profile?.assignedDoctor ? (
            <div className="rounded-xl border border-brand-200 bg-brand-50 p-4">
              <p className="text-xs font-semibold text-brand-800">
                Assigned doctor
              </p>
              <p className="mt-2 font-semibold text-ink">
                {profile.assignedDoctor.name}
              </p>
              <p className="mt-1 text-sm font-semibold text-ink-soft">
                {profile.assignedDoctor.specialization}
                {profile.assignedDoctor.subSpecialization ? ` · ${profile.assignedDoctor.subSpecialization}` : ""}
                {profile.assignedDoctor.roomNumber
                  ? ` - Room ${profile.assignedDoctor.roomNumber}`
                  : ""}
              </p>
            </div>
          ) : null}
        </div>
      </aside>

      <div>
        <div className={headerClassName}>
          <h1 className="text-3xl font-semibold tracking-tight">
            {roleLabel} profile
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-(--hero-body) sm:text-base">
            Keep the information used by patients and hospital personnel accurate.
          </p>
        </div>

        {message ? <div className="status-success">{message}</div> : null}
        {error ? <div className="status-error">{error}</div> : null}

        {profile ? (
          <form noValidate onSubmit={handleSubmit} className="section-card mt-6 grid gap-4 sm:grid-cols-2">
            <FormField
              label="First name"
              name="firstName"
              {...validationProps("firstName", true)}
              required
              value={profile.firstName ?? ""}
              onChange={updateField}
            />
            <FormField
              label="Middle name"
              name="middleName"
              {...validationProps("middleName")}
              value={profile.middleName ?? ""}
              onChange={updateField}
            />
            <FormField
              label="Last name"
              name="lastName"
              {...validationProps("lastName", true)}
              required
              value={profile.lastName ?? ""}
              onChange={updateField}
            />
            <FormField
              label="Suffix"
              name="suffix"
              {...validationProps("suffix")}
              value={profile.suffix ?? ""}
              onChange={updateField}
            />
            <FormField
              label="Email address"
              name="email"
              {...validationProps("email", true)}
              type="email"
              required
              value={profile.email ?? ""}
              onChange={updateField}
            />
            <FormField
              label="Contact number"
              name="contactNumber"
              {...validationProps("contactNumber", true)}
              type="tel"
              inputMode="numeric"
              required
              value={profile.contactNumber ?? ""}
              onChange={updateField}
            />

            {profile.role === "DOCTOR" ? (
              <>
                <DoctorSpecializationSelect
                  required
                  value={profile.specialization ?? ""}
                  subSpecialization={profile.subSpecialization ?? ""}
                  onSubSpecializationChange={updateField}
                  onChange={updateField}
                />
                <FormField
                  label="Room number"
                  name="roomNumber"
                  {...validationProps("roomNumber")}
                  value={profile.roomNumber ?? ""}
                  onChange={updateField}
                />
                <FormField
                  label="Secretary name"
                  name="secretaryName"
                  {...validationProps("secretaryName")}
                  value={profile.secretaryName ?? ""}
                  onChange={updateField}
                />
                <FormField
                  label="Secretary contact"
                  name="secretaryContactNumber"
                  {...validationProps("secretaryContactNumber")}
                  type="tel"
                  inputMode="numeric"
                  value={profile.secretaryContactNumber ?? ""}
                  onChange={updateField}
                />
                <label className="flex min-h-[3.25rem] items-center gap-3 rounded-xl border border-hairline bg-white px-4 py-3">
                  <input
                    type="checkbox"
                    name="isAcceptingAppointments"
                    checked={Boolean(profile.isAcceptingAppointments)}
                    onChange={updateField}
                    className="h-5 w-5 rounded border-hairline text-brand-700 focus:ring-brand-200"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-ink-soft">
                      Accepting appointments
                    </span>
                    <span className="block text-xs font-semibold text-ink-soft">
                      Patients can see this doctor in the doctor directory.
                    </span>
                  </span>
                </label>
                <label className="block sm:col-span-2">
                  <span className="mb-1.5 block text-sm font-semibold text-ink">
                    Professional bio
                  </span>
                  <textarea
                    id="bio"
                    name="bio"
                    rows="5"
                    value={profile.bio ?? ""}
                    onChange={updateField}
                    maxLength={personnelFieldRules.bio.maximum}
                    onBlur={validationProps("bio").onBlur}
                    aria-invalid={validationProps("bio").error ? "true" : undefined}
                    aria-describedby={validationProps("bio").error ? "bio-error" : "bio-hint"}
                    className={`aesthetic-input ${validationProps("bio").error ? "border-danger-300" : ""}`}
                  />
                  {validationProps("bio").error ? <span id="bio-error" className="mt-1.5 block text-sm font-semibold text-danger-600">{validationProps("bio").error}</span> : null}
                  <span id="bio-hint" className="mt-1 block text-xs text-ink-soft">{(profile.bio ?? "").length}/1000 characters</span>
                </label>
              </>
            ) : (
              <FormField
                label="Position"
                name="position"
                {...validationProps("position", true)}
                required
                value={profile.position ?? ""}
                onChange={updateField}
              />
            )}

            <div className="flex flex-col gap-3 border-t border-hairline pt-4 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm font-semibold text-ink-soft">
                Locked identifiers can only be changed by an administrator.
              </p>
              <button disabled={saving} className="primary-action px-6">
                {saving ? "Saving..." : "Save profile"}
              </button>
            </div>
          </form>
        ) : (
          <div className="section-card mt-6">
            <p className="font-semibold text-ink-soft">We could not open your profile.</p>
            <p className="mt-2 text-sm text-ink-soft">
              This can happen if your role was granted but the matching personnel
              record was not completed yet.
            </p>
            <button type="button" onClick={refreshProfile} className="quiet-action mt-4">
              Try again
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
