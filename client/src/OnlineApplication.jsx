import { App } from "./App.jsx";
import { OptionalClerkProvider } from "./components/common/OptionalClerkProvider.jsx";
import { AuthProvider } from "./contexts/AuthContext.jsx";

export default function OnlineApplication() {
  return <OptionalClerkProvider><AuthProvider><App /></AuthProvider></OptionalClerkProvider>;
}
