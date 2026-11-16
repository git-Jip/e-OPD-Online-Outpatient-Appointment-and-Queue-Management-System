import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api } from "../../services/api.js";

export function HospitalMaintenanceBoundary({ children }) {
  const [recovery, setRecovery] = useState(null);
  const location = useLocation();
  const refresh = useCallback(async () => {
    try {
      const result = await api.get("/maintenance", { pwaBypass: true });
      setRecovery(result.data);
    } catch {
      // A network interruption must not dismiss maintenance already confirmed by the server.
    }
  }, []);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 5000);
    window.addEventListener("eopd:hospital-maintenance", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("eopd:hospital-maintenance", refresh);
    };
  }, [refresh]);
  const reviewing = ["REVIEW", "ROLLED_BACK", "RECOVERY_REQUIRED"].includes(recovery?.phase);
  const recoveryPage = ["/admin/backups", "/auth/complete", "/account/mfa-enrollment", "/tasks/setup-mfa"]
    .includes(location.pathname) || location.pathname.startsWith("/login");
  if (!recovery?.active || (reviewing && recoveryPage)) return children;
  return <main className="grid min-h-screen place-items-center bg-canvas p-6">
    <section className="w-full max-w-xl rounded-2xl border border-hairline bg-white p-6 sm:p-8" aria-live="polite">
      <h1 className="text-2xl font-semibold tracking-tight text-ink">Hospital system recovery</h1>
      <p className="mt-3 leading-7 text-ink-soft">Hospital access is temporarily paused while an administrator restores and verifies the system. Please wait for the hospital to confirm that service has resumed.</p>
      {reviewing ? <div className="mt-5 flex flex-wrap gap-3">
        <Link to="/admin/backups" className="primary-action px-4 py-2.5 text-sm">Administrator recovery controls</Link>
        <Link to="/login" className="quiet-action px-4 py-2.5 text-sm">Sign in again</Link>
      </div> : <p className="mt-4 text-sm text-ink-soft">This page checks automatically for updates.</p>}
    </section>
  </main>;
}
