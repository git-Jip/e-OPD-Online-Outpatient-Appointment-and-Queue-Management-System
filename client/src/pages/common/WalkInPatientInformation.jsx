import { NewWalkInPatientFields } from "../../components/patient/NewWalkInPatientFields.jsx";
import { formatLongDate } from "../../utils/date.js";
import { StaffAccountConnection } from "../../components/patient/StaffAccountConnection.jsx";
import { StaffPatientInvitation } from "../../components/patient/StaffPatientInvitation.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { FormField } from "../../components/common/FormField.jsx";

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

export function WalkInPatientInformation({
  allowNewPatient,
  mode,
  onModeChange,
  liveSearch,
  selectedPatient,
  clearSelectedPatient,
  comboRef,
  comboOpen,
  showPanel,
  activeIndex,
  searchPlaceholder,
  patientSearch,
  changePatientSearch,
  setComboOpen,
  setActiveIndex,
  live,
  liveResults,
  choosePatient,
  announcement,
  findPatients,
  searchHint,
  setSearchHint,
  patients,
  selectedPatientId,
  newPatient,
  updatePatient,
  fieldErrors,
  validateField,
  today,
  minimumSearchLength,
  visit,
  updateVisit,
  offerPatientInvitation,
  allowPatientConnection,
  clinicFirst = false,
}) {
  function handleComboKeyDown(event) {
    if (event.key === "Escape") {
      // Stopped so it does not also reach the layout's document-level Escape
      // handler and close something behind this panel.
      event.stopPropagation();

      if (comboOpen) {
        setComboOpen(false);
        setActiveIndex(-1);
      } else {
        changePatientSearch("");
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

  return (
    <section className="min-w-0 rounded-2xl border border-hairline bg-white p-5 sm:p-6" aria-label="Patient information">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-semibold text-brand-800">{clinicFirst ? "2" : "1"}</span>
        <h2 className="text-lg font-semibold text-ink">Patient information</h2>
      </div>
      {allowNewPatient ? (
        <div className="mt-5 flex w-fit max-w-full flex-wrap gap-1 rounded-xl bg-canvas-soft p-1" role="group" aria-label="Patient registration type">
          <button
            type="button"
            aria-pressed={mode === "existing"}
            data-view-tab
            onClick={() => onModeChange("existing")}
            className={`rounded-lg px-3 py-2.5 text-sm font-medium ${
              mode === "existing"
                ? "bg-white text-brand-900 shadow-sm"
                : "text-ink-soft hover:text-ink"
            }`}
          >
            Existing patient
          </button>
          <button
            type="button"
            aria-pressed={mode === "new"}
            data-view-tab
            onClick={() => onModeChange("new")}
            className={`rounded-lg px-3 py-2.5 text-sm font-medium ${
              mode === "new"
                ? "bg-white text-brand-900 shadow-sm"
                : "text-ink-soft hover:text-ink"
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
                <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-brand-100 bg-brand-50/60 p-4">
                  <span className="min-w-0 flex-1 basis-40">
                    <span className="mb-1 block text-xs font-medium text-brand-800">Selected patient</span>
                    <span className="block break-words font-semibold text-ink">
                      {selectedPatient.name}
                    </span>
                    <span className="mt-1 block text-sm leading-6 text-ink-soft">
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
                  <label className="mb-2 block text-sm font-medium text-ink" htmlFor="walk-in-patient-search">Find a patient</label>
                  <div className="relative">
                  <svg aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8"><circle cx="10.5" cy="10.5" r="6.5" /><path strokeLinecap="round" d="m16 16 4.5 4.5" /></svg>
                  <input
                    id="walk-in-patient-search"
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
                      changePatientSearch(event.target.value);
                      setComboOpen(true);
                      setActiveIndex(-1);
                    }}
                    onFocus={() => setComboOpen(true)}
                    onKeyDown={handleComboKeyDown}
                    className="aesthetic-input pl-10"
                  />
                  </div>

                  {/* Unmounted when closed rather than hidden: an
                      opacity-hidden panel stays in the accessibility tree
                      and the tab order. */}
                  {showPanel ? (
                    <ul
                      id="walk-in-patient-options"
                      role="listbox"
                      className="absolute inset-x-0 z-50 mt-1 max-h-72 overflow-y-auto rounded-xl border border-hairline bg-white py-1 shadow-lg"
                    >
                      {live.status === "too-short" || live.status === "idle" ? (
                        <li className="px-3 py-2 text-sm text-ink-soft">
                          Type at least {minimumSearchLength} characters to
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
              {!selectedPatient && !patientSearch ? (
                <div className="mt-5 flex items-start gap-3 rounded-xl bg-canvas-soft p-4">
                  <LineIcon name="users" className="mt-0.5 h-5 w-5 shrink-0 text-ink-soft" />
                  <p className="text-sm leading-6 text-ink-soft">Search by name or contact number to use the patient's existing record.{allowNewPatient ? " Choose New patient if they have not registered before." : ""}</p>
                </div>
              ) : null}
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
                changePatientSearch(event.target.value);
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
                  onChange={() => choosePatient(patient)}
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
        <NewWalkInPatientFields newPatient={newPatient} updatePatient={updatePatient} today={today} errors={fieldErrors} onBlur={validateField} />
      )}
      {offerPatientInvitation ? (
        <div className="mt-6 border-t border-hairline pt-5">
          <FormField
            label="Patient email (optional)"
            id="walk-in-invite-email"
            name="inviteEmail"
            type="email"
            maxLength={255}
            autoComplete="off"
            value={visit.inviteEmail}
            onChange={updateVisit}
            onBlur={validateField}
            error={fieldErrors?.inviteEmail}
          />
          <p id="walk-in-invite-email-help" className="mt-2 text-xs leading-5 text-ink-soft">
            Enter an email only if the patient wants an online account. An invitation is sent after registration, and the patient creates their own password or uses Google. Leave blank otherwise.
          </p>
        </div>
      ) : null}
      {allowPatientConnection && mode === "existing" && selectedPatient?.isInvitationEligible && selectedPatient.hasEmailInvitation ? (
        <StaffPatientInvitation key={selectedPatient.id} patientId={selectedPatient.id} canResend={selectedPatient.canResendInvitation} canRestoreEmail={selectedPatient.canRestoreInvitationEmail} />
      ) : allowPatientConnection && mode === "existing" && selectedPatient?.isInvitationEligible && !(offerPatientInvitation && visit.inviteEmail?.trim()) ? (
        <StaffAccountConnection
          key={selectedPatient.id}
          patientId={selectedPatient.id}
          patientName={selectedPatient.name}
        />
      ) : null}
    </section>
  );
}
