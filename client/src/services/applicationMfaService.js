import { api } from "./api.js";

export async function getApplicationMfaStatus() {
  const response = await api.get("/auth/mfa/status");
  return response.data;
}

export async function revokeApplicationMfaSession() {
  const response = await api.post("/auth/mfa/revoke");
  return response.data;
}

export async function beginApplicationMfaEnrollment() {
  const response = await api.post("/auth/mfa/enroll");
  return response.data;
}

export async function confirmApplicationMfaEnrollment(code) {
  const response = await api.post("/auth/mfa/confirm", { code });
  return response.data;
}

export async function verifyApplicationMfaCode(code) {
  const response = await api.post("/auth/mfa/verify", { code });
  return response.data;
}

export async function verifyApplicationMfaRecoveryCode(code) {
  const response = await api.post("/auth/mfa/recover", { code });
  return response.data;
}

export async function stepUpApplicationMfa(code) {
  const response = await api.post("/auth/mfa/step-up", { code });
  return response.data;
}
