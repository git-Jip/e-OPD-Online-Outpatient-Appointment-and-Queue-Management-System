import { WalkInRegistrationPage } from "../common/WalkInRegistrationPage.jsx";
import {
  getStaffDoctors,
  registerWalkIn,
  searchStaffPatients,
} from "../../services/staffService.js";

export function StaffWalkInPage() {
  return (
    <WalkInRegistrationPage
      headerClassName="staff-hero-card"
      headerVariant="workspace"
      headerDescription="Choose an available clinic, then find or register the patient."
      liveSearch
      registerWalkInVisit={registerWalkIn}
      searchPatients={searchStaffPatients}
      loadDoctors={getStaffDoctors}
      queueLinkTo="/staff/appointments"
      allowPatientInvitation
      allowPatientConnection
    />
  );
}
