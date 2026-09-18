import { useEffect, useState } from "react";
import { getApiError } from "../../services/api.js";
import {
  getStaffDoctors,
  registerWalkIn,
  searchStaffPatients,
} from "../../services/staffService.js";
import { formatLongDate, getLocalDateText } from "../../utils/date.js";

const today = getLocalDateText();

function bookingModeLabel(mode) {
  const labels = {
    BOTH: "By schedule and appointment",
    BY_APPOINTMENT: "By appointment",
    BY_SCHEDULE: "By schedule",
  };

  return labels[mode] ?? "By schedule";
}
const emptyPatient = {
  firstName: "",
  middleName: "",
  lastName: "",
  suffix: "",
  contactNumber: "",
  gender: "",
  addressLine: "",
  city: "Balayan",
  province: "Batangas",
  postalCode: "",
  dateOfBirth: "",
};
const emptyVisit = {
  doctorId: "",
  appointmentDate: today,
  startTime: "08:00",
  endTime: "08:30",
  reasonForVisit: "",
  priorityCategory: "",
};

export function WalkInRegistrationPage() {
  const [mode, setMode] = useState("existing");
  const [doctors, setDoctors] = useState([]);
  const [patientSearch, setPatientSearch] = useState("");
  const [patients, setPatients] = useState([]);
  const [selectedPatientId, setSelectedPatientId] = useState("");
  const [newPatient, setNewPatient] = useState(emptyPatient);
  const [visit, setVisit] = useState(emptyVisit);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getStaffDoctors()
      .then((data) => {
        setDoctors(data);
        if (data[0]) {
          setVisit((current) => ({ ...current, doctorId: data[0].id }));
        }
      })
      .catch((requestError) => setError(getApiError(requestError)));
  }, []);

  async function findPatients(event) {
    event.preventDefault();
    setError("");
    try {
      setPatients(await searchStaffPatients(patientSearch));
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  function updatePatient(event) {
    const { name, value } = event.target;
    setNewPatient((current) => ({ ...current, [name]: value }));
  }

  function updateVisit(event) {
    const { name, value } = event.target;
    setVisit((current) => ({ ...current, [name]: value }));
  }

  async function submitWalkIn(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const result = await registerWalkIn({
        ...visit,
        existingPatientId: mode === "existing" ? selectedPatientId : "",
        ...(mode === "new" ? { newPatient } : {}),
      });
      setMessage(result.message);
      setSelectedPatientId("");
      setPatients([]);
      setPatientSearch("");
      setNewPatient(emptyPatient);
      setVisit((current) => ({
        ...emptyVisit,
        doctorId: current.doctorId,
      }));
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section>
      <div className="module-hero-card">
        <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-300">
          OPD staff
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-white">
          Walk-in registration
        </h1>
        <p className="mt-2 text-slate-300">
          Register a walk-in visit and issue a queue number immediately.
        </p>
      </div>

      {message ? (
        <div className="status-success">{message}</div>
      ) : null}
      {error ? (
        <div className="status-error">{error}</div>
      ) : null}

      <form onSubmit={submitWalkIn} className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold text-slate-900">
            Patient information
          </h2>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => setMode("existing")}
              className={`rounded-xl px-4 py-2 text-sm font-semibold ${
                mode === "existing"
                  ? "bg-cyan-700 text-white"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              Existing patient
            </button>
            <button
              type="button"
              onClick={() => setMode("new")}
              className={`rounded-xl px-4 py-2 text-sm font-semibold ${
                mode === "new"
                  ? "bg-cyan-700 text-white"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              New patient
            </button>
          </div>

          {mode === "existing" ? (
            <div className="mt-4">
              <div className="flex gap-2">
                <input
                  minLength="2"
                  required
                  placeholder="Name, contact number, or email"
                  value={patientSearch}
                  onChange={(event) => setPatientSearch(event.target.value)}
                  className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2"
                />
                <button
                  type="button"
                  onClick={findPatients}
                  className="rounded-xl border border-slate-300 px-4 py-2 font-semibold"
                >
                  Search
                </button>
              </div>
              <div className="mt-3 grid gap-2">
                {patients.map((patient) => (
                  <label
                    key={patient.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${
                      selectedPatientId === patient.id
                        ? "border-cyan-500 bg-cyan-50"
                        : "border-slate-200"
                    }`}
                  >
                    <input
                      type="radio"
                      name="patient"
                      value={patient.id}
                      checked={selectedPatientId === patient.id}
                      onChange={() => setSelectedPatientId(patient.id)}
                    />
                    <span>
                      <span className="block font-semibold text-slate-900">
                        {patient.name}
                      </span>
                      <span className="text-sm text-slate-500">
                        {patient.contactNumber} | {formatLongDate(patient.dateOfBirth)}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          ) : (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700">
                First name
                <input required name="firstName" value={newPatient.firstName} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Last name
                <input required name="lastName" value={newPatient.lastName} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Contact number
                <input required name="contactNumber" value={newPatient.contactNumber} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Gender
                <select name="gender" value={newPatient.gender} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2">
                  <option value="">Prefer not to say</option>
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">
                Date of birth
                <input required type="date" max={today} name="dateOfBirth" value={newPatient.dateOfBirth} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                Address
                <input required name="addressLine" value={newPatient.addressLine} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-slate-700">
                City
                <input name="city" value={newPatient.city} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Province
                <input name="province" value={newPatient.province} onChange={updatePatient} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
              </label>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold text-slate-900">Visit details</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium text-slate-700 sm:col-span-2">
              Doctor
              <select required name="doctorId" value={visit.doctorId} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2">
                {doctors.map((doctor) => (
                  <option key={doctor.id} value={doctor.id}>
                    {doctor.name} - {doctor.specialization} -{" "}
                    {bookingModeLabel(doctor.bookingMode)}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Visit date
              <input required type="date" min={today} max={today} name="appointmentDate" value={visit.appointmentDate} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Priority claim
              <select name="priorityCategory" value={visit.priorityCategory} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2">
                <option value="">None</option>
                <option value="SENIOR_CITIZEN">Senior citizen</option>
                <option value="PERSON_WITH_DISABILITY">PWD</option>
                <option value="PREGNANT">Pregnant</option>
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Start time
              <input required type="time" name="startTime" value={visit.startTime} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
            </label>
            <label className="text-sm font-medium text-slate-700">
              End time
              <input required type="time" name="endTime" value={visit.endTime} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
            </label>
            <label className="text-sm font-medium text-slate-700 sm:col-span-2">
              Checkup concern
              <textarea rows="3" name="reasonForVisit" value={visit.reasonForVisit} onChange={updateVisit} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
            </label>
          </div>
          {visit.priorityCategory ? (
            <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
              Priority remains pending until the doctor's secretary verifies
              the patient's supporting ID or condition.
            </p>
          ) : null}
          <button
            disabled={
              saving ||
              !visit.doctorId ||
              (mode === "existing" && !selectedPatientId)
            }
            className="mt-5 rounded-xl bg-cyan-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
          >
            {saving ? "Registering..." : "Register and issue queue number"}
          </button>
        </div>
      </form>
    </section>
  );
}
