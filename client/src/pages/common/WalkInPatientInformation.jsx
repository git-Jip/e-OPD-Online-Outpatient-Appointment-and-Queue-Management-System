import { formatLongDate } from "../../utils/date.js";

const MINIMUM_SEARCH_LENGTH = 2;

function patientContactLabel(patient) {
  if (patient.contactNumber) return patient.contactNumber;
  return patient.contactNumberSuffix ? `•••• ${patient.contactNumberSuffix}` : "";
}

export function WalkInPatientInformation({
  allowNewPatient, mode, setMode, liveSearch, comboRef, selectedPatient,
  clearSelectedPatient, showPanel, activeIndex, searchPlaceholder,
  patientSearch, setPatientSearch, setComboOpen, setActiveIndex,
  handleComboKeyDown, live, liveResults, choosePatient, announcement,
  searchHint, setSearchHint, findPatients, patients, selectedPatientId,
  setSelectedPatientId, newPatient, updatePatient, today, showInvitation,
  visit, updateVisit,
}) {
  return (
        <div className="rounded-2xl border border-hairline bg-white p-5">
          <h2 className="text-lg font-semibold text-ink-soft">
            Patient information
          </h2>
          {allowNewPatient ? (
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setMode("existing")}
                className={`rounded-xl px-4 py-2 text-sm font-semibold ${
                  mode === "existing"
                    ? "bg-accent-cta text-white"
                    : "bg-canvas-muted text-ink-soft"
                }`}
              >
                Existing patient
              </button>
              <button
                type="button"
                onClick={() => setMode("new")}
                className={`rounded-xl px-4 py-2 text-sm font-semibold ${
                  mode === "new"
                    ? "bg-accent-cta text-white"
                    : "bg-canvas-muted text-ink-soft"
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
                        <span className="text-sm text-ink-soft">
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
                          className="absolute inset-x-0 z-50 mt-1 max-h-72 overflow-y-auto rounded-xl border border-hairline bg-white py-1"
                        >
                          {live.status === "too-short" ? (
                            <li className="px-3 py-2 text-sm text-ink-soft">
                              Type at least {MINIMUM_SEARCH_LENGTH} characters to
                              search.
                            </li>
                          ) : live.status === "pending" ? (
                            <li className="px-3 py-2 text-sm text-ink-soft">
                              Searching...
                            </li>
                          ) : live.status === "failed" ? (
                            <li className="px-3 py-2 text-sm text-ink-soft">
                              Could not search right now. Keep typing to try
                              again.
                            </li>
                          ) : liveResults.length === 0 ? (
                            <li className="px-3 py-2 text-sm text-ink-soft">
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
                                <span className="text-sm text-ink-soft">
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
                  className="min-w-0 flex-1 rounded-xl border border-hairline px-3 py-2"
                />
                <button
                  type="button"
                  onClick={findPatients}
                  className="rounded-xl border border-hairline px-4 py-2 font-semibold"
                >
                  Search
                </button>
              </div>
              {searchHint ? (
                <p className="mt-2 text-sm font-semibold text-ink-soft">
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
                        : "border-hairline"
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
                      <span className="text-sm text-ink-soft">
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
              <label className="text-sm font-medium text-ink">
                First name
                <input required name="firstName" value={newPatient.firstName} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-ink">
                Middle name
                <input name="middleName" value={newPatient.middleName} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-ink">
                Last name
                <input required name="lastName" value={newPatient.lastName} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-ink">
                Contact number
                <input required name="contactNumber" value={newPatient.contactNumber} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-ink">
                Gender
                <select name="gender" value={newPatient.gender} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2">
                  <option value="">Prefer not to say</option>
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                </select>
              </label>
              <label className="text-sm font-medium text-ink">
                Date of birth
                <input required type="date" max={today} name="dateOfBirth" value={newPatient.dateOfBirth} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-ink sm:col-span-2">
                Address
                <input required name="addressLine" value={newPatient.addressLine} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-ink">
                City
                <input name="city" value={newPatient.city} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-ink">
                Province
                <input name="province" value={newPatient.province} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2" />
              </label>
            </div>
          )}
          {showInvitation ? (
            <div className="mt-5 rounded-xl border border-hairline bg-canvas-soft p-4">
              <label className="flex items-start gap-3 text-sm font-medium text-ink">
                <input
                  type="checkbox"
                  name="invitePatient"
                  checked={visit.invitePatient}
                  onChange={updateVisit}
                  className="mt-0.5"
                />
                Offer this patient an online account
              </label>
              {visit.invitePatient ? (
                <div className="mt-3">
                  <label className="text-sm font-medium text-ink">
                    Patient email address
                    <input
                      required
                      type="email"
                      name="inviteEmail"
                      autoComplete="email"
                      maxLength={255}
                      value={visit.inviteEmail}
                      onChange={updateVisit}
                      className="mt-1 w-full rounded-xl border border-hairline px-3 py-2"
                    />
                  </label>
                  <p className="mt-2 text-sm text-ink-soft">
                    We email the patient a link. They choose their own username
                    and password — you will not see them.
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

  );
}
