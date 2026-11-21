import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormField } from "../../components/common/FormField.jsx";
import { formatDoctorName } from "../../../../shared/doctorName.js";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { DoctorSpecializationSelect } from "../../components/common/DoctorSpecializationSelect.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getSensitiveActionError, useReverifiedAction } from "../../hooks/useReverifiedAction.js";
import { getApiError } from "../../services/api.js";
import { getPersonnelFieldError, personnelFieldRules } from "../../../../shared/personnelValidation.js";

function fullNameOf(profile) {
  if (profile.role === "DOCTOR") return formatDoctorName(profile);
  return [profile.firstName, profile.middleName, profile.lastName, profile.suffix].filter(Boolean).join(" ");
}

function initialsOf(name) {
  return name.split(" ").filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase() || "•";
}

function LockedBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-canvas-muted px-2 py-0.5 text-xs font-semibold text-ink-soft">
      <LineIcon name="lock" className="h-3 w-3" />
      Locked
    </span>
  );
}

/* Visual switch for the read-only summary. The editable form uses a real checkbox. */
function SwitchTrack({ on }) {
  return (
    <span aria-hidden="true" className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition ${on ? "bg-brand-700" : "bg-hairline"}`}>
      <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-canvas ring-1 ring-hairline transition ${on ? "translate-x-5" : ""}`} />
    </span>
  );
}

function Field({ label, value, locked = false, wide = false, children }) {
  return (
    <div className={wide ? "min-w-0 sm:col-span-2" : "min-w-0"}>
      <dt className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-ink-soft">
        <span>{label}</span>
        {locked ? <LockedBadge /> : null}
      </dt>
      <dd className="mt-1 whitespace-pre-wrap break-words text-sm font-semibold text-ink">
        {children ?? (value || <span className="font-medium text-ink-soft">Not provided</span>)}
      </dd>
    </div>
  );
}

function DetailSection({ id, icon, title, children }) {
  return (
    <div role="group" aria-labelledby={id} className="min-w-0 border-t border-canvas-muted pt-6 first:border-t-0 first:pt-0">
      <h3 id={id} className="flex items-center gap-2.5 text-sm font-semibold text-ink">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
          <LineIcon name={icon} className="h-4 w-4" />
        </span>
        {title}
      </h3>
      <dl className="mt-4 grid gap-x-6 gap-y-5 text-sm sm:grid-cols-2">{children}</dl>
    </div>
  );
}

function ProfileDetails({ profile }) {
  if (profile.role !== "DOCTOR") {
    return (
      <div className="mt-6 grid gap-6">
        <DetailSection id="detail-personal" icon="user" title="Personal">
          <Field label="Full name" value={fullNameOf(profile)} />
          <Field label="Email address" value={profile.email} />
          <Field label="Contact number" value={profile.contactNumber} />
        </DetailSection>
        <DetailSection id="detail-work" icon="clipboard" title="Work">
          <Field label="Employee number" value={profile.employeeNumber} locked />
          <Field label="Position" value={profile.position} />
        </DetailSection>
        {profile.assignedDoctor ? (
          <DetailSection id="detail-assigned" icon="users" title="Assigned doctor">
            <Field label="Assigned doctor" value={formatDoctorName(profile.assignedDoctor)} />
            <Field label="Doctor's specialization" value={[profile.assignedDoctor.specialization, profile.assignedDoctor.subSpecialization].filter(Boolean).join(" · ")} />
            {profile.assignedDoctor.roomNumber ? <Field label="Clinic room" value={profile.assignedDoctor.roomNumber} /> : null}
          </DetailSection>
        ) : null}
      </div>
    );
  }

  return (
    <div className="mt-6 grid gap-6">
      <DetailSection id="detail-personal" icon="user" title="Personal">
        <Field label="Full name" value={fullNameOf(profile)} />
        <Field label="Email address" value={profile.email} />
        <Field label="Contact number" value={profile.contactNumber} />
      </DetailSection>
      <DetailSection id="detail-professional" icon="clipboard" title="Professional">
        <Field label="License number" value={profile.licenseNumber} locked />
        <Field label="Specialization" value={profile.specialization} />
        <Field label="Sub-specialization" value={profile.subSpecialization} />
        <Field label="Room number" value={profile.roomNumber} />
      </DetailSection>
      <DetailSection id="detail-secretary" icon="users" title="Secretary">
        <Field label="Secretary name" value={profile.secretaryName} />
        <Field label="Secretary contact" value={profile.secretaryContactNumber} />
      </DetailSection>
      <DetailSection id="detail-booking" icon="calendar" title="Booking">
        <Field label="Accepting appointments" wide>
          <span className="flex flex-wrap items-center gap-3">
            <SwitchTrack on={Boolean(profile.isAcceptingAppointments)} />
            <span>{profile.isAcceptingAppointments ? "Yes" : "No"}</span>
          </span>
          <span className="mt-1 block text-xs font-medium text-ink-soft">Patients can see this doctor in the doctor directory.</span>
        </Field>
      </DetailSection>
      <DetailSection id="detail-bio" icon="document" title="Professional bio">
        <Field label="Professional bio" wide>
          <span className="block rounded-xl border border-canvas-muted bg-canvas-soft px-4 py-3 font-normal leading-6 text-ink">
            {profile.bio || <span className="text-ink-soft">Not provided</span>}
          </span>
        </Field>
      </DetailSection>
    </div>
  );
}

