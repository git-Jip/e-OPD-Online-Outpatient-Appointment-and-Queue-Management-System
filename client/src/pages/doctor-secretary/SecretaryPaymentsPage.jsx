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
      headerEyebrow="Doctor secretary billing"
      headerTitle="Payment review"
      headerDescription="Record and verify OPD payments for patients under your assigned doctor."
    />
  );
}
