import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AppointmentScheduler } from "../../components/appointments/AppointmentScheduler.jsx";
import { getApiError } from "../../services/api.js";
import {
  bookAppointment,
  getDoctorAvailability,
  getDoctors,
} from "../../services/patientService.js";
import { getLocalDateText } from "../../utils/date.js";

const today = getLocalDateText();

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

  if (doctor.bookingMode === "BOTH") {
    return `Accepts ${getDoctorField(doctor).toLowerCase()} visits by clinic schedule or appointment request.`;
  }

  return `Available for ${getDoctorField(doctor).toLowerCase()} OPD consultations.`;
}

function getBookingModeLabel(doctor) {
  const labels = {
    BY_APPOINTMENT: "By appointment",
    BY_SCHEDULE: "By schedule",
    BOTH: "Schedule + appointment",
  };

  return labels[doctor.bookingMode] ?? "By schedule";
}

function clinicDayLabel(day) {
  const labels = {
    MONDAY: "Mon",
    TUESDAY: "Tue",
    WEDNESDAY: "Wed",
    THURSDAY: "Thu",
    FRIDAY: "Fri",
    SATURDAY: "Sat",
    SUNDAY: "Sun",
  };

  return labels[day] ?? day;
}

function formatOpeningTime(time) {
  const [hours, minutes] = time.split(":").map(Number);
  const period = hours >= 12 ? "PM" : "AM";
  const displayHours = hours % 12 || 12;
  return `${displayHours}:${String(minutes).padStart(2, "0")} ${period}`;
}

function money(value) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
  }).format(value);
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

