import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { formatClinicTime } from "../../utils/weeklySchedule.js";
import { AppointmentDatePicker } from "../../components/appointments/AppointmentDatePicker.jsx";
import { formatLongDate } from "../../utils/date.js";

export function WalkInClinicSelection({
  specialization,
  specializations = [],
  onSpecializationChange,
  doctorSelectable = true,
  doctors = [],
  visit,
  updateVisit,
  fixedDoctorName,
  today,
  checkingAvailability,
  availabilityError,
  selectedDoctor,
  clinicReady,
  selectAppointmentTime,
  appointmentTimes = [],
  onRetry,
}) {
  const isAppointment = visit.bookingPath === "APPOINTMENT";
  const availability = selectedDoctor?.walkInAvailability;
  const unavailableReason = (doctor) => doctor.walkInAvailability?.reason ||
    (isAppointment ? "No appointment times" : "No clinic today");
  const canSelectDoctor = (doctor) => isAppointment
    ? doctor.acceptsAppointments === true
    : doctor.walkInAvailability?.available !== false;
  const noMatchingDoctors = doctors.length > 0 && doctors.every((doctor) => !canSelectDoctor(doctor));
  const allUnavailable = doctors.length > 0 && doctors.every((doctor) => doctor.walkInAvailability?.available === false);
  const doctorFieldClass = `min-w-0 text-sm font-medium text-ink${isAppointment ? " xl:col-span-2" : ""}`;

  return (
    <section className="min-w-0 rounded-2xl border border-hairline bg-white p-5 sm:p-6" aria-label="Choose clinic" aria-busy={checkingAvailability}>
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-semibold text-brand-800">1</span>
        <h2 className="text-lg font-semibold text-ink">Choose clinic</h2>
      </div>
      <p className="mt-3 text-sm leading-6 text-ink-soft">Choose the doctor and visit details before entering patient information.</p>
      <div className="mt-5 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <label className="min-w-0 text-sm font-medium text-ink">
          Specialization
          <SearchableSelect
            aria-label="Specialization"
            value={specialization}
            onChange={(event) => onSpecializationChange(event.target.value)}
            className="aesthetic-input mt-2"
          >
            <option value="">All specializations</option>
            {specializations.map((item) => <option key={item} value={item}>{item}</option>)}
          </SearchableSelect>
        </label>
        {doctorSelectable ? (
          <label className={doctorFieldClass}>
            Doctor
            <SearchableSelect
              aria-label="Doctor"
              required
              name="doctorId"
              value={visit.doctorId}
              onChange={updateVisit}
              disabled={checkingAvailability || Boolean(availabilityError)}
              className="aesthetic-input mt-2 disabled:opacity-60"
            >
              <option value="">Select doctor</option>
              {doctors.map((doctor) => (
                <option key={doctor.id} value={doctor.id} disabled={!canSelectDoctor(doctor)}>
                  {doctor.name} - {doctor.specialization}{!canSelectDoctor(doctor) ? ` - ${unavailableReason(doctor)}` : ""}
                </option>
              ))}
            </SearchableSelect>
          </label>
        ) : (
          <div className={doctorFieldClass}>
            Doctor
            <p className="mt-2 rounded-xl border border-hairline bg-canvas-soft px-3 py-2 text-ink-soft">{fixedDoctorName}</p>
          </div>
        )}
        <label className="min-w-0 text-sm font-medium text-ink">
          Visit type
          <SearchableSelect aria-label="Visit type" required name="bookingPath" value={visit.bookingPath} onChange={updateVisit} className="aesthetic-input mt-2">
            <option value="SCHEDULE">By schedule</option>
            <option value="APPOINTMENT">By appointment</option>
          </SearchableSelect>
        </label>
        <div className={`min-w-0 text-sm font-medium text-ink${isAppointment ? " xl:col-span-2" : ""}`}>
          {isAppointment ? <>
            <span>Visit date</span>
            <AppointmentDatePicker doctorId={visit.doctorId} value={visit.appointmentDate} minDate={today} onChange={updateVisit} disabled={!selectedDoctor?.acceptsAppointments || checkingAvailability || Boolean(availabilityError)} />
          </> : <label>
            Visit date
            <input readOnly type="text" value={`Today · ${formatLongDate(today)}`} className="aesthetic-input mt-2 bg-canvas-soft" />
            <input type="hidden" name="appointmentDate" value={today} />
          </label>}
        </div>
        {isAppointment ? (
          <label className="min-w-0 text-sm font-medium text-ink sm:col-span-2">
            Available appointment time
            <SearchableSelect
              aria-label="Available appointment time"
              required
              value={visit.startTime}
              onChange={selectAppointmentTime}
              disabled={checkingAvailability || Boolean(availabilityError) || !selectedDoctor || availability?.available === false || appointmentTimes.length === 0}
              className="aesthetic-input mt-2 disabled:opacity-60"
            >
              <option value="">Select a time</option>
              {appointmentTimes.map((slot) => (
                <option key={`${slot.startTime}-${slot.endTime}`} value={slot.startTime}>{formatClinicTime(slot.startTime)}–{formatClinicTime(slot.endTime)}</option>
              ))}
            </SearchableSelect>
          </label>
        ) : null}
      </div>
      <div className="mt-5 rounded-xl bg-canvas-soft px-4 py-3 text-sm leading-6 text-ink-soft">
        {checkingAvailability ? (
          <p role="status">Checking clinic availability...</p>
        ) : availabilityError ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p role="alert" className="min-w-0 flex-1 text-danger-700">{availabilityError}</p>
            {onRetry ? <button type="button" onClick={onRetry} className="quiet-action shrink-0 px-3 py-2 text-sm">Try again</button> : null}
          </div>
        ) : selectedDoctor && availability?.available === false ? (
          <p role="status">{unavailableReason(selectedDoctor)}</p>
        ) : selectedDoctor && availability?.available ? (
          <div role="status">
            {availability.windows?.length ? (
              <p><span className="font-medium text-ink">{isAppointment ? "Appointment hours" : "Clinic hours"}:</span> {availability.windows.map((window) => `${formatClinicTime(window.startTime)}–${formatClinicTime(window.endTime)}`).join(" · ")}</p>
            ) : null}
            <p className={availability.windows?.length ? "mt-1" : ""}>
              {clinicReady ? "Clinic selected. Continue with patient information." : isAppointment ? "Choose an available appointment time to continue." : "The patient will join this doctor's queue for today."}
            </p>
          </div>
        ) : isAppointment && noMatchingDoctors ? (
          <p role="status">No doctors offer by-appointment visits. Choose another visit type.</p>
        ) : isAppointment && allUnavailable ? (
          <p role="status">No appointment times are available on this date. Select a doctor and choose another date.</p>
        ) : allUnavailable ? (
          <p role="status">No doctors are available for this visit type and date.</p>
        ) : !doctors.length ? (
          <p role="status">No doctors match this specialization.</p>
        ) : (
          <p role="status">Select a doctor to continue with patient information.</p>
        )}
      </div>
    </section>
  );
}
