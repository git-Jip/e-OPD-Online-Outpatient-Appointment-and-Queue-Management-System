import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { usePatientSearch } from "../../hooks/usePatientSearch.js";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import { getLocalDateText } from "../../utils/date.js";
import { WalkInPatientInformation } from "./WalkInPatientInformation.jsx";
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
  appointmentDate: today,
  startTime: "08:00",
  endTime: "08:30",
  reasonForVisit: "",
  priorityCategory: "",
  invitePatient: false,
  inviteEmail: "",
};

export function WalkInRegistrationPage({
  headerClassName = "shared-hero-card",
  registerWalkInVisit,
  searchPatients,
  loadDoctors: loadDoctorList = null,
  doctorSelectable = true,
  fixedDoctorName = "",
  headerVariant = "hero",
  headerEyebrow = "OPD staff",
  headerTitle = "Walk-in registration",
  headerDescription = "Register a walk-in visit and issue a queue number immediately.",
  queueLinkTo = null,
  searchPlaceholder = "Name, contact number, or email",
  liveSearch = false,
  allowNewPatient = true,
  allowPatientInvitation = false,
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

  const live = usePatientSearch(patientSearch, {
    search: searchPatients,
    enabled: liveSearch && mode === "existing" && !selectedPatient,
    minimumLength: MINIMUM_SEARCH_LENGTH,
  });

  const liveResults = liveSearch ? live.results : [];
  const showPanel = liveSearch && comboOpen && !selectedPatient;
  const selectedRecord =
    selectedPatient?.id === selectedPatientId
      ? selectedPatient
      : patients.find((item) => item.id === selectedPatientId);
  const showInvitation =
    allowPatientInvitation &&
    (mode === "new" ||
      (Boolean(selectedPatientId) && selectedRecord?.hasOnlineAccount === false));

  useEffect(() => {
    if (!showInvitation) {
      setVisit((current) =>
        current.invitePatient || current.inviteEmail
          ? { ...current, invitePatient: false, inviteEmail: "" }
          : current,
      );
    }
  }, [showInvitation]);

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

  function choosePatient(patient) {
    setSelectedPatient(patient);
    setSelectedPatientId(patient.id);
    setComboOpen(false);
    setActiveIndex(-1);
  }

  function clearSelectedPatient() {
    setSelectedPatient(null);
    setSelectedPatientId("");
    setPatientSearch("");
    live.reset();
  }

  function handleComboKeyDown(event) {
    if (event.key === "Escape") {
      // Stopped so it does not also reach the layout's document-level Escape
      // handler and close something behind this panel.
      event.stopPropagation();

      if (comboOpen) {
        setComboOpen(false);
        setActiveIndex(-1);
      } else {
        setPatientSearch("");
        live.reset();
      }
      return;
    }

    if (event.key === "Tab") {
      setComboOpen(false);
      setActiveIndex(-1);
      return;
    }

    if (event.key === "Enter") {
      /* Safety-critical, not cosmetic: this input sits inside the form whose
         submit button issues a queue number, so an unprevented Enter would
         register a walk-in from the search box. */
      event.preventDefault();

      if (comboOpen && activeIndex >= 0 && liveResults[activeIndex]) {
        choosePatient(liveResults[activeIndex]);
      }
      return;
    }

    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
      return;
    }

    if (liveResults.length === 0) {
      return;
    }

    event.preventDefault();

    if (!comboOpen) {
      setComboOpen(true);
      setActiveIndex(event.key === "ArrowDown" ? 0 : liveResults.length - 1);
      return;
    }

    /* Wrapping, not clamping: the list is capped at ten, so there is no
       positional memory to protect, and wrapping saves the common
       "the one I want is last" move.
       Home/End are deliberately left alone -- intercepting them would break
       caret movement in a text input the user is still typing in. */
    setActiveIndex((current) => {
      const last = liveResults.length - 1;

      if (event.key === "ArrowDown") {
        return current >= last ? 0 : current + 1;
      }

      return current <= 0 ? last : current - 1;
    });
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
    const { name, value, checked, type } = event.target;
    setVisit((current) => ({
      ...current,
      [name]: type === "checkbox" ? checked : value,
      ...(name === "invitePatient" && !checked ? { inviteEmail: "" } : {}),
    }));
  }

  async function submitWalkIn(event, { confirmedNewPerson = false } = {}) {
    event?.preventDefault();
    setSaving(true);
    setError("");
    try {
      const patientLabel =
        mode === "existing"
          ? (selectedRecord?.name ?? "")
          : [newPatient.firstName, newPatient.middleName, newPatient.lastName]
              .filter(Boolean)
              .join(" ");
      const { invitePatient, inviteEmail, ...visitDetails } = visit;
      const result = await registerWalkInVisit({
        ...visitDetails,
        existingPatientId: mode === "existing" ? selectedPatientId : "",
        ...(mode === "new" ? { newPatient, confirmedNewPerson } : {}),
        ...(showInvitation && invitePatient
          ? { invitePatient: true, inviteEmail: inviteEmail.trim() }
          : {}),
      });
      setLastRegistered({
        queueNumber: result.queueNumber,
        patientName: patientLabel,
        invitationRequested: Boolean(result.invitationRequested),
      });
      setDuplicateCandidates([]);
      setSelectedPatientId("");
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
    setSelectedPatient({
      id: candidate.patientId,
      name: candidate.name,
      dateOfBirth: candidate.dateOfBirth,
      contactNumberSuffix: candidate.contactNumberSuffix,
      hasOnlineAccount: candidate.isLinkedOnline,
    });
    setSelectedPatientId(candidate.patientId);
    setPatientSearch(candidate.name);
    setComboOpen(false);
  }

  return (
    <section>
      {headerVariant === "compact" ? (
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
        <div
          aria-live="polite"
          className="mt-5 rounded-xl border border-success-200 bg-success-50 p-5"
        >
          <p className="text-sm font-semibold text-success-700">
            Queue number issued
          </p>
          <p className="mt-1 text-4xl font-semibold tracking-tight text-success-900">
            {lastRegistered.queueNumber}
          </p>
          <p className="mt-2 text-sm font-semibold leading-6 text-success-900">
            {lastRegistered.patientName}
            {doctorSelectable ? null : ` · ${fixedDoctorName}`}
          </p>
          {lastRegistered.invitationRequested ? (
            <p className="mt-2 text-sm leading-6 text-success-900">
              If this address can receive an invitation, the patient will get
              an email. They can also sign up on their own.
            </p>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-2">
            {queueLinkTo ? (
              <Link to={queueLinkTo} className="primary-action px-4 py-2.5 text-sm">
                Open the queue
              </Link>
            ) : null}
            <button
              type="button"
              onClick={() => setLastRegistered(null)}
              className="quiet-action px-4 py-2.5 text-sm"
            >
              Register another walk-in
            </button>
          </div>
        </div>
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

      <form onSubmit={submitWalkIn} className="mt-6 grid gap-6 lg:grid-cols-2">
        <WalkInPatientInformation {...{
          allowNewPatient, mode, setMode, liveSearch, comboRef, selectedPatient,
          clearSelectedPatient, showPanel, activeIndex, searchPlaceholder,
          patientSearch, setPatientSearch, setComboOpen, setActiveIndex,
          handleComboKeyDown, live, liveResults, choosePatient, announcement,
          searchHint, setSearchHint, findPatients, patients, selectedPatientId,
          setSelectedPatientId, newPatient, updatePatient, today, showInvitation,
          visit, updateVisit,
        }} />
        <WalkInVisitDetails {...{
          doctorSelectable, fixedDoctorName, doctors, visit, updateVisit, today,
          saving, mode, selectedPatientId,
        }} />
      </form>
    </section>
  );
}
