import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FormField } from "../../components/common/FormField.jsx";
import { ExistingRecordMatchDialog } from "../../components/patient/ExistingRecordMatchDialog.jsx";
import { PatientCounterConnection } from "../../components/patient/PatientCounterConnection.jsx";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import {
  getSensitiveActionError,
  useReverifiedAction,
} from "../../hooks/useReverifiedAction.js";
import { getApiError } from "../../services/api.js";
import {
  dismissRecordClaim,
  getPatientProfile,
  updatePatientProfile,
} from "../../services/patientService.js";
import { getUserHomePath, patientRecordLinkPath } from "../../utils/auth.js";
import { getLocalDateText } from "../../utils/date.js";
import { clearPatientSignupChoice } from "../../utils/patientSignupChoice.js";
import {
  clearPatientSignupDraft,
  getPatientSignupDraftForUser,
  getPatientSignupRecoveryDraftForUser,
} from "../../utils/patientSignupDraft.js";

const today = getLocalDateText();
const seniorCitizenAge = 60;

function getAgeOn(dateOfBirth, dateText) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth ?? "")) {
    return null;
  }

  const years = Number(dateText.slice(0, 4)) - Number(dateOfBirth.slice(0, 4));
  return dateText.slice(5) < dateOfBirth.slice(5) ? years - 1 : years;
}

export function PatientProfilePage() {
  const { user } = useAuth();
  return <PatientProfileContent key={user?.id ?? "signed-out"} />;
}

