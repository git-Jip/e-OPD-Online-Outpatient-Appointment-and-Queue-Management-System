import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getApiError } from "../services/api.js";

export function useWalkInClinicSelection({ enabled, loadDoctors, visit, setVisit }) {
  const [snapshot, setSnapshot] = useState({ key: "", doctors: [], error: "" });
  const [loading, setLoading] = useState(false);
  const [specialization, setSpecialization] = useState("");
  const requestId = useRef(0);
  const queryKey = `${visit.appointmentDate}:${visit.bookingPath}`;

  const reload = useCallback(async () => {
    if (!enabled || !loadDoctors) return;
    const id = ++requestId.current;
    setLoading(true);
    try {
      const doctors = await loadDoctors({ date: visit.appointmentDate, bookingPath: visit.bookingPath });
      if (id === requestId.current) setSnapshot({ key: queryKey, doctors, error: "" });
    } catch (error) {
      if (id === requestId.current) setSnapshot((current) => ({
        key: queryKey, doctors: current.doctors, error: getApiError(error),
      }));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [enabled, loadDoctors, visit.appointmentDate, visit.bookingPath, queryKey]);

  useEffect(() => {
    reload();
    return () => { requestId.current += 1; };
  }, [reload]);

  useEffect(() => {
    if (!enabled) return undefined;
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [enabled, reload]);

  const specializations = useMemo(() => [...new Set(snapshot.doctors
    .map((doctor) => doctor.specialization?.trim()).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right)), [snapshot.doctors]);
  const doctors = useMemo(() => snapshot.doctors
    .filter((doctor) => !specialization || doctor.specialization === specialization)
    .sort((left, right) =>
      (visit.bookingPath === "APPOINTMENT" ? Number(Boolean(right.acceptsAppointments)) - Number(Boolean(left.acceptsAppointments)) : 0) ||
      Number(Boolean(right.walkInAvailability?.available)) - Number(Boolean(left.walkInAvailability?.available)) || left.name.localeCompare(right.name)),
  [snapshot.doctors, specialization, visit.bookingPath]);
  const selectedDoctor = doctors.find((doctor) => doctor.id === visit.doctorId) ?? null;
  const availability = selectedDoctor?.walkInAvailability;
  const appointmentTimes = availability?.appointmentTimes ?? [];
  const checkingAvailability = enabled && (loading || snapshot.key !== queryKey);
  const patientEntryReady = !enabled || Boolean(
    snapshot.key === queryKey && !snapshot.error && availability?.available &&
    (visit.bookingPath !== "APPOINTMENT" || appointmentTimes.some((slot) =>
      slot.startTime === visit.startTime && slot.endTime === visit.endTime)),
  );
  // Rechecking the same clinic must not interrupt typing. Submission waits for
  // the fresh answer; patient entry stops only when its selection is invalid.
  const clinicReady = patientEntryReady && !checkingAvailability;

  function changeSpecialization(value) {
    setSpecialization(value);
    const doctor = snapshot.doctors.find((item) => item.id === visit.doctorId);
    if (value && doctor?.specialization !== value) {
      setVisit((current) => ({ ...current, doctorId: "", startTime: "", endTime: "" }));
    }
  }

  return {
    doctors, selectedDoctor, specializations, specialization, changeSpecialization,
    appointmentTimes, checkingAvailability, clinicReady, patientEntryReady, reload,
    availabilityError: snapshot.key === queryKey ? snapshot.error : "",
  };
}
