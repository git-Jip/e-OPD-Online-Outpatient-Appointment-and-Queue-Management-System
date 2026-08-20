import { useCallback } from "react";
import { PaymentWorkspacePage } from "../common/PaymentWorkspacePage.jsx";
import {
  getStaffAppointments,
  getStaffPayments,
  getStaffPriceRules,
  saveStaffPayment,
  verifyStaffPayment,
} from "../../services/staffService.js";

export function StaffPaymentsPage() {
  const getBillableAppointments = useCallback(
    async (filters) => getStaffAppointments(filters),
    [],
  );

  return (
    <PaymentWorkspacePage
      getAppointmentsForBilling={getBillableAppointments}
      getPaymentRecords={getStaffPayments}
      getPriceRules={getStaffPriceRules}
      savePaymentRecord={saveStaffPayment}
      verifyPaymentRecord={verifyStaffPayment}
      headerEyebrow="OPD billing"
      headerTitle="Payment workspace"
      headerDescription="Record appointment charges, apply approved service prices, and verify submitted payment references."
    />
  );
}
