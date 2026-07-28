import { useCallback, useEffect, useState } from "react";
import { FormField } from "../../components/common/FormField.jsx";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { getApiError } from "../../services/api.js";
import {
  getPatientProfile,
  updatePatientProfile,
} from "../../services/patientService.js";
import { getLocalDateText } from "../../utils/date.js";

const today = getLocalDateText();

export function PatientProfilePage() {
  const { refreshUser } = useAuth();
  const [profile, setProfile] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const nextProfile = await getPatientProfile();

      if (!nextProfile) {
        setError("Profile could not be loaded. Please try again.");
        return;
      }

      setProfile(nextProfile);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  function updateField(event) {
    setProfile((current) => ({
      ...current,
      [event.target.name]: event.target.value,
    }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");

    try {
      setProfile(await updatePatientProfile(profile));
      await refreshUser();
      setMessage("Profile updated successfully.");
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <section className="mx-auto max-w-3xl">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm shadow-slate-950/5">
          <p className="font-semibold text-slate-800">Loading profile...</p>
          <p className="mt-1 text-sm text-slate-600">
            Please wait while we get your patient details.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-3xl">
      <h1 className="text-3xl font-bold text-slate-900">Patient profile</h1>
      <p className="mt-2 text-slate-600">
        {profile?.needsCompletion
          ? "Complete your patient profile before booking an OPD appointment."
          : "Keep your contact and address information current."}
      </p>

      {message ? <div className="mt-5 rounded-xl bg-emerald-50 p-3 text-emerald-700">{message}</div> : null}
      {error ? <div className="mt-5 rounded-xl bg-red-50 p-3 text-red-700">{error}</div> : null}

      {profile ? (
        <form onSubmit={handleSubmit} className="mt-6 grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm shadow-slate-950/5 sm:grid-cols-2">
          <FormField label="First name" name="firstName" required value={profile.firstName} onChange={updateField} />
          <FormField label="Middle name" name="middleName" value={profile.middleName} onChange={updateField} />
          <FormField label="Last name" name="lastName" required value={profile.lastName} onChange={updateField} />
          <FormField label="Suffix" name="suffix" value={profile.suffix} onChange={updateField} />
          <FormField label="Email address" name="email" type="email" required value={profile.email} onChange={updateField} />
          <FormField label="Contact number" name="contactNumber" required value={profile.contactNumber} onChange={updateField} />
          <FormField label="Date of birth" name="dateOfBirth" type="date" max={today} required value={profile.dateOfBirth} onChange={updateField} />
          <FormField label="Postal code" name="postalCode" value={profile.postalCode} onChange={updateField} />
          <FormField label="Address" name="addressLine" required value={profile.addressLine} onChange={updateField} className="sm:col-span-2" />
          <FormField label="City / Municipality" name="city" value={profile.city} onChange={updateField} />
          <FormField label="Province" name="province" value={profile.province} onChange={updateField} />
          <button disabled={saving} className="rounded-xl bg-cyan-700 px-4 py-3 font-semibold text-white hover:bg-cyan-800 disabled:opacity-60 sm:col-span-2">
            {saving
              ? "Saving..."
              : profile.needsCompletion
                ? "Complete profile"
                : "Save profile"}
          </button>
        </form>
      ) : (
        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm shadow-slate-950/5">
          <p className="font-semibold text-slate-900">We could not open your profile.</p>
          <p className="mt-2 text-sm text-slate-600">
            This can happen if the server is still starting or your session needs to refresh.
          </p>
          <button
            type="button"
            onClick={loadProfile}
            className="mt-4 rounded-xl border border-cyan-700 px-4 py-2.5 font-semibold text-cyan-800 hover:bg-cyan-50"
          >
            Try again
          </button>
        </div>
      )}
    </section>
  );
}
