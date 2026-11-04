import { App } from "./App.jsx";
import { AuthProvider } from "./contexts/AuthContext.jsx";
import { PwaOfflineBridge } from "./components/common/PwaOfflineBridge.jsx";

export default function OnlineApplication() {
  return <AuthProvider><PwaOfflineBridge /><App /></AuthProvider>;
}
