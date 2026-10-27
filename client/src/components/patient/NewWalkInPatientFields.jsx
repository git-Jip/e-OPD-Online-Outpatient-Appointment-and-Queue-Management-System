import { SearchableSelect } from "../common/SearchableSelect.jsx";
export function NewWalkInPatientFields({ newPatient, updatePatient, today }) {
  return (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium text-ink">
            First name
            <input required name="firstName" value={newPatient.firstName} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2" />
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
            <SearchableSelect name="gender" value={newPatient.gender} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2">
              <option value="">Prefer not to say</option>
              <option value="Female">Female</option>
              <option value="Male">Male</option>
            </SearchableSelect>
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
  );
}
