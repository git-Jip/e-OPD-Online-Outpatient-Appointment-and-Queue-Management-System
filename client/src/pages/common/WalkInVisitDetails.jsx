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
    <section className="min-w-0 rounded-2xl border border-hairline bg-white p-5 sm:p-6" aria-label="Visit details">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-semibold text-brand-800">2</span>
        <h2 className="text-lg font-semibold text-ink">Visit details</h2>
      </div>
      <div className="mt-5 grid gap-5 sm:grid-cols-2">
        {doctorSelectable ? (
          <label className="text-sm font-medium text-ink sm:col-span-2">
            Doctor
            <SearchableSelect aria-label="Doctor" required name="doctorId" value={visit.doctorId} onChange={updateVisit} className="aesthetic-input mt-2">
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
          <SearchableSelect aria-label="Visit type" required name="bookingPath" value={visit.bookingPath} onChange={updateVisit} className="aesthetic-input mt-2">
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
          <input required type="date" min={today} max={visit.bookingPath === "SCHEDULE" ? today : undefined} name="appointmentDate" value={visit.appointmentDate} onChange={updateVisit} className="aesthetic-input mt-2" />
        </label>
        <label className="text-sm font-medium text-ink">
          Priority claim
          <SearchableSelect aria-label="Priority claim" name="priorityCategory" value={visit.priorityCategory} onChange={updateVisit} className="aesthetic-input mt-2">
            <option value="">None</option>
            <option value="SENIOR_CITIZEN">Senior citizen</option>
            <option value="PERSON_WITH_DISABILITY">PWD</option>
            <option value="PREGNANT">Pregnant</option>
          </SearchableSelect>
        </label>
        {visit.bookingPath === "APPOINTMENT" ? (
          <label className="text-sm font-medium text-ink sm:col-span-2">
            Available appointment time
            <SearchableSelect aria-label="Available appointment time" required value={visit.startTime} onChange={selectAppointmentTime} disabled={checkingAppointmentTimes || appointmentTimes.length === 0} className="aesthetic-input mt-2 disabled:opacity-60">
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
              <input required type="time" name="startTime" value={visit.startTime} onChange={updateVisit} className="aesthetic-input mt-2" />
            </label>
            <label className="text-sm font-medium text-ink">
              End time
              <input required type="time" name="endTime" value={visit.endTime} onChange={updateVisit} className="aesthetic-input mt-2" />
            </label>
          </>
        )}
        <label className="text-sm font-medium text-ink sm:col-span-2">
          Checkup concern
          <textarea rows="3" name="reasonForVisit" value={visit.reasonForVisit} onChange={updateVisit} className="aesthetic-input mt-2 resize-y" placeholder="Reason for today's visit" />
        </label>
      </div>
      {visit.priorityCategory ? (
        <p className="mt-4 rounded-xl bg-pending-50 p-3 text-sm text-pending-800">
          Priority remains pending until the Secretary verifies
          the patient's supporting ID or condition.
        </p>
      ) : null}
      <div className="mt-6 border-t border-hairline pt-5">
      {mode === "existing" && !selectedPatientId ? <p className="mb-3 text-sm text-ink-soft">Select a patient to continue.</p> : null}
      <button
        type="submit"
        disabled={
          saving ||
          (visit.bookingPath === "APPOINTMENT" && (!visit.startTime || checkingAppointmentTimes || Boolean(appointmentTimesError))) ||
          (doctorSelectable && !visit.doctorId) ||
          (mode === "existing" && !selectedPatientId)
        }
        className="primary-action w-full px-5 py-3 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
      >
        {saving
          ? "Registering..."
          : visit.bookingPath === "APPOINTMENT"
            ? "Book appointment"
            : "Register and issue queue number"}
      </button>
      </div>
    </section>
  );
}
