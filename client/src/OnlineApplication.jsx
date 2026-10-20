import { App } from "./App.jsx";
import { OptionalClerkProvider } from "./components/common/OptionalClerkProvider.jsx";
import { ConnectivityGate } from "./components/common/PwaExperience.jsx";
import { AuthProvider } from "./contexts/AuthContext.jsx";
import { OpenDashboardOfflineProvider } from "./offline/OpenDashboardOfflineProvider.jsx";

export default function OnlineApplication() {
  return <ConnectivityGate><OptionalClerkProvider><AuthProvider><OpenDashboardOfflineProvider><App /></OpenDashboardOfflineProvider></AuthProvider></OptionalClerkProvider></ConnectivityGate>;
}
