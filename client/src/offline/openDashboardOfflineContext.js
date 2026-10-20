import { createContext, useContext } from "react";

export const OpenDashboardOfflineContext = createContext(null);

export function useOpenDashboardOfflineContext() {
  const context = useContext(OpenDashboardOfflineContext);
  if (!context) throw new Error("The offline dashboard provider is missing.");
  return context;
}
