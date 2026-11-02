import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { FormField } from "../../components/common/FormField.jsx";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import {
  getSensitiveActionError,
  useReverifiedAction,
} from "../../hooks/useReverifiedAction.js";
import { getApiError } from "../../services/api.js";
import {
  getPatientProfile,
  updatePatientProfile,
} from "../../services/patientService.js";
import { getUserHomePath } from "../../utils/auth.js";
import { getLocalDateText } from "../../utils/date.js";
import {
  clearPatientSignupDraft,
  getPatientSignupDraftForUser,
  getPatientSignupRecoveryDraftForUser,
  patientSignupDraftLifetimeMs,
} from "../../utils/patientSignupDraft.js";
import { clearPatientSignupChoice } from "../../utils/patientSignupChoice.js";

const today = getLocalDateText();

export function PatientProfilePage() {
  const { user } = useAuth();
  return <PatientProfileContent key={user?.id ?? "signed-out"} />;
}

function PatientProfileContent() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const { state } = useLocation();
  const savePatientProfile = useReverifiedAction(updatePatientProfile);
  const [editingSignupDetails, setEditingSignupDetails] = useState(Boolean(state?.editSignupDetails));
  const [profile, setProfile] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [patientRegistrationType, setPatientRegistrationType] = useState("");
  const [needsDraftReview, setNeedsDraftReview] = useState(false);
  const dirtyRef = useRef(false);
  const autoSaveAttemptRef = useRef(null);

  const loadProfile = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError("");

    try {
      const nextProfile = await getPatientProfile();

      if (!nextProfile) {
        setError("Profile could not be loaded. Please try again.");
        return;
      }

      if (silent && dirtyRef.current) return;

      if (!nextProfile.needsCompletion || nextProfile.hasSavedSignupDetails) {
        clearPatientSignupChoice();
        clearPatientSignupDraft();
      }

      const boundDraft = nextProfile.needsCompletion && !nextProfile.id && !nextProfile.hasSavedSignupDetails
        ? getPatientSignupDraftForUser(user?.id)
        : null;
      const recoveryDraft = nextProfile.needsCompletion && !nextProfile.id && !nextProfile.hasSavedSignupDetails && !boundDraft
        ? getPatientSignupRecoveryDraftForUser(user?.id)
        : null;
      const savedNavigationDraft = state?.patientProfileDraft;
      const navigationDraft = nextProfile.needsCompletion && !nextProfile.id && !nextProfile.hasSavedSignupDetails &&
        savedNavigationDraft?.userId === user?.id &&
        Date.now() >= savedNavigationDraft.createdAt &&
        Date.now() - savedNavigationDraft.createdAt < patientSignupDraftLifetimeMs
        ? savedNavigationDraft
        : null;
      const signupDraft = navigationDraft ?? boundDraft ?? recoveryDraft;
      const signupChoice = signupDraft?.choice || "";
      setNeedsDraftReview(Boolean(navigationDraft ?? recoveryDraft));
      dirtyRef.current = Boolean(signupDraft);
      setProfile(signupDraft
        ? { ...nextProfile, ...signupDraft.details, isExistingHospitalPatient: signupDraft.choice === "old" }
        : nextProfile);
      setPatientRegistrationType(nextProfile.id || nextProfile.hasSavedSignupDetails
        ? nextProfile.isExistingHospitalPatient ? "old" : "new"
        : signupChoice || (nextProfile.isExistingHospitalPatient ? "old" : "new"));
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [state, user?.id]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useRealtimeRefresh(() => {
    if (!dirtyRef.current) loadProfile({ silent: true });
  });

  function updateField(event) {
    dirtyRef.current = true;
    const { name, value } = event.target;

    setProfile((current) => ({ ...current, [name]: value }));
  }

  const persistProfile = useCallback(async (nextProfile, { redirectAfterCompletion = false } = {}) => {
    setError("");
    setMessage("");

    if ([nextProfile.firstName, nextProfile.middleName, nextProfile.lastName]
      .some((name) => /\p{N}/u.test(name ?? ""))) {
      setError("First, middle, and last names cannot contain numbers.");
      return;
    }
    if (nextProfile.needsCompletion && !/^[0-9]{11}$/.test(nextProfile.contactNumber ?? "")) {
      setError("Enter an 11-digit contact number.");
      return;
    }

    setSaving(true);

    try {
      const savedProfile = await savePatientProfile(nextProfile);
      setProfile(savedProfile);
      setEditingSignupDetails(false);
      if (nextProfile.needsCompletion) {
        clearPatientSignupChoice();
        clearPatientSignupDraft();
      }
      setNeedsDraftReview(false);
      dirtyRef.current = false;
      window.dispatchEvent(new Event("eopd:patient-profile-updated"));
      const refreshedUser = await refreshUser();
      setMessage("Profile updated successfully.");
      if (redirectAfterCompletion && refreshedUser?.profileComplete) {
        navigate(getUserHomePath(refreshedUser), { replace: true });
      }
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setSaving(false);
    }
  }, [navigate, refreshUser, savePatientProfile]);

  useEffect(() => {
    if (profile?.hasSavedSignupDetails) return;
    if (!profile?.needsCompletion || !user?.id || !patientRegistrationType) return;
    if (state?.patientProfileDraft?.userId === user.id) return;
    const draft = getPatientSignupDraftForUser(user.id);
    if (!draft || autoSaveAttemptRef.current === draft.createdAt) return;
    autoSaveAttemptRef.current = draft.createdAt;
    void persistProfile(profile, { redirectAfterCompletion: true });
  }, [patientRegistrationType, persistProfile, profile, state, user?.id]);

  function handleSubmit(event) {
    event.preventDefault();
    void persistProfile(profile, { redirectAfterCompletion: Boolean(profile?.needsCompletion) });
  }

  if (loading) {
    return (
      <section className="mx-auto max-w-4xl">
        <div className="patient-hero-card">
          <p className="text-sm font-semibold text-accent-700">
            Patient profile
          </p>
          <p className="mt-3 text-2xl font-semibold tracking-tight text-ink">
            Loading profile...
          </p>
          <p className="mt-2 text-sm font-semibold leading-6 text-ink-soft">
            Please wait while we get your patient details.
          </p>
        </div>
      </section>
    );
  }

  const shouldShowHospitalFields = Boolean(profile?.isExistingHospitalPatient);
  const showProfileForm = editingSignupDetails;

  return (
    <section className="mx-auto max-w-4xl">
      <div className="patient-hero-card">
        <p className="text-sm font-semibold text-accent-700">
          Patient access
        </p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight text-ink">
          Patient profile
        </h1>
        <p className="mt-3 text-sm font-semibold leading-6 text-ink-soft">
          Keep your contact and address information current.
        </p>
      </div>

      {message ? (
        <div className="status-success">
          {message}
        </div>
      ) : null}
      {error ? <div className="status-error">{error}</div> : null}

      {profile && !showProfileForm ? (
        <section aria-labelledby="saved-patient-details" className="mt-6 rounded-xl border border-hairline bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="saved-patient-details" className="text-lg font-semibold text-ink">Your details</h2>
            <button type="button" onClick={() => setEditingSignupDetails(true)} className="secondary-action">
              Edit profile
            </button>
          </div>
          {profile.id || profile.hasSavedSignupDetails ? (
            <dl className="mt-5 grid gap-5 text-sm sm:grid-cols-2">
              <div><dt className="text-ink-soft">Patient name</dt><dd className="mt-1 font-semibold text-ink">{[profile.firstName, profile.middleName, profile.lastName, profile.suffix].filter(Boolean).join(" ")}</dd></div>
              <div><dt className="text-ink-soft">Email address</dt><dd className="mt-1 break-all text-ink">{profile.email}</dd></div>
              <div><dt className="text-ink-soft">Contact number</dt><dd className="mt-1 text-ink">{profile.contactNumber}</dd></div>
              <div><dt className="text-ink-soft">Date of birth</dt><dd className="mt-1 text-ink">{profile.dateOfBirth}</dd></div>
              <div className="sm:col-span-2"><dt className="text-ink-soft">Address</dt><dd className="mt-1 text-ink">{profile.addressLine}</dd></div>
            </dl>
          ) : (
            <div className="mt-4 space-y-2 text-sm leading-6">
              <p className="break-all text-ink">{profile.email}</p>
              <p role="status" className="text-ink-soft">Your signup details were not saved for this account. They cannot be recovered from your previous hospital record until it is verified.</p>
            </div>
          )}
        </section>
      ) : null}

      {profile?.needsCompletion && showProfileForm ? (
        <>
          {needsDraftReview ? (
            <p className="mt-6 rounded-xl border border-pending-200 bg-pending-50 p-4 text-sm leading-6 text-pending-950">
              Review your saved details, then select Save profile to finish registration.
            </p>
          ) : null}
        </>
      ) : null}

      {profile && showProfileForm ? (
        <form
          onSubmit={handleSubmit}
          aria-label="Patient information"
          className="mt-6 grid gap-4 rounded-xl border border-brand-100 bg-white p-5 sm:grid-cols-2"
        >
          <div className="mb-1 sm:col-span-2">
            <div className="flex items-center gap-3">
              <span className="grid h-9 w-9 place-items-center rounded-2xl bg-accent-cta text-sm font-semibold text-white">
                1
              </span>
              <h2 className="text-lg font-semibold tracking-tight text-ink">
                Patient information
              </h2>
            </div>
            <p className="mt-1 text-sm font-semibold leading-6 text-ink-soft">
              These details are used for hospital records and appointment verification.
            </p>
          </div>
          <FormField label="First name" name="firstName" required value={profile.firstName} onChange={updateField} />
          <FormField label="Middle name" name="middleName" value={profile.middleName} onChange={updateField} />
          <FormField label="Last name" name="lastName" required value={profile.lastName} onChange={updateField} />
          <FormField label="Suffix" name="suffix" value={profile.suffix} onChange={updateField} />
          <div>
            <FormField
              label="Email address"
              name="email"
              type="email"
              value={profile.email}
              readOnly
              disabled
            />
            <p className="mt-1.5 text-sm font-semibold text-ink-soft">
              Your verified sign-in address. Change it from Account security.
            </p>
          </div>
          <FormField label="Contact number" name="contactNumber" required value={profile.contactNumber} onChange={updateField} inputMode="numeric" />
          <label className="text-sm font-semibold text-ink">
            Gender
            <SearchableSelect
              name="gender"
              value={profile.gender ?? ""}
              onChange={updateField}
              className="aesthetic-input mt-1"
            >
              <option value="">Prefer not to say</option>
              <option value="Female">Female</option>
              <option value="Male">Male</option>
            </SearchableSelect>
          </label>
          <FormField label="Date of birth" name="dateOfBirth" type="date" max={today} required value={profile.dateOfBirth} onChange={updateField} />
          {shouldShowHospitalFields ? (
            <>
              <FormField label="Last visit date" name="lastHospitalVisitDate" type="date" max={today} value={profile.lastHospitalVisitDate} onChange={updateField} />
              <FormField label="Previous doctor" name="previousHospitalDoctor" value={profile.previousHospitalDoctor} onChange={updateField} className="sm:col-span-2" />
            </>
          ) : null}
          <FormField label="Address" name="addressLine" required value={profile.addressLine} onChange={updateField} className="sm:col-span-2" />
          <div className="flex flex-wrap justify-end gap-3 sm:col-span-2">
            {editingSignupDetails ? (
              <button type="button" disabled={saving} onClick={() => {
                setEditingSignupDetails(false);
                setError("");
                setMessage("");
                void loadProfile();
              }} className="secondary-action">
                Cancel
              </button>
            ) : null}
            <button disabled={saving} className="primary-action">
              {saving
                ? "Saving..."
                : "Save profile"}
            </button>
          </div>
        </form>
      ) : !profile ? (
        <div className="patient-empty-state mt-6">
          <p className="text-xl font-semibold tracking-tight text-ink">
            We could not open your profile.
          </p>
          <p className="mt-2 text-sm font-semibold leading-6 text-ink-soft">
            This can happen if the server is still starting or your session needs to refresh.
          </p>
          <button
            type="button"
            onClick={loadProfile}
            className="primary-action mt-4"
          >
            Try again
          </button>
        </div>
      ) : null}

    </section>
  );
}
