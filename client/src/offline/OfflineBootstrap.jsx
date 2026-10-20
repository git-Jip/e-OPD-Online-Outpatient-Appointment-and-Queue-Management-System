import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "../services/api.js";
import { OfflineUnlockPage } from "./OfflineUnlockPage.jsx";
import { listOfflineVaults } from "./vault.js";

const pathRole = { staff: "OPD_STAFF", secretary: "DOCTOR_SECRETARY", doctor: "DOCTOR" };
const roleHome = { OPD_STAFF: "/staff/walk-ins", DOCTOR_SECRETARY: "/secretary/queue", DOCTOR: "/doctor/appointments" };

async function clinicResponds() {
  if (navigator.onLine === false) return false;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 3000);
  try {
    const base = String(api.defaults.baseURL ?? "").replace(/\/$/, "");
    const response = await fetch(`${base}/health`, { signal: controller.signal, cache: "no-store" });
    if (!response.ok) return false;
    const body = await response.json();
    return body.status === "ok" && body.service === "e-OPD API";
  } catch { return false; }
  finally { clearTimeout(timer); }
}

export function OfflineBootstrap({ children }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [starting, setStarting] = useState(true);
  const [restoredKey, setRestoredKey] = useState(null);
  useEffect(() => {
    let active = true;
    const role = pathRole[pathname.split("/")[1]];
    if (!role && pathname !== "/" && pathname !== "/login") { setStarting(false); return undefined; }
    (async () => {
      try {
        const vaults = await listOfflineVaults();
        const ready = vaults.filter((row) => row.accessStyle === "open-session" && row.autoWrapper
          && (!role || row.role === role) && row.state === "ACTIVE" && Date.parse(row.expiresAt) > Date.now())
          .sort((a, b) => (b.issuedAt ?? "").localeCompare(a.issuedAt ?? ""))[0];
        if (ready && !await clinicResponds() && active) {
          setRestoredKey(ready.key);
          if (!role) navigate(roleHome[ready.role], { replace: true });
        }
      } catch { /* Online app still handles storage and clinic errors. */ }
      finally { if (active) setStarting(false); }
    })();
    return () => { active = false; };
  // Check once at application startup. An already-open dashboard keeps its
  // mounted pages when connectivity changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (/^\/offline\/?$/.test(pathname)) return <OfflineUnlockPage />;
  if (restoredKey && pathRole[pathname.split("/")[1]]) {
    return <OfflineUnlockPage forcedKey={restoredKey} roleDashboard
      onResumeOnline={() => setRestoredKey(null)} />;
  }
  return starting ? <main className="grid min-h-[100svh] place-items-center">Loading e-OPD…</main> : children;
}
