import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { FormField } from "../../components/common/FormField.jsx";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import {
  ProfileDetailSection as DetailSection,
  ProfileField as Field,
  ProfileFormSection as FormSection,
  ProfileIdentityBand,
} from "../../components/profile/ProfileSections.jsx";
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

// Fields the form can change. "Unsaved changes" compares only these against the last saved profile.
const editablePatientFields = [
  "firstName",
  "middleName",
  "lastName",
  "suffix",
  "contactNumber",
  "gender",
  "dateOfBirth",
  "addressLine",
  "lastHospitalVisitDate",
  "previousHospitalDoctor",
];

function editableSnapshot(profile) {
  return JSON.stringify(editablePatientFields.map((name) => profile?.[name] ?? ""));
}

function fullNameOf(profile) {
  return [profile?.firstName, profile?.middleName, profile?.lastName, profile?.suffix].filter(Boolean).join(" ");
}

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
  const [savedProfile, setSavedProfile] = useState(null);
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

      setSavedProfile(nextProfile);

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
      const storedProfile = await savePatientProfile(nextProfile);
      setProfile(storedProfile);
      setSavedProfile(storedProfile);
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
        <PageHeader
          icon="user"
          eyebrow="Account details"
          title="Loading profile..."
          description="Please wait while we get your patient details."
        />
      </section>
    );
  }

  const showProfileForm = editingSignupDetails;
  const shouldShowHospitalFields = Boolean(profile?.isExistingHospitalPatient);
  // The identity band shows saved details, so unsaved edits in the form leave the header unchanged.
  const identityProfile = savedProfile ?? profile;
  const identityName = fullNameOf(identityProfile) || "Patient";
  const hasUnsavedChanges = Boolean(profile && savedProfile) && editableSnapshot(profile) !== editableSnapshot(savedProfile);

  return (
    <section className="mx-auto max-w-4xl">
      <PageHeader
        icon="user"
        eyebrow="Account details"
        title="Patient profile"
        description="Keep your contact and address information current."
      />

      {message ? (
        <div className="status-success">
          {message}
        </div>
      ) : null}
      {error ? <div className="status-error">{error}</div> : null}

      {profile ? (
        <div className="mt-6 rounded-2xl border border-hairline bg-canvas">
          <ProfileIdentityBand name={identityName} roleLabel="Patient" />

          <div className="p-5 sm:p-8">
            {showProfileForm ? (
              <form onSubmit={handleSubmit} aria-label="Patient information">
                <div>
                  <h2 className="text-lg font-semibold text-ink">Edit profile</h2>
                  <p className="mt-1 text-sm text-ink-soft">Nothing changes until you save.</p>
                </div>

                {profile.needsCompletion && needsDraftReview ? (
                  <p className="mt-5 rounded-xl border border-pending-200 bg-pending-50 p-4 text-sm leading-6 text-pending-950">
                    Review your saved details, then select Save profile to finish registration.
                  </p>
                ) : null}

                <div className="mt-6 grid gap-7">
                  <FormSection icon="user" title="Personal">
                    <FormField label="First name" name="firstName" required value={profile.firstName} onChange={updateField} />
                    <FormField label="Middle name" name="middleName" value={profile.middleName} onChange={updateField} />
                    <FormField label="Last name" name="lastName" required value={profile.lastName} onChange={updateField} />
                    <FormField label="Suffix" name="suffix" value={profile.suffix} onChange={updateField} />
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
                    <FormField label="Contact number" name="contactNumber" required value={profile.contactNumber} onChange={updateField} inputMode="numeric" />
                    <FormField label="Address" name="addressLine" required value={profile.addressLine} onChange={updateField} className="sm:col-span-2" />
                  </FormSection>

                  <FormSection icon="shield" title="Account">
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
                        Your verified sign-in address. Change it from Password and Security.
                      </p>
                    </div>
                  </FormSection>

                  {shouldShowHospitalFields ? (
                    <FormSection icon="clipboard" title="Hospital record">
                      {profile.hospitalHistoryManaged ? <p className="text-sm text-ink-soft sm:col-span-2">Your last visit and doctor are updated automatically after each completed consultation.</p> : null}
                      <FormField label="Last visit date" name="lastHospitalVisitDate" type="date" max={today} readOnly={profile.hospitalHistoryManaged} value={profile.lastHospitalVisitDate} onChange={updateField} />
                      <FormField label="Previous doctor" name="previousHospitalDoctor" maxLength={350} readOnly={profile.hospitalHistoryManaged} value={profile.previousHospitalDoctor} onChange={updateField} className="sm:col-span-2" />
                    </FormSection>
                  ) : null}
                </div>

                <div className="sticky bottom-0 z-10 -mx-5 -mb-5 mt-8 flex flex-wrap items-center justify-between gap-3 rounded-b-2xl border-t border-hairline bg-canvas px-5 py-4 sm:-mx-8 sm:-mb-8 sm:px-8">
                  <p className="text-sm font-semibold">
                    {hasUnsavedChanges ? (
                      <span className="inline-flex items-center gap-2 text-pending-800">
                        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-pending-600" />
                        Unsaved changes
                      </span>
                    ) : null}
                  </p>
                  <div className="flex flex-wrap justify-end gap-3">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setEditingSignupDetails(false);
                        setError("");
                        setMessage("");
                        void loadProfile();
                      }}
                      className="quiet-action"
                    >
                      Cancel
                    </button>
                    <button disabled={saving} className="primary-action px-6">
                      {saving
                        ? "Saving..."
                        : "Save profile"}
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <section aria-labelledby="saved-patient-details">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 id="saved-patient-details" className="text-lg font-semibold text-ink">Your details</h2>
                  <button type="button" onClick={() => setEditingSignupDetails(true)} className="quiet-action">
                    Edit profile
                  </button>
                </div>
                {profile.id || profile.hasSavedSignupDetails ? (
                  <div className="mt-6 grid gap-6">
                    <DetailSection id="patient-detail-personal" icon="user" title="Personal">
                      <Field label="Full name" value={fullNameOf(profile)} />
                      <Field label="Contact number" value={profile.contactNumber} />
                      <Field label="Date of birth" value={profile.dateOfBirth} />
                      <Field label="Address" value={profile.addressLine} wide />
                    </DetailSection>
                    <DetailSection id="patient-detail-account" icon="shield" title="Account">
                      <Field label="Email address" value={profile.email} />
                    </DetailSection>
                  </div>
                ) : (
                  <div className="mt-4 space-y-2 text-sm leading-6">
                    <p className="break-all text-ink">{profile.email}</p>
                    <p role="status" className="text-ink-soft">Your signup details were not saved for this account. They cannot be recovered from your previous hospital record until it is verified.</p>
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      ) : (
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
      )}
    </section>
  );
}
