import { createContext, useContext } from "react";

export const PatientFeedbackContext = createContext(null);
export const usePatientFeedback = () => useContext(PatientFeedbackContext);
