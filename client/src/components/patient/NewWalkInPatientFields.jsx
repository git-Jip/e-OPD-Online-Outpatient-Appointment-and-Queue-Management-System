import { SearchableSelect } from "../common/SearchableSelect.jsx";
import { FormField } from "../common/FormField.jsx";

export function NewWalkInPatientFields({ newPatient, updatePatient, today, errors = {}, onBlur }) {
  const latestPastDate = new Date(Date.parse(`${today}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  return (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <FormField label="First name" required showRequiredIndicator name="firstName" maxLength={100} autoComplete="off" value={newPatient.firstName} onChange={updatePatient} onBlur={onBlur} error={errors.firstName} />
          <FormField label="Middle name (optional)" name="middleName" maxLength={100} autoComplete="off" value={newPatient.middleName} onChange={updatePatient} onBlur={onBlur} error={errors.middleName} />
          <FormField label="Last name" required showRequiredIndicator name="lastName" maxLength={100} autoComplete="off" value={newPatient.lastName} onChange={updatePatient} onBlur={onBlur} error={errors.lastName} />
          <FormField label="Contact number" required name="contactNumber" type="tel" inputMode="numeric" maxLength={11} autoComplete="off" value={newPatient.contactNumber} onChange={updatePatient} onBlur={onBlur} error={errors.contactNumber} />
          <label className="text-sm font-medium text-ink">
            Gender
            <SearchableSelect name="gender" value={newPatient.gender} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2">
              <option value="">Prefer not to say</option>
              <option value="Female">Female</option>
              <option value="Male">Male</option>
            </SearchableSelect>
          </label>
          <FormField label="Date of birth" required showRequiredIndicator type="date" max={latestPastDate} name="dateOfBirth" value={newPatient.dateOfBirth} onChange={updatePatient} onBlur={onBlur} error={errors.dateOfBirth} />
          <FormField label="Address" required showRequiredIndicator name="addressLine" maxLength={255} autoComplete="off" value={newPatient.addressLine} onChange={updatePatient} onBlur={onBlur} error={errors.addressLine} className="sm:col-span-2" />
        </div>
  );
}
