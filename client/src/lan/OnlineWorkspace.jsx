import { useCallback, useEffect, useState } from "react";
import { App } from "../App.jsx";
import { OptionalClerkProvider } from "../components/common/OptionalClerkProvider.jsx";
import { AuthProvider, useAuth } from "../contexts/AuthContext.jsx";
import { api } from "../services/api.js";
import { bindPreparedAccount } from "./device.js";
import { PreparationPanel } from "./PreparationPanel.jsx";
import { ReconciliationPanel } from "./ReconciliationPanel.jsx";
import { useReverifiedAction } from "../hooks/useReverifiedAction.js";

function Preparation({ onPrepared }) {
  const { user, loading } = useAuth();
  const [doctors, setDoctors] = useState([]), [doctorId, setDoctorId] = useState("");
  const [patients, setPatients] = useState([]), [selected, setSelected] = useState([]), [error, setError] = useState("");
  useEffect(() => {
    if (loading) return;
    let live = true;
    if (user?.id) void bindPreparedAccount(user.id).then(() => { if (live) onPrepared(); }).catch(() => { if (live) setError("Prepare this device again after signing in."); });
    setSelected([]); setPatients([]); setDoctors([]); setDoctorId("");
    if (!["DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF"].includes(user?.role)) return () => { live = false; };
    const staff = user.role === "OPD_STAFF";
    void Promise.all([staff ? api.get("/staff/doctors").then(res => res.data.doctors) : api.get("/doctor/profile").then(res => {
      const profile = res.data.profile; return [profile.assignedDoctor ?? { id: profile.id, name: `${profile.firstName} ${profile.lastName}` }];
    }), api.get(staff ? "/staff/patients" : "/doctor/patients").then(res => res.data.patients)])
      .then(([rows, preparedPatients]) => { if (live) { setDoctors(rows); setDoctorId(rows[0]?.id ?? ""); setPatients(preparedPatients ?? []); } })
      .catch(() => { if (live) setError("Patient preparation could not load. Complete sign-in and verification, then reopen the workspace."); });
    return () => { live = false; };
  }, [loading, user?.id, user?.role, onPrepared]);
  const onlinePrepare = useCallback(input => api.post("/clinic-outage/v1/preparations", input).then(res => res.data), []);
  if (loading || !["DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF"].includes(user?.role)) return null;
  return <section className="mx-auto my-5 max-w-5xl space-y-3 rounded-2xl border border-hairline bg-white p-5" aria-label="Prepare clinic device">
    <h2 className="text-lg font-semibold">Prepare clinic device</h2>
    {error ? <p role="status">{error}</p> : null}
    <label className="block">Clinic doctor<select className="ml-3 border p-2" value={doctorId} onChange={event => { setDoctorId(event.target.value); setSelected([]); }}>
      {doctors.map(doctor => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
    </select></label>
    <p>Select the existing patients needed for this clinic, including everyone currently in its queue.</p>
    <div className="max-h-52 overflow-auto">{patients.map(patient => <label key={patient.id} className="block py-1">
      <input type="checkbox" checked={selected.includes(patient.id)} onChange={event => setSelected(current => event.target.checked ? [...current, patient.id] : current.filter(id => id !== patient.id))} /> {patient.name ?? `${patient.firstName} ${patient.lastName}`}
    </label>)}</div>
    <PreparationPanel accountId={user.id} doctorId={doctorId} selectedPatientIds={selected} onlinePrepare={onlinePrepare} onPrepared={onPrepared} />
  </section>;
}

function PersonnelReconciliation({ scope, user }) {
  const submitReview = useReverifiedAction(useCallback((path, body) => api.post(path, body), []));
  const fetchReview = useReverifiedAction(useCallback(path => api.get(path), []));
  return <ReconciliationPanel key={`${user.id}:${user.role}:${scope.scopeId}:${scope.epoch}`} scope={scope} submitReview={submitReview} fetchReview={fetchReview} />;
}
function EmbeddedApplication() {
  // Keep the online application's fixed navigation within its own workspace
  // so it cannot cover the clinic's lock and recovery controls above it.
  return <div className="relative isolate [transform:translateZ(0)]"><App /></div>;
}
function ReviewAccess({ scope }) {
  const { user, loading } = useAuth();
  if (loading) return <p className="p-5">Checking personnel access…</p>;
  return ["DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF"].includes(user?.role) && !user.mfa?.accessBlocked ? <PersonnelReconciliation scope={scope} user={user} /> :
    <div className="p-5"><p>Sign in and complete personnel verification to review this clinic.</p><EmbeddedApplication /></div>;
}
export default function OnlineWorkspace({ onPrepared, reviewScope }) {
  return <OptionalClerkProvider><AuthProvider>{reviewScope ? <ReviewAccess scope={reviewScope} /> : <><Preparation onPrepared={onPrepared} /><EmbeddedApplication /></>}</AuthProvider></OptionalClerkProvider>;
}
