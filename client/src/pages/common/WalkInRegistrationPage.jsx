import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { usePatientSearch } from "../../hooks/usePatientSearch.js";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import { formatLongDate, getLocalDateText } from "../../utils/date.js";

const today = getLocalDateText();

/* Mirrors the minimum the search endpoint enforces, so the guidance and the
   server agree. */
const MINIMUM_SEARCH_LENGTH = 2;

/* Staff receive the full contact number; the secretary endpoint returns only
   the last four digits. */
function patientContactLabel(patient) {
  if (patient.contactNumber) {
    return patient.contactNumber;
  }

  return patient.contactNumberSuffix
    ? `•••• ${patient.contactNumberSuffix}`
    : "";
}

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
};

export function WalkInRegistrationPage({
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
    const { name, value } = event.target;
    setVisit((current) => ({ ...current, [name]: value }));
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
      const result = await registerWalkInVisit({
        ...visit,
        existingPatientId: mode === "existing" ? selectedPatientId : "",
        ...(mode === "new" ? { newPatient, confirmedNewPerson } : {}),
      });
      setLastRegistered({
        queueNumber: result.queueNumber,
        patientName: patientLabel,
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
        <div className="module-hero-card">
          <p className="text-xs font-black uppercase tracking-[0.2em] text-brand-300">
            {headerEyebrow}
          </p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-white">
            {headerTitle}
          </h1>
          <p className="mt-2 text-slate-300">{headerDescription}</p>
        </div>
      )}

      {/* Deliberately in the normal flow, not the status-success toast: that
          class auto-dismisses after 4.5s and takes the queue number with it. */}
      {lastRegistered ? (
        <div
          aria-live="polite"
          className="mt-5 rounded-xl border border-success-200 bg-success-50 p-5 shadow-sm shadow-success-900/5"
        >
          <p className="text-xs font-black uppercase tracking-[0.18em] text-success-700">
            Queue number issued
          </p>
          <p className="mt-1 text-4xl font-black tracking-tight text-success-900">
            {lastRegistered.queueNumber}
          </p>
          <p className="mt-2 text-sm font-semibold leading-6 text-success-900">
            {lastRegistered.patientName}
            {doctorSelectable ? null : ` · ${fixedDoctorName}`}
          </p>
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
          <h2 className="text-lg font-black tracking-tight text-pending-900">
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
                <p className="text-base font-black tracking-tight text-ink-soft">
                  {candidate.name}
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-600">
                  {`Born ${candidate.dateOfBirth} · •••• ${candidate.contactNumberSuffix}`}
                  {candidate.lastVisitDate
                    ? ` · last visit ${candidate.lastVisitDate}`
                    : " · no visits yet"}
                </p>
                <p className="mt-1 text-xs font-semibold text-slate-500">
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
              className="inline-flex items-center justify-center rounded-xl border border-pending-400 px-4 py-2.5 text-sm font-black text-pending-900 disabled:opacity-60"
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
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold text-ink-soft">
            Patient information
          </h2>
          {allowNewPatient ? (
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setMode("existing")}
                className={`rounded-xl px-4 py-2 text-sm font-semibold ${
                  mode === "existing"
                    ? "bg-brand-700 text-white"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                Existing patient
              </button>
              <button
                type="button"
                onClick={() => setMode("new")}
                className={`rounded-xl px-4 py-2 text-sm font-semibold ${
                  mode === "new"
                    ? "bg-brand-700 text-white"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                New patient
              </button>
            </div>
          ) : (
            <p className="mt-3 rounded-xl border border-info-200 bg-info-50 px-3 py-2 text-sm text-info-900">
              Search for an existing hospital patient record. OPD Staff must
              register first-time patients before they can be added here.
            </p>
          )}

          {mode === "existing" ? (
            <div className="mt-4">
              {liveSearch ? (
                <div ref={comboRef} className="relative">
                  {selectedPatient ? (
                    <div className="flex items-start justify-between gap-3 rounded-xl border border-brand-500 bg-brand-50 p-3">
                      <span>
                        <span className="block font-semibold text-ink-soft">
                          {selectedPatient.name}
                        </span>
                        <span className="text-sm text-slate-600">
                          {patientContactLabel(selectedPatient)}
                          {" | "}
                          {formatLongDate(selectedPatient.dateOfBirth)}
                          {selectedPatient.seenByYourDoctor
                            ? " | Seen by your doctor"
                            : ""}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={clearSelectedPatient}
                        className="quiet-action shrink-0 px-3 py-2 text-sm"
                      >
                        Change
                      </button>
                    </div>
                  ) : (
                    <>
                      <input
                        type="text"
                        role="combobox"
                        aria-expanded={showPanel}
                        aria-controls="walk-in-patient-options"
                        aria-autocomplete="list"
                        aria-activedescendant={
                          showPanel && activeIndex >= 0
                            ? `walk-in-patient-option-${activeIndex}`
                            : undefined
                        }
                        autoComplete="off"
                        placeholder={searchPlaceholder}
                        value={patientSearch}
                        onChange={(event) => {
                          setPatientSearch(event.target.value);
                          setComboOpen(true);
                          setActiveIndex(-1);
                        }}
                        onFocus={() => setComboOpen(true)}
                        onKeyDown={handleComboKeyDown}
                        className="aesthetic-input"
                      />

                      {/* Unmounted when closed rather than hidden: an
                          opacity-hidden panel stays in the accessibility tree
                          and the tab order. */}
                      {showPanel ? (
                        <ul
                          id="walk-in-patient-options"
                          role="listbox"
                          className="absolute inset-x-0 z-50 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-2xl shadow-slate-950/15"
                        >
                          {live.status === "too-short" ? (
                            <li className="px-3 py-2 text-sm text-slate-500">
                              Type at least {MINIMUM_SEARCH_LENGTH} characters to
                              search.
                            </li>
                          ) : live.status === "pending" ? (
                            <li className="px-3 py-2 text-sm text-slate-500">
                              Searching...
                            </li>
                          ) : live.status === "failed" ? (
                            <li className="px-3 py-2 text-sm text-slate-500">
                              Could not search right now. Keep typing to try
                              again.
                            </li>
                          ) : liveResults.length === 0 ? (
                            <li className="px-3 py-2 text-sm text-slate-500">
                              {allowNewPatient
                                ? "No matching patients. Use New patient to register them."
                                : "No matching patient record. Ask OPD Staff to register this new patient first."}
                            </li>
                          ) : (
                            liveResults.map((patient, index) => (
                              <li
                                key={patient.id}
                                id={`walk-in-patient-option-${index}`}
                                role="option"
                                aria-selected={index === activeIndex}
                                onMouseDown={(event) => event.preventDefault()}
                                onMouseEnter={() => setActiveIndex(index)}
                                onClick={() => choosePatient(patient)}
                                className={`cursor-pointer px-3 py-2 ${
                                  index === activeIndex ? "bg-brand-50" : "bg-white"
                                }`}
                              >
                                <span className="block font-semibold text-ink-soft">
                                  {patient.name}
                                </span>
                                <span className="text-sm text-slate-500">
                                  {patientContactLabel(patient)}
                                  {" | "}
                                  {formatLongDate(patient.dateOfBirth)}
                                  {patient.seenByYourDoctor
                                    ? " | Seen by your doctor"
                                    : ""}
                                </span>
                              </li>
                            ))
                          )}
                        </ul>
                      ) : null}
                    </>
                  )}

                  <p aria-atomic="true" aria-live="polite" className="sr-only">
                    {announcement}
                  </p>
                </div>
              ) : (
                <>
              <div className="flex gap-2">
                <input
                  minLength="2"
                  required
                  placeholder={searchPlaceholder}
                  value={patientSearch}
                  onChange={(event) => {
                    setPatientSearch(event.target.value);
                    if (searchHint) setSearchHint("");
                  }}
                  className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2"
                />
                <button
                  type="button"
                  onClick={findPatients}
                  className="rounded-xl border border-slate-300 px-4 py-2 font-semibold"
                >
                  Search
                </button>
              </div>
              {searchHint ? (
                <p className="mt-2 text-sm font-semibold text-slate-500">
                  {searchHint}
                </p>
              ) : null}
              <div className="mt-3 grid gap-2">
                {patients.map((patient) => (
                  <label
                    key={patient.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${
                      selectedPatientId === patient.id
                        ? "border-brand-500 bg-brand-50"
                        : "border-slate-200"
                    }`}
                  >
                    <input
                      type="radio"
                      name="patient"
                      value={patient.id}
                      checked={selectedPatientId === patient.id}
                      onChange={() => setSelectedPatientId(patient.id)}
                    />
                    <span>
                      <span className="block font-semibold text-ink-soft">
                        {patient.name}
                      </span>
                      <span className="text-sm text-slate-500">
                        {/* Staff see the full number; the secretary endpoint
                            returns only the last four digits. */}
                        {patient.contactNumber ??
                          (patient.contactNumberSuffix
                            ? `•••• ${patient.contactNumberSuffix}`
                            : "")}
                        {" | "}
                        {formatLongDate(patient.dateOfBirth)}
                        {patient.seenByYourDoctor ? " | Seen by your doctor" : ""}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
                </>
              )}
            </div>
          ) : (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700">
                First name
                <input required name="firstName" value={newPatient.firstName} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Last name
                <input required name="lastName" value={newPatient.lastName} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Contact number
                <input required name="contactNumber" value={newPatient.contactNumber} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Gender
                <select name="gender" value={newPatient.gender} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2">
                  <option value="">Prefer not to say</option>
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">
                Date of birth
                <input required type="date" max={today} name="dateOfBirth" value={newPatient.dateOfBirth} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                Address
                <input required name="addressLine" value={newPatient.addressLine} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-slate-700">
                City
                <input name="city" value={newPatient.city} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Province
                <input name="province" value={newPatient.province} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
              </label>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold text-ink-soft">Visit details</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {doctorSelectable ? (
              <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                Doctor
                <select required name="doctorId" value={visit.doctorId} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2">
                  {doctors.map((doctor) => (
                    <option key={doctor.id} value={doctor.id}>
                      {doctor.name} - {doctor.specialization}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              /* Read-only: the server resolves the doctor from the signed-in
                 secretary, so there is nothing to choose here. */
              <div className="text-sm font-medium text-slate-700 sm:col-span-2">
                Doctor
                <p className="mt-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-bold text-ink-soft">
                  {fixedDoctorName}
                </p>
              </div>
            )}
            <label className="text-sm font-medium text-slate-700">
              Visit date
              <input required type="date" min={today} max={today} name="appointmentDate" value={visit.appointmentDate} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Priority claim
              <select name="priorityCategory" value={visit.priorityCategory} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2">
                <option value="">None</option>
                <option value="SENIOR_CITIZEN">Senior citizen</option>
                <option value="PERSON_WITH_DISABILITY">PWD</option>
                <option value="PREGNANT">Pregnant</option>
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Start time
              <input required type="time" name="startTime" value={visit.startTime} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
            </label>
            <label className="text-sm font-medium text-slate-700">
              End time
              <input required type="time" name="endTime" value={visit.endTime} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
            </label>
            <label className="text-sm font-medium text-slate-700 sm:col-span-2">
              Checkup concern
              <textarea rows="3" name="reasonForVisit" value={visit.reasonForVisit} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
            </label>
          </div>
          {visit.priorityCategory ? (
            <p className="mt-4 rounded-xl bg-pending-50 p-3 text-sm text-pending-800">
              Priority remains pending until the doctor's secretary verifies
              the patient's supporting ID or condition.
            </p>
          ) : null}
          <button
            disabled={
              saving ||
              (doctorSelectable && !visit.doctorId) ||
              (mode === "existing" && !selectedPatientId)
            }
            className="mt-5 rounded-xl bg-brand-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
          >
            {saving ? "Registering..." : "Register and issue queue number"}
          </button>
        </div>
      </form>
    </section>
  );
}
