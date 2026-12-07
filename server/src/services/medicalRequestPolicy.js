import { AppError } from "../common/utils/AppError.js";
import { isVisitProof } from "../../../shared/medicalRequestCertificates.js";

export function assertMedicalRequestPreparation(request) {
  if (isVisitProof(request)) throw new AppError("Proof of visit is generated automatically after payment. It cannot be edited or signed by a doctor.", 409);
  if (request?.requiresPaymentFirst && request.paymentRecord?.status !== "VERIFIED") {
    throw new AppError("Payment for this request must be verified before document preparation.", 409);
  }
  if (["REJECTED", "CANCELLED"].includes(request?.status)) throw new AppError("This request is closed.", 409);
}