function PatientProfileContent() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const savePatientProfile = useReverifiedAction(updatePatientProfile);
  const [matchCandidates, setMatchCandidates] = useState([]);
  const [showCounterConnection, setShowCounterConnection] = useState(false);
  const [pendingGuidance, setPendingGuidance] = useState(false);
  const [profile, setProfile] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [patientRegistrationType, setPatientRegistrationType] = useState("");
  const [priorityTouched, setPriorityTouched] = useState(false);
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

      if (!nextProfile.needsCompletion) {
        clearPatientSignupChoice();
        clearPatientSignupDraft();
      }

      const boundDraft = nextProfile.needsCompletion && !nextProfile.id
        ? getPatientSignupDraftForUser(user?.id)
        : null;
      const recoveryDraft = nextProfile.needsCompletion && !nextProfile.id && !boundDraft
        ? getPatientSignupRecoveryDraftForUser(user?.id)
        : null;
      const signupDraft = boundDraft ?? recoveryDraft;
      setNeedsDraftReview(Boolean(recoveryDraft));
      if (signupDraft) dirtyRef.current = true;
      setProfile(signupDraft
        ? { ...nextProfile, ...signupDraft.details, isExistingHospitalPatient: signupDraft.choice === "old" }
        : nextProfile);
      setPatientRegistrationType(
        nextProfile.id
          ? nextProfile.isExistingHospitalPatient
            ? "old"
            : "new"
          : signupDraft?.choice ?? "",
      );
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useRealtimeRefresh(() => {
    if (!dirtyRef.current) loadProfile({ silent: true });
  });

  function updateField(event) {
    dirtyRef.current = true;
    const { name, value } = event.target;

    if (name === "priorityCategory") {
      setPriorityTouched(true);
    }

    setProfile((current) => {
      const next = { ...current, [name]: value };

      // During sign-up, suggest the senior citizen lane from the birth date
      // until the patient makes their own choice; the secretary still
      // verifies it at the clinic.
      if (name === "dateOfBirth" && current.needsCompletion && !priorityTouched) {
        const isSenior = (getAgeOn(value, today) ?? 0) >= seniorCitizenAge;
        if (isSenior && !current.priorityCategory) {
          next.priorityCategory = "SENIOR_CITIZEN";
        } else if (!isSenior && current.priorityCategory === "SENIOR_CITIZEN") {
          next.priorityCategory = "";
        }
      }

      return next;
    });
  }

  function updateExistingHospitalPatient(value) {
    dirtyRef.current = true;
    clearPatientSignupDraft();
    clearPatientSignupChoice();
    setPatientRegistrationType(value ? "old" : "new");
    setProfile((current) => ({
      ...current,
      isExistingHospitalPatient: value,
      ...(value
        ? {}
        : {
            lastHospitalVisitDate: "",
            previousHospitalDoctor: "",
          }),
    }));
    setError("");
    setMessage("");
  }

  const persistProfile = useCallback(async (nextProfile, { redirectAfterCompletion = false } = {}) => {
    setError("");
    setMessage("");

    if (nextProfile.needsCompletion && showCounterConnection) {
      setError("Finish or cancel the counter connection before creating a new profile.");
      return;
    }

    if (nextProfile.needsCompletion && !patientRegistrationType) {
      setError("Choose if you are a new or old patient before completing your profile.");
      return;
    }

    setSaving(true);

    try {
      const savedProfile = await savePatientProfile(nextProfile);
      setProfile(savedProfile);
      if (nextProfile.needsCompletion) {
        clearPatientSignupChoice();
        clearPatientSignupDraft();
      }
      setNeedsDraftReview(false);
      dirtyRef.current = false;
      const refreshedUser = await refreshUser();
      setMessage("Profile updated successfully.");
      if (redirectAfterCompletion && refreshedUser?.profileComplete) {
        navigate(getUserHomePath(refreshedUser), { replace: true });
      }
    } catch (requestError) {
      /* The save was refused because these details already belong to a record.
         The form keeps its values: whichever way the patient answers, they
         either continue straight from here or come back to it. */
      const details = requestError.response?.data?.details;

      if (details?.code === "PATIENT_RECORD_MATCH_FOUND") {
        dirtyRef.current = true;
        setMatchCandidates(details.candidates);
        return;
      }

      if (details?.code === "PATIENT_RECORD_CLAIM_PENDING") {
        dirtyRef.current = true;
        setPendingGuidance(true);
        setShowCounterConnection(true);
        return;
      }

      setError(getSensitiveActionError(requestError));
    } finally {
      setSaving(false);
    }
  }, [navigate, patientRegistrationType, refreshUser, savePatientProfile, showCounterConnection]);

  useEffect(() => {
    if (!profile?.needsCompletion || !user?.id || !patientRegistrationType || needsDraftReview || showCounterConnection) return;
    const draft = getPatientSignupDraftForUser(user.id);
    if (!draft || autoSaveAttemptRef.current === draft.createdAt) return;
    autoSaveAttemptRef.current = draft.createdAt;
    void persistProfile(profile, { redirectAfterCompletion: true });
  }, [needsDraftReview, patientRegistrationType, persistProfile, profile, showCounterConnection, user?.id]);

  function handleSubmit(event) {
    event.preventDefault();
    void persistProfile(profile);
  }

  function openCounterConnection() {
    dirtyRef.current = true;
    clearPatientSignupDraft();
    clearPatientSignupChoice();
    setMatchCandidates([]);
    setShowCounterConnection(true);
  }

  async function setAsideExistingRecord(candidate) {
    try {
      await dismissRecordClaim(candidate.id);
    } catch (dismissError) {
      throw new Error(getApiError(dismissError), { cause: dismissError });
    }

    // Dropped from the list rather than closing outright, so a second match is
    // still answered before the patient is sent back to the form.
    setMatchCandidates((current) =>
      current.filter((entry) => entry.id !== candidate.id),
    );
    setMessage("Record set aside. Save your profile again to continue.");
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

  const needsPatientTypeChoice = Boolean(
    profile?.needsCompletion && !patientRegistrationType,
  );
  const shouldShowHospitalFields = Boolean(profile?.isExistingHospitalPatient);

  return (
    <section className="mx-auto max-w-4xl">
      <div className="patient-hero-card">
        <p className="text-sm font-semibold text-accent-700">
          {profile?.needsCompletion ? "Profile required" : "Patient access"}
        </p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight text-ink">
          {profile?.needsCompletion
            ? "Complete your patient profile"
            : "Patient profile"}
        </h1>
        <p className="mt-3 text-sm font-semibold leading-6 text-ink-soft">
          {profile?.needsCompletion
            ? "Complete your patient profile before booking appointments."
            : "Keep your contact and address information current."}
        </p>
      </div>

      {message ? (
        <div className="status-success">
          {message}
        </div>
      ) : null}
      {error ? <div className="status-error">{error}</div> : null}

      {profile?.needsCompletion ? (
        <div className="mt-6">
          {showCounterConnection ? (
            <>
              <PatientCounterConnection
                key={user?.id}
                pending={pendingGuidance}
                onClose={() => setShowCounterConnection(false)}
              />
              {pendingGuidance ? (
                <button type="button" onClick={() => navigate(patientRecordLinkPath)} className="mt-3 text-sm font-semibold text-brand-700">
                  View or withdraw your earlier request
                </button>
              ) : null}
            </>
          ) : (
            <button type="button" onClick={() => setShowCounterConnection(true)} className="rounded-xl border border-brand-100 bg-white px-5 py-3 text-left text-sm font-semibold text-brand-700">
              Have a hospital record? Connect it at the OPD counter
            </button>
          )}
        </div>
      ) : null}

      {profile && needsPatientTypeChoice ? (
        <section className="mt-6 rounded-xl border border-brand-100 bg-white p-5">
          <h2 className="text-xl font-semibold tracking-tight text-ink">
            Have you visited this hospital before?
          </h2>
          <p className="mt-2 text-sm font-semibold leading-6 text-ink-soft">
            This helps the hospital find the right patient record for your account.
          </p>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => updateExistingHospitalPatient(false)}
              className="rounded-2xl border border-brand-100 bg-white p-5 text-left transition hover:border-brand-300 "
            >
              <span className="block font-semibold text-ink">
                New patient
              </span>
              <span className="mt-2 block text-sm font-semibold leading-6 text-ink-soft">
                This is my first time registering with the hospital.
              </span>
            </button>
            <button
              type="button"
              onClick={() => updateExistingHospitalPatient(true)}
              className="rounded-2xl border border-brand-deep-100 bg-white p-5 text-left transition hover:border-brand-300 "
            >
              <span className="block font-semibold text-ink">
                Old patient
              </span>
              <span className="mt-2 block text-sm font-semibold leading-6 text-ink-soft">
                I already have a hospital record here.
              </span>
            </button>
          </div>
        </section>
      ) : null}

      {profile?.needsCompletion && !needsPatientTypeChoice ? (
        <>
          {needsDraftReview ? (
            <p className="mt-6 rounded-xl border border-pending-200 bg-pending-50 p-4 text-sm leading-6 text-pending-950">
              Review your saved details, then select Save profile to finish registration.
            </p>
          ) : null}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-100 bg-white p-4">
            <p className="font-semibold text-ink">
              {patientRegistrationType === "old" ? "Existing hospital patient" : "New patient"}
            </p>
            <button
              type="button"
              onClick={() => {
                dirtyRef.current = true;
                clearPatientSignupChoice();
                clearPatientSignupDraft();
                setNeedsDraftReview(false);
                setPatientRegistrationType("");
              }}
              className="font-semibold text-accent-700 underline underline-offset-2"
            >
              Change patient type
            </button>
          </div>
        </>
      ) : null}

      {profile && !needsPatientTypeChoice ? (
        <form
          onSubmit={handleSubmit}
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
          <FormField label="Contact number" name="contactNumber" required value={profile.contactNumber} onChange={updateField} />
          <label className="text-sm font-semibold text-ink">
            Gender
            <select
              name="gender"
              value={profile.gender ?? ""}
              onChange={updateField}
              className="aesthetic-input mt-1"
            >
              <option value="">Prefer not to say</option>
              <option value="Female">Female</option>
              <option value="Male">Male</option>
            </select>
          </label>
          <FormField label="Date of birth" name="dateOfBirth" type="date" max={today} required value={profile.dateOfBirth} onChange={updateField} />
          <FormField label="Postal code" name="postalCode" value={profile.postalCode} onChange={updateField} />
          {shouldShowHospitalFields ? (
            <>
              <FormField label="Last visit date" name="lastHospitalVisitDate" type="date" max={today} value={profile.lastHospitalVisitDate} onChange={updateField} />
              <FormField label="Previous doctor" name="previousHospitalDoctor" value={profile.previousHospitalDoctor} onChange={updateField} className="sm:col-span-2" />
            </>
          ) : null}
          <FormField label="Address" name="addressLine" required value={profile.addressLine} onChange={updateField} className="sm:col-span-2" />
          <FormField label="City / Municipality" name="city" value={profile.city} onChange={updateField} />
          <FormField label="Province" name="province" value={profile.province} onChange={updateField} />
          <div className="sm:col-span-2">
            <label className="text-sm font-semibold text-ink">
              Priority lane
              <select
                name="priorityCategory"
                value={profile.priorityCategory ?? ""}
                onChange={updateField}
                className="aesthetic-input mt-1"
              >
                <option value="">None</option>
                <option value="SENIOR_CITIZEN">Senior citizen</option>
                <option value="PERSON_WITH_DISABILITY">Person with disability</option>
                <option value="PREGNANT">Pregnant</option>
              </select>
            </label>
            <p className="mt-2 text-sm font-semibold leading-6 text-ink-soft">
              Bring your Senior Citizen ID, PWD ID, or maternal record. The
              doctor&apos;s secretary verifies it at each visit before priority
              applies.
            </p>
          </div>
          <button disabled={saving || (profile.needsCompletion && showCounterConnection)} className="primary-action w-full sm:col-span-2">
            {saving
              ? "Saving..."
              : profile.needsCompletion
                ? "Complete profile"
                : "Save profile"}
          </button>
          {profile.needsCompletion && showCounterConnection ? (
            <p className="text-sm font-semibold text-ink-soft sm:col-span-2">
              Finish or cancel the counter connection before creating a new profile.
            </p>
          ) : null}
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

      <ExistingRecordMatchDialog
        open={matchCandidates.length > 0}
        candidates={matchCandidates}
        onClose={() => setMatchCandidates([])}
        onConnect={openCounterConnection}
        onDismiss={setAsideExistingRecord}
      />
    </section>
  );
}
