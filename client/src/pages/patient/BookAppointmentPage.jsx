import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getApiError } from "../../services/api.js";
import {
  bookAppointment,
  getDoctorAvailability,
  getDoctorMonthlyAvailability,
  getDoctors,
} from "../../services/patientService.js";
import { getLocalDateText } from "../../utils/date.js";

const today = getLocalDateText();
const weekdayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function parseDateText(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function getMonthStart(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addMonths(date, count) {
  return new Date(date.getFullYear(), date.getMonth() + count, 1);
}

function formatMonthText(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function getCalendarDays(monthDate) {
  const firstDay = getMonthStart(monthDate);
  const gridStart = new Date(firstDay);
  gridStart.setDate(firstDay.getDate() - firstDay.getDay());

  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(gridStart);
    day.setDate(gridStart.getDate() + index);
    return day;
  });
}

function formatMonth(date) {
  return date.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
}

function formatSelectedDate(value) {
  if (!value) {
    return "Choose a date";
  }

  return parseDateText(value).toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

function getDoctorField(doctor) {
  return doctor.specialization || doctor.department || "General OPD";
}

function getInitials(name) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.at(0))
    .join("")
    .toUpperCase();
}

function getDoctorTitle(name) {
  return name.startsWith("Dr.") ? name : `Dr. ${name}`;
}

function getDoctorDescription(doctor) {
  if (doctor.bookingMode === "BY_APPOINTMENT") {
    return `Accepts ${getDoctorField(doctor).toLowerCase()} OPD visits by appointment.`;
  }

  return `Available for ${getDoctorField(doctor).toLowerCase()} OPD consultations.`;
}

function getBookingModeLabel(doctor) {
  return doctor.bookingMode === "BY_APPOINTMENT"
    ? "By appointment"
    : "By schedule";
}

function doctorAccent(index) {
  const accents = [
    "border-cyan-200 bg-cyan-50 text-cyan-800 from-cyan-50 to-cyan-200",
    "border-blue-200 bg-blue-50 text-blue-800 from-blue-50 to-sky-200",
    "border-emerald-200 bg-emerald-50 text-emerald-800 from-emerald-50 to-teal-200",
    "border-amber-200 bg-amber-50 text-amber-800 from-amber-50 to-orange-200",
  ];

  return accents[index % accents.length];
}

