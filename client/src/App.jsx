import { Navigate, Route, Routes } from "react-router-dom";
import { FeedbackPage } from "./pages/FeedbackPage.jsx";
import { AdminFeedbackPage } from "./pages/administrator/AdminFeedbackPage.jsx";
import { CertificateVerificationPage } from "./pages/CertificateVerificationPage.jsx";
import { AuthLayout } from "./layouts/AuthLayout.jsx";
import { DashboardLayout } from "./layouts/DashboardLayout.jsx";
import { PwaStartPage } from "./pages/PwaStartPage.jsx";
import { PaymentReturnPage } from "./pages/PaymentReturnPage.jsx";
import { NotificationPage } from "./pages/NotificationPage.jsx";
import { AdminArchivePage } from "./pages/administrator/AdminArchivePage.jsx";
import { AdminAuditPage } from "./pages/administrator/AdminAuditPage.jsx";
import { AdminBackupPage } from "./pages/administrator/AdminBackupPage.jsx";
import { AdminDashboard } from "./pages/administrator/AdminDashboard.jsx";
import { AdminPrivilegesPage } from "./pages/administrator/AdminPrivilegesPage.jsx";
import { SecretaryPriceRulesPage } from "./pages/doctor-secretary/SecretaryPriceRulesPage.jsx";
import { AdminUsersPage } from "./pages/administrator/AdminUsersPage.jsx";
import { LoginPage } from "./pages/auth/LoginPage.jsx";
import { ForgotPasswordPage } from "./pages/auth/ForgotPasswordPage.jsx";
import { ApplicationMfaPage } from "./pages/auth/ApplicationMfaPage.jsx";
import { PersonnelPasswordSetupPage } from "./pages/auth/PersonnelPasswordSetupPage.jsx";
import { PatientPasswordSetupPage } from "./pages/auth/PatientPasswordSetupPage.jsx";
import { SignUpPage } from "./pages/auth/SignUpPage.jsx";
import {
  AccountSecurityPage,
  AuthCompletePage,
  ResetPasswordPage,
} from "./pages/auth/SupabaseSecurityPages.jsx";
import { SecretaryAppointmentsPage } from "./pages/doctor-secretary/SecretaryAppointmentsPage.jsx";
import { SecretaryDashboard } from "./pages/doctor-secretary/SecretaryDashboard.jsx";
import { SecretaryMedicalRequestsPage } from "./pages/doctor-secretary/SecretaryMedicalRequestsPage.jsx";
import { SecretaryPatientsPage } from "./pages/doctor-secretary/SecretaryPatientsPage.jsx";
import { SecretaryPaymentsPage } from "./pages/doctor-secretary/SecretaryPaymentsPage.jsx";
import { SecretaryPriorityPage } from "./pages/doctor-secretary/SecretaryPriorityPage.jsx";
import { SecretaryWalkInPage } from "./pages/doctor-secretary/SecretaryWalkInPage.jsx";
import { SecretaryProfilePage } from "./pages/doctor-secretary/SecretaryProfilePage.jsx";
import { SecretaryQueuePage } from "./pages/doctor-secretary/SecretaryQueuePage.jsx";
import { SecretarySchedulePage } from "./pages/doctor-secretary/SecretarySchedulePage.jsx";
import { DoctorAppointmentsPage } from "./pages/doctor/DoctorAppointmentsPage.jsx";
import { DoctorMedicalRequestsPage } from "./pages/doctor/DoctorMedicalRequestsPage.jsx";
import { DoctorDashboard } from "./pages/doctor/DoctorDashboard.jsx";
import { DoctorPatientsPage } from "./pages/doctor/DoctorPatientsPage.jsx";
import { DoctorProfilePage } from "./pages/doctor/DoctorProfilePage.jsx";
import { DoctorQueuePage } from "./pages/doctor/DoctorQueuePage.jsx";
import { DoctorSchedulePage } from "./pages/doctor/DoctorSchedulePage.jsx";
import { StaffAppointmentsPage } from "./pages/opd-staff/StaffAppointmentsPage.jsx";
import { StaffDashboard } from "./pages/opd-staff/StaffDashboard.jsx";
import { StaffPatientsPage } from "./pages/opd-staff/StaffPatientsPage.jsx";
import { StaffProfilePage } from "./pages/opd-staff/StaffProfilePage.jsx";
import { StaffReportsPage } from "./pages/opd-staff/StaffReportsPage.jsx";
import { StaffSchedulesPage } from "./pages/opd-staff/StaffSchedulesPage.jsx";
import { StaffPaymentsPage } from "./pages/opd-staff/StaffPaymentsPage.jsx";
import { StaffWalkInPage } from "./pages/opd-staff/StaffWalkInPage.jsx";
import { AppointmentListPage } from "./pages/patient/AppointmentListPage.jsx";
import { BookAppointmentPage } from "./pages/patient/BookAppointmentPage.jsx";
import { MedicalRequestsPage } from "./pages/patient/MedicalRequestsPage.jsx";
import { PatientDashboard } from "./pages/patient/PatientDashboard.jsx";
import { PaymentPage } from "./pages/patient/PaymentPage.jsx";
import { PatientProfilePage } from "./pages/patient/PatientProfilePage.jsx";
import { PatientRecordLinkPage } from "./pages/patient/PatientRecordLinkPage.jsx";
import { FaqPage } from "./pages/FaqPage.jsx";
import { PrivacyPage, TermsPage } from "./pages/legal/LegalPages.jsx";
import { ProtectedRoute, RoleRedirect } from "./routes/ProtectedRoute.jsx";
import { QueueDisplayPage } from "./pages/doctor-secretary/QueueDisplayPage.jsx";

