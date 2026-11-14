import { useCallback, useEffect, useRef, useState } from "react";
import { FormField } from "../../components/common/FormField.jsx";
import { formatDoctorName } from "../../../../shared/doctorName.js";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { DoctorSpecializationSelect } from "../../components/common/DoctorSpecializationSelect.jsx";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getSensitiveActionError, useReverifiedAction } from "../../hooks/useReverifiedAction.js";
import { getApiError } from "../../services/api.js";
import { getPersonnelFieldError, personnelFieldRules } from "../../../../shared/personnelValidation.js";

function ProfileDetail({ label, value, wide = false }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-ink-soft">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap break-words text-ink">{value || "Not provided"}</dd>
    </div>
  );
}

function ProfileDetails({ profile }) {
  return (
    <dl className="mt-5 grid gap-5 text-sm sm:grid-cols-2">
      <ProfileDetail label="Full name" value={profile.role === "DOCTOR" ? formatDoctorName(profile) : [profile.firstName, profile.middleName, profile.lastName, profile.suffix].filter(Boolean).join(" ")} />
      <ProfileDetail label="Email address" value={profile.email} />
      <ProfileDetail label="Contact number" value={profile.contactNumber} />
      {profile.role === "DOCTOR" ? <>
        <ProfileDetail label="License number" value={profile.licenseNumber} />
        <ProfileDetail label="Specialization" value={profile.specialization} />
        {profile.subSpecialization ? <ProfileDetail label="Sub-specialization" value={profile.subSpecialization} /> : null}
        <ProfileDetail label="Room number" value={profile.roomNumber} />
        <ProfileDetail label="Accepting appointments" value={profile.isAcceptingAppointments ? "Yes" : "No"} />
        {profile.secretaryName ? <ProfileDetail label="Secretary name" value={profile.secretaryName} /> : null}
        {profile.secretaryContactNumber ? <ProfileDetail label="Secretary contact" value={profile.secretaryContactNumber} /> : null}
        {profile.bio ? <ProfileDetail label="Professional bio" value={profile.bio} wide /> : null}
      </> : <>
        <ProfileDetail label="Employee number" value={profile.employeeNumber} />
        <ProfileDetail label="Position" value={profile.position} />
      </>}
      {profile.assignedDoctor ? <>
        <ProfileDetail label="Assigned doctor" value={formatDoctorName(profile.assignedDoctor)} />
        <ProfileDetail label="Doctor's specialization" value={[profile.assignedDoctor.specialization, profile.assignedDoctor.subSpecialization].filter(Boolean).join(" · ")} />
        {profile.assignedDoctor.roomNumber ? <ProfileDetail label="Clinic room" value={profile.assignedDoctor.roomNumber} /> : null}
      </> : null}
    </dl>
  );
}

function ProfileLoading({ roleLabel }) {
  return (
    <section className="mx-auto max-w-4xl">
      <PageHeader icon="user" eyebrow="Account details" title={`${roleLabel} profile`} description={`Please wait while we get your ${roleLabel.toLowerCase()} details.`} />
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
  children,
}) {
  const { refreshUser } = useAuth();
  const saveProfileWithVerification = useReverifiedAction(saveProfile);
  const [profile, setProfile] = useState(null);
  const [savedProfile, setSavedProfile] = useState(null);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState({});
  const dirtyRef = useRef(false);
  const formRef = useRef(null);
  const editButtonRef = useRef(null);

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
      setSavedProfile(nextProfile);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [loadProfile]);

  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  useEffect(() => {
    if (editing) formRef.current?.elements.namedItem("firstName")?.focus();
  }, [editing]);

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

  function cancelEditing() {
    if (saving) return;
    setProfile(savedProfile);
    setTouched({});
    setError("");
    setMessage("");
    dirtyRef.current = false;
    setEditing(false);
    window.requestAnimationFrame(() => editButtonRef.current?.focus());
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
      setSavedProfile(nextProfile);
      setEditing(false);
      setTouched({});
      dirtyRef.current = false;
      await refreshUser();
      setMessage("Profile updated successfully.");
      window.requestAnimationFrame(() => editButtonRef.current?.focus());
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <ProfileLoading roleLabel={roleLabel} />
    );
  }

  return (
    <section className="mx-auto max-w-4xl">
        <PageHeader icon="user" eyebrow="Account details" title={`${roleLabel} profile`} description="Keep the information used by patients and hospital personnel accurate." />
        {children}

        {message ? <div className="status-success">{message}</div> : null}
        {error ? <div className="status-error">{error}</div> : null}

        {profile && !editing ? (
          <section aria-labelledby="saved-personnel-details" className="mt-6 rounded-xl border border-hairline bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="saved-personnel-details" className="text-lg font-semibold text-ink">Your details</h2>
              <button ref={editButtonRef} type="button" onClick={() => { setError(""); setMessage(""); setEditing(true); }} className="secondary-action">
                Edit profile
              </button>
            </div>
            <ProfileDetails profile={profile} />
          </section>
        ) : null}

        {profile && editing ? (
          <form ref={formRef} aria-label={`${roleLabel} profile`} noValidate onSubmit={handleSubmit} className="mt-6 grid gap-4 rounded-xl border border-hairline bg-white p-5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <h2 className="text-lg font-semibold text-ink">Edit profile</h2>
              <dl className="mt-4 grid gap-5 text-sm sm:grid-cols-2">
                {profile.role === "DOCTOR" ? <ProfileDetail label="License number" value={profile.licenseNumber} />
                  : <ProfileDetail label="Employee number" value={profile.employeeNumber} />}
                {profile.assignedDoctor ? <ProfileDetail label="Assigned doctor" value={formatDoctorName(profile.assignedDoctor)} /> : null}
              </dl>
            </div>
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
              <div className="flex flex-wrap justify-end gap-3">
                <button type="button" disabled={saving} onClick={cancelEditing} className="secondary-action">Cancel</button>
                <button disabled={saving} className="primary-action px-6">
                  {saving ? "Saving..." : "Save profile"}
                </button>
              </div>
            </div>
          </form>
        ) : !profile ? (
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
        ) : null}
    </section>
  );
}
