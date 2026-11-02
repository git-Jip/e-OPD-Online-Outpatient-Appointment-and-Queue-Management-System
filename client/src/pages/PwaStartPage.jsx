import { LandingPage } from "./LandingPage.jsx";
import { RoleRedirect } from "../routes/ProtectedRoute.jsx";

export function PwaStartPage() {
  const standalone = window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;

  return standalone ? <RoleRedirect /> : <LandingPage />;
}
