import { useCallback, useEffect, useRef, useState } from "react";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { usePatientSearch } from "../../hooks/usePatientSearch.js";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import { getDoctorAvailability } from "../../services/patientService.js";
import { getLocalDateText } from "../../utils/date.js";
import { WalkInPatientInformation } from "./WalkInPatientInformation.jsx";
import { WalkInRegistrationSuccess } from "./WalkInRegistrationSuccess.jsx";
import { WalkInVisitDetails } from "./WalkInVisitDetails.jsx";

const today = getLocalDateText();

/* Mirrors the minimum the search endpoint enforces, so the guidance and the
   server agree. */
const MINIMUM_SEARCH_LENGTH = 2;

const emptyPatient = {
  firstName: "",
  middleName: "",
  lastName: "",
  suffix: "",
  contactNumber: "",
  gender: "",
  addressLine: "",
  city: "Balayan",
  province: "Batangas",
  postalCode: "",
  dateOfBirth: "",
};
const emptyVisit = {
  doctorId: "",
  bookingPath: "SCHEDULE",
  appointmentDate: today,
  startTime: "08:00",
  endTime: "08:30",
  reasonForVisit: "",
  priorityCategory: "",
  inviteEmail: "",
};

export function WalkInRegistrationPage({
  headerClassName = "shared-hero-card",
  registerWalkInVisit,
  searchPatients,
  loadDoctors: loadDoctorList = null,
  doctorSelectable = true,
  fixedDoctorName = "",
  fixedDoctorId = "",
  headerVariant = "hero",
  headerEyebrow = "OPD staff",
  headerTitle = "Walk-in registration",
  headerDescription = "Register a walk-in for today's queue or book an appointment.",
  queueLinkTo = null,
  searchPlaceholder = "Name, contact number, or email",
  liveSearch = false,
  allowNewPatient = true,
  allowPatientInvitation = false,
  allowPatientConnection = false,
}) {
  const [mode, setMode] = useState("existing");
  const [doctors, setDoctors] = useState([]);
  const [patientSearch, setPatientSearch] = useState("");
  const [patients, setPatients] = useState([]);
  const [selectedPatientId, setSelectedPatientId] = useState("");
  const [newPatient, setNewPatient] = useState(emptyPatient);
  const [visit, setVisit] = useState(emptyVisit);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [lastRegistered, setLastRegistered] = useState(null);
  const [searchHint, setSearchHint] = useState("");
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [comboOpen, setComboOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [announcement, setAnnouncement] = useState("");
  const [duplicateCandidates, setDuplicateCandidates] = useState([]);
  const [appointmentTimes, setAppointmentTimes] = useState([]);
  const [checkingAppointmentTimes, setCheckingAppointmentTimes] = useState(false);
  const [appointmentTimesError, setAppointmentTimesError] = useState("");
  const [appointmentTimeHint, setAppointmentTimeHint] = useState("");
  const submittedSearch = useRef("");
  const comboRef = useRef(null);
  const lastAnnouncedRef = useRef("");

  const loadDoctors = useCallback(() => {
    if (!loadDoctorList) {
      return;
    }

    return loadDoctorList()
      .then((data) => {
        setDoctors(data);
        if (data[0]) {
          setVisit((current) => ({
            ...current,
            doctorId: current.doctorId || data[0].id,
          }));
        }
      })
      .catch((requestError) => setError(getApiError(requestError)));
  }, [loadDoctorList]);

  useEffect(() => {
    loadDoctors();
  }, [loadDoctors]);

  /* Deliberately no search replay here. The socket fires on every
     data:changed event system-wide, which would be a second uncoordinated
     writer racing the debounced keystroke effect -- and a patient's identity
     does not change mid-lookup, so it bought nothing. */
  useRealtimeRefresh(loadDoctors);

  const visitDoctorId = doctorSelectable ? visit.doctorId : fixedDoctorId;
  useEffect(() => {
    if (visit.bookingPath !== "APPOINTMENT" || !visitDoctorId) {
      setAppointmentTimes([]);
      setCheckingAppointmentTimes(false);
      setAppointmentTimesError("");
      setAppointmentTimeHint("");
      return undefined;
    }

    let active = true;
    setAppointmentTimes([]);
    setCheckingAppointmentTimes(true);
    setAppointmentTimesError("");
    setAppointmentTimeHint("");
    getDoctorAvailability(visitDoctorId, visit.appointmentDate)
      .then((availability) => {
        if (!active) return;
        const times = availability.appointmentTimes ?? [];
        setAppointmentTimes(times);
        if (times.length > 0) return;
        if (availability.hasClinicSchedule && !availability.appointmentWindows?.length) {
          setAppointmentTimeHint("This doctor accepts clinic-list registrations only on this date. Choose a date that offers By appointment.");
        } else if (availability.appointmentWindows?.length) {
          setAppointmentTimeHint("No appointment times remain on this date. Choose another date.");
        } else {
          setAppointmentTimeHint("No appointment hours are set for this doctor on this date. Choose another date, or ask the doctor to use Both in Schedules.");
        }
      })
      .catch((requestError) => {
        if (active) setAppointmentTimesError(getApiError(requestError));
      })
      .finally(() => {
        if (active) setCheckingAppointmentTimes(false);
      });
    return () => { active = false; };
  }, [visit.bookingPath, visit.appointmentDate, visitDoctorId]);

  const live = usePatientSearch(patientSearch, {
    search: searchPatients,
    enabled: liveSearch && mode === "existing" && !selectedPatient,
    minimumLength: MINIMUM_SEARCH_LENGTH,
  });

  const liveResults = liveSearch ? live.results : [];
  const showPanel = liveSearch && comboOpen && !selectedPatient;
  const offerPatientInvitation =
    allowPatientInvitation &&
    (mode === "new" || Boolean(selectedPatient?.isInvitationEligible));

  // Announced once the typing settles, and only when the count changes, so a
  // screen reader is not interrupted on every keystroke.
  useEffect(() => {
    if (!liveSearch || live.status !== "ready") {
      return;
    }

    const summary =
      live.results.length === 0
        ? "No matching patients."
        : `${live.results.length} ${live.results.length === 1 ? "patient" : "patients"} found.`;

    if (summary !== lastAnnouncedRef.current) {
      lastAnnouncedRef.current = summary;
      setAnnouncement(summary);
    }
  }, [liveSearch, live.status, live.results]);

  // Matches the ProfileMenu pattern: close on an outside press.
  useEffect(() => {
    if (!showPanel) {
      return undefined;
    }

    function closeWhenOutside(event) {
      if (!comboRef.current?.contains(event.target)) {
        setComboOpen(false);
      }
    }

    document.addEventListener("mousedown", closeWhenOutside);

    return () => document.removeEventListener("mousedown", closeWhenOutside);
  }, [showPanel]);

  function resetInvitation() {
    setVisit((current) => ({ ...current, inviteEmail: "" }));
  }

  function changeMode(nextMode) {
    if (nextMode === mode) return;
    setMode(nextMode);
    resetInvitation();
  }

  function changePatientSearch(value) {
    setPatientSearch(value);
    setSelectedPatient(null);
    setSelectedPatientId("");
    resetInvitation();
  }

  function choosePatient(patient) {
    setSelectedPatient(patient);
    setSelectedPatientId(patient.id);
    setComboOpen(false);
    setActiveIndex(-1);
    resetInvitation();
  }

  function clearSelectedPatient() {
    setSelectedPatient(null);
    setSelectedPatientId("");
    setPatientSearch("");
    live.reset();
    resetInvitation();
  }

  async function findPatients(event) {
    event.preventDefault();
    setError("");

    const search = patientSearch.trim();

    /* The Search control is a type="button" with an onClick, so the input's
       minLength never fires. Guard here instead: a too-short term is the user
       still typing, not an error, so it gets a quiet hint rather than a
       request that comes back rejected. */
    if (search.length < MINIMUM_SEARCH_LENGTH) {
      setSearchHint(
        `Type at least ${MINIMUM_SEARCH_LENGTH} characters to search.`,
      );
      return;
    }

    setSearchHint("");

    try {
      setPatients(await searchPatients(search));
      submittedSearch.current = search;
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  function updatePatient(event) {
    const { name, value } = event.target;
    setNewPatient((current) => ({ ...current, [name]: value }));
  }

  function updateVisit(event) {
    const { name, value } = event.target;
    setVisit((current) => {
      if (name === "bookingPath") {
        return {
          ...current,
          bookingPath: value,
          appointmentDate: value === "SCHEDULE" ? today : current.appointmentDate,
          startTime: value === "APPOINTMENT" ? "" : "08:00",
          endTime: value === "APPOINTMENT" ? "" : "08:30",
        };
      }
      if (current.bookingPath === "APPOINTMENT" &&
          (name === "doctorId" || name === "appointmentDate")) {
        return { ...current, [name]: value, startTime: "", endTime: "" };
      }
      return { ...current, [name]: value };
    });
  }

  function selectAppointmentTime(event) {
    const slot = appointmentTimes.find((item) => item.startTime === event.target.value);
    setVisit((current) => ({
      ...current,
      startTime: slot?.startTime ?? "",
      endTime: slot?.endTime ?? "",
    }));
  }

  async function submitWalkIn(event, { confirmedNewPerson = false } = {}) {
    event?.preventDefault();
    setSaving(true);
    setError("");
    try {
      const patientLabel =
        mode === "existing"
          ? (selectedPatient?.name ??
            patients.find((item) => item.id === selectedPatientId)?.name ??
            "")
          : [newPatient.firstName, newPatient.lastName].filter(Boolean).join(" ");
      const { inviteEmail, ...visitDetails } = visit;
      const agreedEmail = inviteEmail.trim();
      const invitationRequested = offerPatientInvitation && Boolean(agreedEmail);
      const result = await registerWalkInVisit({
        ...visitDetails,
        existingPatientId: mode === "existing" ? selectedPatientId : "",
        ...(mode === "new" ? { newPatient, confirmedNewPerson } : {}),
        ...(allowPatientInvitation ? {
          invitePatient: invitationRequested,
          ...(invitationRequested ? { inviteEmail: agreedEmail } : {}),
        } : {}),
      });
      setLastRegistered({
        bookingPath: result.bookingPath,
        queueNumber: result.queueNumber,
        patientName: patientLabel,
        patientId: result.patientId,
        accountConnectionEligible: result.accountConnectionEligible,
        newPatient: mode === "new",
        registrationHandoff: mode === "new" ? result.registrationHandoff ?? null : null,
        registrationHandoffUnavailable: mode === "new" && Boolean(result.registrationHandoffUnavailable),
        invitationFeedback: invitationRequested
          ? result.invitationSent
            ? "Supabase accepted the invitation request. Email delivery is not confirmed; ask the patient to check their inbox."
            : result.invitationError === "outcome-unknown"
              ? "The visit is registered. We could not confirm whether Supabase accepted the invitation. Ask the patient to check their inbox before trying again."
              : result.invitationError === "ineligible"
                ? "The visit is registered. This record is not eligible for an invitation."
                : "The visit is registered. The invitation could not be confirmed. Ask the patient to check their inbox before trying again."
          : null,
      });
      setDuplicateCandidates([]);
      setSelectedPatientId("");
      setSelectedPatient(null);
      setPatients([]);
      setPatientSearch("");
      submittedSearch.current = "";
      setNewPatient(emptyPatient);
      setVisit((current) => ({
        ...emptyVisit,
        doctorId: current.doctorId,
      }));
    } catch (requestError) {
      /* Someone matching this person is already on file. Shown as a panel
         rather than a toast, because the clerk has to read it and choose, and
         the entered details stay put either way. */
      const details = requestError.response?.data?.details;

      if (details?.code === "WALK_IN_DUPLICATE_CANDIDATES") {
        setDuplicateCandidates(details.candidates);
        return;
      }

      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  function selectExistingCandidate(candidate) {
    setDuplicateCandidates([]);
    setMode("existing");
    resetInvitation();
    setSelectedPatient({
      id: candidate.patientId,
      name: candidate.name,
      dateOfBirth: candidate.dateOfBirth,
      contactNumberSuffix: candidate.contactNumberSuffix,
      isInvitationEligible: candidate.isInvitationEligible,
    });
    setSelectedPatientId(candidate.patientId);
    setPatientSearch(candidate.name);
    setComboOpen(false);
  }

  return (
    <section>
      {headerVariant === "workspace" ? (
        <header className="mb-8 flex items-start gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-brand-100 bg-brand-50 text-brand-800"><LineIcon name="userPlus" className="h-6 w-6" /></span>
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wider text-brand-800">Patient registration</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{headerTitle}</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-soft">{headerDescription}</p>
          </div>
        </header>
      ) : headerVariant === "compact" ? (
        <PageHeader
          title={headerTitle}
          description={headerDescription}
          meta={doctorSelectable ? null : <span>Doctor: {fixedDoctorName}</span>}
        />
      ) : (
        <div className={headerClassName}>
          <p className="text-sm font-semibold text-(--hero-eyebrow)">
            {headerEyebrow}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">
            {headerTitle}
          </h1>
          <p className="mt-2 text-(--hero-body)">{headerDescription}</p>
        </div>
      )}

      {/* Deliberately in the normal flow, not the status-success toast: that
          class auto-dismisses after 4.5s and takes the queue number with it. */}
      {lastRegistered ? (
        <WalkInRegistrationSuccess
          registration={lastRegistered}
          doctorSelectable={doctorSelectable}
          fixedDoctorName={fixedDoctorName}
          queueLinkTo={queueLinkTo}
          pendingLinkTo={doctorSelectable ? "/staff/appointments" : "/secretary/appointments"}
          allowPatientConnection={allowPatientConnection}
          onDismiss={() => setLastRegistered(null)}
          onHandoffClosed={() => setLastRegistered((current) => current
            ? { ...current, registrationHandoff: null, registrationHandoffUnavailable: false, handoffClosed: true }
            : current)}
        />
      ) : null}

      {error ? <div className="status-error">{error}</div> : null}

      {duplicateCandidates.length > 0 ? (
        <div
          role="alert"
          className="mt-6 rounded-2xl border border-pending-300 bg-pending-50 p-5"
        >
          <h2 className="text-lg font-semibold tracking-tight text-pending-900">
            This patient may already be registered
          </h2>
          <p className="mt-1 text-sm font-semibold leading-6 text-pending-800">
            Select the existing record so the visit is added to their history.
            Only register a new record if the person in front of you is someone
            else.
          </p>

          <ul className="mt-4 space-y-3">
            {duplicateCandidates.map((candidate) => (
              <li
                key={candidate.patientId}
                className="rounded-xl border border-pending-200 bg-white p-4"
              >
                <p className="text-base font-semibold tracking-tight text-ink-soft">
                  {candidate.name}
                </p>
                <p className="mt-1 text-sm font-semibold text-ink-soft">
                  {`Born ${candidate.dateOfBirth} · •••• ${candidate.contactNumberSuffix}`}
                  {candidate.lastVisitDate
                    ? ` · last visit ${candidate.lastVisitDate}`
                    : " · no visits yet"}
                </p>
                <p className="mt-1 text-xs font-semibold text-ink-soft">
                  {candidate.isLinkedOnline
                    ? "Has an online account"
                    : "Counter record, not linked to an online account"}
                </p>
                <button
                  type="button"
                  onClick={() => selectExistingCandidate(candidate)}
                  className="primary-action mt-3"
                >
                  Use this existing patient
                </button>
              </li>
            ))}
          </ul>

          <div className="mt-4 flex flex-col gap-2 border-t border-pending-200 pt-4 sm:flex-row">
            <button
              type="button"
              disabled={saving}
              onClick={() => submitWalkIn(null, { confirmedNewPerson: true })}
              className="inline-flex items-center justify-center rounded-xl border border-pending-400 px-4 py-2.5 text-sm font-semibold text-pending-900 disabled:opacity-60"
            >
              This is a different person &mdash; register anyway
            </button>
            <button
              type="button"
              onClick={() => setDuplicateCandidates([])}
              className="quiet-action px-4 py-2.5 text-sm"
            >
              Back to the form
            </button>
          </div>
        </div>
      ) : null}

      {!lastRegistered ? <form onSubmit={submitWalkIn} className="mt-6 grid items-start gap-6 lg:grid-cols-2">
        <WalkInPatientInformation
          allowNewPatient={allowNewPatient}
          mode={mode}
          onModeChange={changeMode}
          liveSearch={liveSearch}
          selectedPatient={selectedPatient}
          clearSelectedPatient={clearSelectedPatient}
          comboRef={comboRef}
          comboOpen={comboOpen}
          showPanel={showPanel}
          activeIndex={activeIndex}
          searchPlaceholder={searchPlaceholder}
          patientSearch={patientSearch}
          changePatientSearch={changePatientSearch}
          setComboOpen={setComboOpen}
          setActiveIndex={setActiveIndex}
          live={live}
          liveResults={liveResults}
          choosePatient={choosePatient}
          announcement={announcement}
          findPatients={findPatients}
          searchHint={searchHint}
          setSearchHint={setSearchHint}
          patients={patients}
          selectedPatientId={selectedPatientId}
          newPatient={newPatient}
          updatePatient={updatePatient}
          today={today}
          minimumSearchLength={MINIMUM_SEARCH_LENGTH}
          visit={visit}
          updateVisit={updateVisit}
          offerPatientInvitation={offerPatientInvitation}
          allowPatientConnection={allowPatientConnection}
        />

        <WalkInVisitDetails
          doctorSelectable={doctorSelectable}
          doctors={doctors}
          visit={visit}
          updateVisit={updateVisit}
          appointmentTimes={appointmentTimes}
          checkingAppointmentTimes={checkingAppointmentTimes}
          appointmentTimesError={appointmentTimesError}
          appointmentTimeHint={appointmentTimeHint}
          selectAppointmentTime={selectAppointmentTime}
          fixedDoctorName={fixedDoctorName}
          today={today}
          saving={saving}
          mode={mode}
          selectedPatientId={selectedPatientId}
        />
      </form> : null}
    </section>
  );
}
