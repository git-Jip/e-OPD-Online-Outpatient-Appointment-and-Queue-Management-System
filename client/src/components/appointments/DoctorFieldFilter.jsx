import { SearchableSelect } from "../common/SearchableSelect.jsx";

/* Specialty filter for the doctor list.
 *
 * This was every field as a pill, all at once. It read as congested at five
 * specialties, and the list is not fixed: BookAppointmentPage derives it with
 * `new Set(doctors.map(getDoctorField))`, so it grows with the doctor roster.
 * At fifteen or thirty fields the row would own the page.
 *
 * The searchable picker stays one line tall whatever the hospital adds. The options are no
 * longer visible at a glance, which is the accepted trade: the doctor grid
 * below is the feedback that the filter applied.
 */

export function DoctorFieldFilter({ fields, selected, onSelect }) {
  return (
    <div className="min-w-0 sm:w-64 sm:shrink-0">
      <label className="relative block text-sm font-medium text-ink">
        <span className="sr-only">Field</span>
        <svg aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-accent-700" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 7h16M7 12h10M10 17h4" />
        </svg>
        <SearchableSelect
          value={selected}
          onChange={(event) => onSelect(event.target.value)}
          className="aesthetic-input h-12 pl-11"
        >
          <option value="ALL">All specialties</option>
          {fields.map((field) => (
            <option key={field} value={field}>
              {field}
            </option>
          ))}
        </SearchableSelect>
      </label>
    </div>
  );
}