export function App() {
  return (
    <Routes>
      <Route path="/" element={<PwaStartPage />} />
      <Route path="/verify-certificate/:token" element={<CertificateVerificationPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/faq" element={<FaqPage />} />
      <Route path="/feedback" element={<FeedbackPage />} />
      {/* A monitor stays on its number-only screen if its session expires. */}
      <Route path="/secretary/queue-display" element={<QueueDisplayPage />} />
      {/* Public on purpose: the gateway returns here by top-level navigation,
          before any session is restored. See PaymentReturnPage. */}
      <Route path="/payment-return" element={<PaymentReturnPage />} />
      <Route element={<AuthLayout />}>
        <Route path="/login/*" element={<LoginPage />} />
        <Route path="/signup/patient" element={<Navigate to="/signup" replace />} />
        <Route path="/signup/*" element={<SignUpPage />} />
        <Route path="/auth/complete" element={<AuthCompletePage />} />
        <Route path="/personnel/setup-password" element={<PersonnelPasswordSetupPage />} />
        <Route path="/patient/setup-password" element={<PatientPasswordSetupPage />} />
        <Route path="/account/mfa-enrollment" element={<ApplicationMfaPage />} />
        <Route path="/tasks/setup-mfa" element={<Navigate to="/account/mfa-enrollment" replace />} />
        <Route path="/tasks/reset-password" element={<Navigate to="/reset-password" replace />} />
        <Route path="/sso-callback" element={<Navigate to="/auth/complete" replace />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
      </Route>

      <Route element={<ProtectedRoute allowedRoles={["PATIENT"]} />}>
        <Route element={<DashboardLayout />}>
          <Route path="/patient/dashboard" element={<PatientDashboard />} />
          <Route path="/patient/profile" element={<PatientProfilePage />} />
          <Route
            path="/patient/link-record"
            element={<PatientRecordLinkPage />}
          />
          <Route path="/patient/doctors" element={<BookAppointmentPage directoryMode />} />
          <Route path="/patient/doctors/:doctorId" element={<BookAppointmentPage directoryMode />} />
          <Route path="/patient/appointments" element={<AppointmentListPage />} />
          <Route path="/patient/appointments/new" element={<Navigate to="/patient/doctors" replace />} />
          <Route path="/patient/appointments/new/:doctorId" element={<BookAppointmentPage />} />
          <Route path="/patient/medical-requests" element={<MedicalRequestsPage />} />
          <Route path="/patient/payments" element={<PaymentPage />} />
          <Route path="/patient/queue" element={<Navigate to="/patient/dashboard" replace />} />
        </Route>
      </Route>
      <Route element={<ProtectedRoute allowedRoles={["DOCTOR"]} />}>
        <Route element={<DashboardLayout />}>
          <Route path="/doctor/dashboard" element={<DoctorDashboard />} />
          <Route path="/doctor/profile" element={<DoctorProfilePage />} />
          <Route path="/doctor/schedules" element={<DoctorSchedulePage />} />
          <Route path="/doctor/appointments" element={<DoctorAppointmentsPage />} />
          <Route path="/doctor/queue" element={<DoctorQueuePage />} />
          <Route path="/doctor/patients" element={<DoctorPatientsPage />} />
          <Route path="/doctor/medical-requests" element={<DoctorMedicalRequestsPage />} />
        </Route>
      </Route>
      <Route element={<ProtectedRoute allowedRoles={["DOCTOR_SECRETARY"]} />}>
        <Route element={<DashboardLayout />}>
          <Route path="/secretary/dashboard" element={<SecretaryDashboard />} />
          <Route path="/secretary/profile" element={<SecretaryProfilePage />} />
          <Route path="/secretary/schedules" element={<SecretarySchedulePage />} />
          <Route path="/secretary/appointments" element={<SecretaryAppointmentsPage />} />
          <Route path="/secretary/queue" element={<SecretaryQueuePage />} />
          <Route path="/secretary/patients" element={<SecretaryPatientsPage />} />
          <Route path="/secretary/medical-requests" element={<SecretaryMedicalRequestsPage />} />
          <Route path="/secretary/payments" element={<SecretaryPaymentsPage />} />
          <Route path="/secretary/price-rules" element={<SecretaryPriceRulesPage />} />
          <Route path="/secretary/priorities" element={<SecretaryPriorityPage />} />
        <Route path="/secretary/walk-ins" element={<SecretaryWalkInPage />} />
        </Route>
      </Route>
      <Route element={<ProtectedRoute allowedRoles={["OPD_STAFF"]} />}>
        <Route element={<DashboardLayout />}>
          <Route path="/staff/dashboard" element={<StaffDashboard />} />
          <Route path="/staff/profile" element={<StaffProfilePage />} />
          <Route path="/staff/patients" element={<StaffPatientsPage />} />
          <Route path="/staff/walk-ins" element={<StaffWalkInPage />} />
          <Route path="/staff/record-claims" element={<Navigate to="/staff/patients" replace />} />
          <Route path="/staff/appointments" element={<StaffAppointmentsPage />} />
          <Route path="/staff/schedules" element={<StaffSchedulesPage />} />
          <Route path="/staff/payments" element={<StaffPaymentsPage />} />
          <Route path="/staff/reports" element={<StaffReportsPage />} />
        </Route>
      </Route>
      <Route element={<ProtectedRoute allowedRoles={["ADMIN"]} />}>
        <Route element={<DashboardLayout />}>
          <Route path="/admin/dashboard" element={<AdminDashboard />} />
          <Route path="/admin/feedback" element={<AdminFeedbackPage />} />
          <Route path="/admin/users" element={<AdminUsersPage />} />
          <Route path="/admin/privileges" element={<AdminPrivilegesPage />} />
          <Route path="/admin/audit-trail" element={<AdminAuditPage />} />
          <Route path="/admin/backups" element={<AdminBackupPage />} />
          <Route path="/admin/archives" element={<AdminArchivePage />} />
        </Route>
      </Route>
      <Route
        element={
          <ProtectedRoute
            allowedRoles={[
              "PATIENT",
              "DOCTOR",
              "DOCTOR_SECRETARY",
              "OPD_STAFF",
              "ADMIN",
            ]}
          />
        }
      >
        <Route element={<DashboardLayout />}>
          <Route path="/notifications" element={<NotificationPage />} />
          <Route path="/account/security/*" element={<AccountSecurityPage />} />
        </Route>
      </Route>
      <Route path="*" element={<RoleRedirect />} />
    </Routes>
  );
}