function FormSection({ icon, title, children }) {
  return (
    <fieldset className="min-w-0 border-t border-canvas-muted pt-7 first:border-t-0 first:pt-0">
      <legend className="mb-4 w-full">
        <span className="flex items-center gap-2.5 text-sm font-semibold text-ink">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
            <LineIcon name={icon} className="h-4 w-4" />
          </span>
          {title}
        </span>
      </legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function ProfileLoading({ roleLabel }) {
  return (
    <section className="mx-auto max-w-4xl">
      <PageHeader icon="user" eyebrow="Account details" title={`${roleLabel} profile`} description={`Please wait while we get your ${roleLabel.toLowerCase()} details.`} />
    </section>
  );
}

/* Band for roles without a picture editor (secretaries and OPD staff). */
function DefaultBand({ profile, roleLabel }) {
  const name = fullNameOf(profile) || roleLabel;
  return (
    <div className="rounded-t-2xl border-b border-brand-100 bg-brand-50 px-5 py-6 sm:px-8 sm:py-8">
      <div className="flex items-center gap-5">
        <span aria-hidden="true" className="grid h-20 w-20 shrink-0 place-items-center rounded-full bg-brand-100 text-2xl font-semibold text-brand-800">
          {initialsOf(name)}
        </span>
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-brand-700">{roleLabel}</p>
          <h2 className="mt-1.5 break-words text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{name}</h2>
        </div>
      </div>
    </div>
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
  renderBand,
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
  const isDirty = useMemo(
    () => (profile && savedProfile ? JSON.stringify(buildPayload(profile)) !== JSON.stringify(buildPayload(savedProfile)) : false),
    [profile, savedProfile],
  );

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

  const isDoctor = profile?.role === "DOCTOR";
  // The identity band shows saved details, so unsaved edits in the form leave the header unchanged.
  const identityProfile = savedProfile ?? profile;

  return (
    <section className="mx-auto max-w-4xl">
      <PageHeader icon="user" eyebrow="Account details" title={`${roleLabel} profile`} description="Keep the information used by patients and hospital personnel accurate." />

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      {profile ? (
        <div className="mt-6 rounded-2xl border border-hairline bg-canvas">
          {renderBand ? renderBand(identityProfile) : <DefaultBand profile={identityProfile} roleLabel={roleLabel} />}

          <div className="p-5 sm:p-8">
            {editing ? (
              <form ref={formRef} aria-label={`${roleLabel} profile`} noValidate onSubmit={handleSubmit}>
                <div>
                  <h2 className="text-lg font-semibold text-ink">Edit profile</h2>
                  <p className="mt-1 text-sm text-ink-soft">Nothing changes until you save.</p>
                </div>

                <div className="mt-5 flex items-start gap-3 rounded-xl border border-canvas-muted bg-canvas-soft p-4">
                  <LineIcon name="lock" className="mt-0.5 h-4 w-4 shrink-0 text-ink-soft" />
                  <div className="min-w-0 text-sm">
                    <p className="font-semibold text-ink">
                      {isDoctor ? "License number" : "Employee number"}
                      <span className="ml-2 break-all font-medium text-ink-soft">{(isDoctor ? profile.licenseNumber : profile.employeeNumber) || "Not provided"}</span>
                    </p>
                    {profile.assignedDoctor ? <p className="mt-1 text-ink-soft">Assigned doctor: {formatDoctorName(profile.assignedDoctor)}</p> : null}
                    <p className="mt-1 text-xs text-ink-soft">Locked identifiers can only be changed by an administrator.</p>
                  </div>
                </div>

                <div className="mt-6 grid gap-7">
                  <FormSection icon="user" title="Name">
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
                  </FormSection>

                  <FormSection icon="mailbox" title="Contact">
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
                  </FormSection>

                  {isDoctor ? (
                    <>
                      <FormSection icon="clipboard" title="Professional">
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
                      </FormSection>

                      <FormSection icon="users" title="Secretary">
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
                      </FormSection>

                      <FormSection icon="calendar" title="Booking">
                        <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 rounded-xl border border-hairline bg-canvas px-4 py-3 sm:col-span-2">
                          <span className="min-w-0">
                            <span className="block text-sm font-semibold text-ink">Accepting appointments</span>
                            <span className="mt-0.5 block text-xs text-ink-soft">Patients can see this doctor in the doctor directory.</span>
                          </span>
                          <span className="relative inline-flex shrink-0">
                            <input
                              type="checkbox"
                              name="isAcceptingAppointments"
                              checked={Boolean(profile.isAcceptingAppointments)}
                              onChange={updateField}
                              className="peer sr-only"
                            />
                            <span aria-hidden="true" className="inline-flex h-6 w-11 rounded-full bg-hairline transition peer-checked:bg-brand-700 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-600 peer-disabled:opacity-50" />
                            <span aria-hidden="true" className="pointer-events-none absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-canvas ring-1 ring-hairline transition peer-checked:translate-x-5" />
                          </span>
                        </label>
                      </FormSection>

                      <FormSection icon="document" title="Biography">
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
                      </FormSection>
                    </>
                  ) : (
                    <FormSection icon="clipboard" title="Work">
                      <FormField
                        label="Position"
                        name="position"
                        {...validationProps("position", true)}
                        required
                        value={profile.position ?? ""}
                        onChange={updateField}
                      />
                    </FormSection>
                  )}
                </div>

                <div className="sticky bottom-0 z-10 -mx-5 -mb-5 mt-8 flex flex-wrap items-center justify-between gap-3 rounded-b-2xl border-t border-hairline bg-canvas px-5 py-4 sm:-mx-8 sm:-mb-8 sm:px-8">
                  <p className="text-sm font-semibold">
                    {isDirty ? (
                      <span className="inline-flex items-center gap-2 text-pending-800">
                        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-pending-600" />
                        Unsaved changes
                      </span>
                    ) : null}
                  </p>
                  <div className="flex flex-wrap justify-end gap-3">
                    <button type="button" disabled={saving} onClick={cancelEditing} className="quiet-action">Cancel</button>
                    <button disabled={saving} className="primary-action px-6">
                      {saving ? "Saving..." : "Save profile"}
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <section aria-labelledby="saved-personnel-details">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 id="saved-personnel-details" className="text-lg font-semibold text-ink">Your details</h2>
                  <button ref={editButtonRef} type="button" onClick={() => { setError(""); setMessage(""); setEditing(true); }} className="quiet-action">
                    Edit profile
                  </button>
                </div>
                <ProfileDetails profile={profile} />
              </section>
            )}
          </div>
        </div>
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
    </section>
  );
}
