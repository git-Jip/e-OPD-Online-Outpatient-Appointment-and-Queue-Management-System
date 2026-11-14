import { api } from "./api.js";

export const getPatientFeedback = async () => (await api.get("/patient/feedback")).data;
export const submitPatientFeedback = async input => (await api.post("/patient/feedback", input)).data;
export const dismissPatientFeedback = async appointmentId => (await api.post("/patient/feedback/dismiss", { appointmentId })).data;
export const getAdminFeedback = async params => (await api.get("/admin/feedback", { params })).data;
export const moderatePatientFeedback = async (id, input) => (await api.patch(`/admin/feedback/${id}`, input)).data;
export const getPublicFeedback = async params => (await api.get("/feedback", { params })).data;
