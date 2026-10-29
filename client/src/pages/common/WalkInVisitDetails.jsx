import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
export function WalkInVisitDetails({
  doctorSelectable,
  doctors,
  visit,
  updateVisit,
  appointmentTimes,
  checkingAppointmentTimes,
  appointmentTimesError,
  appointmentTimeHint,
  selectAppointmentTime,
  fixedDoctorName,
  today,
  saving,
  mode,
  selectedPatientId,
}) {
  return (
    <div className="rounded-2xl border border-hairline bg-white p-5">
      <h2 className="text-lg font-semibold text-ink-soft">Visit details</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {doctorSelectable ? (
          <label className="text-sm font-medium text-ink sm:col-span-2">
            Doctor
            <SearchableSelect required name="doctorId" value={visit.doctorId} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2">
              {doctors.map((doctor) => (
                <option key={doctor.id} value={doctor.id}>
                  {doctor.name} - {doctor.specialization}
                </option>
              ))}
            </SearchableSelect>
          </label>
        ) : (
          /* Read-only: the server resolves the doctor from the signed-in
             secretary, so there is nothing to choose here. */
          <div className="text-sm font-medium text-ink sm:col-span-2">
            Doctor
            <p className="mt-1 rounded-xl border border-hairline bg-canvas-soft px-3 py-2 font-semibold text-ink-soft">
              {fixedDoctorName}
            </p>
          </div>
        )}
        <label className="text-sm font-medium text-ink sm:col-span-2">
          Visit type
          <SearchableSelect required name="bookingPath" value={visit.bookingPath} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2">
            <option value="SCHEDULE">By schedule</option>
            <option value="APPOINTMENT">By appointment</option>
          </SearchableSelect>
          <span className="mt-1 block text-xs font-normal text-ink-soft">
            {visit.bookingPath === "APPOINTMENT"
              ? "Choose an available appointment time. The visit is booked immediately, and the secretary calls the patient for consultation."
              : "The patient joins today's clinic queue and receives a queue number now."}
          </span>
        </label>
        <label className="text-sm font-medium text-ink">
          Visit date
          <input required type="date" min={today} max={visit.bookingPath === "SCHEDULE" ? today : undefined} name="appointmentDate" value={visit.appointmentDate} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2" />
        </label>
        <label className="text-sm font-medium text-ink">
          Priority claim
          <SearchableSelect name="priorityCategory" value={visit.priorityCategory} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2">
            <option value="">None</option>
            <option value="SENIOR_CITIZEN">Senior citizen</option>
            <option value="PERSON_WITH_DISABILITY">PWD</option>
            <option value="PREGNANT">Pregnant</option>
          </SearchableSelect>
        </label>
        {visit.bookingPath === "APPOINTMENT" ? (
          <label className="text-sm font-medium text-ink sm:col-span-2">
            Available appointment time
            <SearchableSelect required value={visit.startTime} onChange={selectAppointmentTime} disabled={checkingAppointmentTimes || appointmentTimes.length === 0} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2 disabled:opacity-60">
              <option value="">Select a time</option>
              {appointmentTimes.map((slot) => (
                <option key={`${slot.startTime}-${slot.endTime}`} value={slot.startTime}>
                  {slot.startTime}–{slot.endTime}
                </option>
              ))}
            </SearchableSelect>
            <span className="mt-1 block text-xs font-normal text-ink-soft">
              {checkingAppointmentTimes
                ? "Checking available times..."
                : appointmentTimesError || appointmentTimeHint}
            </span>
          </label>
        ) : (
          <>
            <label className="text-sm font-medium text-ink">
              Start time
              <input required type="time" name="startTime" value={visit.startTime} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2" />
            </label>
            <label className="text-sm font-medium text-ink">
              End time
              <input required type="time" name="endTime" value={visit.endTime} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2" />
            </label>
          </>
        )}
        <label className="text-sm font-medium text-ink sm:col-span-2">
          Checkup concern
          <textarea rows="3" name="reasonForVisit" value={visit.reasonForVisit} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-hairline px-3 py-2" />
        </label>
      </div>
      {visit.priorityCategory ? (
        <p className="mt-4 rounded-xl bg-pending-50 p-3 text-sm text-pending-800">
          Priority remains pending until the Secretary verifies
          the patient's supporting ID or condition.
        </p>
      ) : null}
      <button
        disabled={
          saving ||
          (visit.bookingPath === "APPOINTMENT" && (!visit.startTime || checkingAppointmentTimes || Boolean(appointmentTimesError))) ||
          (doctorSelectable && !visit.doctorId) ||
          (mode === "existing" && !selectedPatientId)
        }
        className="mt-5 rounded-xl bg-brand-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
      >
        {saving
          ? "Registering..."
          : visit.bookingPath === "APPOINTMENT"
            ? "Book appointment"
            : "Register and issue queue number"}
      </button>
    </div>
  );
}
