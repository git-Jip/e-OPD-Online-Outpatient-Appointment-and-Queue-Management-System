import { WalkInRegistrationPage } from "../common/WalkInRegistrationPage.jsx";
import {
  getStaffDoctors,
  getStaffDoctorConcerns,
  registerWalkIn,
  searchStaffPatients,
} from "../../services/staffService.js";

export function StaffWalkInPage() {
  return (
    <WalkInRegistrationPage
      headerVariant="workspace"
      headerDescription="Choose an available clinic, then find or register the patient."
      liveSearch
      registerWalkInVisit={registerWalkIn}
      searchPatients={searchStaffPatients}
      loadDoctors={getStaffDoctors}
      loadConcernChoices={getStaffDoctorConcerns}
      queueLinkTo="/staff/appointments"
      allowPatientInvitation
      allowPatientConnection
      verifyPriorityOnRegistration
    />
  );
}
