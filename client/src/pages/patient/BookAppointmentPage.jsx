import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { formatDoctorName } from "../../../../shared/doctorName.js";
import { AppointmentScheduler } from "../../components/appointments/AppointmentScheduler.jsx";
import { AppointmentPriorityFields } from "../../components/appointments/AppointmentPriorityFields.jsx";
import { PatientConcernFields } from "../../components/appointments/PatientConcernFields.jsx";
import { DoctorFieldFilter } from "../../components/appointments/DoctorFieldFilter.jsx";
import { DoctorConsultationSchedule } from "../../components/appointments/DoctorConsultationSchedule.jsx";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import {
  bookAppointment,
  getDoctorAvailability,
  getDoctorMonthlyAvailability,
  getDoctorConcernChoices,
  getDoctors,
  getPatientBookingOverview,
} from "../../services/patientService.js";
import { getHospitalDateText } from "../../utils/date.js";
import { concernText } from "../../../../shared/patientConcerns.js";

const today = getHospitalDateText();
const dailyVisitLimitMessage = "You already have a visit on this date. You can book another day.";
const bookingReopeningFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila", dateStyle: "long", timeStyle: "short",
});

function BookingRestrictionNotice({ restriction, className = "" }) {
  return (
    <div role="alert" className={`status-warning ${className}`}>
      <p className="font-semibold">Online booking paused after three missed visits</p>
      <p>Online booking reopens on {bookingReopeningFormatter.format(new Date(restriction.endsAt))} Manila time.</p>
      <p>For help arranging care or reviewing a missed visit, contact the OPD counter.</p>
    </div>
  );
}

function getDoctorField(doctor) {
  return doctor.specialization || "General OPD";
}

function getDoctorSpecialtyLabel(doctor) {
  return [getDoctorField(doctor), doctor.subSpecialization].filter(Boolean).join(" · ");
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
  return formatDoctorName(name);
}

/* What a doctor offers is the union of their weekly windows' methods, so a
 * doctor with no windows offers nothing rather than defaulting to a mode. */
function getDoctorMethods(doctor) {
  return doctor?.methods ?? [];
}

function offersMethod(doctor, method) {
  return getDoctorMethods(doctor).includes(method);
}

function getDoctorDescription(doctor) {
  const field = getDoctorField(doctor).toLowerCase();
  const schedule = offersMethod(doctor, "SCHEDULE");
  const appointment = offersMethod(doctor, "APPOINTMENT");

  if (schedule && appointment) {
    return `Accepts ${field} visits by clinic schedule or appointment.`;
  }

  if (appointment) {
    return `Accepts ${field} OPD visits by appointment.`;
  }

  if (schedule) {
    return `Available for ${field} OPD consultations.`;
  }

  return `No ${field} clinic days are published right now.`;
}

function getBookingModeLabel(doctor) {
  const schedule = offersMethod(doctor, "SCHEDULE");
  const appointment = offersMethod(doctor, "APPOINTMENT");

  if (schedule && appointment) return "By schedule + By appointment";
  if (appointment) return "By appointment";
  if (schedule) return "By schedule";
  return "Not accepting";
}

