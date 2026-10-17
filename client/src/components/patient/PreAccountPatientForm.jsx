import { useState } from "react";
import { FormField } from "../common/FormField.jsx";
import { getLocalDateText } from "../../utils/date.js";

const today = getLocalDateText();
const previousDay = new Date();
previousDay.setDate(previousDay.getDate() - 1);
const latestPastDate = getLocalDateText(previousDay);
const contactNumberPattern = /^\+?[0-9]{10,15}$/;
const seniorCitizenAge = 60;

function getAgeOn(dateOfBirth) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth ?? "")) return null;
  const years = Number(today.slice(0, 4)) - Number(dateOfBirth.slice(0, 4));
  return today.slice(5) < dateOfBirth.slice(5) ? years - 1 : years;
}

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
    city: "",
    province: "",
    postalCode: "",
    lastHospitalVisitDate: "",
    previousHospitalDoctor: "",
    priorityCategory: "",
  };
}

function isPastDate(value) {
  const parsed = new Date(`${value}T00:00:00`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(parsed.getTime())
    && getLocalDateText(parsed) === value
    && value < today;
}

function validateDetails(details, isExistingPatient) {
  const errors = {};
  const lengths = {
    firstName: 100,
    middleName: 100,
    lastName: 100,
    suffix: 20,
    addressLine: 255,
    city: 100,
    province: 100,
    postalCode: 20,
    previousHospitalDoctor: 100,
  };

  for (const [field, maximum] of Object.entries(lengths)) {
    if (details[field].trim().length > maximum) {
      errors[field] = `Use ${maximum} characters or fewer.`;
    }
  }

  if (details.firstName.trim().length < 2) {
    errors.firstName = "First name must contain at least 2 characters.";
  }
  if (details.lastName.trim().length < 2) {
    errors.lastName = "Last name must contain at least 2 characters.";
  }
  if (!contactNumberPattern.test(details.contactNumber.trim())) {
    errors.contactNumber = "Enter a valid 10 to 15 digit contact number.";
  }
  if (!isPastDate(details.dateOfBirth)) {
    errors.dateOfBirth = "Enter a birth date before today.";
  }
  if (details.addressLine.trim().length < 5) {
    errors.addressLine = "Address must contain at least 5 characters.";
  }
  if (isExistingPatient && details.lastHospitalVisitDate && !isPastDate(details.lastHospitalVisitDate)) {
    errors.lastHospitalVisitDate = "Last visit date must be before today.";
  }

  return errors;
}

export function PreAccountPatientForm({ patientChoice, initialDetails, onChangeType, onContinue }) {
  const [details, setDetails] = useState(() => ({ ...emptyDetails(), ...initialDetails }));
  const [errors, setErrors] = useState({});
  const [priorityTouched, setPriorityTouched] = useState(false);
  const isExistingPatient = patientChoice === "old";

  function updateField(event) {
    const { name, value } = event.target;
    if (name === "priorityCategory") setPriorityTouched(true);
    setDetails((current) => {
      const next = { ...current, [name]: value };
      if (name === "dateOfBirth" && !priorityTouched) {
        const isSenior = (getAgeOn(value) ?? 0) >= seniorCitizenAge;
        if (isSenior && !current.priorityCategory) {
          next.priorityCategory = "SENIOR_CITIZEN";
        } else if (!isSenior && current.priorityCategory === "SENIOR_CITIZEN") {
          next.priorityCategory = "";
        }
      }
      return next;
    });
    setErrors((current) => ({ ...current, [name]: undefined }));
  }

  function continueToAccount(event) {
    event.preventDefault();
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

      <p className="mt-4 rounded-xl border border-pending-200 bg-pending-50 p-4 text-sm leading-6 text-pending-950">
        Your details will be held in this browser tab during account verification and saved to your patient profile afterward. Keep this tab open.
      </p>

      <form onSubmit={continueToAccount} noValidate className="mt-5 grid gap-4 sm:grid-cols-2">
        <FormField label="First name" name="firstName" autoComplete="off" required maxLength={100} value={details.firstName} error={errors.firstName} onChange={updateField} />
        <FormField label="Middle name" name="middleName" autoComplete="off" maxLength={100} value={details.middleName} error={errors.middleName} onChange={updateField} />
        <FormField label="Last name" name="lastName" autoComplete="off" required maxLength={100} value={details.lastName} error={errors.lastName} onChange={updateField} />
        <FormField label="Suffix" name="suffix" autoComplete="off" maxLength={20} value={details.suffix} error={errors.suffix} onChange={updateField} />
        <FormField label="Contact number" name="contactNumber" type="tel" inputMode="tel" autoComplete="off" required value={details.contactNumber} error={errors.contactNumber} onChange={updateField} />
        <label className="block text-sm font-semibold text-ink">
          Gender
          <select name="gender" value={details.gender} onChange={updateField} className="aesthetic-input mt-1.5">
            <option value="">Prefer not to say</option>
            <option value="Female">Female</option>
            <option value="Male">Male</option>
          </select>
        </label>
        <FormField label="Date of birth" name="dateOfBirth" type="date" autoComplete="off" required max={latestPastDate} value={details.dateOfBirth} error={errors.dateOfBirth} onChange={updateField} />
        <FormField label="Address" name="addressLine" autoComplete="off" required maxLength={255} value={details.addressLine} error={errors.addressLine} onChange={updateField} className="sm:col-span-2" />
        <FormField label="City / Municipality" name="city" autoComplete="off" maxLength={100} value={details.city} error={errors.city} onChange={updateField} />
        <FormField label="Province" name="province" autoComplete="off" maxLength={100} value={details.province} error={errors.province} onChange={updateField} />
        <FormField label="Postal code" name="postalCode" autoComplete="off" maxLength={20} value={details.postalCode} error={errors.postalCode} onChange={updateField} />
        {isExistingPatient ? (
          <>
            <FormField label="Last visit date" name="lastHospitalVisitDate" type="date" autoComplete="off" max={latestPastDate} value={details.lastHospitalVisitDate} error={errors.lastHospitalVisitDate} onChange={updateField} />
            <FormField label="Previous doctor" name="previousHospitalDoctor" autoComplete="off" maxLength={100} value={details.previousHospitalDoctor} error={errors.previousHospitalDoctor} onChange={updateField} />
          </>
        ) : null}
        <label className="block text-sm font-semibold text-ink">
          Priority lane
          <select name="priorityCategory" value={details.priorityCategory} onChange={updateField} className="aesthetic-input mt-1.5">
            <option value="">None</option>
            <option value="SENIOR_CITIZEN">Senior citizen</option>
            <option value="PERSON_WITH_DISABILITY">Person with disability</option>
            <option value="PREGNANT">Pregnant</option>
          </select>
        </label>
        <p className="text-xs leading-5 text-ink-soft sm:col-span-2">
          The doctor&apos;s secretary verifies priority eligibility at the clinic.
        </p>
        <button type="submit" className="primary-action w-full sm:col-span-2">Continue to account setup</button>
      </form>
    </section>
  );
}
