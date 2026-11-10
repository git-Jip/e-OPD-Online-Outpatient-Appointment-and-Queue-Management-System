import { useCallback, useEffect, useRef, useState } from "react";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import { getStaffSchedules } from "../../services/staffService.js";
import { formatLongDate, getHospitalDateText } from "../../utils/date.js";
import { clinicDays, clinicMethodLabel, formatClinicDay, formatClinicTime } from "../../utils/weeklySchedule.js";

const fieldClass = "mt-1.5 w-full min-w-0 rounded-lg border border-hairline bg-white px-3 py-2.5 text-sm font-normal text-ink";
const timeRange = (window) => `${formatClinicTime(window.startTime)} – ${formatClinicTime(window.endTime)}`;

function DailyHours({ method, windows }) {
  const matching = windows.filter((window) => window.bookingMethod === method || window.bookingMethod === "BOTH");
  return (
    <div className="min-w-0 rounded-xl bg-canvas-soft p-4">
      <h3 className="text-sm font-semibold text-ink">{clinicMethodLabel(method)}</h3>
      {matching.length ? <ul className="mt-2 space-y-1 text-sm text-ink-soft">
        {matching.map((window, index) => <li key={index}>{timeRange(window)}</li>)}
      </ul> : <p className="mt-2 text-sm text-ink-soft">No hours scheduled</p>}
    </div>
  );
}

function WeeklyHours({ schedules }) {
  const ordered = [...schedules].sort((left, right) =>
    clinicDays.indexOf(left.dayOfWeek) - clinicDays.indexOf(right.dayOfWeek) || left.startTime.localeCompare(right.startTime),
  );
  return (
    <section aria-label="Weekly clinic hours" className="mt-5 border-t border-hairline pt-4">
      <h3 className="text-sm font-semibold text-ink">Weekly clinic hours</h3>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        {["SCHEDULE", "APPOINTMENT"].map((method) => {
          const matching = ordered.filter((schedule) => schedule.bookingMethod === method || schedule.bookingMethod === "BOTH");
          return <section key={method} aria-label={`Weekly ${clinicMethodLabel(method).toLowerCase()} hours`} className="min-w-0 rounded-xl border border-hairline p-4">
            <h4 className="text-sm font-semibold text-ink">{clinicMethodLabel(method)}</h4>
            {matching.length ? <ul className="mt-2 divide-y divide-hairline">
              {matching.map((schedule) => <li key={schedule.id} className="min-w-0 space-y-1 py-3 text-sm">
                <p className="font-semibold text-ink">{formatClinicDay(schedule.dayOfWeek)}</p>
                <p className="text-ink-soft">{timeRange(schedule)}</p>
                <p className="text-xs text-ink-soft">From {formatLongDate(schedule.effectiveFrom)}{schedule.effectiveUntil ? ` through ${formatLongDate(schedule.effectiveUntil)}` : ""}</p>
                {method === "SCHEDULE" && schedule.patientBookingOpensAt ? <p className="text-xs text-ink-soft">Online queue registration opens at {formatClinicTime(schedule.patientBookingOpensAt)}</p> : null}
                {method === "APPOINTMENT" && schedule.slotDurationMinutes ? <p className="text-xs text-ink-soft">{schedule.slotDurationMinutes}-minute appointments</p> : null}
              </li>)}
            </ul> : <p className="mt-3 text-sm text-ink-soft">No weekly hours published.</p>}
          </section>;
        })}
      </div>
    </section>
  );
}

function DoctorSchedule({ doctor }) {
  return (
    <div className="min-w-0">
      {!doctor.isAcceptingAppointments ? <p className="text-sm text-ink-soft">Not accepting online appointments</p> : null}
      {!doctor.windows.length ? <p className="mt-4 text-sm font-medium text-ink">No clinic hours on this date.</p> : null}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <DailyHours method="SCHEDULE" windows={doctor.windows} />
        <DailyHours method="APPOINTMENT" windows={doctor.windows} />
      </div>
      {doctor.exceptions.length ? <section aria-label="Schedule changes" className="mt-4 text-sm text-ink-soft">
        <h3 className="font-semibold text-ink">Schedule changes</h3>
        <ul className="mt-2 space-y-2">
          {doctor.exceptions.map((exception) => <li key={exception.id} className="break-words">
            <span className="font-medium text-ink">{exception.type === "UNAVAILABLE" ? "Unavailable" : "Additional clinic hours"}: </span>
            {exception.startTime && exception.endTime ? timeRange(exception) : "All day"}
            {exception.reason ? ` · ${exception.reason}` : ""}
          </li>)}
        </ul>
      </section> : null}
      <WeeklyHours schedules={doctor.schedules} />
    </div>
  );
}