function bookingModeTone(doctor) {
  const schedule = offersMethod(doctor, "SCHEDULE");
  const appointment = offersMethod(doctor, "APPOINTMENT");

  /* Brand hues, not status hues. How a doctor takes bookings is an attribute of
     the doctor, not a state of anything -- and a green "By schedule" chip sitting
     near a green "Paid" badge is how the two get read as the same kind of fact. */
  if (schedule && appointment) return "bg-info-100 text-info-800";
  if (appointment) return "bg-brand-100 text-brand-800";
  if (schedule) return "bg-brand-deep-100 text-brand-deep-800";
  return "bg-canvas-muted text-ink-soft";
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
  /* Purely decorative rotation so a list of doctors is not a wall of one
     colour. Kept off the status ramps for the same reason as bookingModeTone --
     nothing here is a state, so nothing here should look like one -- and off
     orange, which is now the action colour: a decorative tile must not look
     like something you can press. */
  const accents = [
    "border-brand-200 bg-brand-50 text-brand-800",
    "border-brand-deep-200 bg-brand-deep-50 text-brand-deep-800",
    "border-info-200 bg-info-50 text-info-800",
    "border-brand-300 bg-brand-100 text-brand-900",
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
  const [doctorSearch, setDoctorSearch] = useState("");
  const [selectedField, setSelectedField] = useState("ALL");
  const [doctorId, setDoctorId] = useState(routeDoctorId);
  const [isScheduling, setIsScheduling] = useState(false);
  const [bookingPath, setBookingPath] = useState("");
  const [appointmentDate, setAppointmentDate] = useState("");
  const [slots, setSlots] = useState([]);
  const [startTime, setStartTime] = useState("");
  const [appointmentMonth, setAppointmentMonth] = useState("");
  const [appointmentDays, setAppointmentDays] = useState([]);
  const [scheduleConfirmed, setScheduleConfirmed] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [concernOptions, setConcernOptions] = useState([]);
  const [concernStatus, setConcernStatus] = useState("idle");
  const [concernSelections, setConcernSelections] = useState([]);
  const [otherConcernSelected, setOtherConcernSelected] = useState(false);
  const [otherConcern, setOtherConcern] = useState("");
  const [concernError, setConcernError] = useState("");
  const [concernRefreshNeeded, setConcernRefreshNeeded] = useState(false);
  const concernRequestRef = useRef(0);
  const [priorityCategory, setPriorityCategory] = useState("");
  const [priorityFile, setPriorityFile] = useState(null);
  const [priorityFileError, setPriorityFileError] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [booking, setBooking] = useState(false);
  const [loadingDoctors, setLoadingDoctors] = useState(true);
  const [todayClinicAvailability, setTodayClinicAvailability] = useState(null);
  const [patientVisits, setPatientVisits] = useState([]);
  const [bookingRestriction, setBookingRestriction] = useState(null);
  const [checkingPatientVisits, setCheckingPatientVisits] = useState(true);
  const [patientVisitsError, setPatientVisitsError] = useState("");
  const [realtimeRevision, setRealtimeRevision] = useState(0);

  const loadConcernChoices = useCallback(async () => {
    const request = ++concernRequestRef.current;
    if (!doctorId) {
      setConcernOptions([]);
      setConcernStatus("idle");
      return;
    }
    setConcernStatus("loading");
    try {
      const choices = await getDoctorConcernChoices(doctorId);
      if (request !== concernRequestRef.current) return;
      setConcernOptions(choices);
      setConcernStatus("ready");
      setConcernRefreshNeeded(false);
    } catch {
      if (request === concernRequestRef.current) setConcernStatus("error");
    }
  }, [doctorId]);

  useEffect(() => {
    setConcernSelections([]);
    setOtherConcernSelected(false);
    setOtherConcern("");
    setConcernError("");
    setConcernRefreshNeeded(false);
    setConcernOptions([]);
    void loadConcernChoices();
    return () => { concernRequestRef.current += 1; };
  }, [loadConcernChoices]);

  useEffect(() => {
    if (detailsOpen) void loadConcernChoices();
  }, [detailsOpen, loadConcernChoices]);

  useRealtimeRefresh(() => {
    setRealtimeRevision((current) => current + 1);
    if (detailsOpen) void loadConcernChoices();
  });

  useEffect(() => {
    getDoctors()
      .then(setDoctors)
      .catch((requestError) => setError(getApiError(requestError)))
      .finally(() => setLoadingDoctors(false));
  }, [realtimeRevision]);

  useEffect(() => {
    if (!isScheduling) return undefined;
    let isActive = true;
    setCheckingPatientVisits(true);
    setPatientVisitsError("");
    getPatientBookingOverview()
      .then((result) => {
        if (!isActive) return;
        setPatientVisits(result.appointments);
        setBookingRestriction(result.bookingRestriction ?? null);
      })
      .catch((requestError) => { if (isActive) setPatientVisitsError(getApiError(requestError)); })
      .finally(() => { if (isActive) setCheckingPatientVisits(false); });
    return () => { isActive = false; };
  }, [isScheduling, realtimeRevision]);

  useEffect(() => {
    if (!isScheduling || !bookingRestriction?.endsAt) return undefined;
    const delay = Math.max(1000, new Date(bookingRestriction.endsAt).getTime() - Date.now());
    const timer = window.setTimeout(() => setRealtimeRevision((current) => current + 1), delay);
    const retry = window.setInterval(() => setRealtimeRevision((current) => current + 1), 60_000);
    return () => { window.clearTimeout(timer); window.clearInterval(retry); };
  }, [bookingRestriction, isScheduling]);

  useEffect(() => {
    setDoctorId(routeDoctorId);
    setPriorityCategory("");
    setPriorityFile(null);
    setPriorityFileError("");
    setIsScheduling(false);
    setBookingPath("");
    setAppointmentDate("");
    setSlots([]);
    setStartTime("");
    setScheduleConfirmed(false);
    setDetailsOpen(false);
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
              ? `Registration opens at ${result.bookingOpensAt}.`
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
  }, [doctorId, appointmentDate, bookingPath, realtimeRevision]);

  /* Which dates accept requests, and at what times, is now a property of the
   * doctor's weekly windows rather than their doctor-wide booking mode. */
  useEffect(() => {
    if (!doctorId || !appointmentMonth || bookingPath !== "APPOINTMENT") {
      setAppointmentDays([]);
      return undefined;
    }

    let isActive = true;
    setAppointmentDays([]);
    getDoctorMonthlyAvailability(doctorId, appointmentMonth)
      .then((result) => {
        if (isActive) {
          setAppointmentDays(result.days ?? []);
        }
      })
      .catch((requestError) => {
        if (isActive) {
          setError(getApiError(requestError));
        }
      });

    return () => {
      isActive = false;
    };
  }, [doctorId, appointmentMonth, bookingPath, realtimeRevision]);

  const appointmentDateOptions = useMemo(
    () =>
      new Set(
        appointmentDays
          .filter(
            (day) =>
              (day.methods ?? []).includes("APPOINTMENT") ||
              (day.appointmentSlots ?? []).length > 0,
          )
          .map((day) => day.date),
      ),
    [appointmentDays],
  );

  const sameDayVisit = patientVisits.find((visit) =>
    visit.appointmentDate === appointmentDate &&
    !["CANCELLED", "REJECTED"].includes(visit.status) &&
    !(bookingPath === "APPOINTMENT" && visit.bookingPath === "APPOINTMENT" && visit.status === "COMPLETED"),
  );
  const visitCheckUnavailable = checkingPatientVisits || Boolean(patientVisitsError);
  const appointmentTimeOptions = useMemo(() => {
    if (sameDayVisit || visitCheckUnavailable) return [];
    const day = appointmentDays.find((item) => item.date === appointmentDate);
    return (day?.appointmentSlots ?? day?.appointmentTimes ?? []).map(
      (slot) => slot.startTime,
    );
  }, [appointmentDays, appointmentDate, sameDayVisit, visitCheckUnavailable]);
  const unavailableAppointmentTimes = useMemo(() => {
    const day = appointmentDays.find((item) => item.date === appointmentDate);
    return new Map(
      (day?.appointmentSlots ?? [])
        .filter((slot) => !slot.available)
        .map((slot) => [slot.startTime, slot.reason]),
    );
  }, [appointmentDays, appointmentDate]);
  const selectedAppointmentTimeIsOpen =
    appointmentDateOptions.has(appointmentDate) &&
    appointmentTimeOptions.includes(startTime) &&
    !unavailableAppointmentTimes.has(startTime);
  const selectedDoctor = useMemo(
    () => doctors.find((doctor) => doctor.id === doctorId),
    [doctors, doctorId],
  );
  const todayClinic = todayClinicAvailability?.doctorId === doctorId
    ? todayClinicAvailability
    : null;
  const canJoinTodayClinic = todayClinic?.hasClinicSchedule === true;

  useEffect(() => {
    if (isScheduling || !offersMethod(selectedDoctor, "SCHEDULE")) return undefined;

    let isActive = true;
    setTodayClinicAvailability(null);
    getDoctorAvailability(doctorId, today)
      .then((result) => {
        if (isActive) {
          setTodayClinicAvailability({ doctorId, hasClinicSchedule: result.hasClinicSchedule === true });
        }
      })
      .catch(() => {
        if (isActive) setTodayClinicAvailability({ doctorId, failed: true });
      });

    return () => { isActive = false; };
  }, [doctorId, selectedDoctor, isScheduling, realtimeRevision]);
  const doctorFields = useMemo(
    () =>
      Array.from(new Set(doctors.map(getDoctorField)))
        .filter(Boolean)
        .sort((left, right) => left.localeCompare(right)),
    [doctors],
  );
  const filteredDoctors = useMemo(
    () => {
      const terms = doctorSearch.trim().toLocaleLowerCase().split(/\s+/).filter(term => term && !/^dr\.?$/u.test(term));
      return doctors.filter((doctor) => {
        if (selectedField !== "ALL" && getDoctorField(doctor) !== selectedField) return false;
        const searchable = `${getDoctorTitle(doctor.name)} ${getDoctorSpecialtyLabel(doctor)}`.toLocaleLowerCase();
        return terms.every((term) => searchable.includes(term));
      });
    },
    [doctors, selectedField, doctorSearch],
  );

  function resetBooking() {
    setDetailsOpen(false);
    setPriorityCategory("");
    setPriorityFile(null);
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

    const supportsSelectedPath = offersMethod(selectedDoctor, nextBookingPath);

    if (!supportsSelectedPath) {
      setError("This consultation type is not available for the selected doctor.");
      return;
    }
    if (nextBookingPath === "SCHEDULE" && !canJoinTodayClinic) return;

    setBookingPath(nextBookingPath);
    setDetailsOpen(false);
    setPriorityCategory("");
    setPriorityFile(null);
    setPriorityFileError("");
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
    if (booking || bookingRestriction) return;
    if (sameDayVisit || visitCheckUnavailable) {
      setError(sameDayVisit ? dailyVisitLimitMessage : patientVisitsError || "Please wait while we check your visits.");
      return;
    }
    if (bookingPath === "APPOINTMENT" &&
        (!scheduleConfirmed || !selectedAppointmentTimeIsOpen)) {
      setError("That appointment time is no longer available. Choose another time.");
      return;
    }
    if (priorityFileError) {
      setError(priorityFileError);
      return;
    }
    const outdatedConcerns = concernSelections.some((selected) =>
      !concernOptions.some((option) => option.id === selected.id && option.updatedAt === selected.updatedAt),
    );
    if (outdatedConcerns || (concernRefreshNeeded && concernSelections.length > 0)) {
      setConcernError("Review the changed concern choices before booking.");
      return;
    }
    if (concernSelections.length === 0 && !otherConcernSelected) {
      setConcernError("Select a patient concern or choose Other concern.");
      return;
    }
    if (otherConcernSelected && !otherConcern.trim()) {
      setConcernError("Describe your other concern.");
      return;
    }
    if (concernText(concernSelections, otherConcernSelected ? otherConcern : "").length > 500) {
      setConcernError("Keep your selected concerns and other details within 500 characters.");
      return;
    }
    setBooking(true);
    setError("");
    setConcernError("");

    try {
      const appointment = await bookAppointment({
        doctorId,
        appointmentDate,
        ...(bookingPath === "APPOINTMENT" ? { startTime } : {}),
        bookingPath,
        concernSelections: concernSelections.map(({ id, updatedAt }) => ({ id, updatedAt })),
        ...(otherConcernSelected ? { otherConcern: otherConcern.trim() } : {}),
        ...(priorityCategory ? { priorityCategory } : {}),
      }, priorityFile);
      navigate("/patient/appointments", {
        replace: true,
        state: {
          bookingPath,
          message: appointment.queue
            ? `You joined today's clinic. Your queue number is ${appointment.queue.queueNumber}.`
            : "Appointment booked.",
        },
      });
    } catch (requestError) {
      const details = requestError.response?.data?.details;
      if (details?.code === "PATIENT_BOOKING_RESTRICTED" && details.bookingRestriction) {
        setBookingRestriction(details.bookingRestriction);
      } else if (details?.code === "CONCERN_OPTIONS_CHANGED") {
        setConcernError(getApiError(requestError));
        setConcernRefreshNeeded(true);
        await loadConcernChoices();
      } else {
        setError(getApiError(requestError));
      }
    } finally {
      setBooking(false);
    }
  }

  return (
    <section className="mx-auto max-w-6xl">
      {!routeDoctorId ? (
        <PageHeader
          icon={directoryMode ? "users" : "calendar"}
          eyebrow={directoryMode ? "Patient doctor directory" : "Patient scheduling"}
          title={directoryMode ? "Find a doctor" : "Book an appointment"}
          description={directoryMode
              ? "Browse available doctors, specialties, clinic days, and consultation types before choosing a visit."
              : "Choose a doctor, review the clinic details, then select a consultation type."}
        />
      ) : null}

      {error && !detailsOpen ? <div className="status-error">{error}</div> : null}
      {message ? <div className="status-warning">{message}</div> : null}

      <div className="mt-6 space-y-6">
        {!routeDoctorId ? (
          <section className="section-card bg-white">
            <h2 className="text-xl font-semibold tracking-tight text-ink">Our doctors</h2>
            <p className="mt-1 text-sm leading-6 text-ink-soft">
              View clinic details and consultation options before choosing a doctor.
            </p>

            <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-hairline bg-canvas-soft p-3 sm:flex-row">
              <label className="block min-w-0 flex-1 text-sm font-medium text-ink">
                <span className="sr-only">Search doctors</span>
                <span className="relative block">
                  <svg aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                    <circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" />
                  </svg>
                  <input type="search" value={doctorSearch} onChange={(event) => setDoctorSearch(event.target.value)}
                    placeholder="Search doctors" className="aesthetic-input h-12 pl-11" />
                </span>
              </label>
              <DoctorFieldFilter
                fields={doctorFields}
                selected={selectedField}
                onSelect={selectField}
              />
            </div>

            <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {filteredDoctors.map((doctor, index) => {
                const accent = doctorAccent(index);

                return (
                  <article
                    key={doctor.id}
                    className="group overflow-hidden rounded-lg border border-hairline bg-white p-2 text-left transition hover:border-brand-300 "
                  >
                    <button
                      type="button"
                      onClick={() => openDoctorProfile(doctor.id)}
                      className="block w-full text-left"
                    >
                      <span
                        className={`relative block h-44 overflow-hidden rounded-lg border ${accent}`}
                      >
                        <span className="absolute inset-x-0 bottom-0 h-16 bg-white/65" />
                        <span className="absolute left-1/2 top-8 grid h-20 w-20 -translate-x-1/2 place-items-center rounded-full border-4 border-white bg-white text-xl font-semibold text-ink">
                          {getInitials(doctor.name)}
                        </span>
                        <span className="absolute bottom-0 left-1/2 h-20 w-28 -translate-x-1/2 rounded-t-full bg-white" />
                        <span className="absolute bottom-4 left-1/2 h-12 w-24 -translate-x-1/2 rounded-t-full bg-brand-700/90" />
                        <span className="absolute bottom-0 left-1/2 h-10 w-16 -translate-x-1/2 rounded-t-xl bg-white" />
                      </span>

                      <span className="block px-2 pb-2 pt-3">
                        <span className="block text-[0.7rem] font-semibold uppercase tracking-wide text-ink-soft">
                          {getDoctorSpecialtyLabel(doctor)}
                        </span>
                        <span className="mt-1 block text-base font-semibold text-brand-800">
                          {getDoctorTitle(doctor.name)}
                        </span>
                        <span className="mt-2 block min-h-10 text-sm leading-5 text-ink-soft">
                          {getDoctorDescription(doctor)}
                        </span>
                        <span className="mt-2 block text-xs font-semibold text-ink-soft">
                          {doctor.roomNumber ? `Room ${doctor.roomNumber}` : "OPD clinic"}
                        </span>
                        <span
                          className={`mt-3 inline-flex rounded-full px-3 py-1 text-xs font-semibold uppercase ${bookingModeTone(doctor)}`}
                        >
                          {getBookingModeLabel(doctor)}
                        </span>
                        <span className="mt-4 block rounded-lg bg-brand-700 px-4 py-2 text-center text-xs font-semibold uppercase tracking-wide text-white transition group-hover:bg-brand-deep-700">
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
                {doctorSearch.trim()
                  ? "No doctors match your search and selected field."
                  : "No doctors are listed under this field."}
              </div>
            ) : null}
          </section>
        ) : !isScheduling ? (
          loadingDoctors ? (
            <div className="patient-empty-state">Loading doctor profile...</div>
          ) : !selectedDoctor ? (
            <section className="section-card">
              <h1 className="text-2xl font-semibold text-ink">Doctor unavailable</h1>
              <p className="mt-2 text-sm text-ink-soft">
                This doctor is not currently accepting patient registrations.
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
            <section className="overflow-hidden rounded-lg border border-hairline bg-white">
              <div className="border-b border-hairline px-5 py-4 sm:px-8">
                <button
                  type="button"
                  onClick={() => navigate(doctorDirectoryPath)}
                  className="text-sm font-semibold text-brand-800 hover:text-brand-deep-700"
                >
                  Back to doctors
                </button>
              </div>

              <div className="grid lg:grid-cols-[18rem_minmax(0,1fr)]">
                <div className="relative min-h-64 overflow-hidden border-b border-hairline bg-brand-50 lg:border-b-0 lg:border-r">
                  <div className="absolute inset-x-0 bottom-0 h-24 bg-white/75" />
                  <div className="absolute left-1/2 top-10 grid h-28 w-28 -translate-x-1/2 place-items-center rounded-full border-4 border-white bg-white text-3xl font-semibold text-ink">
                    {getInitials(selectedDoctor.name)}
                  </div>
                  <div className="absolute bottom-0 left-1/2 h-32 w-44 -translate-x-1/2 rounded-t-full bg-white" />
                  <div className="absolute bottom-7 left-1/2 h-20 w-36 -translate-x-1/2 rounded-t-full bg-brand-700/90" />
                  <div className="absolute bottom-0 left-1/2 h-16 w-24 -translate-x-1/2 rounded-t-xl bg-white" />
                </div>

                <header className="min-w-0 px-5 py-8 sm:px-8 sm:py-10">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-accent-700">
                      {getDoctorSpecialtyLabel(selectedDoctor)}
                    </span>
                  </div>
                  <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
                    {getDoctorTitle(selectedDoctor.name)}
                  </h1>
                  {selectedDoctor.bio?.trim() ? (
                    <p className="mt-3 max-w-2xl whitespace-pre-line text-base leading-7 text-ink-soft [overflow-wrap:anywhere]">
                      {selectedDoctor.bio}
                    </p>
                  ) : null}
                  <dl className="mt-7 grid gap-x-8 gap-y-5 border-t border-hairline pt-6 sm:grid-cols-3">
                    <div>
                      <dt className="text-xs font-semibold uppercase text-ink-soft">Clinic room</dt>
                      <dd className="mt-1 font-semibold text-ink">
                        {selectedDoctor.roomNumber ? `Room ${selectedDoctor.roomNumber}` : "To be assigned"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold uppercase text-ink-soft">Consultation type</dt>
                      <dd className="mt-1 font-semibold text-ink">
                        {getBookingModeLabel(selectedDoctor)}
                      </dd>
                    </div>
                  </dl>
                </header>
              </div>

              <div className="grid border-t border-hairline lg:grid-cols-[minmax(0,1fr)_22rem]">
                <div className="px-5 py-7 sm:px-8">
                  <DoctorConsultationSchedule doctor={selectedDoctor} />
                </div>

                <aside className="border-t border-hairline bg-canvas-soft px-5 py-7 sm:px-8 lg:border-l lg:border-t-0">
                  <p className="text-sm font-medium text-ink-soft">
                    Consultation fee
                  </p>
                  <div className="mt-3 space-y-3">
                    {offersMethod(selectedDoctor, "SCHEDULE") ? (
                      <div className="flex items-start justify-between gap-4 border-b border-hairline pb-3">
                        <span className="text-sm font-semibold text-ink-soft">By schedule</span>
                        <span className="font-semibold text-ink">
                          {selectedDoctor.scheduleConsultationPriceRule
                            ? money(selectedDoctor.scheduleConsultationPriceRule.amount)
                            : "Not set"}
                        </span>
                      </div>
                    ) : null}
                    {offersMethod(selectedDoctor, "APPOINTMENT") ? (
                      <div className="flex items-start justify-between gap-4 border-b border-hairline pb-3">
                        <span className="text-sm font-semibold text-ink-soft">By appointment</span>
                        <span className="font-semibold text-ink">
                          {selectedDoctor.consultationPriceRule
                            ? money(selectedDoctor.consultationPriceRule.amount)
                            : "Not set"}
                        </span>
                      </div>
                    ) : null}
                  </div>
                  <p className="mt-3 text-xs leading-5 text-ink-soft">
                    The final consultation charge is recorded after the visit.
                  </p>

                  <div className="mt-6 grid gap-3">
                    {offersMethod(selectedDoctor, "SCHEDULE") ? (
                      <div className="grid gap-2">
                        <button
                          type="button"
                          onClick={() => startBooking("SCHEDULE")}
                          disabled={!canJoinTodayClinic}
                          aria-describedby={!canJoinTodayClinic ? "today-clinic-status" : undefined}
                          className="primary-action w-full"
                        >
                          Join today&apos;s clinic list
                        </button>
                        {!canJoinTodayClinic ? (
                          <p id="today-clinic-status" role="status" className="text-xs leading-5 text-ink-soft">
                            {!todayClinic
                              ? "Checking today's clinic schedule..."
                              : todayClinic.failed
                                ? "Unable to check today's clinic schedule. Refresh to try again."
                                : "No clinic schedule today."}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                    {offersMethod(selectedDoctor, "APPOINTMENT") ? (
                      <button
                        type="button"
                        onClick={() => startBooking("APPOINTMENT")}
                        className="quiet-action w-full border-pending-300 bg-pending-50 text-pending-900"
                      >
                        Book an appointment
                      </button>
                    ) : null}
                  </div>
                </aside>
              </div>
            </section>
          )
        ) : (
          <>
            <section className="section-card bg-white">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <button
                    type="button"
                    onClick={resetBooking}
                    className="mb-3 rounded-lg border border-hairline bg-white px-3 py-2 text-sm font-semibold text-ink transition hover:border-accent-400 hover:text-accent-700"
                  >
                    Back to doctor
                  </button>
                  <h2 className="text-2xl font-semibold tracking-tight text-ink">
                    {bookingPath === "APPOINTMENT"
                      ? "Book an appointment"
                      : "Register by schedule"}{" "}
                    with {selectedDoctor ? getDoctorTitle(selectedDoctor.name) : "doctor"}
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-ink-soft">
                    {bookingPath === "APPOINTMENT"
                      ? "Your appointment is booked immediately. When you reach the OPD, let the staff know you're here."
                      : "Same-day registration joins the doctor's queue immediately when the clinic list is open."}
                  </p>
                </div>
                {selectedDoctor ? (
                  <div className="rounded-xl border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-950">
                    <span className="block font-semibold">
                      {getDoctorSpecialtyLabel(selectedDoctor)}
                    </span>
                    <span className="mt-1 block text-brand-800">
                      {selectedDoctor.roomNumber ? `Room ${selectedDoctor.roomNumber}` : "OPD clinic"}
                    </span>
                  </div>
                ) : null}
              </div>

              {bookingRestriction ? (
                !detailsOpen && <BookingRestrictionNotice restriction={bookingRestriction} className="mt-4" />
              ) : checkingPatientVisits ? (
                <p role="status" className="mt-4 text-sm text-ink-soft">Checking your visits...</p>
              ) : patientVisitsError ? (
                <div role="alert" className="status-error mt-4">
                  {patientVisitsError}{" "}
                  <button type="button" className="font-semibold underline" onClick={() => setRealtimeRevision((current) => current + 1)}>Try again</button>
                </div>
              ) : sameDayVisit ? (
                <div role="status" className="status-warning mt-4">
                  <p>{dailyVisitLimitMessage}</p>
                  <button type="button" className="mt-2 font-semibold underline" onClick={() => navigate("/patient/appointments")}>View my visits</button>
                </div>
              ) : null}

              {!bookingRestriction && (bookingPath === "SCHEDULE" ? (
                <div className="mt-5 grid gap-3 rounded-lg border border-brand-200 bg-brand-50/70 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
                  <div>
                    <p className="text-sm font-semibold text-accent-700">
                      Today&apos;s clinic list
                    </p>
                    <p className="mt-1 text-lg font-semibold text-ink">
                      {today}
                    </p>
                    <p className="mt-1 text-sm font-semibold text-ink-soft">
                      Joining today&apos;s clinic list is automatic. Your secretary reviews priority requests separately.
                    </p>
                  </div>
                  <span
                    className={`rounded-full border px-3 py-1.5 text-center text-xs font-semibold uppercase ${
                      checking
                        ? "border-hairline bg-white text-ink-soft"
                        : slots.length > 0
                          ? "border-success-200 bg-success-50 text-success-800"
                          : "border-pending-200 bg-pending-50 text-pending-800"
                    }`}
                  >
                    {checking
                      ? "Checking"
                      : slots.length > 0
                        ? "Open"
                        : "Unavailable"}
                  </span>
                  <button
                    type="button"
                    disabled={checking || slots.length === 0 || Boolean(sameDayVisit) || visitCheckUnavailable}
                    onClick={() => setDetailsOpen(true)}
                    className="primary-action sm:col-span-2"
                  >
                    Continue to visit details
                  </button>
                </div>
              ) : (
                <AppointmentScheduler
                  date={appointmentDate}
                  time={selectedAppointmentTimeIsOpen ? startTime : ""}
                  minDate={today}
                  timeSlots={appointmentTimeOptions}
                  unavailableTimes={unavailableAppointmentTimes}
                  emptyTimesMessage={appointmentDate
                    ? sameDayVisit
                      ? "Choose another day to see available times."
                      : checkingPatientVisits
                        ? "Checking your visits..."
                        : patientVisitsError
                          ? "Check your visits before choosing a time."
                          : undefined
                    : undefined}
                  selectableDates={appointmentDateOptions}
                  onMonthChange={setAppointmentMonth}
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
                  onConfirm={() => {
                    if (selectedAppointmentTimeIsOpen) {
                      setScheduleConfirmed(true);
                      setDetailsOpen(true);
                    }
                  }}
                />
              ))}
            </section>
          </>
        )}
      </div>

      <FormDialog
        open={detailsOpen && isScheduling}
        onClose={() => { if (!booking) setDetailsOpen(false); }}
        closeDisabled={booking}
        title="Appointment details"
        description={`${selectedDoctor ? getDoctorTitle(selectedDoctor.name) : "Doctor"} · ${appointmentDate}${bookingPath === "APPOINTMENT" && startTime ? ` at ${formatOpeningTime(startTime)}` : " · Today's clinic list"}`}
        scrollBody
        maxWidthClassName="max-w-2xl"
        footer={
          <div className="flex justify-end">
            <button
              type="submit"
              form="appointment-details-form"
              disabled={
                !doctorId ||
                !appointmentDate ||
                Boolean(bookingRestriction) ||
                Boolean(sameDayVisit) ||
                visitCheckUnavailable ||
                (bookingPath === "APPOINTMENT" && !selectedAppointmentTimeIsOpen) ||
                (bookingPath === "SCHEDULE" && (checking || slots.length === 0)) ||
                booking
              }
              className="primary-action w-full sm:w-auto"
            >
              {booking
                ? "Submitting..."
                : bookingPath === "APPOINTMENT"
                  ? "Book appointment"
                  : "Join today's queue"}
            </button>
          </div>
        }
      >
        <form id="appointment-details-form" onSubmit={handleSubmit}>
          {bookingRestriction ? <BookingRestrictionNotice restriction={bookingRestriction} className="mb-4" /> : null}
          {error ? <div role="alert" className="status-error mb-4">{error}</div> : null}
          {sameDayVisit ? <p role="alert" className="status-warning mb-4">{dailyVisitLimitMessage}</p> : null}
          {!bookingRestriction && bookingPath === "APPOINTMENT" && !selectedAppointmentTimeIsOpen ? (
            <p role="alert" className="mb-4 rounded-lg border border-pending-200 bg-pending-50 px-3 py-2 text-sm text-pending-800">That appointment time is no longer available. Go back to choose another time.</p>
          ) : null}
          {!bookingRestriction && bookingPath === "SCHEDULE" && !checking && slots.length === 0 ? (
            <p role="alert" className="mb-4 rounded-lg border border-pending-200 bg-pending-50 px-3 py-2 text-sm text-pending-800">The clinic list is no longer available. Go back to the doctor to check clinic days.</p>
          ) : null}
          <PatientConcernFields
            options={concernOptions}
            status={concernStatus}
            selections={concernSelections}
            otherSelected={otherConcernSelected}
            otherConcern={otherConcern}
            disabled={booking}
            error={concernError}
            onRetry={loadConcernChoices}
            onSelectionChange={(option, checked) => {
              setConcernSelections((current) => [
                ...current.filter((selected) => selected.id !== option.id),
                ...(checked ? [option] : []),
              ]);
              setConcernError("");
            }}
            onOtherToggle={(checked) => { setOtherConcernSelected(checked); setConcernError(""); }}
            onOtherChange={(value) => { setOtherConcern(value); setConcernError(""); }}
          />

          <AppointmentPriorityFields
            category={priorityCategory}
            file={priorityFile}
            fileError={priorityFileError}
            disabled={booking}
            onCategoryChange={(category) => { setPriorityCategory(category); setPriorityFile(null); setPriorityFileError(""); setError(""); }}
            onClearFile={() => { setPriorityFile(null); setPriorityFileError(""); setError(""); }}
            onFileChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              setError("");
              if (file && (!["application/pdf", "image/jpeg", "image/png"].includes(file.type) || file.size > 5 * 1024 * 1024)) {
                event.target.value = "";
                setPriorityFile(null);
                setPriorityFileError("Choose a PDF, JPG, or PNG priority ID up to 5 MB.");
                setError("Choose a PDF, JPG, or PNG priority ID up to 5 MB.");
              } else {
                setPriorityFile(file);
                setPriorityFileError("");
              }
            }}
          />
        </form>
      </FormDialog>
    </section>
  );
}
