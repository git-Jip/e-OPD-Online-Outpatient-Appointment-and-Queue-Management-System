export const certificateTypes = [
  { value: "PROOF_OF_VISIT", label: "Proof of visit", code: "REQUEST_PROOF_OF_VISIT",
    description: "Confirms your completed consultation. Generated automatically after verified payment using your doctor’s saved signature." },
  { value: "DOCTOR_CERTIFICATE", label: "Doctor’s certificate", code: "REQUEST_MEDICAL_CERTIFICATE",
    description: "Prepared and signed by your doctor after payment. May include findings, recommendations, and a validity date." },
];

export function isVisitProof(request) {
  return request?.requestType === "MEDICAL_CERTIFICATE" && request.certificateKind === "PROOF_OF_VISIT";
}

export function certificateType(request) {
  return certificateTypes.find(type => type.value === request?.certificateKind) ?? certificateTypes[1];
}

export function medicalRequestName(request) {
  if (request.requestType === "MEDICAL_CERTIFICATE") return certificateType(request).label;
  return request.priceRule?.name ?? request.requestType.replaceAll("_", " ").toLowerCase();
}
