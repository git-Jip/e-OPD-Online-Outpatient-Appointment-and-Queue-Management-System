import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { formatDoctorName } from "../../../../shared/doctorName.js";
import { AppointmentScheduler } from "../../components/appointments/AppointmentScheduler.jsx";
import { AppointmentPriorityFields } from "../../components/appointments/AppointmentPriorityFields.jsx";
import { PatientConcernFields } from "../../components/appointments/PatientConcernFields.jsx";
import { DoctorFieldFilter } from "../../components/appointments/DoctorFieldFilter.jsx";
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
import { formatLongDate, getHospitalDateText } from "../../utils/date.js";
import { concernText } from "../../../../shared/patientConcerns.js";
import { DoctorAvatar } from "../../components/doctor/DoctorAvatar.jsx";
import { clinicDays, formatClinicDay, formatClinicTime } from "../../utils/weeklySchedule.js";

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

const weekdayNames = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const statusFilters = [
  { key: "ALL", label: "All" },
  { key: "open", label: "Accepting today" },
  { key: "next", label: "Next clinic" },
  { key: "closed", label: "Not accepting" },
];
const nextClinicDateFormatter = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila", weekday: "short", month: "short", day: "numeric",
});

/* Directory status. The words come from the doctor's published weekly windows, so
 * they say when to come; the booking step still checks live availability. */
function getDoctorStatus(doctor) {
  if (doctor.acceptingToday) {
    return {
      key: "open",
      label: doctor.acceptingTodayUntil
        ? `Accepting today · until ${formatClinicTime(doctor.acceptingTodayUntil)}`
        : "Accepting today",
      icon: "check",
      className: "text-success-800",
    };
  }

  if (doctor.nextClinicDate) {
    const [year, month, day] = doctor.nextClinicDate.split("-").map(Number);
    const label = nextClinicDateFormatter.format(new Date(Date.UTC(year, month - 1, day, 12)));
    return { key: "next", label: `Next clinic · ${label}`, icon: "calendar", className: "text-ink" };
  }

  return { key: "closed", label: "Not accepting", icon: "ban", className: "text-ink-soft" };
}

function StatusIcon({ name }) {
  const shapes = {
    check: (<><circle cx="12" cy="12" r="9" /><path d="M8.5 12.5l2.3 2.3 4.7-5" /></>),
    calendar: (<><rect x="4" y="5" width="16" height="15" rx="2.5" /><path d="M4 10h16M9 3v4M15 3v4" /></>),
    ban: (<><circle cx="12" cy="12" r="9" /><path d="M5.7 5.7l12.6 12.6" /></>),
  };

  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="mt-0.5 h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {shapes[name]}
    </svg>
  );
}

/* Each published window is one entry under its weekday, labelled with the booking type
 * that uses it, so the two types' hours are never read as one. */
function entryNotes(entry) {
  const notes = [];
  if (entry.method === "SCHEDULE" && entry.bookingOpensAt) {
    notes.push(`Registration opens at ${formatClinicTime(entry.bookingOpensAt)}`);
  }
  if (entry.method === "APPOINTMENT" && entry.slotDurationMinutes) {
    notes.push(`${entry.slotDurationMinutes}-minute visits`);
  }
  if (entry.effectiveFrom > today) {
    notes.push(`From ${formatLongDate(entry.effectiveFrom)}${entry.effectiveUntil ? ` through ${formatLongDate(entry.effectiveUntil)}` : ""}`);
  } else if (entry.effectiveUntil) {
    notes.push(`Until ${formatLongDate(entry.effectiveUntil)}`);
  }
  return notes;
}

/* One row per weekday, Monday first. Each row lists its windows in time order. */
function getClinicDayRows(doctor) {
  const entriesFor = (groups, method) => (groups ?? []).flatMap((group) =>
    (group.sessions ?? []).map((session) => ({
      dayOfWeek: group.dayOfWeek,
      method,
      startTime: session.startTime,
      endTime: session.endTime,
      bookingOpensAt: session.bookingOpensAt ?? group.bookingOpensAt,
      slotDurationMinutes: session.slotDurationMinutes,
      effectiveFrom: session.effectiveFrom,
      effectiveUntil: session.effectiveUntil,
    })));
  const entries = [
    ...entriesFor(doctor.clinicSchedule, "SCHEDULE"),
    ...entriesFor(doctor.appointmentSchedule, "APPOINTMENT"),
  ];
  const todayDayOfWeek = weekdayNames[new Date(`${today}T00:00:00Z`).getUTCDay()];

  return clinicDays.map((dayOfWeek) => ({
    dayOfWeek,
    label: formatClinicDay(dayOfWeek),
    isToday: dayOfWeek === todayDayOfWeek,
    entries: entries
      .filter((entry) => entry.dayOfWeek === dayOfWeek)
      .sort((left, right) => left.startTime.localeCompare(right.startTime)
        || left.endTime.localeCompare(right.endTime)
        || (left.method === right.method ? 0 : left.method === "SCHEDULE" ? -1 : 1))
      .map((entry) => ({ ...entry, notes: entryNotes(entry) })),
  }));
}

