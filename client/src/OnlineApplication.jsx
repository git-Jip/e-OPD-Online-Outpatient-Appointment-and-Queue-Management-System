import { App } from "./App.jsx";
import { AuthProvider } from "./contexts/AuthContext.jsx";

export default function OnlineApplication() {
  return <AuthProvider><App /></AuthProvider>;
}
