/* Specialty filter for the doctor list.
 *
 * This was every field as a pill, all at once. It read as congested at five
 * specialties, and the list is not fixed: BookAppointmentPage derives it with
 * `new Set(doctors.map(getDoctorField))`, so it grows with the doctor roster.
 * At fifteen or thirty fields the row would own the page.
 *
 * A select stays one line tall whatever the hospital adds, and on a phone it
 * opens the native picker instead of wrapping to four rows. The options are no
 * longer visible at a glance, which is the accepted trade: the doctor grid
 * below is the feedback that the filter applied.
 */

export function DoctorFieldFilter({ fields, selected, onSelect }) {
  return (
    <div className="mt-6 flex justify-center">
      <label className="flex items-center gap-2 text-sm font-semibold text-ink">
        Field
        {/* w-56 beats .aesthetic-input's w-full: utilities outrank
            @layer components. */}
        <select
          value={selected}
          onChange={(event) => onSelect(event.target.value)}
          className="aesthetic-input w-56 py-2"
        >
          <option value="ALL">All fields</option>
          {fields.map((field) => (
            <option key={field} value={field}>
              {field}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