export function BookAppointmentPage() {
  const navigate = useNavigate();
  const [doctors, setDoctors] = useState([]);
  const [selectedField, setSelectedField] = useState("ALL");
  const [doctorId, setDoctorId] = useState("");
  const [isScheduling, setIsScheduling] = useState(false);
  const [appointmentDate, setAppointmentDate] = useState("");
  const [calendarMonth, setCalendarMonth] = useState(() =>
    getMonthStart(parseDateText(today)),
  );
  const [slots, setSlots] = useState([]);
  const [availabilityByDate, setAvailabilityByDate] = useState(() => new Map());
  const [startTime, setStartTime] = useState("");
  const [reasonForVisit, setReasonForVisit] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [checkingCalendar, setCheckingCalendar] = useState(false);
  const [booking, setBooking] = useState(false);

  useEffect(() => {
    getDoctors()
      .then(setDoctors)
      .catch((requestError) => setError(getApiError(requestError)));
  }, []);

  useEffect(() => {
    if (!doctorId || !appointmentDate) {
      setSlots([]);
      return undefined;
    }

    let isActive = true;
    setChecking(true);
    setError("");
    setMessage("");
    setStartTime("");

    getDoctorAvailability(doctorId, appointmentDate)
      .then((result) => {
        if (!isActive) {
          return;
        }

        const availableSlots = result.slots ?? [];
        setSlots(availableSlots);
        if (availableSlots.length === 0) {
          setMessage(
            result.bookingStatus === "NOT_OPEN"
              ? `Patient booking opens at ${result.bookingOpensAt}.`
              : "No available time slots were found for this date.",
          );
        }
      })
      .catch((requestError) => {
        if (isActive) {
          setError(getApiError(requestError));
        }
      })
      .finally(() => {
        if (isActive) {
          setChecking(false);
        }
      });

    return () => {
      isActive = false;
    };
  }, [doctorId, appointmentDate]);

  useEffect(() => {
    if (!doctorId || !isScheduling) {
      setAvailabilityByDate(new Map());
      return undefined;
    }

    let isActive = true;
    setCheckingCalendar(true);
    setError("");

    getDoctorMonthlyAvailability(doctorId, formatMonthText(calendarMonth))
      .then((result) => {
        if (!isActive) {
          return;
        }

        setAvailabilityByDate(
          new Map(result.days.map((day) => [day.date, day])),
        );
      })
      .catch((requestError) => {
        if (isActive) {
          setAvailabilityByDate(new Map());
          setError(getApiError(requestError));
        }
      })
      .finally(() => {
        if (isActive) {
          setCheckingCalendar(false);
        }
      });

    return () => {
      isActive = false;
    };
  }, [doctorId, calendarMonth, isScheduling]);

  const calendarDays = useMemo(() => getCalendarDays(calendarMonth), [calendarMonth]);
  const currentMonthStart = getMonthStart(parseDateText(today));
  const viewingMonthStart = getMonthStart(calendarMonth);
  const canGoPrevious = viewingMonthStart > currentMonthStart;
  const selectedDateLabel = formatSelectedDate(appointmentDate);
  const selectedDoctor = useMemo(
    () => doctors.find((doctor) => doctor.id === doctorId),
    [doctors, doctorId],
  );
  const doctorFields = useMemo(
    () =>
      Array.from(new Set(doctors.map(getDoctorField)))
        .filter(Boolean)
        .sort((left, right) => left.localeCompare(right)),
    [doctors],
  );
  const filteredDoctors = useMemo(
    () =>
      selectedField === "ALL"
        ? doctors
        : doctors.filter((doctor) => getDoctorField(doctor) === selectedField),
    [doctors, selectedField],
  );

  function resetDoctorSelection(nextDoctorId = "") {
    setDoctorId(nextDoctorId);
    setIsScheduling(false);
    setAppointmentDate("");
    setAvailabilityByDate(new Map());
    setSlots([]);
    setStartTime("");
    setMessage("");
  }

  function selectDoctor(nextDoctorId) {
    resetDoctorSelection(nextDoctorId === doctorId ? "" : nextDoctorId);
  }

  function startScheduling() {
    if (!doctorId) {
      return;
    }

    if (selectedDoctor?.bookingMode === "BY_APPOINTMENT") {
      setMessage(
        "This doctor accepts by appointment. Please coordinate with OPD staff or the doctor's secretary.",
      );
      return;
    }

    setIsScheduling(true);
    setCalendarMonth(getMonthStart(parseDateText(today)));
  }

  function selectField(field) {
    setSelectedField(field);

    if (
      field !== "ALL" &&
      selectedDoctor &&
      getDoctorField(selectedDoctor) !== field
    ) {
      resetDoctorSelection();
    }
  }

  function selectAppointmentDate(value) {
    if (!doctorId || value < today) {
      return;
    }

    const selectedDate = parseDateText(value);
    setCalendarMonth(getMonthStart(selectedDate));
    setAppointmentDate(value);
    setSlots([]);
    setStartTime("");
    setMessage("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setBooking(true);
    setError("");

    try {
      const appointment = await bookAppointment({
        doctorId,
        appointmentDate,
        startTime,
        reasonForVisit,
      });
      navigate("/patient/appointments", {
        replace: true,
        state: {
          message: appointment.queue
            ? `Appointment submitted. Your queue number is ${appointment.queue.queueNumber}.`
            : "Appointment request submitted successfully.",
        },
      });
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setBooking(false);
    }
  }

  return (
    <section className="mx-auto max-w-6xl">
      <div className="patient-hero-card">
        <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
          Patient scheduling
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">
          Book an appointment
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600 sm:text-base">
          Choose a doctor, review the clinic details, then continue to scheduling.
        </p>
      </div>

      {error ? <div className="status-error mt-5">{error}</div> : null}
      {message ? <div className="status-warning mt-5">{message}</div> : null}

      <form onSubmit={handleSubmit} className="mt-6 space-y-6">
        {!isScheduling ? (
          <section className="section-card bg-gradient-to-br from-white to-cyan-50/40">
            <div className="mx-auto max-w-3xl text-center">
              <h2 className="text-2xl font-black tracking-tight text-slate-950">
                Meet our trusted medical professionals
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                Select a doctor to view more information before scheduling.
              </p>
            </div>

            <div className="mt-6 flex flex-wrap gap-2">
              {["ALL", ...doctorFields].map((field) => {
                const isSelected = selectedField === field;
                const label = field === "ALL" ? "All fields" : field;

                return (
                  <button
                    key={field}
                    type="button"
                    onClick={() => selectField(field)}
                    className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${
                      isSelected
                        ? "border-cyan-700 bg-cyan-700 text-white"
                        : "border-slate-300 bg-white text-slate-700 hover:border-cyan-500 hover:text-cyan-700"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {filteredDoctors.map((doctor, index) => {
                const isSelected = doctor.id === doctorId;
                const accent = doctorAccent(index);

                return (
                  <article
                    key={doctor.id}
                    className={`group relative overflow-hidden rounded-xl border bg-white p-2 text-left shadow-sm shadow-slate-950/5 transition hover:-translate-y-1 hover:shadow-xl hover:shadow-slate-950/10 ${
                      isSelected
                        ? "border-cyan-700 ring-4 ring-cyan-100 sm:col-span-2 xl:col-span-2"
                        : "border-slate-200 hover:border-cyan-300"
                    }`}
                  >
                    {isSelected ? (
                      <button
                        type="button"
                        onClick={() => resetDoctorSelection()}
                        aria-label="Deselect doctor"
                        title="Deselect doctor"
                        className="absolute right-4 top-4 z-10 grid h-9 w-9 place-items-center rounded-full border border-white/80 bg-white/95 text-xl font-bold leading-none text-slate-700 shadow-lg shadow-slate-950/15 transition hover:border-cyan-300 hover:text-cyan-700"
                      >
                        X
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => selectDoctor(doctor.id)}
                      className="block w-full text-left"
                    >
                      <span
                        className={`relative block h-44 overflow-hidden rounded-lg border bg-gradient-to-br ${accent}`}
                      >
                        <span className="absolute inset-x-0 bottom-0 h-16 bg-white/65" />
                        <span className="absolute left-1/2 top-8 grid h-20 w-20 -translate-x-1/2 place-items-center rounded-full border-4 border-white bg-white text-xl font-black text-slate-950 shadow-lg shadow-slate-950/10">
                          {getInitials(doctor.name)}
                        </span>
                        <span className="absolute bottom-0 left-1/2 h-20 w-28 -translate-x-1/2 rounded-t-full bg-white shadow-sm shadow-slate-950/10" />
                        <span className="absolute bottom-4 left-1/2 h-12 w-24 -translate-x-1/2 rounded-t-full bg-cyan-700/90" />
                        <span className="absolute bottom-0 left-1/2 h-10 w-16 -translate-x-1/2 rounded-t-xl bg-white" />
                      </span>

                      <span className="block px-2 pb-2 pt-3">
                        <span className="block text-[0.7rem] font-black uppercase tracking-wide text-slate-500">
                          {getDoctorField(doctor)}
                        </span>
                        <span className="mt-1 block text-base font-black text-cyan-800">
                          {getDoctorTitle(doctor.name)}
                        </span>
                        <span className="mt-2 block min-h-10 text-sm leading-5 text-slate-600">
                          {getDoctorDescription(doctor)}
                        </span>
                        <span className="mt-2 block text-xs font-semibold text-slate-500">
                          {[doctor.department, doctor.roomNumber ? `Room ${doctor.roomNumber}` : ""]
                            .filter(Boolean)
                            .join(" - ") || "OPD clinic"}
                        </span>
                        <span
                          className={`mt-3 inline-flex rounded-full px-3 py-1 text-xs font-black uppercase ${
                            doctor.bookingMode === "BY_APPOINTMENT"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {getBookingModeLabel(doctor)}
                        </span>
                        {!isSelected ? (
                          <span className="mt-4 block rounded-full bg-cyan-700 px-4 py-2 text-center text-xs font-black uppercase tracking-wide text-white transition group-hover:bg-blue-700">
                            View profile
                          </span>
                        ) : null}
                      </span>
                    </button>

                    {isSelected ? (
                      <div className="border-t border-slate-100 px-2 pb-2 pt-4">
                        <div className="grid gap-3 text-sm text-slate-600 sm:grid-cols-3">
                          <div className="rounded-xl border border-cyan-100 bg-cyan-50/70 p-3">
                            <span className="block text-xs font-black uppercase tracking-wide text-slate-400">
                              Specialty
                            </span>
                            <span className="mt-1 block font-bold text-slate-900">
                              {getDoctorField(doctor)}
                            </span>
                          </div>
                          <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-3">
                            <span className="block text-xs font-black uppercase tracking-wide text-slate-400">
                              Department
                            </span>
                            <span className="mt-1 block font-bold text-slate-900">
                              {doctor.department || "Outpatient Department"}
                            </span>
                          </div>
                          <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 p-3">
                            <span className="block text-xs font-black uppercase tracking-wide text-slate-400">
                              Booking type
                            </span>
                            <span className="mt-1 block font-bold text-slate-900">
                              {getBookingModeLabel(doctor)}
                            </span>
                          </div>
                        </div>
                        <p className="mt-4 text-sm leading-6 text-slate-600">
                          {doctor.bookingMode === "BY_APPOINTMENT"
                            ? "This doctor accepts appointment-only visits. Please coordinate with OPD staff or the doctor's secretary before booking."
                            : "This doctor accepts bookings through active clinic schedules. Continue to scheduling to see open dates and appointment times."}
                        </p>
                        <div className="mt-4 flex flex-wrap gap-2">
                          {doctor.bookingMode === "BY_APPOINTMENT" ? (
                            <span className="w-full rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm font-black text-amber-800 sm:w-auto">
                              By appointment only
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={startScheduling}
                              className="primary-action w-full sm:w-auto"
                            >
                              Make schedule
                            </button>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>

            {filteredDoctors.length === 0 ? (
              <div className="patient-empty-state mt-5">
                No doctors are listed under this field.
              </div>
            ) : null}
          </section>
        ) : (
          <>
            <section className="section-card bg-gradient-to-br from-white to-blue-50/45">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsScheduling(false);
                      setAppointmentDate("");
                      setSlots([]);
                      setStartTime("");
                      setMessage("");
                    }}
                    className="mb-3 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-700 transition hover:border-cyan-500 hover:text-cyan-700"
                  >
                    Change doctor
                  </button>
                  <h2 className="text-2xl font-black tracking-tight text-slate-950">
                    Schedule with {selectedDoctor ? getDoctorTitle(selectedDoctor.name) : "doctor"}
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    Same-day booking opens in the morning based on the doctor's
                    clinic schedule.
                  </p>
                </div>
                {selectedDoctor ? (
                  <div className="rounded-xl border border-cyan-100 bg-cyan-50 px-4 py-3 text-sm text-cyan-950">
                    <span className="block font-black">
                      {getDoctorField(selectedDoctor)}
                    </span>
                    <span className="mt-1 block text-cyan-800">
                      {[selectedDoctor.department, selectedDoctor.roomNumber ? `Room ${selectedDoctor.roomNumber}` : ""]
                        .filter(Boolean)
                        .join(" - ") || "OPD clinic"}
                    </span>
                  </div>
                ) : null}
              </div>

              <div className="mt-5 flex items-center justify-between gap-3">
                <button
                  type="button"
                  aria-label="Previous month"
                  disabled={!canGoPrevious}
                  onClick={() => setCalendarMonth((month) => addMonths(month, -1))}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-slate-300 bg-white text-lg font-semibold text-slate-700 hover:border-cyan-600 hover:text-cyan-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  &lt;
                </button>
                <div className="text-center">
                  <h3 className="text-lg font-black text-slate-900">
                    {formatMonth(calendarMonth)}
                  </h3>
                  <p className="text-sm text-slate-600">
                    {checkingCalendar ? "Loading available days" : selectedDateLabel}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() => setCalendarMonth((month) => addMonths(month, 1))}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-slate-300 bg-white text-lg font-semibold text-slate-700 hover:border-cyan-600 hover:text-cyan-700"
                >
                  &gt;
                </button>
              </div>

              <div className="mt-5 grid grid-cols-7 gap-1 text-center text-xs font-semibold uppercase text-slate-500">
                {weekdayLabels.map((weekday) => (
                  <span key={weekday}>{weekday}</span>
                ))}
              </div>

              <div className="mt-2 grid grid-cols-7 gap-1">
                {calendarDays.map((day) => {
                  const dateText = getLocalDateText(day);
                  const dayAvailability = availabilityByDate.get(dateText);
                  const hasAvailableSlots = dayAvailability?.available;
                  const hasClinicSchedule = dayAvailability?.hasClinicSchedule;
                  const isKnownUnavailable =
                    doctorId && dayAvailability && !dayAvailability.available;
                  const isOutsideMonth = day.getMonth() !== calendarMonth.getMonth();
                  const isPast = dateText < today;
                  const isSelected = dateText === appointmentDate;
                  const isToday = dateText === today;
                  const isDisabled =
                    !doctorId || isPast || isOutsideMonth || isKnownUnavailable;
                  const selectedStatus = isSelected
                    ? checking
                      ? "Checking"
                      : slots.length > 0
                        ? `${slots.length} slots`
                        : message
                          ? "No slots"
                          : ""
                    : "";
                  const availableStatus =
                    !isSelected && hasAvailableSlots
                      ? `${dayAvailability.slotCount} slots`
                      : !isSelected && hasClinicSchedule
                        ? `Opens ${dayAvailability.bookingOpensAt || ""}`.trim()
                        : "";

                  return (
                    <button
                      key={dateText}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => selectAppointmentDate(dateText)}
                      className={`min-h-16 rounded-xl border p-2 text-left transition ${
                        isSelected
                          ? "border-cyan-700 bg-cyan-700 text-white shadow-sm"
                          : hasAvailableSlots
                            ? "border-emerald-300 bg-emerald-50 text-emerald-950 hover:border-emerald-500 hover:bg-emerald-100"
                            : "border-transparent bg-white text-slate-800 hover:border-cyan-400 hover:bg-cyan-50"
                      } ${isOutsideMonth && !isSelected ? "text-slate-400" : ""} ${
                        isToday && !isSelected ? "border-cyan-300" : ""
                      } ${
                        isDisabled
                          ? "cursor-not-allowed bg-slate-100 text-slate-300 hover:border-transparent hover:bg-slate-100"
                          : ""
                      }`}
                    >
                      <span className="block text-sm font-bold">{day.getDate()}</span>
                      {selectedStatus || availableStatus ? (
                        <span
                          className={`mt-1 block text-[11px] font-semibold ${
                            isSelected
                              ? "text-cyan-50"
                              : hasAvailableSlots
                                ? "text-emerald-700"
                                : "text-slate-400"
                          }`}
                        >
                          {selectedStatus || availableStatus}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-4 text-xs font-semibold text-slate-600">
                <span className="inline-flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                  Open today
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                  Not open
                </span>
                {checkingCalendar ? <span>Checking calendar...</span> : null}
              </div>
            </section>

            {slots.length > 0 ? (
              <fieldset className="section-card bg-gradient-to-br from-white to-cyan-50/40">
                <legend className="mb-3 text-sm font-semibold text-slate-700">Available time slots</legend>
                <div className="grid gap-2 sm:grid-cols-3">
                  {slots.map((slot) => (
                    <button
                      key={slot.startTime}
                      type="button"
                      onClick={() => setStartTime(slot.startTime)}
                      className={`rounded-xl border px-4 py-2 text-sm font-semibold ${
                        startTime === slot.startTime
                          ? "border-cyan-700 bg-cyan-700 text-white"
                          : "border-slate-300 bg-white text-slate-700 hover:border-cyan-500"
                      }`}
                    >
                      {slot.startTime}-{slot.endTime}
                    </button>
                  ))}
                </div>
              </fieldset>
            ) : null}

            {appointmentDate ? (
              <section className="section-card bg-gradient-to-br from-white to-emerald-50/40">
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-slate-700">Reason for visit</span>
                  <textarea
                    rows="4"
                    required
                    minLength="5"
                    maxLength="500"
                    value={reasonForVisit}
                    onChange={(event) => setReasonForVisit(event.target.value)}
                    className="aesthetic-input"
                    placeholder="Briefly describe the reason for your outpatient visit."
                  />
                </label>

                <button disabled={!doctorId || !appointmentDate || !startTime || booking} className="primary-action mt-4 w-full">
                  {booking ? "Submitting..." : "Submit appointment request"}
                </button>
              </section>
            ) : null}
          </>
        )}
      </form>
    </section>
  );
}
