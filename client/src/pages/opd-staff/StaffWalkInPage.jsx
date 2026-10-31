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
      headerDescription="Find or register a patient, then choose their doctor and visit details."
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
