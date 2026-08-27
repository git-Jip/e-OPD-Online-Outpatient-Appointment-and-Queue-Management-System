import { PaymentWorkspacePage } from "../common/PaymentWorkspacePage.jsx";
import {
  getStaffMedicalRequestPayments,
  verifyStaffMedicalRequestPayment,
} from "../../services/staffService.js";

export function StaffPaymentsPage() {
  return (
    <PaymentWorkspacePage
      getPaymentRecords={getStaffMedicalRequestPayments}
      verifyPaymentRecord={verifyStaffMedicalRequestPayment}
      canRecordPayments={false}
      filterPaymentsByDate={false}
      autoRefreshMs={10000}
      showHeaderControls={false}
      headerEyebrow="OPD staff billing"
      headerTitle="Medical request payment verification"
      headerDescription="Verify patient-submitted payment references before prepared medical documents can be released."
    />
  );
}
