import { useCallback, useEffect, useRef, useState } from "react";
import { FormField } from "../../components/common/FormField.jsx";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";

function ReadOnlyInfo({ label, value }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
      <p className="text-xs font-black uppercase tracking-[0.18em] text-slate-500">
        {label}
      </p>
      <p className="mt-1 truncate text-sm font-black text-ink">
        {value || "Not assigned"}
      </p>
    </div>
  );
}

function ProfileLoading({ roleLabel }) {
  return (
    <section className="mx-auto max-w-5xl">
      <div className="module-hero-card">
        <p className="font-black text-white">Loading profile...</p>
        <p className="mt-1 text-sm text-slate-300">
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
      department: profile.department ?? "",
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

export function PersonnelProfilePage({ roleLabel, loadProfile, saveProfile }) {
  const { refreshUser } = useAuth();
  const [profile, setProfile] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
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

  async function handleSubmit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");

    try {
      const nextProfile = await saveProfile(buildPayload(profile));
      setProfile(nextProfile);
      dirtyRef.current = false;
      await refreshUser();
      setMessage("Profile updated successfully.");
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <ProfileLoading roleLabel={roleLabel} />;
  }

  return (
    <section className="mx-auto grid max-w-6xl gap-6 xl:grid-cols-[0.85fr_1.4fr]">
      <aside className="section-card self-start">
        <div className="flex items-start gap-4">
          <div className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-deep-700 text-xl font-black text-white shadow-sm shadow-brand-deep-700/20">
            {`${profile?.firstName?.charAt(0) ?? ""}${profile?.lastName?.charAt(0) ?? ""}`.toUpperCase() ||
              "PR"}
          </div>
          <div className="min-w-0">
            <p className="soft-pill inline-block">{roleLabel}</p>
            <h2 className="mt-4 text-2xl font-black tracking-tight text-ink">
              {[profile?.firstName, profile?.lastName].filter(Boolean).join(" ") ||
                "Personnel profile"}
            </h2>
            <p className="mt-2 break-words text-sm font-semibold text-slate-500">
              {profile?.email}
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-3">
          {profile?.role === "DOCTOR" ? (
            <>
              <ReadOnlyInfo label="License number" value={profile.licenseNumber} />
              <ReadOnlyInfo label="Specialization" value={profile.specialization} />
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
              <p className="text-xs font-black uppercase tracking-[0.18em] text-brand-800">
                Assigned doctor
              </p>
              <p className="mt-2 font-black text-ink">
                {profile.assignedDoctor.name}
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-600">
                {profile.assignedDoctor.specialization}
                {profile.assignedDoctor.roomNumber
                  ? ` - Room ${profile.assignedDoctor.roomNumber}`
                  : ""}
              </p>
            </div>
          ) : null}
        </div>
      </aside>

      <div>
        <div className="module-hero-card">
          <h1 className="text-3xl font-black tracking-tight text-white">
            {roleLabel} profile
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300 sm:text-base">
            Keep the information used by patients and hospital personnel accurate.
          </p>
        </div>

        {message ? <div className="status-success">{message}</div> : null}
        {error ? <div className="status-error">{error}</div> : null}

        {profile ? (
          <form onSubmit={handleSubmit} className="section-card mt-6 grid gap-4 sm:grid-cols-2">
            <FormField
              label="First name"
              name="firstName"
              required
              value={profile.firstName ?? ""}
              onChange={updateField}
            />
            <FormField
              label="Middle name"
              name="middleName"
              value={profile.middleName ?? ""}
              onChange={updateField}
            />
            <FormField
              label="Last name"
              name="lastName"
              required
              value={profile.lastName ?? ""}
              onChange={updateField}
            />
            <FormField
              label="Suffix"
              name="suffix"
              value={profile.suffix ?? ""}
              onChange={updateField}
            />
            <FormField
              label="Email address"
              name="email"
              type="email"
              required
              value={profile.email ?? ""}
              onChange={updateField}
            />
            <FormField
              label="Contact number"
              name="contactNumber"
              required
              value={profile.contactNumber ?? ""}
              onChange={updateField}
            />

            {profile.role === "DOCTOR" ? (
              <>
                <FormField
                  label="Specialization"
                  name="specialization"
                  required
                  value={profile.specialization ?? ""}
                  onChange={updateField}
                />
                <FormField
                  label="Department"
                  name="department"
                  required
                  value={profile.department ?? ""}
                  onChange={updateField}
                />
                <FormField
                  label="Room number"
                  name="roomNumber"
                  value={profile.roomNumber ?? ""}
                  onChange={updateField}
                />
                <FormField
                  label="Secretary name"
                  name="secretaryName"
                  value={profile.secretaryName ?? ""}
                  onChange={updateField}
                />
                <FormField
                  label="Secretary contact"
                  name="secretaryContactNumber"
                  value={profile.secretaryContactNumber ?? ""}
                  onChange={updateField}
                />
                <label className="flex min-h-[3.25rem] items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm shadow-slate-950/5">
                  <input
                    type="checkbox"
                    name="isAcceptingAppointments"
                    checked={Boolean(profile.isAcceptingAppointments)}
                    onChange={updateField}
                    className="h-5 w-5 rounded border-slate-300 text-brand-700 focus:ring-brand-200"
                  />
                  <span>
                    <span className="block text-sm font-black text-ink-soft">
                      Accepting appointments
                    </span>
                    <span className="block text-xs font-semibold text-slate-500">
                      Patients can see this doctor in the booking list.
                    </span>
                  </span>
                </label>
                <label className="block sm:col-span-2">
                  <span className="mb-1.5 block text-sm font-bold text-slate-700">
                    Professional bio
                  </span>
                  <textarea
                    name="bio"
                    rows="5"
                    value={profile.bio ?? ""}
                    onChange={updateField}
                    className="aesthetic-input"
                  />
                </label>
              </>
            ) : (
              <FormField
                label="Position"
                name="position"
                required
                value={profile.position ?? ""}
                onChange={updateField}
              />
            )}

            <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm font-semibold text-slate-500">
                Locked identifiers can only be changed by an administrator.
              </p>
              <button disabled={saving} className="primary-action px-6">
                {saving ? "Saving..." : "Save profile"}
              </button>
            </div>
          </form>
        ) : (
          <div className="section-card mt-6">
            <p className="font-black text-ink-soft">We could not open your profile.</p>
            <p className="mt-2 text-sm text-slate-600">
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