/* Fees follow the booking types the doctor offers. One figure is shown when both
 * types charge the same amount. */
function getFeeSummary(doctor) {
  const rows = [];
  if (offersMethod(doctor, "SCHEDULE")) {
    rows.push({ label: "By schedule", amount: doctor.scheduleConsultationPriceRule?.amount });
  }
  if (offersMethod(doctor, "APPOINTMENT")) {
    rows.push({ label: "By appointment", amount: doctor.consultationPriceRule?.amount });
  }
  const amounts = rows.map((row) => row.amount);
  const same = amounts.length > 0 && amounts.every((amount) => amount !== undefined && amount === amounts[0]);
  return { rows, same };
}

/* Decorative rotation so a list of doctors is not one colour. Kept off the status
 * ramps and off orange, the action colour, so a tile never looks pressable. */
function doctorAvatarTone(index) {
  const tones = [
    "border-brand-200 bg-brand-50 text-brand-800",
    "border-brand-deep-200 bg-brand-deep-50 text-brand-deep-800",
    "border-info-200 bg-info-50 text-info-800",
    "border-brand-300 bg-brand-100 text-brand-900",
  ];

  return tones[index % tones.length];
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

export function BookAppointmentPage({ directoryMode = false }) {
  const navigate = useNavigate();
  const { doctorId: routeDoctorId = "" } = useParams();
  const doctorDirectoryPath = directoryMode
    ? "/patient/doctors"
    : "/patient/appointments/new";
  const [doctors, setDoctors] = useState([]);
  const [doctorSearch, setDoctorSearch] = useState("");
  const [selectedField, setSelectedField] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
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
  const canJoinTodayClinic = todayClinic?.hasClinicSchedule === true && selectedDoctor?.acceptingToday === true;
  const selectedStatus = selectedDoctor ? getDoctorStatus(selectedDoctor) : null;
  const clinicRows = selectedDoctor ? getClinicDayRows(selectedDoctor) : [];
  const fee = selectedDoctor ? getFeeSummary(selectedDoctor) : { rows: [], same: false };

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
        if (statusFilter !== "ALL" && getDoctorStatus(doctor).key !== statusFilter) return false;
        const searchable = `${getDoctorTitle(doctor.name)} ${getDoctorSpecialtyLabel(doctor)}`.toLocaleLowerCase();
        return terms.every((term) => searchable.includes(term));
      });
    },
    [doctors, selectedField, doctorSearch, statusFilter],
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

            <div role="group" aria-label="Filter by availability" className="mt-4 flex flex-wrap gap-2">
              {statusFilters.map((filter) => (
                <button
                  key={filter.key}
                  type="button"
                  aria-pressed={statusFilter === filter.key}
                  onClick={() => setStatusFilter(filter.key)}
                  className="h-10 rounded-full border border-hairline bg-white px-4 text-sm font-medium text-ink transition hover:border-brand-200 focus-visible:outline-2 focus-visible:outline-brand-600 aria-pressed:border-brand-300 aria-pressed:bg-brand-100 aria-pressed:text-brand-800"
                >
                  {filter.label}
                </button>
              ))}
            </div>

            <p aria-live="polite" className="mt-5 text-sm text-ink-soft">
              {filteredDoctors.length} {filteredDoctors.length === 1 ? "doctor" : "doctors"}
            </p>

            <div className="@container mt-3">
              <ul aria-label="Doctors" className="grid auto-rows-fr grid-cols-1 gap-4 @md:grid-cols-2 @3xl:grid-cols-3">
                {filteredDoctors.map((doctor, index) => {
                  const status = getDoctorStatus(doctor);

                  return (
                    <li key={doctor.id} className="flex">
                      <button
                        type="button"
                        onClick={() => openDoctorProfile(doctor.id)}
                        className="flex h-full w-full gap-4 rounded-3xl border border-hairline bg-white p-4 text-left transition hover:border-brand-300 focus-visible:outline-2 focus-visible:outline-brand-600 @md:flex-col @md:gap-5 @md:p-5"
                      >
                        <DoctorAvatar
                          name={getDoctorTitle(doctor.name)}
                          picture={doctor.profilePicture}
                          className={`h-14 w-14 border text-lg font-semibold @md:h-16 @md:w-16 ${doctorAvatarTone(index)}`}
                        />
                        <span className="flex min-w-0 flex-1 flex-col gap-3">
                          <span className="min-w-0">
                            <span className="block text-lg font-semibold leading-snug text-ink [overflow-wrap:anywhere]">
                              {getDoctorTitle(doctor.name)}
                            </span>
                            <span className="mt-1 block text-sm leading-5 text-ink-soft">
                              {getDoctorSpecialtyLabel(doctor)}
                            </span>
                          </span>
                          <span className={`inline-flex items-start gap-2 text-sm font-medium leading-5 ${status.className}`}>
                            <StatusIcon name={status.icon} />
                            {status.label}
                          </span>
                          <span className="mt-auto border-t border-hairline pt-3 text-sm text-ink-soft">
                            {doctor.roomNumber ? `Room ${doctor.roomNumber}` : "OPD clinic"}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            {loadingDoctors ? (
              <div className="patient-empty-state mt-5">Loading doctors...</div>
            ) : null}

            {!loadingDoctors && filteredDoctors.length === 0 ? (
              <div className="patient-empty-state mt-5">
                {doctorSearch.trim() || selectedField !== "ALL" || statusFilter !== "ALL"
                  ? "No doctors match your search and filters."
                  : "No doctors are listed yet."}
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
            <section className="overflow-hidden rounded-3xl border border-hairline bg-white">
              <div className="px-5 pt-5 sm:px-8 sm:pt-6">
                <button
                  type="button"
                  onClick={() => navigate(doctorDirectoryPath)}
                  className="inline-flex items-center gap-2 text-sm font-semibold text-brand-800 transition hover:text-brand-deep-700"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M15 6l-6 6 6 6" />
                  </svg>
                  Back to doctors
                </button>
              </div>

              <header className="mt-5 bg-brand-50 px-5 py-8 sm:px-8 sm:py-10">
                <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
                  <DoctorAvatar
                    name={getDoctorTitle(selectedDoctor.name)}
                    picture={selectedDoctor.profilePicture}
                    className="h-28 w-28 border-4 border-white bg-white text-4xl font-semibold text-brand-800 sm:h-32 sm:w-32"
                  />
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-accent-700">
                      {getDoctorSpecialtyLabel(selectedDoctor)}
                    </p>
                    <h1 className="mt-1 text-3xl font-semibold tracking-tight text-ink [overflow-wrap:anywhere] sm:text-4xl">
                      {getDoctorTitle(selectedDoctor.name)}
                    </h1>
                    <p className="mt-2 text-base text-ink-soft">
                      {selectedDoctor.roomNumber ? `Room ${selectedDoctor.roomNumber}` : "To be assigned"}
                    </p>
                    <span className={`mt-4 inline-flex items-start gap-2 rounded-xl bg-white px-3.5 py-2 text-base font-medium ${selectedStatus.className}`}>
                      <StatusIcon name={selectedStatus.icon} />
                      {selectedStatus.label}
                    </span>
                  </div>
                </div>
                {selectedDoctor.bio?.trim() ? (
                  <p className="mt-6 max-w-2xl whitespace-pre-line text-base leading-7 text-ink-soft [overflow-wrap:anywhere]">
                    {selectedDoctor.bio}
                  </p>
                ) : null}
              </header>

              <div className="grid gap-5 p-5 sm:p-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
                <section aria-labelledby="clinic-hours-heading" className="min-w-0 rounded-2xl border border-hairline bg-white p-5 sm:p-6">
                  <h2 id="clinic-hours-heading" className="text-xl font-semibold text-ink">Clinic hours</h2>
                  <div className="mt-4 divide-y divide-hairline">
                    {clinicRows.map((row) => (
                      <div
                        key={row.dayOfWeek}
                        className={`grid gap-x-4 gap-y-3 py-4 sm:grid-cols-[7.5rem_minmax(0,1fr)] ${row.isToday ? "-mx-3 rounded-xl bg-brand-50 px-3" : ""}`}
                      >
                        <p className={`flex flex-wrap items-center gap-2 text-base ${row.entries.length ? "font-semibold text-ink" : "text-ink-soft"}`}>
                          {row.label}
                          {row.isToday ? (
                            <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-brand-800">Today</span>
                          ) : null}
                        </p>
                        {row.entries.length ? (
                          <ul aria-label={`${row.label} clinic hours`} className="space-y-3">
                            {row.entries.map((entry, index) => (
                              <li key={`${entry.method}-${index}`}>
                                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-base font-medium text-ink">
                                  <span>{formatClinicTime(entry.startTime)} – {formatClinicTime(entry.endTime)}</span>
                                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${entry.method === "SCHEDULE" ? "bg-brand-deep-100 text-brand-deep-800" : "bg-brand-100 text-brand-800"}`}>
                                    {entry.method === "SCHEDULE" ? "By schedule" : "By appointment"}
                                  </span>
                                </p>
                                {entry.notes.length ? (
                                  <p className="mt-1 text-sm leading-6 text-ink-soft">{entry.notes.join(" · ")}</p>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-base text-ink-soft">Closed</p>
                        )}
                      </div>
                    ))}
                  </div>
                  {clinicRows.some((row) => row.entries.length) ? null : (
                    <p className="mt-2 text-sm text-ink-soft">No clinic hours are currently published.</p>
                  )}
                </section>

                <aside aria-label="Fee and booking" className="min-w-0 rounded-2xl border border-hairline bg-canvas-soft p-5 sm:p-6">
                  <p className="text-sm font-medium text-ink-soft">Consultation fee</p>
                  {fee.same ? (
                    <p className="mt-1 text-4xl font-semibold tracking-tight text-ink">{money(fee.rows[0].amount)}</p>
                  ) : (
                    <dl className="mt-2 space-y-2">
                      {fee.rows.map((row) => (
                        <div key={row.label} className="flex items-baseline justify-between gap-4 text-base">
                          <dt className="text-ink-soft">{row.label}</dt>
                          <dd className="font-semibold text-ink">
                            {row.amount === undefined ? "Not set" : money(row.amount)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  <p className="mt-3 text-sm leading-6 text-ink-soft">
                    {fee.same && fee.rows.length > 1 ? "Same for either booking type. " : ""}
                    The final consultation charge is recorded after the visit.
                  </p>

                  <div className="mt-6 space-y-6">
                    {offersMethod(selectedDoctor, "SCHEDULE") ? (
                      <div className="space-y-3">
                        <button
                          type="button"
                          onClick={() => startBooking("SCHEDULE")}
                          disabled={!canJoinTodayClinic}
                          aria-describedby={!canJoinTodayClinic ? "today-clinic-status" : undefined}
                          className="primary-action w-full"
                        >
                          Join today&apos;s clinic list
                        </button>
                        {canJoinTodayClinic ? (
                          <p className="text-sm leading-6 text-ink-soft">
                            Joining today&apos;s clinic list is automatic. Your secretary reviews priority requests separately.
                          </p>
                        ) : (
                          <p id="today-clinic-status" role="status" className="text-sm leading-6 text-ink-soft">
                            {!todayClinic
                              ? "Checking today's clinic schedule..."
                              : todayClinic.failed
                                ? "Unable to check today's clinic schedule. Refresh to try again."
                                : todayClinic.hasClinicSchedule
                                  ? "Today's clinic hours have ended."
                                  : "No clinic schedule today."}
                          </p>
                        )}
                      </div>
                    ) : null}

                    {offersMethod(selectedDoctor, "APPOINTMENT") ? (
                      <div className="space-y-3 border-t border-hairline pt-6">
                        <span className="inline-flex rounded-full border border-pending-300 bg-pending-50 px-3 py-1 text-xs font-semibold text-pending-900">
                          Needs secretary approval
                        </span>
                        <button
                          type="button"
                          onClick={() => startBooking("APPOINTMENT")}
                          className="quiet-action w-full border-pending-300 bg-pending-50 text-pending-900"
                        >
                          Book an appointment
                        </button>
                      </div>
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