export function StaffSchedulesPage() {
  const [date, setDate] = useState(getHospitalDateText);
  const [filters, setFilters] = useState({ doctorId: "", specialization: "", selectedDoctorId: "" });
  const { doctorId, specialization, selectedDoctorId } = filters;
  const [doctors, setDoctors] = useState([]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const loadData = useCallback(async () => {
    const request = ++requestId.current;
    setError("");
    if (!date) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const result = await getStaffSchedules({ date });
      if (request !== requestId.current) return;
      setData(result);
      setDoctors(result.doctors);
      setFilters((current) => {
        const nextSpecialization = result.doctors.some((doctor) => doctor.specialization === current.specialization) ? current.specialization : "";
        const specializationChanged = nextSpecialization !== current.specialization;
        const matchesSpecialization = (doctor) => !nextSpecialization || doctor.specialization === nextSpecialization;
        const nextDoctorId = !specializationChanged && result.doctors.some((doctor) => doctor.id === current.doctorId && matchesSpecialization(doctor)) ? current.doctorId : "";
        const nextSelectedDoctorId = !specializationChanged && result.doctors.some((doctor) => doctor.id === current.selectedDoctorId && matchesSpecialization(doctor) && (!nextDoctorId || doctor.id === nextDoctorId)) ? current.selectedDoctorId : "";
        return { specialization: nextSpecialization, doctorId: nextDoctorId, selectedDoctorId: nextSelectedDoctorId };
      });
    } catch (requestError) {
      if (request !== requestId.current) return;
      setData(null);
      setFilters((current) => ({ ...current, selectedDoctorId: "" }));
      setError(getApiError(requestError));
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    loadData();
    window.addEventListener("focus", loadData);
    return () => {
      requestId.current += 1;
      window.removeEventListener("focus", loadData);
    };
  }, [loadData]);
  useRealtimeRefresh(loadData);

  const current = data?.date === date ? data : null;
  const specializations = [...new Set(doctors.map((doctor) => doctor.specialization).filter(Boolean))].sort();
  const matchingDoctors = doctors.filter((doctor) => !specialization || doctor.specialization === specialization);
  const visibleDoctors = current?.doctors.filter((doctor) =>
    (!specialization || doctor.specialization === specialization) && (!doctorId || doctor.id === doctorId),
  ) ?? [];
  const selectedDoctor = visibleDoctors.find((doctor) => doctor.id === selectedDoctorId);

  return (
    <section className="min-w-0 space-y-5">
      <PageHeader icon="calendar" title="Schedules" description="Select a doctor to view their clinic schedule." />
      <div className="grid min-w-0 gap-4 rounded-2xl border border-hairline bg-white p-4 sm:grid-cols-3 sm:p-5">
        <label className="min-w-0 text-sm font-medium text-ink">Specialization
          <SearchableSelect value={specialization} onChange={(event) => {
            setFilters({ specialization: event.target.value, doctorId: "", selectedDoctorId: "" });
          }} className={fieldClass}>
            <option value="">All specializations</option>
            {specializations.map((value) => <option key={value} value={value}>{value}</option>)}
          </SearchableSelect>
        </label>
        <label className="min-w-0 text-sm font-medium text-ink">Doctor
          <SearchableSelect value={doctorId} onChange={(event) => {
            setFilters((current) => ({ ...current, doctorId: event.target.value, selectedDoctorId: "" }));
          }} className={fieldClass}>
            <option value="">All doctors</option>
            {matchingDoctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
          </SearchableSelect>
        </label>
        <label className="min-w-0 text-sm font-medium text-ink">Date
          <input type="date" value={date} onChange={(event) => {
            setDate(event.target.value);
            setFilters((current) => ({ ...current, selectedDoctorId: "" }));
          }} className={fieldClass} />
        </label>
      </div>
      {error ? <div role="alert" className="status-error">{error}</div> : null}
      <div aria-busy={loading} className="min-w-0 space-y-4">
        {!date ? <p role="status" className="py-8 text-center text-sm text-ink-soft">Choose a date to view schedules.</p>
          : loading && !current ? <p role="status" className="py-8 text-center text-sm text-ink-soft">Loading schedules…</p>
            : error ? <p role="status" className="py-8 text-center text-sm text-ink-soft">Schedules are unavailable. Waiting for an automatic update.</p>
              : visibleDoctors.length ? <div className="overflow-hidden rounded-2xl border border-hairline bg-white">
                <table className="w-full table-fixed text-left text-sm">
                  <caption className="sr-only">Doctor schedules for {formatLongDate(date)}</caption>
                  <thead className="border-b border-hairline bg-canvas-soft text-xs font-semibold text-ink-soft">
                    <tr><th scope="col" className="w-[45%] break-words px-2 py-3 sm:px-5">Doctor</th><th scope="col" className="w-[35%] break-words px-2 py-3 sm:px-5">Specialization</th><th scope="col" className="w-[20%] break-words px-2 py-3 sm:px-5">Room</th></tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {visibleDoctors.map((doctor) => <tr key={doctor.id} onClick={() => setFilters((current) => ({ ...current, selectedDoctorId: doctor.id }))} className="cursor-pointer hover:bg-canvas-soft/60 focus-within:bg-canvas-soft/60">
                      <td className="px-2 py-4 align-top sm:px-5"><button type="button" aria-label={`View schedule for ${doctor.name}`} className="break-words text-left font-semibold text-ink">{doctor.name}</button></td>
                      <td className="break-words px-2 py-4 align-top text-ink-soft sm:px-5">{doctor.specialization || "—"}</td>
                      <td className="break-words px-2 py-4 align-top text-ink-soft sm:px-5">{doctor.roomNumber || "—"}</td>
                    </tr>)}
                  </tbody>
                </table>
              </div>
                : <p role="status" className="py-8 text-center text-sm text-ink-soft">No doctors to display.</p>}
      </div>
      <FormDialog open={Boolean(selectedDoctor)} onClose={() => setFilters((current) => ({ ...current, selectedDoctorId: "" }))} title={selectedDoctor?.name}
        description={selectedDoctor ? `${selectedDoctor.specialization || "Specialization not recorded"}${selectedDoctor.roomNumber ? ` · Room ${selectedDoctor.roomNumber}` : ""}` : ""}
        scrollBody maxWidthClassName="max-w-3xl">
        {selectedDoctor ? <>
          <h3 className="text-base font-semibold text-ink">Clinic hours for {formatLongDate(date)}</h3>
          <p className="mt-1 text-sm text-ink-soft">These hours do not guarantee an available appointment slot.</p>
          <DoctorSchedule doctor={selectedDoctor} />
        </> : null}
      </FormDialog>
    </section>
  );
}
