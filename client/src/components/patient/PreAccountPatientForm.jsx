import { SearchableSelect } from "../common/SearchableSelect.jsx";
import { useState } from "react";
import { Link } from "react-router-dom";
import { FormField } from "../common/FormField.jsx";
import { getLocalDateText } from "../../utils/date.js";
import { isPastPatientDate, validatePatientDetails } from "../../../../shared/patientValidation.js";

const today = getLocalDateText();
const previousDay = new Date();
previousDay.setDate(previousDay.getDate() - 1);
const latestPastDate = getLocalDateText(previousDay);

function emptyDetails() {
  return {
    firstName: "",
    middleName: "",
    lastName: "",
    suffix: "",
    contactNumber: "",
    gender: "",
    dateOfBirth: "",
    addressLine: "",
    lastHospitalVisitDate: "",
    previousHospitalDoctor: "",
  };
}

function contactNumberInputError(value) {
  return /[^0-9]/.test(value.trim()) ? "Use digits only in the contact number." : undefined;
}

function validateDetails(details, isExistingPatient) {
  const errors = validatePatientDetails(details, today);
  const contactError = contactNumberInputError(details.contactNumber);
  if (contactError) errors.contactNumber = contactError;
  if (details.previousHospitalDoctor.trim().length > 350) {
    errors.previousHospitalDoctor = "Use 350 characters or fewer.";
  }
  if (isExistingPatient && details.lastHospitalVisitDate && !isPastPatientDate(details.lastHospitalVisitDate, today)) {
    errors.lastHospitalVisitDate = "Last visit date must be before today.";
  }

  return errors;
}

export function PreAccountPatientForm({ patientChoice, initialDetails, onChangeType, onContinue }) {
  const [details, setDetails] = useState(() => ({ ...emptyDetails(), ...initialDetails }));
  const [errors, setErrors] = useState({});
  const [attemptedContinue, setAttemptedContinue] = useState(false);
  const isExistingPatient = patientChoice === "old";

  function updateField(event) {
    const { name, value } = event.target;
    const nextDetails = { ...details, [name]: value };
    setDetails(nextDetails);
    if (name === "contactNumber") {
      setErrors((current) => ({ ...current, contactNumber: contactNumberInputError(value) }));
      return;
    }
    const incompleteName = (name === "firstName" || name === "lastName")
      && value.trim().length < 2 && !/\p{N}/u.test(value);
    const fieldError = !attemptedContinue && incompleteName
      ? undefined
      : validateDetails(nextDetails, isExistingPatient)[name];
    setErrors((current) => ({ ...current, [name]: fieldError }));
  }

  function continueToAccount(event) {
    event.preventDefault();
    setAttemptedContinue(true);
    const nextErrors = validateDetails(details, isExistingPatient);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    onContinue(isExistingPatient ? details : {
      ...details,
      lastHospitalVisitDate: "",
      previousHospitalDoctor: "",
    });
  }

  return (
    <section aria-labelledby="patient-information-heading" className="w-full">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-accent-700">
            {isExistingPatient ? "Existing hospital patient" : "New patient"}
          </p>
          <h2 id="patient-information-heading" className="mt-2 text-2xl font-semibold tracking-tight text-ink">
            Patient information
          </h2>
        </div>
        <button type="button" onClick={() => onChangeType(details)} className="text-sm font-semibold text-accent-700 underline underline-offset-2">
          Back to patient type
        </button>
      </div>

      <p className="mt-3 text-sm text-ink-soft">
        Read the <Link to="/privacy" className="font-semibold text-accent-700 underline underline-offset-2">Privacy Notice</Link> before entering your details.
      </p>
      <form onSubmit={continueToAccount} noValidate className="mt-5 grid gap-4 sm:grid-cols-2">
        <FormField label="First name" name="firstName" autoComplete="off" required showRequiredIndicator maxLength={100} value={details.firstName} error={errors.firstName} onChange={updateField} />
        <FormField label="Middle name" name="middleName" autoComplete="off" maxLength={100} value={details.middleName} error={errors.middleName} onChange={updateField} />
        <FormField label="Last name" name="lastName" autoComplete="off" required showRequiredIndicator maxLength={100} value={details.lastName} error={errors.lastName} onChange={updateField} />
        <FormField label="Suffix" name="suffix" autoComplete="off" maxLength={20} value={details.suffix} error={errors.suffix} onChange={updateField} />
        <FormField label="Contact number" name="contactNumber" type="tel" inputMode="numeric" autoComplete="off" required showRequiredIndicator maxLength={11} value={details.contactNumber} error={errors.contactNumber} onChange={updateField} />
        <label className="block text-sm font-semibold text-ink">
          Gender
          <SearchableSelect name="gender" value={details.gender} onChange={updateField} className="aesthetic-input mt-1.5">
            <option value="">Prefer not to say</option>
            <option value="Female">Female</option>
            <option value="Male">Male</option>
          </SearchableSelect>
        </label>
        <FormField label="Date of birth" name="dateOfBirth" type="date" autoComplete="off" required showRequiredIndicator max={latestPastDate} value={details.dateOfBirth} error={errors.dateOfBirth} onChange={updateField} />
        <FormField label="Address" name="addressLine" autoComplete="off" required showRequiredIndicator maxLength={255} value={details.addressLine} error={errors.addressLine} onChange={updateField} className="sm:col-span-2" />
        {isExistingPatient ? (
          <>
            <FormField label="Last visit date" name="lastHospitalVisitDate" type="date" autoComplete="off" max={latestPastDate} value={details.lastHospitalVisitDate} error={errors.lastHospitalVisitDate} onChange={updateField} />
            <FormField label="Previous doctor" name="previousHospitalDoctor" autoComplete="off" maxLength={350} value={details.previousHospitalDoctor} error={errors.previousHospitalDoctor} onChange={updateField} />
          </>
        ) : null}
        <button type="submit" className="primary-action w-full sm:col-span-2">Continue</button>
      </form>
    </section>
  );
}