export function BookAppointmentPage({ directoryMode = false }) {
  const navigate = useNavigate();
  const { doctorId: routeDoctorId = "" } = useParams();
  const doctorDirectoryPath = directoryMode
    ? "/patient/doctors"
    : "/patient/appointments/new";
  const [doctors, setDoctors] = useState([]);
  const [selectedField, setSelectedField] = useState("ALL");
  const [doctorId, setDoctorId] = useState(routeDoctorId);
  const [isScheduling, setIsScheduling] = useState(false);
  const [bookingPath, setBookingPath] = useState("");
  const [appointmentDate, setAppointmentDate] = useState("");
  const [slots, setSlots] = useState([]);
  const [startTime, setStartTime] = useState("");
  const [scheduleConfirmed, setScheduleConfirmed] = useState(false);
  const [reasonForVisit, setReasonForVisit] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [booking, setBooking] = useState(false);
  const [loadingDoctors, setLoadingDoctors] = useState(true);

  useEffect(() => {
    getDoctors()
      .then(setDoctors)
      .catch((requestError) => setError(getApiError(requestError)))
      .finally(() => setLoadingDoctors(false));
  }, []);

  useEffect(() => {
    setDoctorId(routeDoctorId);
    setIsScheduling(false);
    setBookingPath("");
    setAppointmentDate("");
    setSlots([]);
    setStartTime("");
    setScheduleConfirmed(false);
    setMessage("");
    setError("");
  }, [routeDoctorId]);

  useEffect(() => {
    if (!doctorId || !appointmentDate || bookingPath !== "SCHEDULE") {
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
              : "Today's clinic list is already full or unavailable.",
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
  }, [doctorId, appointmentDate, bookingPath]);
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

  function resetBooking() {
    setIsScheduling(false);
    setBookingPath("");
    setAppointmentDate("");
    setSlots([]);
    setStartTime("");
    setScheduleConfirmed(false);
    setMessage("");
    setError("");
  }

  function openDoctorProfile(nextDoctorId) {
    navigate(`${doctorDirectoryPath}/${nextDoctorId}`);
  }

  function startBooking(nextBookingPath) {
    if (!doctorId || !selectedDoctor) {
      return;
    }

    const supportsSelectedPath =
      selectedDoctor.bookingMode === "BOTH" ||
      (nextBookingPath === "SCHEDULE" &&
        selectedDoctor.bookingMode === "BY_SCHEDULE") ||
      (nextBookingPath === "APPOINTMENT" &&
        selectedDoctor.bookingMode === "BY_APPOINTMENT");

    if (!supportsSelectedPath) {
      setError("This booking method is not available for the selected doctor.");
      return;
    }

    setBookingPath(nextBookingPath);
    setIsScheduling(true);
    setAppointmentDate("");
    setStartTime("");
    setScheduleConfirmed(false);
    setSlots([]);
    setMessage("");
    setError("");

    if (nextBookingPath === "SCHEDULE") {
      setAppointmentDate(today);
    }
  }

  function selectField(field) {
    setSelectedField(field);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setBooking(true);
    setError("");

    try {
      const appointment = await bookAppointment({
        doctorId,
        appointmentDate,
        ...(bookingPath === "APPOINTMENT" ? { startTime } : {}),
        bookingPath,
        reasonForVisit,
      });
      navigate("/patient/appointments", {
        replace: true,
        state: {
          message: appointment.queue
            ? `You joined today's clinic. Your queue number is ${appointment.queue.queueNumber}.`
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
      {!routeDoctorId ? (
        <div className="patient-hero-card">
          <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-300">
            {directoryMode ? "Patient doctor directory" : "Patient scheduling"}
          </p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-white">
            {directoryMode ? "Find a doctor" : "Book an appointment"}
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300 sm:text-base">
            {directoryMode
              ? "Browse available doctors, specialties, clinic days, and booking options before choosing a visit."
              : "Choose a doctor, review the clinic details, then select a booking method."}
          </p>
        </div>
      ) : null}

      {error ? <div className="status-error">{error}</div> : null}
      {message ? <div className="status-warning">{message}</div> : null}

      <form onSubmit={handleSubmit} className="mt-6 space-y-6">
        {!routeDoctorId ? (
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
                const accent = doctorAccent(index);

                return (
                  <article
                    key={doctor.id}
                    className="group overflow-hidden rounded-lg border border-slate-200 bg-white p-2 text-left shadow-sm shadow-slate-950/5 transition hover:-translate-y-1 hover:border-cyan-300 hover:shadow-xl hover:shadow-slate-950/10"
                  >
                    <button
                      type="button"
                      onClick={() => openDoctorProfile(doctor.id)}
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
                              : doctor.bookingMode === "BOTH"
                                ? "bg-blue-100 text-blue-800"
                                : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {getBookingModeLabel(doctor)}
                        </span>
                        <span className="mt-4 block rounded-lg bg-cyan-700 px-4 py-2 text-center text-xs font-black uppercase tracking-wide text-white transition group-hover:bg-blue-700">
                          View profile
                        </span>
                      </span>
                    </button>
                  </article>
                );
              })}
            </div>

            {loadingDoctors ? (
              <div className="patient-empty-state mt-5">Loading doctors...</div>
            ) : null}

            {!loadingDoctors && filteredDoctors.length === 0 ? (
              <div className="patient-empty-state mt-5">
                No doctors are listed under this field.
              </div>
            ) : null}
          </section>
        ) : !isScheduling ? (
          loadingDoctors ? (
            <div className="patient-empty-state">Loading doctor profile...</div>
          ) : !selectedDoctor ? (
            <section className="section-card">
              <h1 className="text-2xl font-black text-slate-950">Doctor unavailable</h1>
              <p className="mt-2 text-sm text-slate-600">
                This doctor is not currently accepting patient bookings.
              </p>
              <button
                type="button"
                onClick={() => navigate(doctorDirectoryPath)}
                className="quiet-action mt-5"
              >
                Back to doctors
              </button>
            </section>
          ) : (
            <section className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm shadow-slate-950/5">
              <div className="border-b border-slate-200 px-5 py-4 sm:px-8">
                <button
                  type="button"
                  onClick={() => navigate(doctorDirectoryPath)}
                  className="text-sm font-black text-cyan-800 hover:text-blue-700"
                >
                  Back to doctors
                </button>
              </div>

              <div className="grid lg:grid-cols-[18rem_minmax(0,1fr)]">
                <div className="relative min-h-64 overflow-hidden border-b border-slate-200 bg-cyan-50 lg:border-b-0 lg:border-r">
                  <div className="absolute inset-x-0 bottom-0 h-24 bg-white/75" />
                  <div className="absolute left-1/2 top-10 grid h-28 w-28 -translate-x-1/2 place-items-center rounded-full border-4 border-white bg-white text-3xl font-black text-slate-950 shadow-lg shadow-slate-950/10">
                    {getInitials(selectedDoctor.name)}
                  </div>
                  <div className="absolute bottom-0 left-1/2 h-32 w-44 -translate-x-1/2 rounded-t-full bg-white shadow-sm shadow-slate-950/10" />
                  <div className="absolute bottom-7 left-1/2 h-20 w-36 -translate-x-1/2 rounded-t-full bg-cyan-700/90" />
                  <div className="absolute bottom-0 left-1/2 h-16 w-24 -translate-x-1/2 rounded-t-xl bg-white" />
                </div>

                <header className="px-5 py-8 sm:px-8 sm:py-10">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-black uppercase tracking-[0.16em] text-cyan-700">
                      {getDoctorField(selectedDoctor)}
                    </span>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-black uppercase ${
                        selectedDoctor.bookingMode === "BY_APPOINTMENT"
                          ? "bg-amber-100 text-amber-800"
                          : selectedDoctor.bookingMode === "BOTH"
                            ? "bg-blue-100 text-blue-800"
                            : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {getBookingModeLabel(selectedDoctor)}
                    </span>
                  </div>
                  <h1 className="mt-3 text-3xl font-black tracking-tight text-slate-950 sm:text-4xl">
                    {getDoctorTitle(selectedDoctor.name)}
                  </h1>
                  <p className="mt-3 max-w-2xl text-base leading-7 text-slate-600">
                    {getDoctorDescription(selectedDoctor)}
                  </p>
                  <dl className="mt-7 grid gap-x-8 gap-y-5 border-t border-slate-200 pt-6 sm:grid-cols-3">
                    <div>
                      <dt className="text-xs font-black uppercase text-slate-500">Department</dt>
                      <dd className="mt-1 font-bold text-slate-950">
                        {selectedDoctor.department || "Outpatient Department"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-black uppercase text-slate-500">Clinic room</dt>
                      <dd className="mt-1 font-bold text-slate-950">
                        {selectedDoctor.roomNumber ? `Room ${selectedDoctor.roomNumber}` : "To be assigned"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-black uppercase text-slate-500">Booking type</dt>
                      <dd className="mt-1 font-bold text-slate-950">
                        {getBookingModeLabel(selectedDoctor)}
                      </dd>
                    </div>
                  </dl>
                </header>
              </div>

              <div className="grid border-t border-slate-200 lg:grid-cols-[minmax(0,1fr)_22rem]">
                <div className="px-5 py-7 sm:px-8">
                  {selectedDoctor.bookingMode !== "BY_APPOINTMENT" ? (
                    <section>
                      <p className="text-xs font-black uppercase tracking-[0.16em] text-cyan-700">
                        Clinic schedule
                      </p>
                      <h2 className="mt-2 text-xl font-black text-slate-950">
                        Clinic days and patient booking times
                      </h2>
                      <p className="mt-2 text-sm leading-6 text-slate-600">
                        Schedule bookings open on the clinic day and follow first-come, first-served queue order.
                      </p>
                      <div className="mt-5 divide-y divide-slate-200 border-y border-slate-200">
                        {selectedDoctor.clinicSchedule?.length ? (
                          selectedDoctor.clinicSchedule.map((schedule) => (
                            <div
                              key={schedule.dayOfWeek}
                              className="flex items-center justify-between gap-4 py-3"
                            >
                              <span className="font-black text-slate-950">
                                {clinicDayLabel(schedule.dayOfWeek)}
                              </span>
                              <span className="text-sm font-semibold text-slate-600">
                                Patient booking opens {formatOpeningTime(schedule.bookingOpensAt)}
                              </span>
                            </div>
                          ))
                        ) : (
                          <p className="py-4 text-sm font-semibold text-slate-500">
                            No active clinic days are available.
                          </p>
                        )}
                      </div>
                    </section>
                  ) : (
                    <section>
                      <p className="text-xs font-black uppercase tracking-[0.16em] text-amber-700">
                        Appointment requests
                      </p>
                      <h2 className="mt-2 text-xl font-black text-slate-950">
                        Request your preferred visit
                      </h2>
                      <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
                        Choose a preferred date and time. The doctor&apos;s secretary reviews the request before it becomes confirmed.
                      </p>
                    </section>
                  )}
                </div>

                <aside className="border-t border-slate-200 bg-slate-50 px-5 py-7 sm:px-8 lg:border-l lg:border-t-0">
                  <p className="text-xs font-black uppercase tracking-[0.16em] text-slate-500">
                    Consultation fee
                  </p>
                  <div className="mt-3 space-y-3">
                    {selectedDoctor.bookingMode !== "BY_APPOINTMENT" ? (
                      <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3">
                        <span className="text-sm font-semibold text-slate-600">By schedule</span>
                        <span className="font-black text-slate-950">
                          {selectedDoctor.scheduleConsultationPriceRule
                            ? money(selectedDoctor.scheduleConsultationPriceRule.amount)
                            : "Not set"}
                        </span>
                      </div>
                    ) : null}
                    {selectedDoctor.bookingMode !== "BY_SCHEDULE" ? (
                      <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3">
                        <span className="text-sm font-semibold text-slate-600">By appointment</span>
                        <span className="font-black text-slate-950">
                          {selectedDoctor.consultationPriceRule
                            ? money(selectedDoctor.consultationPriceRule.amount)
                            : "Not set"}
                        </span>
                      </div>
                    ) : null}
                  </div>
                  <p className="mt-3 text-xs leading-5 text-slate-500">
                    The final consultation charge is recorded after the visit.
                  </p>

                  <div className="mt-6 grid gap-3">
                    {selectedDoctor.bookingMode !== "BY_APPOINTMENT" ? (
                      <button
                        type="button"
                        onClick={() => startBooking("SCHEDULE")}
                        className="primary-action w-full"
                      >
                        Join today&apos;s clinic list
                      </button>
                    ) : null}
                    {selectedDoctor.bookingMode !== "BY_SCHEDULE" ? (
                      <button
                        type="button"
                        onClick={() => startBooking("APPOINTMENT")}
                        className="quiet-action w-full border-amber-300 bg-amber-50 text-amber-900"
                      >
                        Request an appointment
                      </button>
                    ) : null}
                  </div>
                </aside>
              </div>
            </section>
          )
        ) : (
          <>
            <section className="section-card bg-gradient-to-br from-white to-blue-50/45">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <button
                    type="button"
                    onClick={resetBooking}
                    className="mb-3 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-700 transition hover:border-cyan-500 hover:text-cyan-700"
                  >
                    Back to doctor
                  </button>
                  <h2 className="text-2xl font-black tracking-tight text-slate-950">
                    {bookingPath === "APPOINTMENT"
                      ? "Request an appointment"
                      : "Book by schedule"}{" "}
                    with {selectedDoctor ? getDoctorTitle(selectedDoctor.name) : "doctor"}
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {bookingPath === "APPOINTMENT"
                      ? "Your preferred date and time will be reviewed by the doctor's secretary."
                      : "Same-day booking joins the doctor's queue immediately when the clinic list is open."}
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

              {bookingPath === "SCHEDULE" ? (
                <div className="mt-5 grid gap-3 rounded-lg border border-cyan-200 bg-cyan-50/70 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
                  <div>
                    <p className="text-xs font-black uppercase tracking-[0.16em] text-cyan-700">
                      Today&apos;s clinic list
                    </p>
                    <p className="mt-1 text-lg font-black text-slate-950">
                      {today}
                    </p>
                    <p className="mt-1 text-sm font-semibold text-slate-600">
                      No secretary approval is needed. Queue numbers follow booking order.
                    </p>
                  </div>
                  <span
                    className={`rounded-full border px-3 py-1.5 text-center text-xs font-black uppercase ${
                      checking
                        ? "border-slate-200 bg-white text-slate-500"
                        : slots.length > 0
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                          : "border-amber-200 bg-amber-50 text-amber-800"
                    }`}
                  >
                    {checking
                      ? "Checking"
                      : slots.length > 0
                        ? "Open"
                        : "Unavailable"}
                  </span>
                </div>
              ) : (
                <AppointmentScheduler
                  date={appointmentDate}
                  time={startTime}
                  minDate={today}
                  onDateChange={(nextDate) => {
                    setAppointmentDate(nextDate);
                    setStartTime("");
                    setScheduleConfirmed(false);
                    setMessage("");
                  }}
                  onTimeChange={(nextTime) => {
                    setStartTime(nextTime);
                    setScheduleConfirmed(false);
                  }}
                  onReset={() => {
                    setAppointmentDate("");
                    setStartTime("");
                    setScheduleConfirmed(false);
                    setMessage("");
                  }}
                  onConfirm={() => setScheduleConfirmed(true)}
                />
              )}
            </section>

            {appointmentDate &&
            (bookingPath === "SCHEDULE" || scheduleConfirmed) ? (
              <section className="section-card bg-gradient-to-br from-white to-emerald-50/40">
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-slate-700">What is the checkup for?</span>
                  <textarea
                    rows="4"
                    required
                    minLength="5"
                    maxLength="500"
                    value={reasonForVisit}
                    onChange={(event) => setReasonForVisit(event.target.value)}
                    className="aesthetic-input"
                    placeholder="Example: fever, follow-up checkup, medicine refill, medical certificate, or general consultation."
                  />
                </label>

                <button
                  disabled={
                    !doctorId ||
                    !appointmentDate ||
                    (bookingPath === "APPOINTMENT" && !startTime) ||
                    (bookingPath === "SCHEDULE" && slots.length === 0) ||
                    booking
                  }
                  className="primary-action mt-4 w-full"
                >
                  {booking
                    ? "Submitting..."
                    : bookingPath === "APPOINTMENT"
                      ? "Submit appointment request"
                      : "Join today's queue"}
                </button>
              </section>
            ) : null}
          </>
        )}
      </form>
    </section>
  );
}
