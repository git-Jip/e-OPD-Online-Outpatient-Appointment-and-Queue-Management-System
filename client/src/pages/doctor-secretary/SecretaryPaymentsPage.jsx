import { useCallback } from "react";
import { PaymentWorkspacePage } from "../common/PaymentWorkspacePage.jsx";
import {
  getDoctorAppointments,
  getDoctorPriceRules,
  getSecretaryPayments,
  saveSecretaryPayment,
  verifySecretaryPayment,
} from "../../services/doctorModuleService.js";

export function SecretaryPaymentsPage() {
  const getBillableAppointments = useCallback(
    async (filters) => {
      const result = await getDoctorAppointments(filters);
      return result.appointments;
    },
    [],
  );

  return (
    <PaymentWorkspacePage
      getAppointmentsForBilling={getBillableAppointments}
      getPaymentRecords={getSecretaryPayments}
      getPriceRules={getDoctorPriceRules}
      savePaymentRecord={saveSecretaryPayment}
      verifyPaymentRecord={verifySecretaryPayment}
      canVerifyPayments
      recordMode="CHARGE_ONLY"
      billableStatuses={["COMPLETED"]}
      pendingActionLabel="Verify payment"
      showHeaderControls={false}
      filterPaymentsByDate={false}
      autoRefreshMs={10000}
      headerEyebrow="Doctor secretary billing"
      headerTitle="Charges and payment verification"
      headerDescription="Record final charges after consultation, then verify patient-submitted payment references for the assigned doctor."
    />
  );
}
